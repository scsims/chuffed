import type { IndustryKind, IndustryPlace } from '../world';
import { girderClip, machineClip, raindrops, railJointClip, type MachineLoop } from './clips';
import { createWhistle, townImpulse, type WhistleSound } from './Whistle';

/**
 * Procedural sound for the railway, built from noise and oscillators with
 * the Web Audio API: no recordings. One-shot sounds (chuffs, clanks,
 * clicks) are scheduled as they happen; continuous ones (safety valves,
 * blower, injectors, rumble, whistle) are loops whose level follows the
 * simulation. Everything is placed relative to the listener (the camera)
 * by distance and left/right pan.
 *
 * The browser works the sound out on a thread with a deadline every few
 * milliseconds, and misses it, with a gap in the sound, if there's too much
 * to do. So each one-shot sound is unplugged as soon as it's over, rather
 * than left for the garbage collector; what comes by the dozen (rain, rail
 * joints) is played from samples; and there's a limit to how many sound at once.
 *
 * Browsers only allow audio to start after a user gesture, so `start()`
 * must be called from a key press or click.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Loop {
  gain: GainNode;
  pan: StereoPannerNode;
  level: number; // target before distance
  /** Its noise, what that goes into, and where the whole goes out to: unplugged at both ends while it's silent. */
  source: AudioNode;
  into: AudioNode;
  to: AudioNode;
  plugged: boolean;
  /** When it was last to be heard, s. */
  heard: number;
}

/** One sound in progress: the nodes it goes out through, and when it's over. */
interface Voice {
  nodes: AudioNode[];
  until: number;
}

/** Sounds at once beyond which the fainter ones are left out, and beyond which all are. */
const CROWDED = 48;
const FULL = 80;
const FAINT = 0.3;
/** The compressor lifts quiet sounds by this much; what goes round it has the same. */
const MAKE_UP = 1.07;
/** Sounds are timed this far ahead of the picture, s: room to put each beat where it falls, not where the frame does. A phone's frames are longer, and need more. */
const LEAD = 0.06;
const LONG_LEAD = 0.14;
/** A continuous sound is unplugged when it's been silent this long, s: time for the slowest to have died away. */
const UNPLUG_AFTER = 6;
const INAUDIBLE = 0.0002;
/** A whistle's nodes are kept this long after it shuts, s. */
const WHISTLE_IDLE = 3;

/** The small sounds of the footplate are only at their full level to somebody on it, m. */
const IN_THE_CAB = 4;
/** The cab's ironwork and the couplings' chains against the rest: heard, but under the engine's own noise. */
const IRONWORK = 0.5;
/** The wheels at the rail joints: a beat under everything else, not over it. */
const JOINTS = 0.3;
/** This many of them at once, at most, and none nearer to another than this, s: together they'd be one loud pop. */
const KNOCKS = 12;
const KNOCKS_APART = 0.012;
/** What of them comes up through a cab's floor, and what's heard outside: up to so many Hz, so loud, and with so much echo. */
const THROUGH_THE_FLOOR = { hz: 4500, loud: 1, echo: 0.22 };
const IN_THE_OPEN = { hz: 12000, loud: 1, echo: 0.15 };
const REFERENCE_DISTANCE = 15; // m at which a sound is at full level

/** A place where work goes on and makes itself heard: where, over how wide an area, and how busy. */
export interface AmbientPlace {
  kind: 'station' | 'engineShed' | 'goodsShed';
  at: Vec3;
  /** Half the area's size, m, in x and z. */
  spread: { x: number; z: number };
  /** 1 for usual. */
  busy?: number;
}
/** A crane, for hearing: where its machinery is, how hard its motors are working, what it's lifted in all, and whether there's a load on. */
export interface CraneHeard {
  at: Vec3;
  motor: number;
  lifts: number;
  loaded: boolean;
}

/** What each sort of works sounds like the whole time: its machinery, how loud at the wall, and within how far it's at its loudest, m. */
const HUMMING: Record<IndustryKind, readonly [MachineLoop, number, number]> = {
  docks: ['water', 0.16, 14],
  harbour: ['water', 0.2, 14],
  colliery: ['steamEngine', 0.3, 28],
  screens: ['screens', 0.36, 32],
  quarry: ['crushing', 0.42, 36],
  brickworks: ['steamEngine', 0.26, 22],
  powerStation: ['turbines', 0.3, 45],
  furnace: ['blast', 0.42, 50],
  steelworks: ['blast', 0.34, 42],
  mill: ['looms', 0.26, 20],
  foundry: ['shafting', 0.26, 20],
  workshop: ['shafting', 0.17, 14],
  gasworks: ['steamEngine', 0.24, 20],
  brewery: ['steamEngine', 0.16, 14],
};
const MACHINES: readonly MachineLoop[] = ['looms', 'screens', 'crushing', 'turbines', 'blast', 'shafting', 'steamEngine', 'craneMotor', 'water'];
/** Beyond this nothing of a works is heard but its hooter, m; and how far that is. */
const INDUSTRY_HEARD = 420;
const HOOTER_HEARD = 1400;
/** When the hooters go: a start, dinner, back from it, and knocking off. */
const HOOTERS = [7.5, 12, 13, 17.5];
/** Who has one. */
const HAS_HOOTER: ReadonlySet<IndustryKind> = new Set(['mill', 'foundry', 'colliery', 'steelworks', 'brickworks', 'docks']);

/** A whistle carries: it's heard at full strength much further off. */
const WHISTLE_REFERENCE = 60;
/** The train control's siren: the note it climbs from and to, Hz, and how loud. */
const SIREN = { from: 170, to: 390, level: 0.16 } as const;
/** The note of each engine's whistle, Hz: the small engine's shriller. (Each engine's own is in its spec, `traction.whistle`.) */
export const WHISTLE_NOTES = { small: 790, big: 640 } as const;

export class Soundscape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private loops = new Map<string, Loop>();
  /** Which continuous sound a level belongs to. */
  private readonly loopOf = new WeakMap<AudioParam, Loop>();
  /** The train control's siren, while it's wanted. */
  private horn: { level: GainNode; throat: BiquadFilterNode; pan: StereoPannerNode; reeds: Array<{ osc: OscillatorNode; g: GainNode; multiple: number }>; lastOn: number } | null = null;
  private whistles = new Map<string, { sound: WhistleSound; lastOpen: number }>();
  private voices: Voice[] = [];
  private readonly voiceOf = new WeakMap<AudioNode, Voice>();
  /** What each level's been set towards, so it's only set again when that changes. */
  private readonly targets = new WeakMap<AudioParam, number>();
  private joints: AudioBuffer[] = [];
  private booms: AudioBuffer[] = [];
  /** The ways out for wheels at the joints, kept plugged in: they come too often to wire each up afresh. */
  private knocksOut!: { air: BiquadFilterNode; loud: GainNode; echo: GainNode };
  private knocks: Array<{ gain: GainNode; pan: StereoPannerNode; at: number; until: number }> = [];
  /** Rain and voices: round the compressor, or every beat of the exhaust would push them down. */
  private background!: GainNode;
  /** Everything, after the compressor: shut when muted. */
  private out!: GainNode;
  /** The audio clock less the computer's, s: the audio's own moves on in jumps. */
  private clockOffset = -Infinity;
  /** The town's echo: everything sends a little into it. */
  private reverb!: GainNode;
  private listener = { x: 0, y: 0, z: 0, rightX: 1, rightZ: 0 };
  private _muted = false;

  get started(): boolean {
    return this.ctx !== null;
  }

  get muted(): boolean {
    return this._muted;
  }

  /** `latency`: how much sound's kept in hand, s: more for a phone, whose processor's hard pressed. */
  constructor(private readonly latency = 0.04) {
    this.lead = latency > 0.05 ? LONG_LEAD : LEAD;
  }
  private readonly lead: number;

  /** Everything stopped where it is, and on again. */
  private stopped = false;
  pause(): void {
    this.stopped = true;
    void this.ctx?.suspend();
  }
  resume(): void {
    this.stopped = false;
    void this.ctx?.resume();
  }

  /** Create the audio graph; call from a user gesture. */
  start(): void {
    if (this.ctx) {
      if (!this.stopped) void this.ctx.resume();
      return;
    }
    // A little more in hand than the least it can do: nobody plays this by ear.
    const ctx = new AudioContext({ latencyHint: this.latency });
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    this.out = ctx.createGain();
    this.out.gain.value = this._muted ? 0 : 1;
    // Last of all, a stop on what's too much for the loudspeaker, which would crackle.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    compressor.connect(this.out).connect(limiter).connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.background = ctx.createGain();
    this.background.gain.value = 0.8 * MAKE_UP;
    this.background.connect(this.out);
    this.master.connect(compressor);
    const convolver = ctx.createConvolver();
    convolver.buffer = townImpulse(ctx);
    this.reverb = ctx.createGain();
    this.reverb.gain.value = 0.5;
    this.reverb.connect(convolver).connect(this.master);

    // Two seconds of white noise, shared by every noisy sound.
    const length = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    this.makeLoop('safety', [
      ['highpass', 1800, 0.7],
      ['bandpass', 3500, 0.6],
    ]);
    this.makeLoop('blower', [['bandpass', 650, 0.8]]);
    // Steam rushing out of the cylinder cocks: lower and rougher than the safety valves.
    this.makeLoop('cocks', [
      ['highpass', 700, 0.6],
      ['bandpass', 2100, 0.5],
    ]);
    this.makeLoop('injector', [['bandpass', 2400, 6]], { toneHz: 1900 });
    this.makeLoop('rumble', [['lowpass', 140, 0.7]]);
    // Steel sliding on steel: a locked wheel's screech, and a spinning wheel's grinding hiss.
    this.makeLoop('skid', [
      ['bandpass', 3200, 9],
      ['peaking', 4700, 6],
    ]);
    this.makeLoop('slip', [
      ['bandpass', 1300, 2.5],
      ['lowpass', 3000, 0.7],
    ]);
    // A station's people: the low murmur of voices and footsteps under the roof.
    this.makeLoop('crowd', [
      ['bandpass', 420, 0.9],
      ['peaking', 1100, 1.5, 4],
      ['lowpass', 2200, 0.7],
    ], { to: this.background });
    // The sea: the roar of it all along the shore, and each wave's wash up the beach.
    this.makeLoop('surf', [
      ['lowpass', 520, 0.6],
      ['peaking', 160, 0.8, 5],
    ], { to: this.background });
    this.makeLoop('wash', [
      ['highpass', 500, 0.5],
      ['lowpass', 3800, 0.6],
    ], { to: this.background });
    // The wind: the low buffet of it, the rush over the ground, and its note about the cab and the wires.
    this.makeLoop('windLow', [
      ['lowpass', 190, 0.7],
      ['highpass', 35, 0.6],
    ], { to: this.background });
    this.makeLoop('windRush', [
      ['bandpass', 520, 0.6],
      ['lowpass', 1500, 0.6],
    ], { to: this.background });
    this.makeLoop('windHowl', [
      ['bandpass', 640, 9],
      ['bandpass', 690, 6],
    ], { to: this.background });
    // Rain: a wash of high hiss either side, and the low roar of it on the roofs all round.
    this.makeLoop('rainLeft', [
      ['highpass', 1400, 0.5],
      ['peaking', 5200, 1, 4],
      ['lowpass', 9000, 0.7],
    ], { to: this.background });
    this.makeLoop('rainRight', [
      ['highpass', 1500, 0.5],
      ['peaking', 4600, 1, 4],
      ['lowpass', 8500, 0.7],
    ], { to: this.background });
    this.makeLoop('rainRoar', [
      ['bandpass', 700, 0.6],
      ['lowpass', 1600, 0.7],
    ], { to: this.background });
    // On the footplate: rain drumming on the cab roof, a few feet overhead.
    this.makeLoop('rainRoof', [
      ['bandpass', 1100, 1.2],
      ['peaking', 2600, 3, 6],
    ], { to: this.background });
    // And the single drops: a thin scatter of them, and a thicker one for when it's heavier. Lengths that
    // don't divide, so they never fall in step.
    for (const [name, roof, rate] of [['Open', false, 45], ['Roof', true, 70]] as const) {
      this.makeLoop(`drops${name}Thin`, [], { to: this.background, buffer: raindrops(ctx, 7.3, rate * 0.3, roof) });
      this.makeLoop(`drops${name}Thick`, [], { to: this.background, buffer: raindrops(ctx, 9.1, rate * 0.7, roof) });
    }
    this.joints = [0, 1, 2, 3, 4, 5].map(() => railJointClip(ctx));
    this.booms = [0, 1, 2].map(() => girderClip(ctx));
    const echo = ctx.createGain();
    echo.gain.value = IN_THE_OPEN.echo;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = IN_THE_OPEN.hz;
    air.Q.value = 0.5;
    const loud = ctx.createGain();
    air.connect(loud).connect(this.master);
    loud.connect(echo).connect(this.reverb);
    this.knocksOut = { air, loud, echo };
    this.knocks = Array.from({ length: KNOCKS }, () => {
      const [gain, pan] = [ctx.createGain(), ctx.createStereoPanner()];
      gain.connect(pan).connect(air);
      return { gain, pan, at: -1, until: -1 };
    });
    this.makeLoop('girders', [], { buffer: machineClip(ctx, 'girders') });
    for (const kind of MACHINES) this.makeLoop(kind, [], { to: this.background, buffer: machineClip(ctx, kind) });
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    if (this.ctx) this.out.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  /** The listener's position and the direction to its right, in the ground plane. */
  setListener(position: Vec3, rightX: number, rightZ: number): void {
    const len = Math.hypot(rightX, rightZ) || 1;
    this.listener = { ...position, rightX: rightX / len, rightZ: rightZ / len };
  }

  private placement(at: Vec3, reference = REFERENCE_DISTANCE): { gain: number; pan: number; distance: number } {
    const dx = at.x - this.listener.x;
    const dy = at.y - this.listener.y;
    const dz = at.z - this.listener.z;
    const d = Math.hypot(dx, dy, dz);
    const gain = 1 / (1 + Math.max(0, d - reference) / reference);
    const pan = d > 0.1 ? Math.max(-1, Math.min(1, ((dx * this.listener.rightX + dz * this.listener.rightZ) / d) * 0.8)) : 0;
    return { gain, pan, distance: d };
  }

  /**
   * An engine's whistle, `id` naming the engine, for this frame: open or
   * shut, with its boiler pressure as a fraction of working pressure.
   */
  whistle(id: string, at: Vec3, open: boolean, pressure: number, note: number, kind: 'bell' | 'hooter' = 'bell'): void {
    const ctx = this.ctx;
    if (!ctx) return;
    let w = this.whistles.get(id);
    if (!w) {
      if (!open) return;
      w = { sound: createWhistle(ctx, this.noise, this.master, this.reverb, note, kind), lastOpen: 0 };
      this.whistles.set(id, w);
    }
    if (open) w.lastOpen = ctx.currentTime;
    const { gain, pan, distance } = this.placement(at, WHISTLE_REFERENCE);
    w.sound.update(open, pressure, gain, pan, distance);
  }

  /** The train control's siren in a cab, for this frame: air drawn through a horn, its note climbing as it gets going and sinking as it's stopped. */
  siren(at: Vec3, on: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (!this.horn) {
      if (!on) return;
      const level = ctx.createGain();
      level.gain.value = 0;
      const throat = ctx.createBiquadFilter();
      throat.type = 'lowpass';
      throat.frequency.value = 1500;
      throat.Q.value = 1.5;
      const pan = ctx.createStereoPanner();
      throat.connect(level).connect(pan).connect(this.master);
      const reeds = ([[1, 0.5], [2.01, 0.2]] as const).map(([multiple, loud]) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = SIREN.from * multiple;
        const g = ctx.createGain();
        g.gain.value = loud;
        osc.connect(g).connect(throat);
        osc.start();
        return { osc, g, multiple };
      });
      this.horn = { level, throat, pan, reeds, lastOn: now };
    }
    const { level, throat, pan, reeds } = this.horn;
    if (on) this.horn.lastOn = now;
    else if (now - this.horn.lastOn > 1.5) {
      for (const { osc, g } of reeds) {
        osc.stop();
        osc.disconnect();
        g.disconnect();
      }
      for (const n of [throat, level, pan]) n.disconnect();
      this.horn = null;
      return;
    }
    const placed = this.placement(at, IN_THE_CAB);
    this.glide(level.gain, on ? SIREN.level * placed.gain : 0, on ? 0.15 : 0.12);
    this.glide(pan.pan, placed.pan, 0.1);
    for (const { osc, multiple } of reeds) this.glide(osc.frequency, (on ? SIREN.to : SIREN.from) * multiple, on ? 0.45 : 0.3);
  }

  /** The train control's bell in a cab: an electric bell, its hammer trembling on the gong, for a second and a half. */
  trainBell(at: Vec3): void {
    const out = this.output(at, 0.02, 0, IN_THE_CAB);
    if (!out) return;
    const ctx = this.ctx!;
    const { input, when } = out;
    // Each stroke's sharp, and dies away into the next; the last rings on.
    const RATE = 500;
    const [ringing, whole] = [1.5, 2.3];
    const loud = new Float32Array(Math.round(whole * RATE));
    for (let i = 1; i < loud.length - 1; i++) {
      const t = i / RATE;
      const stroke = Math.min(t, ringing) * 15;
      const since = t < ringing ? (stroke % 1) / 15 : t - ringing + (stroke % 1) / 15;
      loud[i] = 0.13 * Math.min(1, since / 0.004) * Math.exp(-since / 0.16) * Math.min(1, (whole - t) / 0.2);
    }
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueCurveAtTime(loud, when, whole);
    env.connect(input);
    for (const [f, peak] of [[1480, 0.5], [2950, 0.35], [4430, 0.18]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = peak;
      osc.connect(g).connect(env);
      osc.start(when);
      osc.stop(when + whole + 0.02);
    }
    this.runsTill(input, when + whole);
  }

  /** Take out what's finished: called every frame. */
  private tidy(): void {
    const now = this.ctx!.currentTime;
    this.voices = this.voices.filter((v) => {
      if (v.until > now) return true;
      for (const n of v.nodes) n.disconnect();
      return false;
    });
    // The continuous sounds: working out thirty silent ones was most of a phone's work, and it fell behind, and popped.
    for (const loop of this.loops.values()) {
      if ((this.targets.get(loop.gain.gain) ?? 0) > INAUDIBLE) loop.heard = now;
      else if (loop.plugged && now - loop.heard > UNPLUG_AFTER) {
        loop.source.disconnect();
        loop.pan.disconnect();
        loop.plugged = false;
      }
    }
    // A whistle long shut, or whose engine's gone.
    for (const [id, w] of this.whistles) {
      if (now - w.lastOpen < WHISTLE_IDLE) continue;
      w.sound.dispose();
      this.whistles.delete(id);
    }
  }

  /** How many one-shot sounds are in progress. */
  get sounding(): number {
    return this.voices.length;
  }

  /**
   * The audio clock, read smoothly: its own `currentTime` only moves on when
   * a block of sound's been worked out, too coarse to time quick beats by.
   */
  private clock(): number {
    const here = performance.now() / 1000;
    const offset = this.ctx!.currentTime - here;
    // Always a little behind, never ahead: the furthest on it's been seen is nearest. Fallen well behind, it's been stopped.
    if (offset > this.clockOffset || offset < this.clockOffset - 0.15) this.clockOffset = offset;
    return here + this.clockOffset;
  }

  /** Move a level towards a value, if it isn't on its way there already. */
  private glide(param: AudioParam, target: number, smoothing: number): void {
    const last = this.targets.get(param);
    if (last !== undefined && Math.abs(last - target) < 0.002 * Math.max(0.05, Math.abs(last)) && (target !== 0 || last === 0)) return;
    this.targets.set(param, target);
    // (As it starts to rise, not after: it would come in with a click.)
    const loop = target > INAUDIBLE && this.loopOf.get(param);
    if (loop && !loop.plugged) {
      loop.source.connect(loop.into);
      loop.pan.connect(loop.to);
      loop.plugged = true;
      loop.heard = this.ctx!.currentTime;
    }
    param.setTargetAtTime(target, this.ctx!.currentTime, smoothing);
  }

  // ---- Building blocks ---------------------------------------------------------

  /** A way out for one sound, or null if it wouldn't be heard. `ago` is how long before this frame it happened, s. */
  private output(at: Vec3, echo = 0, ago = 0, reference = REFERENCE_DISTANCE): { input: GainNode; when: number } | null {
    const ctx = this.ctx;
    if (!ctx || this._muted) return null;
    const { gain, pan } = this.placement(at, reference);
    if (gain < 0.02) return null;
    if (this.voices.length > FULL || (this.voices.length > CROWDED && gain < FAINT)) return null;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.master);
    // A little of everything echoes; more of what's far off.
    const send = ctx.createGain();
    send.gain.value = 0.08 + 0.25 * (1 - gain) + echo;
    p.connect(send).connect(this.reverb);
    this.voice(g, [g, p, send]);
    return { input: g, when: Math.max(ctx.currentTime + 0.003, this.clock() + this.lead - ago) };
  }

  /** Note a sound begun, to be unplugged when it's over. */
  private voice(input: AudioNode, nodes: AudioNode[]): void {
    const v = { nodes, until: this.ctx!.currentTime + 0.1 };
    this.voices.push(v);
    this.voiceOf.set(input, v);
  }

  /** The sound going out through `into` runs on until then. */
  private runsTill(into: AudioNode, until: number): void {
    const v = this.voiceOf.get(into);
    if (v) v.until = Math.max(v.until, until + 0.05);
  }

  /** A burst of filtered noise with an attack/decay envelope. */
  private noiseBurst(
    into: AudioNode,
    when: number,
    filters: Array<[BiquadFilterType, number, number]>,
    peak: number,
    attack: number,
    decay: number,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    let node: AudioNode = src;
    for (const [type, freq, q] of filters) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      node.connect(f);
      node = f;
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    node.connect(env).connect(into);
    // Its place in the noise, and looping: a long one would run off the end of it.
    src.loop = true;
    src.start(when, Math.random() * 1.5);
    src.stop(when + attack + decay + 0.02);
    this.runsTill(into, when + attack + decay);
  }

  /** A struck metal partial: a decaying oscillator. */
  private ring(into: AudioNode, when: number, freq: number, peak: number, decay: number, type: OscillatorType = 'triangle') {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(peak, when);
    env.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    osc.connect(env).connect(into);
    osc.start(when);
    osc.stop(when + decay + 0.02);
    this.runsTill(into, when + decay);
  }

  private makeLoop(
    name: string,
    filters: Array<[BiquadFilterType, number, number, number?]>,
    { toneHz, buffer = this.noise, to = this.master }: { toneHz?: number; buffer?: AudioBuffer; to?: AudioNode } = {},
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    let node: AudioNode = src;
    let into: AudioNode | null = null;
    for (const [type, freq, q, boost] of filters) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      if (boost !== undefined) f.gain.value = boost;
      if (into) node.connect(f);
      into ??= f;
      node = f;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    if (into) node.connect(gain);
    into ??= gain;
    if (toneHz) {
      // The thin singing note of an injector picking up.
      const osc = ctx.createOscillator();
      osc.frequency.value = toneHz;
      const tone = ctx.createGain();
      tone.gain.value = 0.08;
      osc.connect(tone).connect(gain);
      osc.start();
    }
    gain.connect(pan);
    src.start(0, Math.random() * 1.5);
    // (Left unplugged until it's wanted.)
    const loop: Loop = { gain, pan, level: 0, source: src, into, to, plugged: false, heard: -Infinity };
    this.loops.set(name, loop);
    this.loopOf.set(gain.gain, loop);
  }

  // ---- Sounds ---------------------------------------------------------------------

  /** One exhaust beat, `ago` s before this frame. Strength about 0–1.5; speed in m/s shortens it. */
  chuff(at: Vec3, strength: number, speed: number, ago = 0): void {
    const out = this.output(at, 0, ago);
    if (!out || strength < 0.03) return;
    const decay = Math.max(0.1, 0.42 - Math.abs(speed) * 0.025) * (0.7 + 0.3 * Math.min(1, strength));
    const peak = 0.9 * Math.min(1.3, strength);
    this.noiseBurst(out.input, out.when, [['bandpass', 380 + 260 * Math.min(1, strength), 0.9], ['lowpass', 2200, 0.7]], peak, 0.012, decay);
    // The body of the beat: a soft low thump.
    this.ring(out.input, out.when, 70 + 20 * Math.random(), 0.35 * Math.min(1, strength), decay * 0.6, 'sine');
  }

  /** Another engine's open cylinder cocks: a rush of steam with each stroke, lasting `length` s. */
  drain(at: Vec3, strength: number, length: number, ago = 0): void {
    const out = this.output(at, 0, ago);
    if (!out || strength < 0.03) return;
    this.noiseBurst(out.input, out.when, [['highpass', 700, 0.6], ['bandpass', 2100, 0.5]], 0.4 * strength, 0.05, length);
  }

  /** Buffers striking. Speed in m/s. */
  clank(at: Vec3, speed: number): void {
    const out = this.output(at);
    if (!out) return;
    const s = Math.min(1, Math.sqrt(speed / 1.5));
    const when = out.when;
    this.noiseBurst(out.input, when, [['lowpass', 380, 0.8]], 1.2 * s, 0.003, 0.18);
    for (const f of [173, 389, 611, 1047]) this.ring(out.input, when, f * (0.95 + Math.random() * 0.1), 0.18 * s, 0.25 + Math.random() * 0.3);
  }

  /** A detonator going off under a wheel, `late` s from now: a flat crack, and the thud of it. */
  detonator(at: Vec3, late = 0): void {
    const out = this.output(at, 0.4, 0, 45);
    if (!out) return;
    const when = out.when + late;
    this.noiseBurst(out.input, when, [['highpass', 500, 0.6], ['lowpass', 5200, 0.6]], 1.1, 0.002, 0.07);
    this.noiseBurst(out.input, when, [['lowpass', 420, 0.7]], 1.3, 0.003, 0.24);
    this.ring(out.input, when, 88, 0.5, 0.22, 'sine');
  }

  /** A coupling's chain, its ends parting or closing at `speed`, m/s: its links rattled out and pulled up tight, or falling slack. */
  chain(at: Vec3, speed: number, how: 'tight' | 'loose'): void {
    const out = this.output(at, 0.05);
    if (!out) return;
    const { input, when } = out;
    input.gain.value *= IRONWORK;
    const s = Math.min(1, 0.22 + Math.sqrt(speed / 1.2));
    const pitch = 0.9 + Math.random() * 0.2;
    if (how === 'loose') {
      for (let i = 0; i < 4; i++) {
        const t = when + i * (0.04 + Math.random() * 0.03);
        this.noiseBurst(input, t, [['bandpass', (2000 + Math.random() * 1400) * pitch, 4]], 0.2 * s, 0.001, 0.035);
        this.ring(input, t, (1150 + 260 * i) * pitch, 0.03 * s, 0.09);
      }
      return;
    }
    // Three links, one after another, then the whole of it taking the weight: the hook and the drawbar ring.
    for (let i = 0; i < 3; i++) {
      const t = when + i * 0.028;
      this.noiseBurst(input, t, [['bandpass', (1400 + 420 * i) * pitch, 2]], 0.45 * s, 0.002, 0.05);
      this.ring(input, t, (820 + 230 * i) * pitch, 0.1 * s, 0.14);
    }
    const tight = when + 0.09;
    this.noiseBurst(input, tight, [['bandpass', 640 * pitch, 1.1]], 0.8 * s, 0.002, 0.1);
    for (const [f, peak, decay] of [[236, 0.16, 0.32], [557, 0.14, 0.4], [1013, 0.09, 0.5], [1689, 0.05, 0.35]] as const) this.ring(input, tight, f * pitch, peak * s, decay);
  }

  /** Whether the wheels at the rail joints are heard from in a cab, up through its floor, or outside. */
  hearJoints(inCab: boolean): void {
    if (!this.ctx) return;
    const { hz, loud, echo } = inCab ? THROUGH_THE_FLOOR : IN_THE_OPEN;
    this.glide(this.knocksOut.air.frequency, hz, 0.1);
    this.glide(this.knocksOut.loud.gain, loud, 0.1);
    this.glide(this.knocksOut.echo.gain, echo, 0.1);
  }

  /** A wheel crossing a rail joint: `heft` is how heavily, about 0.5–1.2; on an iron bridge, the girders boom under it. */
  railJoint(at: Vec3, speed: number, heft = 1, iron = false, ago = 0): void {
    if (Math.abs(speed) < 0.3) return;
    const ctx = this.ctx;
    if (!ctx || this._muted) return;
    const strength = JOINTS * heft * Math.min(1, 0.25 + Math.abs(speed) / 14);
    const start = (clips: AudioBuffer[], into: AudioNode, when: number): number => {
      const src = ctx.createBufferSource();
      src.buffer = clips[Math.floor(Math.random() * clips.length)]!;
      src.connect(into);
      src.start(when);
      return when + src.buffer.duration;
    };
    const { gain, pan } = this.placement(at);
    const when = this.clock() + this.lead - ago;
    // Too late to be heard in its place, it's left out: put in now, it would fall on top of the others.
    const free = when > ctx.currentTime + 0.003 && gain >= 0.02 && this.knocks.every((k) => Math.abs(k.at - when) >= KNOCKS_APART) && this.knocks.find((k) => k.until < ctx.currentTime);
    if (free) {
      free.gain.gain.value = gain * strength;
      free.pan.pan.value = pan;
      free.at = when;
      free.until = start(this.joints, free.gain, when) + 0.02;
    }
    if (!iron) return;
    const out = this.output(at, 0, ago);
    if (!out) return;
    out.input.gain.value *= strength;
    this.runsTill(out.input, start(this.booms, out.input, out.when));
  }

  /** The roar of an iron bridge with a train on it, 0–1, from the nearest of it; null when there's none. */
  girders(at: Vec3 | null, level: number): void {
    const loop = this.loops.get('girders');
    if (!loop) return;
    const place = at && this.placement(at, 25);
    this.glide(loop.gain.gain, place ? 1.5 * level * place.gain : 0, place ? 0.12 : 0.5);
    if (place) this.glide(loop.pan.pan, place.pan, 0.1);
  }

  // ---- On the footplate -------------------------------------------------------------

  /** Dry iron turning in iron: a low creak more than a squeal, that sticks and slips, so its note wavers and breaks up. `pitch` Hz, for `length` s. */
  squeak(at: Vec3, pitch: number, length: number, level: number): void {
    const out = this.output(at, 0, 0, IN_THE_CAB);
    if (!out) return;
    const ctx = this.ctx!;
    const { input, when } = out;
    const n = Math.max(6, Math.round(length * 45));
    const notes = new Float32Array(n);
    const loud = new Float32Array(n);
    let f = pitch * (0.88 + Math.random() * 0.24);
    const bend = (Math.random() - 0.3) * 0.5;
    for (let i = 0; i < n; i++) {
      f *= 1 + (Math.random() - 0.5) * 0.07;
      notes[i] = f * (1 + (bend * i) / n);
      // Catching and letting go, more than half the time singing.
      loud[i] = i === 0 || i === n - 1 ? 0 : level * 0.09 * (Math.random() < 0.3 ? 0.15 : 0.6 + 0.4 * Math.random());
    }
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueCurveAtTime(notes, when, length);
    const body = ctx.createBiquadFilter();
    body.type = 'bandpass';
    body.frequency.value = pitch * 1.5;
    body.Q.value = 0.8;
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueCurveAtTime(loud, when, length);
    osc.connect(body).connect(env).connect(input);
    osc.start(when);
    osc.stop(when + length + 0.01);
    this.noiseBurst(input, when, [['bandpass', pitch * 3, 1.5]], 0.05 * level, length * 0.3, length * 0.7);
    this.runsTill(input, when + length);
  }

  /** An iron handle knocking home, `late` s from now: the heavier (0–1), the lower and the longer it rings. */
  lever(at: Vec3, weight: number, late = 0): void {
    const out = this.output(at, 0.02, 0, IN_THE_CAB);
    if (!out) return;
    const { input } = out;
    input.gain.value *= IRONWORK;
    const when = out.when + late;
    const pitch = (1.5 - 0.65 * weight) * (0.94 + Math.random() * 0.12);
    const s = 0.35 + 0.65 * weight;
    this.noiseBurst(input, when, [['bandpass', 950 * pitch, 1.1]], 0.75 * s, 0.001, 0.05);
    this.noiseBurst(input, when, [['lowpass', 240, 0.8]], 0.6 * weight, 0.002, 0.09);
    for (const [f, peak, decay] of [[287, 0.12, 0.16], [713, 0.15, 0.26], [1321, 0.1, 0.34], [2243, 0.05, 0.28]] as const) this.ring(input, when, f * pitch, peak * s, decay * (0.6 + 0.6 * weight));
    // It bounces, once.
    this.noiseBurst(input, when + 0.045, [['bandpass', 1300 * pitch, 1.5]], 0.2 * s, 0.001, 0.03);
  }

  /** A pawl, or a screw's backlash: so many clicks over so long, s. */
  ratchet(at: Vec3, clicks: number, length: number): void {
    const out = this.output(at, 0, 0, IN_THE_CAB);
    if (!out) return;
    out.input.gain.value *= IRONWORK;
    for (let i = 0; i < clicks; i++) {
      const t = out.when + ((i + Math.random() * 0.3) * length) / clicks;
      this.noiseBurst(out.input, t, [['bandpass', 2300 + Math.random() * 500, 2.5]], 0.3, 0.001, 0.02);
      this.ring(out.input, t, 1480, 0.05, 0.05);
    }
  }

  /** The firehole doors slid along their runners, and brought up short: a thick plate's clang. */
  fireDoors(at: Vec3, open: boolean): void {
    const out = this.output(at, 0.05, 0, IN_THE_CAB);
    if (!out) return;
    const { input, when } = out;
    input.gain.value *= 0.7;
    this.noiseBurst(input, when, [['bandpass', 1500, 1.2]], 0.28, 0.04, 0.16);
    const home = when + 0.17;
    this.noiseBurst(input, home, [['lowpass', 420, 0.8]], 0.9, 0.002, 0.12);
    for (const [f, peak, decay] of [[164, 0.2, 0.3], [433, 0.2, 0.5], [871, 0.14, 0.6], [1467, 0.07, 0.5]] as const) this.ring(input, home, f * (open ? 1.06 : 1), peak, decay);
  }

  /** Points thrown over by hand: the weighted lever, and the blades across against the rail. */
  points(at: Vec3): void {
    const out = this.output(at, 0.05);
    if (!out) return;
    const { input, when } = out;
    this.noiseBurst(input, when, [['bandpass', 1100, 1.2]], 0.5, 0.002, 0.07);
    this.noiseBurst(input, when + 0.1, [['bandpass', 1900, 1.5]], 0.14, 0.05, 0.2);
    const home = when + 0.36;
    this.noiseBurst(input, home, [['lowpass', 500, 0.8]], 0.9, 0.002, 0.12);
    for (const f of [271, 642, 1187]) this.ring(input, home, f, 0.13, 0.35);
  }

  /** The shovel: a scrape in the bunker then coal landing on the fire. */
  shovel(at: Vec3): void {
    const out = this.output(at);
    if (!out) return;
    this.noiseBurst(out.input, out.when, [['bandpass', 2600, 1.5]], 0.25, 0.15, 0.12);
    this.noiseBurst(out.input, out.when + 0.45, [['lowpass', 450, 0.8]], 0.5, 0.01, 0.25);
  }

  // ---- Rain ------------------------------------------------------------------------

  /**
   * The rain, for this frame: `level` 0 (dry) to 1 (pouring), and where the
   * listener is. Out in the open it's a wash all round, the patter of single
   * drops close by and now and then a fat drip off an eave. On the footplate
   * it drums on the cab roof overhead and the rest is muffled. In a tunnel
   * it dies away to the odd drip from the roof, ringing in the bore.
   */
  rain(dt: number, level: number, where: 'open' | 'cab' | 'tunnel'): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const open = where === 'open' ? 1 : where === 'cab' ? 0.35 : 0;
    const set = (name: string, gain: number, pan: number) => {
      const loop = this.loops.get(name);
      if (!loop) return;
      this.glide(loop.gain.gain, gain, 0.6);
      this.glide(loop.pan.pan, pan, 0.1);
    };
    // Heard more for heavy rain than light, but never as loud as the engine.
    const wash = Math.pow(level, 0.8);
    set('rainLeft', 0.09 * wash * open, -0.7);
    set('rainRight', 0.09 * wash * open, 0.7);
    set('rainRoar', 0.07 * wash * (where === 'tunnel' ? 0.15 : 1), 0);
    set('rainRoof', where === 'cab' ? 0.1 * wash : 0, 0);
    // Single drops: the thin scatter first, the thicker one coming in over it.
    for (const [name, here] of [['Open', where === 'open'], ['Roof', where === 'cab']] as const) {
      set(`drops${name}Thin`, here ? Math.min(1, level * 3) : 0, 0);
      set(`drops${name}Thick`, here ? Math.max(0, (level - 0.3) / 0.7) : 0, 0);
    }
    if (this._muted || level <= 0 || dt <= 0) return;

    // Drips, scheduled at random through this frame.
    const drips = (where === 'tunnel' ? 0.8 : 2.5) * level;
    const span = Math.min(dt, 0.1);
    for (let n = poisson(drips * span); n > 0; n--) this.drip(now + 0.02 + Math.random() * span, where === 'tunnel');
  }

  private gusting = 0;
  /** The wind, for this frame: how strong where the listener is, m/s (none down a tunnel), and whether that's in the cab, with it whistling round the sheets. */
  wind(dt: number, speed: number, inCab: boolean): void {
    if (!this.ctx) return;
    this.gusting += dt;
    const t = this.gusting;
    const gust = 0.7 + 0.3 * Math.sin(t * 0.71 + 2 * Math.sin(t * 0.19)) + 0.18 * Math.sin(t * 1.9 + Math.sin(t * 0.53));
    // Hardly to be heard in a light air; a gale's a roar.
    const blow = Math.min(1.2, Math.max(0, (speed - 1.5) / 14)) ** 1.4 * gust;
    const howl = Math.min(1, Math.max(0, (speed * gust - 7) / 9));
    const set = (name: string, gain: number, pan: number) => {
      const loop = this.loops.get(name);
      if (!loop) return;
      this.glide(loop.gain.gain, gain, 0.5);
      this.glide(loop.pan.pan, pan, 0.5);
    };
    set('windLow', 0.34 * blow * (inCab ? 0.8 : 1), 0.2 * Math.sin(t * 0.31));
    set('windRush', 0.13 * blow * (inCab ? 0.45 : 1), 0.4 * Math.sin(t * 0.23));
    set('windHowl', 0.16 * howl * (inCab ? 1 : 0.5), 0.3 * Math.sin(t * 0.4));
  }

  /** A fat drip falling off an eave or a tender lip into a puddle (or, in a tunnel, from the roof, echoing). */
  private drip(when: number, echoing: boolean): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = (Math.random() - 0.5) * 1.4;
    g.connect(p).connect(this.background);
    const send = ctx.createGain();
    send.gain.value = echoing ? 1.2 : 0.2;
    p.connect(send).connect(this.reverb);
    this.voice(g, [g, p, send]);
    this.runsTill(g, when + 0.1);
    // The plink of a drop into water: a click, then a note that rises as the bubble closes.
    this.noiseBurst(g, when, [['bandpass', 2200, 1]], 0.05, 0.001, 0.01);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = 700 + Math.random() * 600;
    osc.frequency.setValueAtTime(f0, when);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.8, when + 0.05);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(0.06, when + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
    osc.connect(env).connect(g);
    osc.start(when);
    osc.stop(when + 0.1);
  }

  // ---- The life of the railway ------------------------------------------------------

  /**
   * Sounds of work going on around the railway, for this frame: at each
   * place within earshot, things happen now and then, at random. `activity`
   * is how busy it is, 1 by day and less at night.
   */
  ambience(dt: number, places: readonly AmbientPlace[], activity: number): void {
    const ctx = this.ctx;
    if (!ctx || this._muted || dt <= 0) return;
    const span = Math.min(dt, 0.1);
    let murmur = 0;
    for (const place of places) {
      const { gain } = this.placement(place.at);
      if (gain < 0.04) continue;
      const busy = activity * (place.busy ?? 1);
      const happen = (perMinute: number) => poisson((perMinute / 60) * busy * span);
      const near = (): Vec3 => ({
        x: place.at.x + (Math.random() - 0.5) * 2 * place.spread.x,
        y: place.at.y,
        z: place.at.z + (Math.random() - 0.5) * 2 * place.spread.z,
      });
      if (place.kind === 'station') {
        murmur = Math.max(murmur, gain * busy);
        for (let n = happen(14); n > 0; n--) this.doorSlam(near(), 0.12);
        for (let n = happen(2.5); n > 0; n--) this.barrow(near());
        for (let n = happen(1.2); n > 0; n--) this.peaWhistle(near());
      } else if (place.kind === 'engineShed') {
        for (let n = happen(4); n > 0; n--) this.hammering(near());
        for (let n = happen(1.5); n > 0; n--) this.droppedTool(near());
        for (let n = happen(0.5); n > 0; n--) this.blowingOff(near());
      } else {
        for (let n = happen(3); n > 0; n--) this.doorSlam(near(), 0.3, true);
        for (let n = happen(1.5); n > 0; n--) this.chainRattle(near());
      }
    }
    const crowd = this.loops.get('crowd');
    if (crowd) this.glide(crowd.gain.gain, 0.05 * murmur, 0.8);
  }

  private swell = 0;
  /**
   * The sea, for this frame: the nearest of the water's edge and how far off
   * it is, m; how rough it is, 0 to 1; and how much of it's heard where the
   * listener is. `gulls` is how many are about, 1 by day.
   */
  surf(dt: number, edge: { x: number; z: number; d: number }, rough: number, heard: number, gulls: number): void {
    const roar = this.loops.get('surf');
    const wash = this.loops.get('wash');
    if (!this.ctx || !roar || !wash) return;
    this.swell += dt;
    const level = (heard * (1 + 1.4 * rough)) / (1 + (edge.d / 45) ** 1.5);
    const pan = this.placement({ x: edge.x, y: this.listener.y, z: edge.z }).pan * Math.min(1, edge.d / 25);
    // A wave every six seconds or so, the next never quite like the last.
    const wave = 0.5 + 0.5 * Math.sin(this.swell * 1.005 + Math.sin(this.swell * 0.23) * 1.3);
    const quiet = level < 0.004 ? 0 : level;
    this.glide(roar.gain.gain, quiet * (0.16 + 0.1 * wave), 0.5);
    this.glide(wash.gain.gain, quiet * (0.015 + 0.085 * wave ** 3), 0.25);
    for (const loop of [roar, wash]) this.glide(loop.pan.pan, pan, 0.2);
    if (this._muted || dt <= 0 || edge.d > 350) return;
    for (let n = poisson((5 / 60) * gulls * Math.min(dt, 0.1)); n > 0; n--) {
      this.gulls({ x: edge.x + (Math.random() - 0.5) * 160, y: this.listener.y + 8, z: edge.z + (Math.random() - 0.5) * 50 });
    }
  }

  // ---- Industry ------------------------------------------------------------------------

  /** The works near enough to be heard, looked for now and then. */
  private nearby: IndustryPlace[] = [];
  private lookAgain = 0;
  private lastHour: number | null = null;

  /**
   * The works, the towns' mills and the docks, for this frame: the steady
   * noise of whatever machinery's nearest, and what happens now and then at
   * each. `activity` is how busy they are; `hour` the time of day, for the hooters.
   */
  industry(dt: number, places: readonly IndustryPlace[], activity: number, hour: number): void {
    const ctx = this.ctx;
    if (!ctx || this._muted || dt <= 0) return;
    const { x, z } = this.listener;
    const off = (p: IndustryPlace) => Math.max(0, Math.hypot(p.x - x, p.z - z) - p.radius);
    this.lookAgain -= dt;
    if (this.lookAgain <= 0) {
      this.lookAgain = 1;
      this.nearby = places.filter((p) => off(p) < INDUSTRY_HEARD);
    }
    // Each sort of machinery sounds once, from wherever it's loudest.
    const loudest = new Map<MachineLoop, { level: number; pan: number }>();
    const span = Math.min(dt, 0.1);
    for (const p of this.nearby) {
      const [loop, level, reference] = HUMMING[p.kind];
      const d = off(p);
      const at = { x: p.x, y: this.listener.y, z: p.z };
      const there = level * activity ** 0.5 / (1 + (Math.max(0, d - reference) / reference) ** 1.35);
      const best = loudest.get(loop);
      // (Less to one side the nearer in among it.)
      if (!best || there > best.level) loudest.set(loop, { level: there, pan: this.placement(at).pan * Math.min(1, d / 30) });
      const happen = (perMinute: number) => poisson((perMinute / 60) * activity * span);
      const near = (y = 3): Vec3 => {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * p.radius;
        return { x: p.x + Math.cos(a) * r, y, z: p.z + Math.sin(a) * r };
      };
      switch (p.kind) {
        case 'docks':
          for (let n = happen(1.6); n > 0; n--) this.gulls(near(16));
          for (let n = happen(1.2); n > 0; n--) this.riveting(near(5));
          for (let n = happen(1.4); n > 0; n--) this.cargo(near(1));
          for (let n = happen(0.8); n > 0; n--) this.barrow(near(1));
          for (let n = happen(0.07); n > 0; n--) this.shipsHorn(near(14));
          break;
        case 'harbour':
          for (let n = happen(6); n > 0; n--) this.gulls(near(12));
          for (let n = happen(1.5); n > 0; n--) this.barrow(near(1));
          for (let n = happen(0.1); n > 0; n--) this.shipsHorn(near(8), true);
          break;
        case 'colliery':
          for (let n = happen(1.1); n > 0; n--) this.winding(near(8));
          break;
        case 'screens':
          for (let n = happen(2.5); n > 0; n--) this.tipping(near(4));
          break;
        case 'quarry':
          for (let n = happen(3); n > 0; n--) this.tipping(near(5));
          for (let n = happen(1.2); n > 0; n--) this.hammering(near(2));
          break;
        case 'powerStation':
          for (let n = happen(0.7); n > 0; n--) this.tipping(near(4));
          for (let n = happen(0.15); n > 0; n--) this.blowingOff(near(20));
          break;
        case 'furnace':
          for (let n = happen(0.5); n > 0; n--) this.tipping(near(18));
          for (let n = happen(0.35); n > 0; n--) this.blowingOff(near(16));
          break;
        case 'steelworks':
          for (let n = happen(1.6); n > 0; n--) this.steamHammer(near(4));
          for (let n = happen(1.2); n > 0; n--) this.droppedTool(near(4));
          break;
        case 'foundry':
          for (let n = happen(0.9); n > 0; n--) this.steamHammer(near(3));
          for (let n = happen(1.5); n > 0; n--) this.hammering(near(3));
          break;
        case 'brickworks':
          for (let n = happen(1.5); n > 0; n--) this.barrow(near(1));
          break;
        case 'workshop':
          for (let n = happen(0.7); n > 0; n--) this.hammering(near(3));
          break;
        case 'gasworks':
          for (let n = happen(1.2); n > 0; n--) this.shovel(near(2));
          for (let n = happen(0.4); n > 0; n--) this.droppedTool(near(2));
          break;
        case 'brewery':
          for (let n = happen(0.8); n > 0; n--) this.cargo(near(1));
          break;
        case 'mill':
          break;
      }
    }
    for (const loop of MACHINES) {
      if (loop === 'craneMotor') continue;
      const { gain, pan } = this.loops.get(loop)!;
      const is = loudest.get(loop);
      this.glide(gain.gain, is && is.level > 0.004 ? is.level : 0, 0.6);
      if (is) this.glide(pan.pan, is.pan, 0.2);
    }
    // The hooters, one after another across the town: no two clocks agree.
    const last = this.lastHour;
    this.lastHour = hour;
    if (last !== null && hour > last && hour - last < 0.1 && HOOTERS.some((t) => last < t && hour >= t)) {
      const those = places.filter((p) => HAS_HOOTER.has(p.kind) && off(p) < HOOTER_HEARD).sort((a, b) => off(a) - off(b));
      those.slice(0, 6).forEach((p, i) => this.hooter({ x: p.x, y: 20, z: p.z }, i === 0 ? 0 : Math.random() * 9, 150 + (Math.abs(Math.round(p.x * 7 + p.z * 13)) % 170)));
    }
  }

  private readonly cranesBefore: Array<{ lifts: number; loaded: boolean }> = [];
  /** The quays' cranes, for this frame: the motors of the nearest at work, and each load hooked on and set down. */
  cranes(cranes: readonly CraneHeard[]): void {
    if (!this.ctx || this._muted) return;
    let level = 0;
    let pan = 0;
    cranes.forEach((c, i) => {
      const was = this.cranesBefore[i];
      if (was && c.lifts > was.lifts) this.cargo({ ...c.at, y: 1 });
      if (was && c.loaded && !was.loaded) this.chainRattle({ ...c.at, y: 4 });
      this.cranesBefore[i] = { lifts: c.lifts, loaded: c.loaded };
      const place = this.placement(c.at, 18);
      if (place.gain * c.motor > level) {
        level = place.gain * c.motor;
        pan = place.pan;
      }
    });
    const loop = this.loops.get('craneMotor')!;
    this.glide(loop.gain.gain, level > 0.02 ? level * 0.22 : 0, 0.25);
    this.glide(loop.pan.pan, pan, 0.1);
  }

  /** A works's hooter, a steam siren sounding for a few seconds, `late` s from now. */
  private hooter(at: Vec3, late: number, note: number): void {
    const length = 4 + Math.random() * 2.5;
    this.blast(at, note, length, 0.2, 160, late, [1, 1.26]);
  }

  /** A ship's horn: a steamer's deep one, or a drifter's. */
  shipsHorn(at: Vec3, small = false): void {
    const note = small ? 290 + Math.random() * 60 : 104 + Math.random() * 30;
    const blasts = Math.random() < 0.5 ? [2.4] : [1, 1];
    let t = 0;
    for (const length of blasts) {
      this.blast(at, note, length, small ? 0.14 : 0.3, small ? 60 : 110, t, [1, 1.01, 1.5]);
      t += length + 0.9;
    }
  }

  /** Steam through a horn: its reed's notes, rising as it speaks and sagging as it's shut off, and the breath in it. */
  private blast(at: Vec3, note: number, length: number, level: number, reference: number, late: number, chord: number[]): void {
    const out = this.output(at, 0.35, 0, reference);
    if (!out) return;
    const ctx = this.ctx!;
    const when = out.when + late;
    const end = when + length;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = note * 5;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.25);
    env.gain.setValueAtTime(level, end - 0.1);
    env.gain.linearRampToValueAtTime(0, end + 0.3);
    tone.connect(env).connect(out.input);
    for (const ratio of chord) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const f = note * ratio;
      osc.frequency.setValueAtTime(f * 0.9, when);
      osc.frequency.linearRampToValueAtTime(f, when + 0.3);
      osc.frequency.setValueAtTime(f, end - 0.05);
      osc.frequency.linearRampToValueAtTime(f * 0.88, end + 0.3);
      const part = ctx.createGain();
      part.gain.value = 0.5 / chord.length;
      osc.connect(part).connect(tone);
      osc.start(when);
      osc.stop(end + 0.35);
    }
    this.noiseBurst(out.input, when, [['bandpass', note * 6, 0.8]], level * 0.12, 0.2, length);
    this.runsTill(out.input, end + 0.35);
  }

  /** Gulls: one, or a few quarrelling, each cry falling away. */
  private gulls(at: Vec3): void {
    const out = this.output(at, 0.1, 0, 25);
    if (!out) return;
    const ctx = this.ctx!;
    const cries = 2 + Math.floor(Math.random() * 5);
    const pitch = 900 + Math.random() * 350;
    let t = out.when;
    for (let i = 0; i < cries; i++) {
      const length = 0.16 + Math.random() * 0.2;
      const f = pitch * (1 + 0.12 * Math.random());
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.85, t);
      osc.frequency.linearRampToValueAtTime(f * 1.25, t + length * 0.3);
      osc.frequency.linearRampToValueAtTime(f * 0.8, t + length);
      const throat = ctx.createBiquadFilter();
      throat.type = 'bandpass';
      throat.frequency.value = f * 1.9;
      throat.Q.value = 2.5;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.1, t + 0.03);
      env.gain.linearRampToValueAtTime(0, t + length);
      osc.connect(throat).connect(env).connect(out.input);
      osc.start(t);
      osc.stop(t + length + 0.02);
      this.runsTill(out.input, t + length);
      t += length + 0.05 + Math.random() * 0.2;
    }
  }

  /** A riveting hammer on a ship's plates: a burst as hard as a machine gun, ringing through her. */
  private riveting(at: Vec3): void {
    const out = this.output(at, 0.35, 0, 22);
    if (!out) return;
    const { input, when } = out;
    const pitch = 420 + Math.random() * 300;
    let t = when;
    for (let rivet = 1 + Math.floor(Math.random() * 3); rivet > 0; rivet--) {
      const blows = 12 + Math.floor(Math.random() * 14);
      for (let i = 0; i < blows; i++) {
        this.noiseBurst(input, t, [['bandpass', 2100, 1]], 0.14, 0.001, 0.03);
        if (i % 2 === 0) this.ring(input, t, pitch, 0.05, 0.12);
        t += 0.058;
      }
      t += 0.6 + Math.random() * 0.9;
    }
  }

  /** A load set down on the stones, its chains slackening. */
  private cargo(at: Vec3): void {
    const out = this.output(at, 0.2);
    if (!out) return;
    const { input, when } = out;
    this.noiseBurst(input, when, [['lowpass', 190, 0.9]], 0.9, 0.004, 0.28);
    this.noiseBurst(input, when + 0.02, [['bandpass', 620, 1.2]], 0.2, 0.002, 0.09);
    for (let t = 0.12; t < 0.5; t += 0.04 + Math.random() * 0.05) this.noiseBurst(input, when + t, [['bandpass', 2600 + Math.random() * 1500, 3]], 0.04, 0.001, 0.02);
  }

  /** A tub or a wagon of coal or stone tipped: the rush of it, and the last few lumps. */
  private tipping(at: Vec3): void {
    const out = this.output(at, 0.2, 0, 22);
    if (!out) return;
    const { input, when } = out;
    const length = 1.2 + Math.random() * 1.4;
    this.noiseBurst(input, when, [['bandpass', 520, 0.6], ['lowpass', 1800, 0.7]], 0.5, length * 0.25, length * 0.75);
    for (let i = 0; i < 10; i++) this.noiseBurst(input, when + length * (0.4 + Math.random() * 0.8), [['bandpass', 500 + Math.random() * 900, 1.5]], 0.14, 0.002, 0.05);
  }

  /** The cage sent up: the banksman's bell, and the winding engine gathering speed, running, and slowing. */
  private winding(at: Vec3): void {
    const out = this.output(at, 0.25, 0, 30);
    if (!out) return;
    const { input, when } = out;
    const raps = Math.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < raps; i++) {
      this.ring(input, when + i * 0.45, 1320, 0.07, 0.7);
      this.ring(input, when + i * 0.45, 3470, 0.025, 0.3);
    }
    let t = when + 2.2;
    const strokes = 34;
    for (let i = 0; i < strokes; i++) {
      // Slow away, quickest in the middle, and slowing into the top.
      const u = i / (strokes - 1);
      const gap = 0.72 - 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.02));
      this.noiseBurst(input, t, [['bandpass', 330, 0.9], ['lowpass', 1500, 0.7]], 0.34 * (1 - 0.5 * u), 0.015, Math.min(0.32, gap * 0.8));
      t += gap;
    }
  }

  /** A steam hammer: the forging struck five or six times, shaking the ground, and the steam let go after each. */
  private steamHammer(at: Vec3): void {
    const out = this.output(at, 0.3, 0, 35);
    if (!out) return;
    const { input, when } = out;
    const blows = 4 + Math.floor(Math.random() * 4);
    const gap = 0.85 + Math.random() * 0.35;
    for (let i = 0; i < blows; i++) {
      const t = when + i * gap;
      this.ring(input, t, 46, 0.9, 0.4, 'sine');
      this.noiseBurst(input, t, [['lowpass', 260, 0.8]], 0.8, 0.003, 0.22);
      this.ring(input, t, 510, 0.07, 0.22);
      this.noiseBurst(input, t + 0.12, [['highpass', 1500, 0.6]], 0.05, 0.05, 0.3);
    }
  }

  /** A carriage door slammed (or a wagon's door, heavier): the thud, and the latch. */
  private doorSlam(at: Vec3, echo: number, heavy = false): void {
    const out = this.output(at, echo);
    if (!out) return;
    const { input, when } = out;
    this.noiseBurst(input, when, [['lowpass', heavy ? 160 : 240, 0.9]], heavy ? 1 : 0.8, 0.003, heavy ? 0.3 : 0.18);
    this.ring(input, when, heavy ? 70 : 95, 0.25, 0.15, 'sine');
    this.noiseBurst(input, when + 0.01, [['bandpass', 2400, 2]], 0.15, 0.001, 0.03);
  }

  /** A porter's barrow, iron tyres rumbling over the flags, coming and going. */
  private barrow(at: Vec3): void {
    const out = this.output(at, 0.12);
    if (!out) return;
    const { input, when } = out;
    const length = 2 + Math.random() * 3;
    this.noiseBurst(input, when, [['bandpass', 380, 1.2], ['lowpass', 900, 0.7]], 0.22, length * 0.4, length * 0.6);
    // The tyres knocking over the joints between the flags.
    for (let t = 0.2; t < length; t += 0.25 + Math.random() * 0.25) this.noiseBurst(input, when + t, [['bandpass', 700, 1.5]], 0.08, 0.002, 0.05);
  }

  /** The guard's pea whistle: a shrill trill, warbling as the pea rattles. */
  private peaWhistle(at: Vec3): void {
    const out = this.output(at, 0.15);
    if (!out) return;
    const ctx = this.ctx!;
    const { input, when } = out;
    const blasts = Math.random() < 0.5 ? [0.7] : [0.25, 0.9];
    let t = when;
    for (const length of blasts) {
      const osc = ctx.createOscillator();
      osc.frequency.value = 2700 + Math.random() * 300;
      const warble = ctx.createOscillator();
      warble.frequency.value = 26 + Math.random() * 6;
      const depth = ctx.createGain();
      depth.gain.value = 0.5;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.05, t + 0.02);
      env.gain.setValueAtTime(0.05, t + length - 0.05);
      env.gain.linearRampToValueAtTime(0, t + length);
      // The warble swings the level, as the pea opens and closes the bore.
      const swing = ctx.createGain();
      swing.gain.value = 0.5;
      warble.connect(depth).connect(swing.gain);
      osc.connect(swing).connect(env).connect(input);
      for (const o of [osc, warble]) {
        o.start(t);
        o.stop(t + length + 0.05);
      }
      this.runsTill(input, t + length);
      t += length + 0.2;
    }
  }

  /** A fitter at work: a run of blows of a hammer on iron, ringing in the shed. */
  private hammering(at: Vec3): void {
    const out = this.output(at, 0.4);
    if (!out) return;
    const { input, when } = out;
    const blows = 3 + Math.floor(Math.random() * 6);
    const pitch = 900 + Math.random() * 1400;
    const gap = 0.45 + Math.random() * 0.25;
    for (let i = 0; i < blows; i++) {
      const t = when + i * gap * (0.9 + Math.random() * 0.2);
      this.noiseBurst(input, t, [['bandpass', 3000, 1.2]], 0.25, 0.001, 0.02);
      this.ring(input, t, pitch, 0.08, 0.25);
      this.ring(input, t, pitch * 2.76, 0.03, 0.12);
    }
  }

  /** A spanner or a bar dropped on the floor: a clang, and a bounce or two. */
  private droppedTool(at: Vec3): void {
    const out = this.output(at, 0.4);
    if (!out) return;
    const { input, when } = out;
    const pitch = 1200 + Math.random() * 1600;
    let t = when;
    let level = 0.12;
    for (let i = 0; i < 3; i++) {
      this.noiseBurst(input, t, [['bandpass', 3500, 1]], level * 1.5, 0.001, 0.02);
      this.ring(input, t, pitch, level, 0.4);
      this.ring(input, t, pitch * 1.59, level * 0.5, 0.25);
      t += 0.12 / (i + 1);
      level *= 0.45;
    }
  }

  /** A stabled engine blowing off at its safety valves: a roar that runs on, then stops. */
  private blowingOff(at: Vec3): void {
    const out = this.output(at, 0.3);
    if (!out) return;
    const { input, when } = out;
    const length = 4 + Math.random() * 6;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1100;
    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.value = 2600;
    peak.Q.value = 1.5;
    peak.gain.value = 6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(0.25, when + 0.15);
    env.gain.setValueAtTime(0.25, when + length - 0.5);
    env.gain.linearRampToValueAtTime(0, when + length);
    src.connect(hp).connect(peak).connect(env).connect(input);
    src.start(when, Math.random() * 1.5);
    src.stop(when + length + 0.1);
    this.runsTill(input, when + length);
  }

  /** A crane's chain running out over its sheave. */
  private chainRattle(at: Vec3): void {
    const out = this.output(at, 0.3);
    if (!out) return;
    const { input, when } = out;
    const length = 1 + Math.random() * 2;
    for (let t = 0; t < length; t += 0.03 + Math.random() * 0.03) {
      this.noiseBurst(input, when + t, [['bandpass', 2500 + Math.random() * 2000, 3]], 0.05, 0.001, 0.015);
    }
    this.ring(input, when + length, 600, 0.06, 0.3);
  }

  /** Set the continuous sounds for this frame. */
  update(
    engineAt: Vec3,
    state: {
      safety: boolean;
      blower: number;
      /** How hard the cylinder cocks are blowing, 0–1. */
      cocks: number;
      injectors: number;
      speed: number;
      whistle: boolean;
      /** The whistle's note, Hz. */
      whistleNote?: number;
      pressure: number;
      /** How fast the engine's wheels are spinning past the rail, m/s. */
      slip: number;
      /** Speed of the fastest skidding vehicle nearby, m/s. */
      skid: number;
    },
  ) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.tidy();
    const { gain, pan } = this.placement(engineAt);
    const set = (name: string, level: number, smoothing = 0.08) => {
      const loop = this.loops.get(name);
      if (!loop) return;
      this.glide(loop.gain.gain, level * gain, smoothing);
      this.glide(loop.pan.pan, pan, 0.05);
    };
    set('safety', state.safety ? 0.55 : 0, state.safety ? 0.05 : 0.25);
    set('blower', 0.12 * state.blower);
    set('cocks', 0.5 * state.cocks, 0.04);
    set('injector', 0.09 * state.injectors, 0.15);
    set('rumble', Math.min(0.5, Math.abs(state.speed) / 14) * 0.6, 0.2);
    set('slip', Math.min(1, Math.abs(state.slip) / 6) * 0.35, 0.05);
    set('skid', Math.min(1, Math.abs(state.skid) / 4) * 0.25, 0.04);

    this.whistle('player', engineAt, state.whistle, state.pressure, state.whistleNote ?? WHISTLE_NOTES.small);
  }
}

/** How many things happen in an interval, at random, when `mean` are expected. */
function poisson(mean: number): number {
  if (mean <= 0) return 0;
  let n = 0;
  let p = Math.exp(-mean);
  let sum = p;
  const u = Math.random();
  while (u > sum && n < 50) {
    n++;
    p *= mean / n;
    sum += p;
  }
  return n;
}
