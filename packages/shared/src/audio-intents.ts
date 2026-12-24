import { z } from "zod";
import { Bed, Sting, type TAudioBus } from "./entities.js";
import type { Fact } from "./facts.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";

// The room's audio (AUD-01…03, the W-07 SOUNDBOARD): one bed at a time, stingers as one-shots, and the BEDS and
// STINGERS bus levels. A sound is one of the procedural set every client plays (`Bed`, `Sting`) or one of the room's
// uploads (a track of the right kind; the upload itself is REST, apps/server/src/audio.ts). Each player's own volume
// and mute always win, on their side.

const SoundId = z.string().min(1).max(60);

export const AudioIntents = {
  /** Warden only: the bed that loops for everyone, or none (STOP ALL stops it too). */
  "audio:bed": z.object({ trackId: SoundId.nullable() }).strict(),
  /** Warden only: a one-shot for everyone. */
  "audio:sting": z.object({ trackId: SoundId }).strict(),
  /** Warden only: the bus levels, 0–100, as a patch. */
  "audio:levels": z.object({ beds: z.number().int().min(0).max(100), stings: z.number().int().min(0).max(100) }).partial().strict()
} as const;
export type AudioIntentName = keyof typeof AudioIntents;

/** A sound of `kind`: a procedural one by name, or an upload of that kind by its id (url null for a procedural one). */
function soundOf(ctx: CharacterCtx, trackId: string, kind: "bed" | "sting"): { trackId: string; url: string | null } {
  const procedural = kind === "bed" ? Bed.safeParse(trackId).success : Sting.safeParse(trackId).success;
  if (procedural) return { trackId, url: null };
  const track = ctx.state.tracks.find((t) => t.id === trackId && t.kind === kind);
  if (!track) throw new IntentError("NO_SUCH_TRACK");
  return { trackId, url: track.url };
}

export function runAudioIntent(ctx: CharacterCtx, name: AudioIntentName, raw: unknown): Fact[] {
  const audio: TAudioBus = ctx.state.audio;
  switch (name) {
    case "audio:bed": {
      const { trackId } = AudioIntents[name].parse(raw);
      const bed = trackId === null ? null : soundOf(ctx, trackId, "bed");
      return JSON.stringify(bed) === JSON.stringify(audio.bed) ? [] : [{ t: "audio:bed", bed }];
    }
    case "audio:sting": {
      const { trackId } = AudioIntents[name].parse(raw);
      return [{ t: "audio:sting", sting: { ...soundOf(ctx, trackId, "sting"), ts: ctx.now } }];
    }
    case "audio:levels": {
      const levels = { ...audio.levels, ...AudioIntents[name].parse(raw) };
      return levels.beds === audio.levels.beds && levels.stings === audio.levels.stings ? [] : [{ t: "audio:levels", levels }];
    }
  }
}
