import { type TCharacter, type TClassDef, type TContentPack, type TStatKey, SAVES, STATS, applyClass } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { signed } from "./ops-effects.js";
import { useClassName } from "./ops-crew.js";
import { CLASS_ICON } from "./room.js";

// W-04-wizard step 3 (§5.12 step 4): the class, chosen after seeing the rolls. Its numbers come from the pack; a
// class with a choice (Android −10, Scientist +5) asks which stat takes it. The server applies it once.

/** `bad`: an ineligible score the Warden clicked, shown pressed beside the error until a real pick replaces it. */
export interface ClassDraft { id: string | null; picks: TStatKey[][]; bad?: string }
/** A blank sheet's Max Wounds (character-intents' blankCharacter); a class shows what it adds to it. */
const BASE_WOUNDS = 2;

const picksDone = (cls: TClassDef, d: ClassDraft) => cls.choices.every((ch, i) => (d.picks[i]?.length ?? 0) === ch.pick);
export const draftReady = (pack: TContentPack | null, d: ClassDraft) => {
  const cls = pack?.classes.find((x) => x.id === d.id);
  return cls !== undefined && picksDone(cls, d);
};

/** The sheet as the class would leave it, for the running sheet while the Warden is still choosing. */
export function preview(c: TCharacter, pack: TContentPack | null, d: ClassDraft): TCharacter {
  const cls = pack?.classes.find((x) => x.id === d.id);
  if (c.classId || !cls) return c;
  const applied = applyClass(c, picksDone(cls, d) ? cls : { ...cls, choices: [] }, picksDone(cls, d) ? d.picks.flat() : []);
  return { ...c, classId: cls.id, stats: applied.stats, saves: applied.saves, wounds: { current: 0, max: applied.maxWounds } };
}

function Mods({ cls }: { cls: TClassDef }) {
  const rows: [string, number][] = [];
  const all = (keys: readonly string[], mods: Record<string, number | undefined>) => keys.every((k) => mods[k] !== undefined && mods[k] === mods[keys[0]!]) && mods[keys[0]!] !== 0;
  if (all(STATS, cls.stats)) rows.push([t("wizard.allStats"), cls.stats.strength!]);
  else for (const [k, n] of Object.entries(cls.stats)) if (n) rows.push([t(`score.${k}`), n]);
  for (const ch of cls.choices) rows.push([ch.pick === 1 ? t("wizard.oneStat") : t("wizard.nStats", { n: ch.pick }), ch.amount]);
  if (all(SAVES, cls.saves)) rows.push([t("wizard.allSaves"), cls.saves.sanity!]);
  else for (const [k, n] of Object.entries(cls.saves)) if (n) rows.push([t("wizard.saveOf", { save: t(`score.${k}`) }), n]);
  if (cls.maxWounds !== BASE_WOUNDS) rows.push([t("ops.fxRow.maxWounds"), cls.maxWounds - BASE_WOUNDS]);
  return <ul className="class-option__mods">{rows.map(([label, n]) => <li key={label}><span>{label}</span><strong>{signed(n)}</strong></li>)}</ul>;
}

export function ClassStep({ c, pack, draft, onChange, onBadPick }: {
  c: TCharacter;
  pack: TContentPack | null;
  draft: ClassDraft;
  onChange: (d: ClassDraft) => void;
  onBadPick: (cls: TClassDef, amount: number, from: TStatKey[]) => void;
}) {
  const className = useClassName();
  const chosen = c.classId || null;
  const current = pack?.classes.find((x) => x.id === (chosen ?? draft.id)) ?? null;
  const toggle = (i: number, k: TStatKey, pick: number) => {
    const now = draft.picks[i] ?? [];
    const next = now.includes(k) ? now.filter((x) => x !== k) : pick === 1 ? [k] : now.length < pick ? [...now, k] : now;
    const picks = [...draft.picks];
    picks[i] = next;
    onChange({ id: draft.id, picks });
  };
  return (
    <>
      <div className="class-grid" role="radiogroup" aria-label={t("crew.class")}>
        {pack?.classes.map((cls) => {
          const on = (chosen ?? draft.id) === cls.id;
          return (
            <button key={cls.id} className="class-option frame" type="button" role="radio" aria-pressed={on} aria-checked={on} disabled={chosen !== null && !on} onClick={() => !chosen && onChange({ id: cls.id, picks: [] })}>
              <span className="class-option__name">{CLASS_ICON[cls.id] && <Icon id={CLASS_ICON[cls.id]!} />}{className(cls.id)}</span>
              <Mods cls={cls} />
              <span className="class-option__choice">{cls.choices[0] ? t(cls.choices[0].pick === 1 ? "wizard.choiceOne" : "wizard.choiceN", { n: cls.choices[0].pick, amount: signed(cls.choices[0].amount) }) : t("wizard.noPick")}</span>
            </button>
          );
        })}
      </div>
      {!chosen && current?.choices.map((ch, i) => (
        <fieldset key={i} className="fieldset">
          <legend className="fieldset__legend">{t(ch.pick === 1 ? "wizard.pickLegendOne" : "wizard.pickLegendN", { cls: className(current.id), amount: signed(ch.amount), n: ch.pick })}</legend>
          <div className="pick-grid" role="group" style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
            {[...STATS, ...SAVES].map((k) => {
              // shortcut: a choice offers stats only (ClassDef.choices), so the saves show dashed, as the design has them.
              const ok = (ch.from as string[]).includes(k);
              const on = ok ? (draft.picks[i] ?? []).includes(k as TStatKey) : draft.bad === k;
              const value = (STATS as string[]).includes(k) ? c.stats[k as TStatKey] : c.saves[k as (typeof SAVES)[number]];
              return (
                <button key={k} className="pick" type="button" aria-pressed={on} style={ok ? undefined : { borderStyle: "dashed" }} onClick={() => {
                  if (ok) return toggle(i, k as TStatKey, ch.pick);
                  const picks = [...draft.picks];
                  picks[i] = [];
                  onChange({ id: draft.id, picks, bad: k });
                  onBadPick(current, ch.amount, ch.from);
                }}>
                  <span>{t(`score.short.${k}`)}</span><strong>{value}</strong>
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </>
  );
}
