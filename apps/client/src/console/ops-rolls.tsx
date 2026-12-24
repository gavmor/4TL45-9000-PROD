import { type TContentPack, type TRollLog, formulaTotal, parseFormula } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { timeOf } from "./frame.js";
import { ChipList } from "./ops-effects.js";
import { CancelButton, Drawer, Outcome } from "./ops-drawers.js";
import { entryAt, say, usePack, type TableEntry } from "./pack.js";

// ROLL FEED (ROL-01…06): every roll of the session, newest first, filtered; and its detail drawer (W-03-roll).

const FEED = 50;
export const FILTERS = ["all", "checks", "saves", "panic", "damage", "creation", "warden"] as const;
export type Filter = (typeof FILTERS)[number];

const MATCH: Record<Filter, (r: TRollLog) => boolean> = {
  all: () => true,
  checks: (r) => r.kind === "stat",
  saves: (r) => r.kind === "save" || r.kind === "rest",
  panic: (r) => r.kind === "panic",
  damage: (r) => r.kind === "damage" || r.kind === "wound" || r.kind === "death",
  creation: (r) => r.kind === "creation",
  warden: (r) => r.seatId === "warden"
};

const adv = (r: TRollLog) => (r.advantage === "adv" ? " [+]" : r.advantage === "dis" ? " [−]" : "");
const tableName = (table: string) => {
  const [name, sub] = table.split(":");
  return name === "wounds" ? t(`ops.woundType.${sub}`) : t(`ops.table.${name}`);
};

const SCORES = ["strength", "speed", "intellect", "combat", "sanity", "fear", "body"];
const KEY_WORDS: Record<string, string> = { loadout: "ops.table.loadouts", trinket: "ops.table.trinkets", patch: "ops.table.patches", credits: "crew.credits", maxHealth: "ops.roll.maxHealth" };
/** A creation roll's key in words: a stat or save, maximum Health, credits, a kit table. */
const creationKey = (key: string) => (SCORES.includes(key) ? t(`score.${key}`) : KEY_WORDS[key] ? t(KEY_WORDS[key]) : key.toUpperCase());

/** "SPEED [+]", "FEAR SAVE", "DAMAGE · PULSE RIFLE", "OPEN ROLL". */
export function rollTitle(r: TRollLog): string {
  const effect = r.label === "effect" ? ` · ${t("ops.roll.effect")}` : "";
  switch (r.kind) {
    case "stat":
      return `${t(`score.${r.key}`)}${r.skill ? ` · ${r.skill.name.toUpperCase()}` : ""}${adv(r)}`;
    case "save":
      return `${t("ops.roll.save", { key: t(`score.${r.key}`) })}${adv(r)}`;
    case "rest":
      return `${t("ops.restSave")}${adv(r)}`;
    case "panic":
      return `${t("ops.prompt.panicCheck")}${effect}${adv(r)}`;
    case "death":
      return `${t("ops.fx.deathSave")}${effect}`;
    case "wound":
      return r.tableRef ? `${t("ops.prompt.kind.wound")} · ${tableName(r.tableRef.table)}` : `${t("ops.prompt.kind.wound")}${effect}`;
    case "creation":
      return `${t("ops.roll.creation")} · ${creationKey(r.key ?? r.label)}`;
    case "free":
      return r.label ? r.label.toUpperCase() : t(r.visibility === "warden" ? "ops.roll.hidden" : "ops.roll.open");
    default:
      return `${t(`ops.roll.${r.kind}`)}${r.label ? ` · ${r.label.toUpperCase()}` : ""}`;
  }
}

/**
 * Damage with [+] or [-] rolls its formula twice and logs both rolls' dice (§5.4): the two groups, each one's total, and
 * which one counted (the first on a tie, as the engine keeps it).
 */
export function damageGroups(r: TRollLog) {
  const f = r.kind === "damage" && r.advantage !== "none" ? parseFormula(r.formula) : null;
  if (!f || r.dice.length !== 2 * f.count) return null;
  const groups = [r.dice.slice(0, f.count), r.dice.slice(f.count)];
  const [a, b] = groups.map((d) => formulaTotal(f, d)) as [number, number];
  return { size: f.count, groups, totals: [a, b], kept: (r.advantage === "adv" ? b > a : b < a) ? 1 : 0 };
}

/** "d100 → 12 · 67 KEEP 12", "2d10 → 8 + 5 = 13", "2d10 → 2 + 3 = 5 · 8 + 9 = 17 KEEP 17". A hidden death save is no roll in the log: it shows on its card. */
export function rollDice(r: TRollLog): string {
  const formula = r.formula || (r.kind === "stat" || r.kind === "save" || r.kind === "rest" ? "d100" : "");
  if (r.dice.length === 0) return formula;
  if (r.kept !== null && r.dice.length > 1) return `${formula} → ${r.dice.join(" · ")} ${t("ops.keep")} ${r.kept}`;
  const g = damageGroups(r);
  if (g) return `${formula} → ${g.groups.map((d, i) => (d.length > 1 ? `${d.join(" + ")} = ${g.totals[i]}` : String(g.totals[i]))).join(" · ")} ${t("ops.keep")} ${r.total}`;
  return `${formula} → ${r.dice.length > 1 ? `${r.dice.join(" + ")} = ${r.total}` : r.total}`;
}

/** A check's target as the table reads it: "< 45" (strictly under, §5.3), or "> STRESS 6" for panic. */
const target = (r: TRollLog) => (r.target === null ? null : r.kind === "panic" ? t("ops.roll.aboveStress", { n: r.target }) : `< ${r.target}`);
/** What a roll did to Stress (§5.6), as the server recorded it: +1 on a failure, a Rest Save's relief down to the minimum. */
const stressChange = (r: TRollLog): string | null => (r.stress ? (r.stress > 0 ? `+${r.stress}` : `−${-r.stress}`) : null);

export function RollFeed({ rolls, filter, onFilter, onOpen }: { rolls: TRollLog[]; filter: Filter; onFilter: (f: Filter) => void; onOpen: (r: TRollLog) => void }) {
  const locale = useLocale();
  const shown = rolls.filter(MATCH[filter]).slice(-FEED).reverse();
  return (
    <section className="cpanel frame ops__rolls" aria-labelledby="rolls-h">
      <div className="cpanel__head">
        <h2 className="cpanel__title" id="rolls-h"><Icon id="roll.dice" /><span>{t("ops.rollFeed")}</span></h2>
        <span className="cpanel__tools"><span className="kbd-hint"><span>{t("ops.lastN", { n: FEED })}</span></span></span>
        <div className="cpanel__row">
          <div className="filter-bar seg" role="group" aria-label={t("ops.filterRolls")}>
            {FILTERS.map((f) => <button key={f} className="seg__opt" type="button" aria-pressed={filter === f} onClick={() => onFilter(f)}>{t(`ops.filter.${f}`)}</button>)}
          </div>
        </div>
      </div>
      <div className="cpanel__body cpanel__body--flush" aria-live="polite">
        {shown.length === 0 ? (
          <div className="cpanel-empty"><p>{t("ops.noRolls")}</p></div>
        ) : (
          <ul className="roll-feed">
            {shown.map((r) => (
              <li key={r.id}>
                <button className={r.visibility === "warden" ? "roll-row roll-row--hidden" : "roll-row"} type="button" onClick={() => onOpen(r)}>
                  <time className="roll-row__time">{timeOf(r.ts, locale)}</time>
                  <span className="roll-row__main">
                    <span className="roll-row__title"><span className="roll-row__actor">{r.actorName}</span> <span>{rollTitle(r)}</span></span>
                    <span className="roll-row__detail">
                      <strong>{rollDice(r)}</strong>
                      {target(r) && <span><span>{t("ops.roll.target")}</span> {target(r)}</span>}
                      {r.tableRef && <span>{tableName(r.tableRef.table)} {r.tableRef.entry}</span>}
                      {stressChange(r) && <span><Icon id="vit.stress" />{stressChange(r)} <span>{t("ops.stress")}</span></span>}
                    </span>
                  </span>
                  {r.outcome ? <Outcome outcome={r.outcome} /> : r.visibility === "warden" ? <span className="outcome outcome--hidden"><Icon id="roll.hidden" /><span>{t("ops.hidden")}</span></span> : <span />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** The pack table a roll read: "panic", "wounds:gunshot", "loadouts:marine"… */
function tableOf(pack: TContentPack | null, table: string): TableEntry[] | undefined {
  const [name, sub] = table.split(":");
  const t = pack?.tables as Record<string, unknown> | undefined;
  const value = name ? t?.[name] : undefined;
  return (sub ? (value as Record<string, TableEntry[]> | undefined)?.[sub] : value) as TableEntry[] | undefined;
}

export function RollDetail({ roll: r, onClose }: { roll: TRollLog; onClose: () => void }) {
  const locale = useLocale();
  const pack = usePack();
  const entry = r.tableRef ? entryAt(tableOf(pack, r.tableRef.table), r.tableRef.entry) : null;
  const groups = damageGroups(r);
  const pair = (r.kept !== null && r.dice.length > 1) || groups !== null;
  const open = r.visibility === "public";
  return (
    <Drawer title={t("ops.rollDetail")} meta={`${timeOf(r.ts, locale)} · ${r.actorName}`} icon="roll.dice" onClose={onClose}
      foot={<><span className="drawer__foot-note"><Icon id={open ? "roll.open" : "roll.hidden"} /><span>{t(open ? "ops.openRollSeen" : "ops.hiddenRollSeen")}</span></span><CancelButton onClose={onClose} label={t("frame.close")} primary /></>}>
      <div className="fieldset">
        <span className="fieldset__legend"><span>{t("ops.dice")}</span> · {r.formula || "d100"}{adv(r)}</span>
        <div className="dice-tray">
          {r.dice.map((d, i) => {
            const kept = groups ? Math.floor(i / groups.size) === groups.kept : pair && d === r.kept && r.dice.indexOf(d) === i;
            return <span key={i} className={pair ? (kept ? "die die--lg die--kept" : "die die--lg die--dropped") : "die die--lg"} aria-label={pair ? t(kept ? "ops.dieKept" : "ops.dieDropped", { n: d }) : String(d)}>{d}</span>;
          })}
          {pair && <span className="dice-op">{t(r.advantage === "adv" ? "ops.keepsBest" : "ops.keepsWorst")}</span>}
        </div>
      </div>
      <dl className="readout-list">
        <dt>{t("ops.actor")}</dt><dd>{r.actorName}</dd>
        <dt>{t("ops.roll.label")}</dt><dd>{rollTitle(r)}</dd>
        <dt>{t("ops.roll.target")}</dt><dd>{target(r) ?? "—"}</dd>
        <dt>{t("ops.skill")}</dt><dd>{r.skill ? `${r.skill.name.toUpperCase()} +${r.skill.bonus}` : "—"}</dd>
        <dt>{t("ops.advantage")}</dt><dd>{r.advantage === "adv" ? "[+]" : r.advantage === "dis" ? "[−]" : t("ops.none")}</dd>
        <dt>{t("ops.outcome")}</dt><dd>{r.outcome ? <Outcome outcome={r.outcome} /> : `= ${r.total}`}</dd>
        <dt>{t("ops.stress")}</dt><dd>{stressChange(r) ?? "—"}</dd>
        <dt>{t("ops.time")}</dt><dd>{timeOf(r.ts, locale, true)}</dd>
      </dl>
      {r.tableRef && (
        <section className="prompt" style={{ background: "none", borderColor: "var(--c-line-strong)" }}>
          <span className="fieldset__legend" style={{ margin: 0 }}><span>{t("ops.tableEntryRead")}</span></span>
          <h3 className="prompt__entry"><span className="prompt__ref">{tableName(r.tableRef.table)} · {r.tableRef.entry}</span> <span>{entry ? say(entry.title, locale) : t("ops.prompt.noEntry")}</span></h3>
          {entry && <p className="prompt__text">{say(entry.text, locale)}</p>}
          {entry && <ChipList effects={entry.effects} />}
        </section>
      )}
    </Drawer>
  );
}
