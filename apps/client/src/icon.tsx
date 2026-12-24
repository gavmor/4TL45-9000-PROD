// Approved 16×16 icons (docs/assets/icons, PRD #50/#54), inlined so `.icon` colors them through --px-3.
// The whole PHOSPHOR folder; vite.config strips each file's embedded metadata. Add an ID to `IconId` when a page needs it.
const files = import.meta.glob("../../../docs/assets/icons/icons/svg/phosphor/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

// The SPRITE set (PRD §7.4, OQ-12): what the map draws its tokens and objects in (SPRITES-01).
const spriteFiles = import.meta.glob(
  [
    "../../../docs/assets/icons/icons/svg/sprite/cls.android.svg",
    "../../../docs/assets/icons/icons/svg/sprite/cls.marine.svg",
    "../../../docs/assets/icons/icons/svg/sprite/cls.scientist.svg",
    "../../../docs/assets/icons/icons/svg/sprite/cls.teamster.svg",
    "../../../docs/assets/icons/icons/svg/sprite/item.crate.svg",
    "../../../docs/assets/icons/icons/svg/sprite/map.token_crew.svg",
    "../../../docs/assets/icons/icons/svg/sprite/map.token_monster.svg",
    "../../../docs/assets/icons/icons/svg/sprite/map.token_npc.svg",
    "../../../docs/assets/icons/icons/svg/sprite/map.token_prop.svg",
    "../../../docs/assets/icons/icons/svg/sprite/map.token_self.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.camera.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.chair.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.console.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.door.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.door_double.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.door_slide.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.locker.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.table.svg",
    "../../../docs/assets/icons/icons/svg/sprite/obj.window.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.android.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.colonist.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.corporate.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.crawler.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.creature.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.horror.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.marine.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.medic.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.scientist.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.security.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.swarm.svg",
    "../../../docs/assets/icons/icons/svg/sprite/tok.teamster.svg"
  ],
  { query: "?raw", import: "default", eager: true }
) as Record<string, string>;

const pixels = (all: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(all).map(([file, svg]) => [
      file.replace(/^.*\/(.+)\.svg$/, "$1"),
      svg.replace(/^.*?<\/title>|<\/svg>\s*$/gs, "")
    ])
  );
const inner = pixels(files);
const sprites = pixels(spriteFiles);

export type IconId =
  | "act.add" | "act.adjust" | "act.close" | "act.confirm" | "act.copy" | "act.damage" | "act.decrease"
  | "act.delete" | "act.edit" | "act.export" | "act.fire" | "act.hold" | "act.increase" | "act.kick" | "act.lock" | "act.menu" | "act.qr"
  | "act.reload" | "act.rename" | "act.unlock" | "act.upload"
  | "aud.bed" | "aud.mute" | "aud.stinger" | "aud.stop_all" | "aud.volume"
  | "cls.android" | "cls.marine" | "cls.scientist" | "cls.teamster"
  | "com.channel" | "com.crew_online" | "com.disconnected" | "com.latency" | "com.led" | "com.message" | "com.private" | "com.uplink"
  | "env.atmosphere" | "env.gravity" | "env.lights" | "env.o2" | "env.power" | "env.pressure" | "env.radiation" | "env.temperature"
  | "evt.airlock" | "evt.alarm" | "evt.broadcast" | "evt.countdown" | "evt.decompression" | "evt.distress" | "evt.hull_breach"
  | "evt.power_loss" | "evt.round" | "evt.takeover" | "evt.ticker"
  | "item.armor_vest" | "item.crate" | "item.credits" | "item.flashlight" | "item.grenade" | "item.keycard"
  | "item.knife" | "item.magazine" | "item.medkit" | "item.motion_tracker" | "item.patch" | "item.pistol"
  | "item.rifle" | "item.stim" | "item.trinket"
  | "map.deck" | "map.fog" | "map.grid" | "map.hide" | "map.range" | "map.recenter" | "map.reveal" | "map.ruler" | "map.token_crew" | "map.token_monster" | "map.token_npc" | "map.token_prop" | "map.token_self"
  | "map.zone" | "map.zoom_in" | "map.zoom_out"
  | "mod.comms" | "mod.config" | "mod.crew" | "mod.events" | "mod.log" | "mod.nav" | "mod.notes" | "mod.ops"
  | "mod.registry" | "mod.replay" | "mod.room"
  | "nav.collapse" | "nav.next" | "nav.prev"
  | "obj.camera" | "obj.chair" | "obj.console" | "obj.door" | "obj.door_double" | "obj.door_slide" | "obj.locker" | "obj.table" | "obj.window"
  | "roll.advantage" | "roll.crit_failure" | "roll.crit_success" | "roll.d10" | "roll.d100" | "roll.demand" | "roll.dice"
  | "roll.disadvantage" | "roll.failure" | "roll.hidden" | "roll.open" | "roll.panic" | "roll.rest" | "roll.success"
  | "saf.alert" | "saf.anonymous" | "saf.checkin" | "saf.lines_veils" | "saf.pause" | "saf.undo" | "saf.xcard"
  | "save.body" | "save.fear" | "save.sanity"
  | "stat.combat" | "stat.intellect" | "stat.speed" | "stat.strength"
  | "tok.android" | "tok.colonist" | "tok.corporate" | "tok.crawler" | "tok.creature" | "tok.horror" | "tok.marine" | "tok.medic" | "tok.scientist" | "tok.security" | "tok.swarm" | "tok.teamster"
  | "sys.access" | "sys.clock" | "sys.contrast" | "sys.language" | "sys.power" | "sys.reduce_fx" | "sys.warden"
  | "vit.armor" | "vit.armor_destroyed" | "vit.bleeding" | "vit.condition" | "vit.dead" | "vit.dying" | "vit.health"
  | "vit.high_score" | "vit.no_signal" | "vit.stress" | "vit.stress_min" | "vit.retired" | "vit.unconscious" | "vit.wound";

/**
 * `className`: "icon" on the public pages, "px-icon" in the Warden console (its design's pixel-icon rules). `x` and `y`
 * place it inside another SVG (a token on the deckplan), where it needs its 16 px as attributes. `sprite`: the SPRITE set
 * (the map's tokens and objects), the PHOSPHOR one where it has none.
 */
export function Icon({ id, className = "px-icon", x, y, sprite }: { id: IconId; className?: string; x?: number; y?: number; sprite?: boolean }) {
  const inSvg = x !== undefined ? { x, y, width: 16, height: 16 } : {};
  return (
    <svg
      className={className}
      data-icon={id}
      {...inSvg}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: (sprite && sprites[id]) || (inner[id] ?? "") }}
    />
  );
}
