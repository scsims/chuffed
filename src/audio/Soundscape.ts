import { raindrops, railJointClip } from './clips';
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
/** Sounds are timed this far ahead of the picture, s: room to put each beat where it falls, not where the frame does. */
const LEAD = 0.06;
/** A whistle's nodes are kept this long after it shuts, s. */
const WHISTLE_IDLE = 3;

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
/** A whistle carries: it's heard at full strength much further off. */
const WHISTLE_REFERENCE = 60;
/** The note of each engine's whistle, Hz: the small engine's shriller. (Each engine's own is in its spec, `traction.whistle`.) */
export const WHISTLE_NOTES = { small: 790, big: 640 } as const;

export class Soundscape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private loops = new Map<string, Loop>();
  private whistles = new Map<string, { sound: WhistleSound; lastOpen: number }>();
  private voices: Voice[] = [];
  private readonly voiceOf = new WeakMap<AudioNode, Voice>();
  /** What each level's been set towards, so it's only set again when that changes. */
  private readonly targets = new WeakMap<AudioParam, number>();
  private joints: AudioBuffer[] = [];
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

  /** Create the audio graph; call from a user gesture. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    // A little more in hand than the least it can do: nobody plays this by ear.
    const ctx = new AudioContext({ latencyHint: 0.04 });
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    this.out = ctx.createGain();
    this.out.gain.value = this._muted ? 0 : 1;
    compressor.connect(this.out).connect(ctx.destination);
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
    this.joints = [0, 1, 2, 3].map(() => railJointClip(ctx));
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

  /** Take out what's finished: called every frame. */
  private tidy(): void {
    const now = this.ctx!.currentTime;
    this.voices = this.voices.filter((v) => {
      if (v.until > now) return true;
      for (const n of v.nodes) n.disconnect();
      return false;
    });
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
    param.setTargetAtTime(target, this.ctx!.currentTime, smoothing);
  }

  // ---- Building blocks ---------------------------------------------------------

  /** A way out for one sound, or null if it wouldn't be heard. `ago` is how long before this frame it happened, s. */
  private output(at: Vec3, echo = 0, ago = 0): { input: GainNode; when: number } | null {
    const ctx = this.ctx;
    if (!ctx || this._muted) return null;
    const { gain, pan } = this.placement(at);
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
    return { input: g, when: Math.max(ctx.currentTime + 0.003, this.clock() + LEAD - ago) };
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
    src.buffer = this.noise;
    src.loop = true;
    let node: AudioNode = src;
    for (const [type, freq, q, boost] of filters) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      if (boost !== undefined) f.gain.value = boost;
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
    gain.connect(pan).connect(to);
    src.start(0, Math.random() * 1.5);
    this.loops.set(name, { gain, pan, level: 0 });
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
    const s = Math.min(1, Math.abs(speed) / 12);
    if (s < 0.02) return;
    const out = this.output(at);
    if (!out) return;
    out.input.gain.value *= s;
    const src = this.ctx!.createBufferSource();
    src.buffer = this.joints[Math.floor(Math.random() * this.joints.length)]!;
    src.connect(out.input);
    src.start(out.when);
    this.runsTill(out.input, out.when + src.buffer.duration);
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
