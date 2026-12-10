import { createWhistle, townImpulse, type WhistleSound } from './Whistle';

/**
 * Procedural sound for the railway, built from noise and oscillators with
 * the Web Audio API: no recordings. One-shot sounds (chuffs, clanks,
 * clicks) are scheduled as they happen; continuous ones (safety valves,
 * blower, injectors, rumble, whistle) are loops whose level follows the
 * simulation. Everything is placed relative to the listener (the camera)
 * by distance and left/right pan.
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
}

const REFERENCE_DISTANCE = 15; // m at which a sound is at full level
/** A whistle carries: it's heard at full strength much further off. */
const WHISTLE_REFERENCE = 60;
/** The note of each engine's whistle, Hz: the small engine's shriller. */
export const WHISTLE_NOTES = { small: 790, big: 640 } as const;

export class Soundscape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private loops = new Map<string, Loop>();
  private whistles = new Map<string, WhistleSound>();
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

  /** Create the audio graph; call from a user gesture. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    compressor.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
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
    this.makeLoop('injector', [['bandpass', 2400, 6]], 1900);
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
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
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
  whistle(id: string, at: Vec3, open: boolean, pressure: number, note: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    let w = this.whistles.get(id);
    if (!w) {
      if (!open) return;
      w = createWhistle(ctx, this.noise, this.master, this.reverb, note);
      this.whistles.set(id, w);
    }
    const { gain, pan, distance } = this.placement(at, WHISTLE_REFERENCE);
    w.update(open, pressure, gain, pan, distance);
  }

  // ---- Building blocks ---------------------------------------------------------

  private output(at: Vec3): { input: GainNode; when: number } | null {
    const ctx = this.ctx;
    if (!ctx || this._muted) return null;
    const { gain, pan } = this.placement(at);
    if (gain < 0.02) return null;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.master);
    // A little of everything echoes; more of what's far off.
    const send = ctx.createGain();
    send.gain.value = 0.08 + 0.25 * (1 - gain);
    p.connect(send).connect(this.reverb);
    return { input: g, when: ctx.currentTime + 0.01 };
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
    src.start(when, Math.random() * 1.5, attack + decay + 0.05);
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
    osc.stop(when + decay + 0.05);
  }

  private makeLoop(name: string, filters: Array<[BiquadFilterType, number, number]>, toneHz?: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    let node: AudioNode = src;
    for (const [type, freq, q] of filters) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      node.connect(f);
      node = f;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    node.connect(gain);
    if (toneHz) {
      // The thin singing note of an injector picking up.
      const osc = ctx.createOscillator();
      osc.frequency.value = toneHz;
      const tone = ctx.createGain();
      tone.gain.value = 0.08;
      osc.connect(tone).connect(gain);
      osc.start();
    }
    gain.connect(pan).connect(this.master);
    src.start(0, Math.random() * 1.5);
    this.loops.set(name, { gain, pan, level: 0 });
  }

  // ---- Sounds ---------------------------------------------------------------------

  /** One exhaust beat. Strength about 0–1.5; speed in m/s shortens it. */
  chuff(at: Vec3, strength: number, speed: number): void {
    const out = this.output(at);
    if (!out || strength < 0.03) return;
    const decay = Math.max(0.1, 0.42 - Math.abs(speed) * 0.025) * (0.7 + 0.3 * Math.min(1, strength));
    const peak = 0.9 * Math.min(1.3, strength);
    this.noiseBurst(out.input, out.when, [['bandpass', 380 + 260 * Math.min(1, strength), 0.9], ['lowpass', 2200, 0.7]], peak, 0.012, decay);
    // The body of the beat: a soft low thump.
    this.ring(out.input, out.when, 70 + 20 * Math.random(), 0.35 * Math.min(1, strength), decay * 0.6, 'sine');
  }

  /** Buffers striking, or a coupling snatching tight. Speed in m/s. */
  clank(at: Vec3, speed: number, kind: 'buffer' | 'snatch'): void {
    const out = this.output(at);
    if (!out) return;
    const s = Math.min(1, speed / 1.5);
    const when = out.when;
    if (kind === 'buffer') {
      this.noiseBurst(out.input, when, [['lowpass', 380, 0.8]], 1.2 * s, 0.003, 0.18);
      for (const f of [173, 389, 611, 1047]) this.ring(out.input, when, f * (0.95 + Math.random() * 0.1), 0.18 * s, 0.25 + Math.random() * 0.3);
    } else {
      // Three links of chain snapping taut.
      for (let i = 0; i < 3; i++) {
        const t = when + i * 0.025;
        this.noiseBurst(out.input, t, [['bandpass', 1400 + 400 * i, 2]], 0.5 * s, 0.002, 0.06);
        this.ring(out.input, t, 820 + 230 * i, 0.12 * s, 0.12);
      }
    }
  }

  /** A wheel crossing a rail joint. */
  railJoint(at: Vec3, speed: number): void {
    const out = this.output(at);
    if (!out) return;
    const s = Math.min(1, Math.abs(speed) / 12);
    if (s < 0.02) return;
    this.noiseBurst(out.input, out.when, [['bandpass', 900, 1.2]], 0.35 * s, 0.002, 0.05);
    this.ring(out.input, out.when, 140, 0.15 * s, 0.05, 'sine');
  }

  /** The shovel: a scrape in the bunker then coal landing on the fire. */
  shovel(at: Vec3): void {
    const out = this.output(at);
    if (!out) return;
    this.noiseBurst(out.input, out.when, [['bandpass', 2600, 1.5]], 0.25, 0.15, 0.12);
    this.noiseBurst(out.input, out.when + 0.45, [['lowpass', 450, 0.8]], 0.5, 0.01, 0.25);
  }

  /** Set the continuous sounds for this frame. */
  update(
    engineAt: Vec3,
    state: {
      safety: boolean;
      blower: number;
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
    const now = ctx.currentTime;
    const { gain, pan } = this.placement(engineAt);
    const set = (name: string, level: number, smoothing = 0.08) => {
      const loop = this.loops.get(name);
      if (!loop) return;
      loop.gain.gain.setTargetAtTime(level * gain, now, smoothing);
      loop.pan.pan.setTargetAtTime(pan, now, 0.05);
    };
    set('safety', state.safety ? 0.55 : 0, state.safety ? 0.05 : 0.25);
    set('blower', 0.12 * state.blower);
    set('injector', 0.09 * state.injectors, 0.15);
    set('rumble', Math.min(0.5, Math.abs(state.speed) / 14) * 0.6, 0.2);
    set('slip', Math.min(1, Math.abs(state.slip) / 6) * 0.35, 0.05);
    set('skid', Math.min(1, Math.abs(state.skid) / 4) * 0.25, 0.04);

    this.whistle('player', engineAt, state.whistle, state.pressure, state.whistleNote ?? WHISTLE_NOTES.small);
  }
}
