import { Fragment, useRef, useState } from "react";
import type { TEnv, TZone } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { EnvRows, ROWS, Shown } from "./env.js";
import { failLine, useRoom } from "./frame.js";
import { Drawer } from "./ops-drawers.js";

// W-05's zone environment (ATM-04; boards W-05 and W-05-env): PLAY's side shows the focused zone's readings, each its
// own (OVERRIDE) or the ship's (GLOBAL); EDIT ENVIRONMENT opens a drawer that holds the changes until SAVE sends them as
// one `env:set` patch. W-07's ENVIRONMENT edits the same readings, every change at once.


export function ZoneEnv({ zone, ship, onEdit }: { zone: TZone; ship: TEnv; onEdit: () => void }) {
  return (
    <section className="side-block" aria-labelledby="zenv-h">
      <div className="side-block__head">
        <h2 className="side-block__title" id="zenv-h"><Icon id="env.atmosphere" /><span>{t("map.zoneOf", { name: zone.name })}</span></h2>
        <span className={zone.revealed ? "tag tag--revealed" : "tag tag--hidden"}><Icon id={zone.revealed ? "map.reveal" : "map.fog"} /><span>{t(zone.revealed ? "map.zone.revealed" : "map.zone.hidden")}</span></span>
      </div>
      <dl className="env-readout">
        {ROWS.map(({ key, icon }) => {
          const own = zone.env?.[key] ?? null;
          return (
            <Fragment key={key}>
              <dt><Icon id={icon} /><span>{t(`env.${key}`)}</span></dt>
              <dd><Shown k={key} v={own ?? ship[key]} /></dd>
              <span className={own === null ? "tag tag--global" : "tag tag--override"}><span>{t(own === null ? "env.global" : "env.override")}</span></span>
            </Fragment>
          );
        })}
      </dl>
      <div className="side-block__actions">
        <button className="btn btn--secondary btn--compact" type="button" onClick={onEdit}><Icon id="act.edit" /><span>{t("map.editEnv")}</span></button>
      </div>
      <p className="side-block__hint">{t("map.envHint")}</p>
    </section>
  );
}

/** W-05-env. Only the readings changed here are sent, so what W-07 changed meanwhile stays. */
export function ZoneEnvDrawer({ zone, ship, onClose }: { zone: TZone; ship: TEnv; onClose: () => void }) {
  const { send } = useRoom();
  // A ref, so a Ctrl ↵ in a number field sends the value that same key just committed.
  const patch = useRef<Partial<TEnv>>({});
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const save = async () => {
    if (Object.keys(patch.current).length) {
      const ack = await send("env:set", { zoneId: zone.id, env: patch.current });
      if (!ack.ok) return setFailed(ack.code);
    }
    onClose();
  };
  const own = Object.fromEntries(ROWS.map(({ key }) => [key, zone.env?.[key] ?? null])) as TEnv;
  return (
    <Drawer title={t("map.envOf", { name: zone.name })} icon="env.atmosphere" onClose={onClose} onSubmit={save} foot={
      <>
        <span className="drawer__foot-note">
          <Icon id={zone.revealed ? "map.reveal" : "map.fog"} /><span>{zone.revealed ? t("map.envOnSave") : t("env.onceRevealed", { name: zone.name })}</span>
        </span>
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit"><Icon id="act.confirm" /><span>{t("map.envSave")}</span><kbd className="kbd">↵</kbd></button>
      </>
    }>
      <p className="side-block__hint">{t("map.envDrawerHint")}</p>
      <EnvRows zone={{ ...zone, env: { ...own, ...patch.current } }} ship={ship} set={(p) => {
        patch.current = { ...patch.current, ...p };
        redraw((n) => n + 1);
      }} />
      {failed && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{failLine(failed)}</strong></span></div>}
    </Drawer>
  );
}
