// AUD-02: the procedural baseline (PRD §7.7), built from oscillators and noise with the WebAudio API: no files, no
// licences. Lo-fi and mechanical, never a modern UI bleep. A sting is scheduled at `t` and ends by itself; a bed loops
// until its stop() fades it out. Peaks stay low so several layers never clip.

import type { TBed, TSting } from "@4tl45/shared";

type Ctx = BaseAudioContext;
/** The contract's list (`Sting` in shared): a sound an event or a pack preset names is one that plays here. */
export type StingName = TSting;
/** The procedural beds (the shared `Bed`: the Warden's soundboard names them the same). */
export type BedName = TBed;

const QUIET = 0.0001;
const buffers = new WeakMap<Ctx, AudioBuffer>();
/** Two seconds of white noise per context, shared by every sound that needs it. */
function noise(ctx: Ctx): AudioBuffer {
  let b = buffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = b.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    buffers.set(ctx, b);
  }
  return b;
}

/** A gain that rises to `peak` in `attack` and dies away over `decay`. */
function envelope(ctx: Ctx, out: AudioNode, t: number, peak: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(QUIET, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(QUIET, t + attack + decay);
  g.connect(out);
  return g;
}

function tone(ctx: Ctx, out: AudioNode, type: OscillatorType, from: number, to: number, t: number, peak: number, attack: number, decay: number) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
  o.connect(envelope(ctx, out, t, peak, attack, decay));
  o.start(t);
  o.stop(t + attack + decay + 0.05);
}

function burst(ctx: Ctx, out: AudioNode, t: number, type: BiquadFilterType, freq: number, q: number, peak: number, decay: number) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  s.connect(f).connect(envelope(ctx, out, t, peak, 0.002, decay));
  s.start(t, Math.random() * 1.5);
  s.stop(t + decay + 0.05);
}

function lowpass(ctx: Ctx, out: AudioNode, freq: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = freq;
  f.connect(out);
  return f;
}

export const STINGS: Record<StingName, (ctx: Ctx, out: AudioNode, t: number) => void> = {
  /** A relay closing: a contact snap, a bounce, and the thump of the armature. */
  click: (ctx, out, t) => {
    burst(ctx, out, t, "highpass", 1800, 0.7, 0.5, 0.012);
    burst(ctx, out, t + 0.018, "highpass", 2200, 0.7, 0.2, 0.008);
    tone(ctx, out, "sine", 140, 90, t, 0.35, 0.001, 0.05);
  },
  /** A teletype key striking. */
  tick: (ctx, out, t) => {
    burst(ctx, out, t, "bandpass", 3200, 4, 0.35, 0.02);
    tone(ctx, out, "square", 1800, 1800, t, 0.04, 0.001, 0.015);
  },
  /** The two-tone alarm: high, low, three times. */
  alarm: (ctx, out, t) => {
    const f = lowpass(ctx, out, 2500);
    for (let i = 0; i < 6; i++) tone(ctx, f, "square", i % 2 ? 660 : 880, i % 2 ? 660 : 880, t + i * 0.2, 0.15, 0.005, 0.17);
  },
  /** A klaxon: two rough, rising blasts. */
  klaxon: (ctx, out, t) => {
    const f = lowpass(ctx, out, 1200);
    for (const at of [t, t + 0.75]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(180, at);
      o.frequency.linearRampToValueAtTime(240, at + 0.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(QUIET, at);
      g.gain.linearRampToValueAtTime(0.22, at + 0.03);
      g.gain.setValueAtTime(0.22, at + 0.55);
      g.gain.exponentialRampToValueAtTime(QUIET, at + 0.65);
      o.connect(g).connect(f);
      o.start(at);
      o.stop(at + 0.7);
    }
  },
  /** A burst of static with crackle in it. */
  static: (ctx, out, t) => {
    burst(ctx, out, t, "bandpass", 1400, 0.6, 0.3, 0.45);
    for (let i = 0; i < 6; i++) burst(ctx, out, t + Math.random() * 0.4, "highpass", 4000, 0.7, 0.2, 0.008);
  },
  /** The motion tracker's ping, and its faint return. */
  ping: (ctx, out, t) => {
    tone(ctx, out, "sine", 1900, 1800, t, 0.3, 0.002, 0.35);
    tone(ctx, out, "sine", 1900, 1800, t + 0.18, 0.08, 0.002, 0.3);
  },
  /** One heartbeat: lub, dub. */
  heartbeat: (ctx, out, t) => {
    tone(ctx, out, "sine", 70, 45, t, 0.5, 0.005, 0.12);
    tone(ctx, out, "sine", 60, 40, t + 0.22, 0.35, 0.005, 0.1);
  }
};

/** A bed's level fades in and, on stop(), out; its sources stop once silent. */
function bedGain(ctx: Ctx, out: AudioNode, level: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(QUIET, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(level, ctx.currentTime + 1.5);
  g.connect(out);
  return g;
}
function stopper(ctx: Ctx, g: GainNode, sources: AudioScheduledSourceNode[]) {
  return () => {
    const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(Math.max(g.gain.value, QUIET), now);
    g.gain.exponentialRampToValueAtTime(QUIET, now + 1);
    for (const s of sources) s.stop(now + 1.05);
  };
}
/** A slow wobble on a parameter, so a bed breathes instead of droning flat. */
function wobble(ctx: Ctx, param: AudioParam, rate: number, depth: number): OscillatorNode {
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rate;
  const d = ctx.createGain();
  d.gain.value = depth;
  lfo.connect(d).connect(param);
  lfo.start();
  return lfo;
}

export const BEDS: Record<BedName, (ctx: Ctx, out: AudioNode) => () => void> = {
  /** The engine: two detuned low saws and their octave, muffled through the hull. */
  hum: (ctx, out) => {
    const g = bedGain(ctx, out, 0.12);
    const f = lowpass(ctx, g, 180);
    f.Q.value = 1;
    const oscs = ([[55, "sawtooth"], [55.4, "sawtooth"], [110, "sine"]] as const).map(([hz, type]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz;
      o.connect(f);
      o.start();
      return o;
    });
    return stopper(ctx, g, [...oscs, wobble(ctx, f.frequency, 0.1, 40)]);
  },
  /** The air handlers: soft, filtered noise that rises and falls. */
  drone: (ctx, out) => {
    const g = bedGain(ctx, out, 0.14);
    // The breathing sits on its own stage before the bed's gain, so the fades take it to silence too.
    const breath = ctx.createGain();
    breath.connect(g);
    const s = ctx.createBufferSource();
    s.buffer = noise(ctx);
    s.loop = true;
    s.connect(lowpass(ctx, breath, 500));
    s.start();
    return stopper(ctx, g, [s, wobble(ctx, breath.gain, 0.07, 0.3)]);
  }
};

// AUD-03: the Warden's uploads, streamed by a media element through the bus (a long bed decoded whole would take
// hundreds of MB on a phone). A bed loops and fades like the procedural ones; a sting plays once.
// Calibration: uploads come mastered near full scale, the procedural set sits low; tune this if they don't match.
const UPLOAD_LEVEL = 0.4;
export function upload(ctx: AudioContext, out: AudioNode, url: string, loop: boolean): () => void {
  const el = new Audio(url);
  el.loop = loop;
  const src = ctx.createMediaElementSource(el);
  const g = loop ? bedGain(ctx, out, UPLOAD_LEVEL) : ctx.createGain();
  if (!loop) {
    g.gain.value = UPLOAD_LEVEL;
    g.connect(out);
    el.onended = () => src.disconnect();
  }
  src.connect(g);
  // A file that won't play (gone, or not audio after all) is simply silent.
  void el.play().catch(() => src.disconnect());
  return () => {
    const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(Math.max(g.gain.value, QUIET), now);
    g.gain.exponentialRampToValueAtTime(QUIET, now + 1);
    setTimeout(() => { el.pause(); src.disconnect(); }, 1050);
  };
}
