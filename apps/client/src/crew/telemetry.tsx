import { insidePolygon, type TCharacter, type TEnv, type TRoomState, type TZone } from "@4tl45/shared";
import { value } from "../console/env.js";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";

// The environment on the crew terminal (ATM-04; boards C-03 and C-03-nav): the ship's readings and the player's own
// zone's, in the desktop status strip and under NAV's map. A phone gets only revealed zones, with their readings, so
// nothing here reaches further than the room's projection already does.

type Key = keyof TEnv;

/** The player's own token: the one standing for this seat's character. */
export const ownToken = (state: TRoomState, me: TCharacter | null) => (me ? state.tokens.find((k) => k.characterId === me.id) ?? null : null);

/** YOUR ZONE: the revealed zone the own token stands in. */
export function yourZone(state: TRoomState, me: TCharacter | null): TZone | null {
  const own = ownToken(state, me);
  return (own && state.zones.find((z) => insidePolygon(own, z.polygon))) ?? null;
}

/** A zone's reading: its own, else the ship's (W-07's GLOBAL). */
const readingOf = (zone: TZone, ship: TEnv, key: Key) => zone.env?.[key] ?? ship[key];

/** A reading as the strip writes it: 21 %, 1 / 10, RESERVE. */
function shown(key: Key, v: TEnv[Key], locale: string) {
  return key === "radiation" && typeof v === "number" ? `${value(key, v, locale)} / 10` : value(key, v, locale);
}

/** The status strip's (from 1024 px): GLOBAL · each known reading, then YOUR ZONE · its atmosphere and temperature. */
const GLOBAL: { key: Key; icon: IconId; label: string }[] = [
  { key: "o2", icon: "env.o2", label: "tel.o2" }, { key: "pressureKpa", icon: "env.pressure", label: "tel.pressure" },
  { key: "tempC", icon: "env.temperature", label: "tel.temp" }, { key: "radiation", icon: "env.radiation", label: "tel.rad" },
  { key: "gravityG", icon: "env.gravity", label: "tel.grav" }, { key: "power", icon: "env.power", label: "tel.power" },
  { key: "lights", icon: "env.lights", label: "tel.lights" }
];

export function Telemetry({ state, me }: { state: TRoomState; me: TCharacter | null }) {
  const locale = useLocale();
  const ship = state.env;
  const zone = yourZone(state, me);
  // An unknown reading is one the ship doesn't report: left out, and the whole list when nothing is known.
  const known = GLOBAL.filter((r) => ship[r.key] !== null);
  const summary = zone ? (["atmosphere", "tempC"] as const).flatMap((k) => (readingOf(zone, ship, k) === null ? [] : [shown(k, readingOf(zone, ship, k), locale)])) : [];
  if (!known.length && !zone) return null;
  return (
    <dl className="telemetry" aria-label={t("tel.label")}>
      {known.length > 0 && <div><dt className="telemetry__scope">{t("tel.global")}</dt></div>}
      {known.map((r) => (
        <div key={r.key}><dt><Icon id={r.icon} /><span>{t(r.label)}</span></dt><dd>{shown(r.key, ship[r.key], locale)}</dd></div>
      ))}
      {zone && <div><dt className="telemetry__scope">{t("tel.yourZone", { name: zone.name })}</dt><dd>{summary.join(" · ") || "—"}</dd></div>}
    </dl>
  );
}

/** NAV's YOUR ZONE readings: atmosphere, O2, temperature, pressure and lights, each the zone's or the ship's. */
const NAV: { key: Key; icon: IconId | null }[] = [
  { key: "atmosphere", icon: "env.atmosphere" }, { key: "o2", icon: null }, { key: "tempC", icon: "env.temperature" },
  { key: "pressureKpa", icon: "env.pressure" }, { key: "lights", icon: "env.lights" }
];

export function ZoneReadings({ zone, ship }: { zone: TZone; ship: TEnv }) {
  const locale = useLocale();
  const rows = NAV.filter((r) => readingOf(zone, ship, r.key) !== null);
  if (!rows.length) return null;
  return (
    <dl className="nav-zone-env__list">
      {rows.map((r) => (
        <div key={r.key}>
          <dt>{r.icon ? <Icon id={r.icon} /> : t("tel.o2")}{r.icon && <span className="visually-hidden">{t(`env.${r.key}`)}</span>}</dt>
          <dd>{shown(r.key, readingOf(zone, ship, r.key), locale)}</dd>
        </div>
      ))}
    </dl>
  );
}
