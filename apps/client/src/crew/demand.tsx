import { useEffect, useRef, useState, type ReactNode } from "react";
import { SKILL_BONUS, type TCharacter, type TDemand, type TRoomState, demandAdvantage, targetOf, worstSave } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { failWords } from "../console/frame.js";
import { send } from "../console/live.js";
import { usePack } from "../console/pack.js";
import { Layer } from "./layer.js";
import { NoAnswer, Refusal } from "./refusal.js";
import { Reminders, SkillChips, skillName } from "./roll.js";
import { Stripes } from "./event.js";

// C-03-demand (ROL-04; design docs/design/v2/crew/pages/C-03-demand.html): a roll the Warden asked of this seat takes the
// screen, the oldest first, until it is answered. It lives in the room's state, so it is still here after a reload. The
// demand says what to roll and with what [+]/[−]; the player adds a skill when it allows one. The server rolls.

const STATS = ["strength", "speed", "intellect", "combat"];

/** This seat's oldest demand not yet answered, if its character can answer one now (an unconscious one waits). */
export function demandFor(state: TRoomState, seatId: string, me: TCharacter | undefined): TDemand | undefined {
  if (me?.status !== "active") return undefined;
  return state.demands.find((d) => d.seatIds.includes(seatId) && !d.doneBy.includes(seatId) && d.request.kind !== "panic");
}

export function DemandTakeover({ d, c, onRolled, safety }: { d: TDemand; c: TCharacter; onRolled: (rollId: string) => void; safety: ReactNode }) {
  const locale = useLocale();
  const pack = usePack();
  const [skillId, setSkillId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [failed, setFailed] = useState<string | null>(null);
  // The title takes the focus, not ROLL: a key meant for the page behind must not answer the demand.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const r = d.request;
  const rest = r.kind === "rest";
  const key = rest ? worstSave(c.saves) : r.key!;
  const score = STATS.includes(key) ? c.stats[key as keyof TCharacter["stats"]] : c.saves[key as keyof TCharacter["saves"]];
  const skill = r.skillAllowed ? c.skills.find((s) => s.id === skillId) : undefined;
  const target = targetOf(score, skill?.tier ?? null);
  const name = t(`score.${key}`);
  const what = rest ? t("ops.restSave") : r.kind === "save" ? t("ops.roll.save", { key: name }) : name;
  // This seat's own [+]/[−]: a seat close to an Android has a [−] more (§5.8).
  const advantage = demandAdvantage(d, c.seatId);
  const adv = advantage === "adv" ? t("demand.granted") : advantage === "dis" ? t("demand.imposed") : "";

  // One answer at a time; the server takes one per seat, so a second after NO ANSWER is safe (ALREADY_ROLLED).
  const answer = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailed(null);
    const ack = rest
      ? await send("roll:rest", { characterId: c.id, demandId: d.id })
      : await send("roll:check", { characterId: c.id, demandId: d.id, skillId: skill?.id ?? null });
    sending.current = false;
    setBusy(false);
    if (ack.ok && ack.id) return onRolled(ack.id);
    setFailed(ack.ok ? "TIMEOUT" : ack.code);
  };

  return (
    <Layer labelledBy="dm-h" variant="full" role="dialog">
      <div className="alarm-screen">
        <Stripes thin />
        <div className="alarm-screen__body">
          <span className="alarm-screen__kicker"><Icon id="roll.demand" /><span>{t("demand.kicker")}</span></span>
          <h2 className="alarm-screen__title" id="dm-h" tabIndex={-1} ref={title}>{r.label || what}</h2>
          <div className="demand-what">
            <span className="label">{t("demand.roll")}</span>
            <span className="demand-what__value">{what}{adv && ` · ${adv}`}</span>
            {!rest && <span className="help">{t(r.skillAllowed ? "demand.skillAllowed" : "demand.noSkill")}</span>}
          </div>
          {r.skillAllowed && c.skills.length > 0 && (
            <SkillChips c={c} skillId={skillId} onPick={setSkillId} pack={pack} locale={locale} />
          )}
          <Reminders c={c} />
          <div className="target-readout">
            <span className="label">{t("demand.target")}</span>
            <span className="target-readout__value">&lt; {target}</span>
            <span className="target-readout__math">
              {rest ? t("roll.restLabel", { key: name, n: score }) : `${name} ${score}${skill ? ` + ${skillName(skill.name, pack, locale)} ${SKILL_BONUS[skill.tier]}` : ""}`}
              {advantage !== "none" && ` · ${t(`demand.${advantage}Math`)}`}
            </span>
          </div>
          {failed === "TIMEOUT" ? <NoAnswer /> : failed && <Refusal title={failWords(failed)[0]} text={failWords(failed)[1]} />}
        </div>
        <div className="alarm-screen__foot">
          {/* One button through ROLLING…, so the focus stays on it while the answer is on its way. */}
          <button className="btn btn--primary btn--block btn--big frame" type="button" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => void answer()}>
            <Icon id="roll.d100" /><span>{t(busy ? "roll.rolling" : "demand.rollButton")}</span>
          </button>
          <span className="queue-note">{t("demand.stays")}</span>
          {safety}
        </div>
        <Stripes thin />
      </div>
    </Layer>
  );
}
