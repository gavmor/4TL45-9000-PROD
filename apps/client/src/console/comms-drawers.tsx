import { useState } from "react";
import type { TChannel } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { Modal } from "./console.js";
import { shortName } from "./comms.js";
import { failLine, FailLine, useRoom } from "./frame.js";
import { Drawer } from "./ops-drawers.js";

// W-06's panels (designs W-06-channel, W-06-members): OPEN CHANNEL (a name and its members, from the seats), MEMBERS
// (takes effect at once) and CLOSE's confirm (its members can still read it). Each is one comms intent (COM-01).

type Player = { id: string; name: string; callsign: string };

function Members({ players, picked, onToggle }: { players: Player[]; picked: Set<string>; onToggle: (id: string) => void }) {
  return (
    <div className="member-list" role="group" aria-label={t("comms.members")}>
      {players.map((p) => (
        <label key={p.id} className="check-row">
          <input className="check" type="checkbox" checked={picked.has(p.id)} onChange={() => onToggle(p.id)} />
          <span>{p.name} <span className="channel__meta">· {p.callsign}</span></span>
        </label>
      ))}
    </div>
  );
}

/** What a drawer's members are, and how a tick changes them. */
function usePicked(initial: string[]) {
  const [picked, setPicked] = useState(new Set(initial));
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  return [picked, toggle] as const;
}

export function OpenChannelDrawer({ players, onClose, onOpened }: { players: Player[]; onClose: () => void; onOpened: (id: string) => void }) {
  const { send } = useRoom();
  const [name, setName] = useState("");
  const [picked, toggle] = usePicked([]);
  const [failed, setFailed] = useState<string | null>(null);
  const ready = name.trim() !== "" && picked.size > 0;
  const open = async () => {
    if (!ready) return;
    const ack = await send("comms:channel-open", { name, memberIds: [...picked] });
    if (!ack.ok) return setFailed(ack.code);
    if (ack.id) onOpened(ack.id);
  };
  return (
    <Drawer title={t("comms.openChannel")} icon="com.channel" onClose={onClose} onSubmit={open} foot={
      <>
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit" disabled={!ready}><Icon id="act.add" /><span>{t("comms.openChannel")}</span><kbd className="kbd">Ctrl ↵</kbd></button>
      </>
    }>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="ch-name">{t("comms.name")}</label><span className="char-count">{name.length} / 40</span></div>
        <input className="input" id="ch-name" maxLength={40} value={name} data-autofocus onChange={(e) => setName(e.target.value)} />
      </div>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("comms.membersFromSeats")}</legend>
        <Members players={players} picked={picked} onToggle={toggle} />
      </fieldset>
      <p className="side-block__hint">{t("comms.membersHint")}</p>
      {failed !== null && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{failed === "TOO_MANY_CHANNELS" ? t("comms.tooMany") : failLine(failed)}</span></p>}
    </Drawer>
  );
}

export function MembersDrawer({ channel, players, onClose }: { channel: TChannel; players: Player[]; onClose: () => void }) {
  const { send } = useRoom();
  const [picked, toggle] = usePicked(channel.memberIds);
  const [failed, setFailed] = useState<string | null>(null);
  const save = async () => {
    if (!picked.size) return;
    const ack = await send("comms:channel-open", { channelId: channel.id, name: channel.name, memberIds: [...picked] });
    if (ack.ok) onClose();
    else setFailed(ack.code);
  };
  return (
    <Drawer title={t("comms.membersOf", { name: channel.name })} icon="com.crew_online" onClose={onClose} onSubmit={save} foot={
      <>
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit" disabled={!picked.size} data-autofocus><Icon id="act.confirm" /><span>{t("comms.saveMembers")}</span><kbd className="kbd">Ctrl ↵</kbd></button>
      </>
    }>
      <div className="notice notice--nominal" role="status">
        <Icon id="sys.clock" />
        <div className="notice__body"><span className="notice__title">{t("comms.atOnce")}</span><span className="notice__text">{t("comms.atOnceText")}</span></div>
      </div>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("comms.members")}</legend>
        <Members players={players} picked={picked} onToggle={toggle} />
      </fieldset>
      <FailLine code={failed} />
    </Drawer>
  );
}

export function CloseChannel({ channel, names, onClose }: { channel: TChannel; names: string[]; onClose: () => void }) {
  const { send } = useRoom();
  const locale = useLocale();
  const [failed, setFailed] = useState<string | null>(null);
  const close = async () => {
    const ack = await send("comms:channel-close", { channelId: channel.id });
    if (ack.ok) onClose();
    else setFailed(ack.code);
  };
  return (
    <Modal onClose={onClose}>
      <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="cc-h" aria-describedby="cc-t">
        <h2 className="modal__title" id="cc-h"><Icon id="act.lock" /><span>{t("comms.closeTitle", { name: channel.name })}</span></h2>
        <p className="modal__text" id="cc-t">{t("comms.closeText", { names: new Intl.ListFormat(locale).format(names.map(shortName)) })}</p>
        <FailLine code={failed} />
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger btn--compact" type="button" onClick={() => void close()}><Icon id="act.lock" /><span>{t("comms.closeChannel")}</span></button>
        </div>
      </section>
    </Modal>
  );
}
