import { getSettings, subscribeSettings } from "../settings.js";
import { BEDS, STINGS, upload, type BedName, type StingName } from "./sounds.js";

// AUD-01: the WebAudio bus. One looping bed plus layered one-shot stings, through one master gain that this browser's
// VOLUME and MUTE drive and nothing else overrides. Browsers keep audio suspended until a gesture, so the first click
// or key in the page unlocks it; until then a sting is dropped, not queued (a late alarm is worse than none), and a
// bed waits to start. Under the master, the room's BEDS and STINGERS levels (AUD-03) scale what the Warden plays: the
// bed and the room's stingers, never this terminal's own cues.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let buses: { beds: GainNode; stings: GainNode } | null = null;
let levels = { beds: 100, stings: 100 };
let bed: { id: string | null; url: string | null; stop: (() => void) | null } = { id: null, url: null, stop: null };
let armed = false;
let unlocked = false;
const heard = new Set<() => void>();
// A gesture, to the browser, is a key, a mouse button going down, or a finger lifting (HTML's activation events). A
// click comes after the press or the lift, inside that activation; a drag or a scroll is no gesture and fires no click.
const GESTURES = ["click", "keydown"] as const;

const level = () => {
  const s = getSettings();
  return s.mute ? 0 : s.volume / 100;
};
const running = () => ctx?.state === "running";

function create(): AudioContext {
  const c = new AudioContext();
  master = c.createGain();
  master.gain.value = level();
  master.connect(c.destination);
  buses = { beds: c.createGain(), stings: c.createGain() };
  for (const k of ["beds", "stings"] as const) {
    buses[k].gain.value = levels[k] / 100;
    buses[k].connect(master);
  }
  subscribeSettings(() => master?.gain.setTargetAtTime(level(), c.currentTime, 0.02));
  return c;
}

function startBed() {
  if (!ctx || !buses || !running() || !bed.id || bed.stop) return;
  if (bed.url) bed.stop = upload(ctx, buses.beds, bed.url, true);
  else if (Object.hasOwn(BEDS, bed.id)) bed.stop = BEDS[bed.id as BedName](ctx, buses.beds);
}

/** Creates and resumes the context, from a gesture's handler (the browser allows nothing before one). */
export function unlockAudio(): void {
  ctx ??= create();
  void ctx.resume().then(() => {
    if (!running() || unlocked) return;
    unlocked = true;
    for (const e of GESTURES) removeEventListener(e, unlockAudio, true);
    startBed();
    heard.forEach((fn) => fn());
  });
}

/**
 * Pages that make sound call this once (the console, the crew terminal): the first click, tap or key then unlocks.
 * Nothing happens on pages that never call it, so a public page never opens audio.
 */
export function armAudio(): void {
  if (armed) return;
  armed = true;
  for (const e of GESTURES) addEventListener(e, unlockAudio, true);
}

/** Whether a gesture has unlocked audio: the crew's AUDIO · TAP TO ENABLE chip shows until then (AUD-01). */
export const audioUnlocked = () => unlocked;
export function subscribeAudio(fn: () => void): () => void {
  heard.add(fn);
  return () => heard.delete(fn);
}

/** A one-shot over whatever is playing. Silent (and skipped) while muted, at volume 0, or before the unlock. */
export function sting(name: StingName): void {
  if (!ctx || !master || !running() || level() === 0) return;
  STINGS[name](ctx, master, ctx.currentTime);
}

/** One of the room's stingers (AUD-03) or an event's sound, at the STINGERS level: a procedural one, or an upload's url. */
export function roomSting(s: { trackId: string; url: string | null }): void {
  if (!ctx || !buses || !running() || level() === 0 || levels.stings === 0) return;
  if (s.url) upload(ctx, buses.stings, s.url, false);
  else if (Object.hasOwn(STINGS, s.trackId)) STINGS[s.trackId as StingName](ctx, buses.stings, ctx.currentTime);
}

/** The one looping bed (a procedural one by name, or an upload's url), or none; the old one fades out as the new one fades in. */
export function setBed(id: string | null, url: string | null = null): void {
  if (bed.id === id && bed.url === url) return;
  bed.stop?.();
  bed = { id, url, stop: null };
  startBed();
}

/** The room's BEDS and STINGERS levels, 0–100 (the Warden's mixer); 100 each where no room sets them. */
export function setLevels(next: { beds: number; stings: number }): void {
  levels = next;
  if (ctx && buses) for (const k of ["beds", "stings"] as const) buses[k].gain.setTargetAtTime(levels[k] / 100, ctx.currentTime, 0.05);
}
