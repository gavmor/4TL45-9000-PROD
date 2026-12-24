import { z } from "zod";
import { cleanText, Id, LIMITS, MailAttachment, type TChannel, type TCommsMessage, type TMail, type TMailAttachment } from "./entities.js";
import { CAP, type Fact } from "./facts.js";
import { type CharacterCtx, isGone, isInPlay } from "./character-intents.js";
import { IntentError } from "./intent-error.js";

// Comms (PRD §8.7, §10.7): channels the Warden opens, closes and fills with player seats (COM-01), private lines
// between one player and the Warden (COM-02), and the Warden's view of all of it (COM-03). Who reads what is the fog
// of war's (visibility.ts: a channel's members only, a private line its two ends); here, who may write where.
// Issue #12 (COM-06…08): the Warden's mail to characters, read-only for the crew, with up to four attachments the
// Warden uploaded first (apps/server/src/mail.ts).

const MAIL = LIMITS.mail;
/** An attachment's file name in this room's uploads: a PNG for an image, a PDF or plain text for a file. */
const UPLOAD = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.mail\.(png|pdf|txt)$/;
/** Only this room's own mail uploads, each the kind its file is (a mail's attachment, a clue card's picture). */
export function ownUpload(roomId: string, a: TMailAttachment): boolean {
  const home = `/uploads/${roomId}/`;
  const m = a.url.startsWith(home) ? UPLOAD.exec(a.url.slice(home.length)) : null;
  return !!m && (m[2] === "png") === (a.kind === "image");
}

export const CommsIntents = {
  /** Warden only (WARDEN_ONLY in intents.ts): a new channel, or a channel's name and members changed (it reopens). */
  "comms:channel-open": z.object({ channelId: Id.optional(), name: cleanText(1, 40), memberIds: z.array(Id).min(1).max(8) }).strict(),
  /** Warden only: no more messages; its members keep reading it. */
  "comms:channel-close": z.object({ channelId: Id }).strict(),
  /** A message to a channel, or on a private line (a player's always to the Warden), never both (COM-02). */
  "comms:message": z
    .object({ channelId: Id.optional(), toSeatId: Id.optional(), body: cleanText(1, LIMITS.message) })
    .strict()
    .refine((p) => (p.channelId === undefined) !== (p.toSeatId === undefined), { message: "a channel or a private line, one of them" }),
  /**
   * Warden only (COM-06): to characters, or "all" (every character in play on a seat now; a later one gets nothing).
   * `from` is the in-fiction sender, WARDEN when none is given.
   */
  "comms:mail-send": z
    .object({
      to: z.union([z.literal("all"), z.array(Id).min(1).max(LIMITS.crew)]),
      from: cleanText(0, MAIL.from).default(""),
      subject: cleanText(1, MAIL.subject),
      body: z.string().max(MAIL.body).default(""),
      attachments: z.array(MailAttachment.extend({ name: cleanText(1, MAIL.fileName), alt: cleanText(0, MAIL.alt).default("") })).max(MAIL.files).default([])
    })
    .strict(),
  /** COM-07: a player opens a mail of their character's; the Warden sees who has. */
  "comms:mail-read": z.object({ mailId: Id }).strict(),
  /** COM-08, Warden only: a mail taken back from every inbox; its files go with it (the server's). */
  "comms:mail-recall": z.object({ mailId: Id }).strict()
} as const;
export type CommsIntentName = keyof typeof CommsIntents;

const channelOf = (ctx: CharacterCtx, id: string) => {
  const c = ctx.state.channels.find((x) => x.id === id);
  if (!c) throw new IntentError("NO_SUCH_CHANNEL");
  return c;
};

/** How a message is signed: WARDEN for the console, else the seat's character in play, else its callsign. */
function senderName(ctx: CharacterCtx): string {
  if (ctx.role === "warden") return "WARDEN";
  const seat = ctx.state.seats.find((s) => s.id === ctx.seatId);
  const c = ctx.state.characters.find((x) => x.seatId === ctx.seatId && isInPlay(x));
  return (c?.name ?? seat?.displayName ?? "CREW").slice(0, 40);
}

export function runCommsIntent(ctx: CharacterCtx, name: CommsIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "comms:channel-open": {
      const p = CommsIntents[name].parse(raw);
      const memberIds = [...new Set(p.memberIds)];
      if (!memberIds.every((id) => s.seats.some((x) => x.id === id && x.role === "player"))) throw new IntentError("NO_SUCH_SEAT");
      const was = p.channelId ? channelOf(ctx, p.channelId) : null;
      // Every sync carries the channels whole, so a room keeps a bounded number.
      if (!was && s.channels.length >= CAP.channels) throw new IntentError("TOO_MANY_CHANNELS");
      const channel: TChannel = { id: was?.id ?? ctx.newId(), name: p.name, memberIds, open: true };
      if (was && JSON.stringify(was) === JSON.stringify(channel)) return [];
      return [{ t: "channel:upserted", channel }];
    }
    case "comms:channel-close": {
      const c = channelOf(ctx, CommsIntents[name].parse(raw).channelId);
      return c.open ? [{ t: "channel:upserted", channel: { ...c, open: false } }] : [];
    }
    case "comms:message": {
      const p = CommsIntents[name].parse(raw);
      const message: TCommsMessage = { id: ctx.newId(), channelId: null, toSeatId: null, fromSeatId: ctx.seatId, fromName: senderName(ctx), body: p.body, sentAt: ctx.now };
      if (p.channelId !== undefined) {
        const c = channelOf(ctx, p.channelId);
        // A player never learns of a channel they're not in: theirs or none, as with a hidden token.
        if (ctx.role !== "warden" && !c.memberIds.includes(ctx.seatId)) throw new IntentError("NO_SUCH_CHANNEL");
        if (!c.open) throw new IntentError("CHANNEL_CLOSED");
        message.channelId = c.id;
      } else {
        // A private line joins one player and the Warden: a player writes to the Warden's seat, the Warden to a player's.
        const to = s.seats.find((x) => x.id === p.toSeatId);
        if (!to || to.role === (ctx.role === "warden" ? "warden" : "player")) throw new IntentError("NO_SUCH_SEAT");
        message.toSeatId = to.id;
      }
      return [{ t: "comms:sent", message }];
    }
    case "comms:mail-send": {
      const p = CommsIntents[name].parse(raw);
      // Every sync carries the mail whole, so a room keeps a bounded number.
      if (s.mails.length >= CAP.mails) throw new IntentError("TOO_MANY_MAILS");
      const crew = s.characters.filter((c) => !isGone(c));
      const toCharacterIds = p.to === "all" ? crew.filter((c) => c.seatId !== null && isInPlay(c)).map((c) => c.id) : [...new Set(p.to)];
      if (!toCharacterIds.length) throw new IntentError("NO_CREW");
      if (!toCharacterIds.every((id) => crew.some((c) => c.id === id))) throw new IntentError("NO_SUCH_CHARACTER");
      if (!p.attachments.every((a) => ownUpload(s.room.id, a))) throw new IntentError("BAD_ATTACHMENT");
      const mail: TMail = { id: ctx.newId(), toCharacterIds, from: p.from || "WARDEN", subject: p.subject, body: p.body.trim(), attachments: p.attachments, sentAt: ctx.now, readBy: [] };
      return [{ t: "mail:sent", mail }];
    }
    case "comms:mail-read": {
      const { mailId } = CommsIntents[name].parse(raw);
      if (ctx.role === "warden") throw new IntentError("FORBIDDEN");
      // Their character's own mail, as visibility.ts gives it: anything else is no mail to them.
      const mine = s.characters.find((c) => c.seatId === ctx.seatId && !isGone(c));
      const mail = s.mails.find((m) => m.id === mailId);
      if (!mail || !mine || !mail.toCharacterIds.includes(mine.id)) throw new IntentError("NO_SUCH_MAIL");
      return mail.readBy.includes(mine.id) ? [] : [{ t: "mail:read", mailId, characterId: mine.id }];
    }
    case "comms:mail-recall": {
      const { mailId } = CommsIntents[name].parse(raw);
      if (!s.mails.some((m) => m.id === mailId)) throw new IntentError("NO_SUCH_MAIL");
      return [{ t: "mail:recalled", mailId }];
    }
  }
}
