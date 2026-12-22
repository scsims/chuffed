/**
 * Short sounds worked out once, as samples, instead of built from live
 * filters each time they're heard: raindrops and rail joints come by the
 * dozen every second, and a graph of nodes for each is more than the
 * browser's audio can keep up with.
 */

/** Add a burst of noise through a band-pass filter (two poles), dying away over `decay` s. */
function tick(out: Float32Array[], at: number, rate: number, freq: number, q: number, peak: number, decay: number, pans: number[], rise = 0.001): void {
  const w = (2 * Math.PI * Math.min(freq, rate * 0.45)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const [b0, a1, a2] = [alpha / a0, (-2 * Math.cos(w)) / a0, (1 - alpha) / a0];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  const attack = rise * rate;
  // Down to nothing (−80 dB) by the end.
  const fall = Math.exp(-9.2 / (decay * rate));
  let level = peak;
  const length = Math.ceil(attack + decay * rate);
  const n = out[0]!.length;
  for (let i = 0; i < length; i++) {
    const x = Math.random() * 2 - 1;
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    if (i > attack) level *= fall;
    const s = y * level * Math.min(1, i / attack);
    out.forEach((ch, c) => (ch[(at + i) % n]! += s * pans[c]!));
  }
}

/** Add a ringing note, dying away over `decay` s, and coming up to its full strength over `rise` s. */
function ring(out: Float32Array[], at: number, rate: number, freq: number, peak: number, decay: number, pans: number[], rise = 0): void {
  const fall = Math.exp(-9.2 / (decay * rate));
  let level = peak;
  const n = out[0]!.length;
  for (let i = 0; i < decay * rate; i++) {
    const s = Math.sin((2 * Math.PI * freq * i) / rate) * level * (rise ? Math.min(1, i / (rise * rate)) : 1);
    level *= fall;
    out.forEach((ch, c) => (ch[(at + i) % n]! += s * pans[c]!));
  }
}

/** Equal-power left and right levels for a pan of −1 to 1. */
const spread = (pan: number) => [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];

/** Raindrops, `perSecond` of them at random, over `seconds`, joining up end to end: on the ground close by, or on a cab's steel roof. */
export function raindrops(ctx: BaseAudioContext, seconds: number, perSecond: number, onRoof: boolean): AudioBuffer {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, Math.floor(seconds * rate), rate);
  const out = [buffer.getChannelData(0), buffer.getChannelData(1)];
  for (let i = 0; i < seconds * perSecond; i++) {
    const at = Math.floor(Math.random() * out[0]!.length);
    const loud = Math.random() ** 2;
    if (onRoof) {
      // A tick on sheet steel: a click, and a short ring from the roof.
      const pans = spread((Math.random() - 0.5) * 0.8);
      tick(out, at, rate, 3000 + Math.random() * 2500, 1.5, 0.05 + 0.12 * loud, 0.012, pans);
      ring(out, at, rate, 900 + Math.random() * 900, 0.015 + 0.04 * loud, 0.05, pans);
    } else {
      tick(out, at, rate, 2500 + Math.random() * 5000, 1.2, 0.02 + 0.07 * loud, 0.006 + Math.random() * 0.012, spread((Math.random() - 0.5) * 1.8));
    }
  }
  return buffer;
}

/**
 * A wheel knocking over a rail joint, at full strength: off the end of one
 * rail and on to the next, the rail's knock over the thud of the sleepers.
 * Too much of the high of it is a hiss, and too little is lost in a cab; the
 * middle notes are what a phone's loudspeaker can manage of the thud.
 */
export function railJointClip(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(0.2 * rate), rate);
  const data = buffer.getChannelData(0);
  const out = [data];
  const pitch = 0.94 + Math.random() * 0.12;
  const second = Math.floor(0.011 * rate);
  tick(out, 0, rate, 1100 * pitch, 1.4, 0.2, 0.035, [1], 0.004);
  tick(out, second, rate, 720 * pitch, 1.6, 0.85, 0.06, [1], 0.004);
  for (const [freq, peak, decay] of [[112, 0.16, 0.12], [205, 0.13, 0.11], [390, 0.12, 0.08], [730, 0.09, 0.07], [1730, 0.018, 0.08]] as const) ring(out, second, rate, freq * pitch, peak, decay, [1], 0.004);
  // Each as loud as the next, whatever the noise in it came to.
  const most = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < data.length; i++) data[i]! *= 0.36 / most;
  return buffer;
}

/** An iron bridge struck by a wheel: the deep notes of its girders, dying slowly, and the plates' rattle over them. */
export function girderClip(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(1.3 * rate), rate);
  const out = [buffer.getChannelData(0)];
  const pitch = 0.92 + Math.random() * 0.16;
  // (The upper ones too, or there'd be nothing to hear of it from small loudspeakers.)
  for (const [freq, peak, decay] of [[49, 0.34, 1.25], [83, 0.3, 1.1], [127, 0.2, 0.9], [211, 0.1, 0.7], [347, 0.05, 0.45], [566, 0.025, 0.3]] as const) ring(out, 0, rate, freq * pitch, peak, decay, [1]);
  tick(out, 0, rate, 260, 0.8, 0.6, 0.15, [1]);
  return buffer;
}

// ---- Machinery -------------------------------------------------------------------------

export type MachineLoop = 'looms' | 'screens' | 'crushing' | 'turbines' | 'blast' | 'shafting' | 'steamEngine' | 'craneMotor' | 'water' | 'girders';

/** How long each runs before it comes round again, s. Whole numbers, so that steady notes join up. */
const SECONDS: Record<MachineLoop, number> = { looms: 4, screens: 4, crushing: 4, turbines: 2, blast: 6, shafting: 4, steamEngine: 6, craneMotor: 2, water: 7, girders: 4 };

/** Noise through a low-pass (one pole, twice), its level set by `level` of the time through the clip 0–1, its ends run together. */
function roar(out: Float32Array, rate: number, freq: number, peak: number, level: (t: number) => number = () => 1): void {
  const k = 1 - Math.exp((-2 * Math.PI * freq) / rate);
  const n = out.length;
  const join = Math.min(n, Math.floor(rate * 0.3));
  const made = new Float32Array(n + join);
  let [a, b] = [0, 0];
  for (let i = 0; i < made.length; i++) {
    a += k * (Math.random() * 2 - 1 - a);
    b += k * (a - b);
    made[i] = b;
  }
  // (What the filter takes away, given back.)
  const gain = peak / Math.sqrt(k / 2 + 0.0005);
  for (let i = 0; i < n; i++) {
    const t = i / join;
    const s = i < join ? made[i]! * Math.sqrt(t) + made[n + i]! * Math.sqrt(1 - t) : made[i]!;
    out[i]! += s * gain * level(i / n);
  }
}

/** A steady note and its overtones; `freq` in whole turns to the second, so it joins up. */
function hum(out: Float32Array, rate: number, freq: number, levels: number[]): void {
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let h = 0; h < levels.length; h++) s += levels[h]! * Math.sin((2 * Math.PI * freq * (h + 1) * i) / rate);
    out[i]! += s;
  }
}

/** The steady noise of machinery, to be played round and round, all at about the same loudness. */
export function machineClip(ctx: BaseAudioContext, kind: MachineLoop): AudioBuffer {
  const rate = ctx.sampleRate;
  const seconds = SECONDS[kind];
  const buffer = ctx.createBuffer(1, seconds * rate, rate);
  const out = buffer.getChannelData(0);
  const ch = [out];
  const at = (t: number) => Math.floor((((t % seconds) + seconds) % seconds) * rate);
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const turns = (perSecond: number, t: number) => Math.sin(2 * Math.PI * perSecond * seconds * t);
  switch (kind) {
    case 'looms':
      // A shed full of looms through the wall: each throwing its shuttle three times a second, none of them together.
      for (let loom = 0; loom < 36; loom++) {
        const picks = Math.round(seconds * rnd(2.9, 3.6));
        const start = rnd(0, seconds);
        const pitch = rnd(420, 1500);
        const loud = rnd(0.05, 0.16);
        for (let k = 0; k < picks; k++) tick(ch, at(start + (k * seconds) / picks), rate, pitch, 1.6, loud, 0.045, [1]);
      }
      roar(out, rate, 260, 0.05);
      break;
    case 'screens':
      // Coal jigged over the bars, five strokes a second, and falling into wagons.
      roar(out, rate, 420, 0.13, (t) => 0.55 + 0.45 * turns(5, t));
      for (let k = 0; k < seconds * 110; k++) tick(ch, at(rnd(0, seconds)), rate, rnd(350, 1900), 1.8, rnd(0.02, 0.13), rnd(0.012, 0.04), [1]);
      for (let k = 0; k < seconds * 5; k++) ring(ch, at(k / 5), rate, 118, 0.05, 0.12, [1]);
      break;
    case 'crushing':
      // The jaws' heavy grumble, and stone cracking between them.
      roar(out, rate, 170, 0.24, (t) => 0.6 + 0.4 * turns(2.5, t));
      for (let k = 0; k < seconds * 14; k++) tick(ch, at(rnd(0, seconds)), rate, rnd(250, 1100), 1.4, rnd(0.06, 0.3), rnd(0.02, 0.07), [1]);
      break;
    case 'turbines':
      // The alternators' hum at fifty cycles and its harmonics, the thin whine of the sets over it, and air.
      hum(out, rate, 50, [0.05, 0.1, 0.02, 0.05, 0, 0.025]);
      hum(out, rate, 1180, [0.006]);
      hum(out, rate, 1483, [0.004]);
      roar(out, rate, 500, 0.05);
      break;
    case 'blast':
      // The blast going in at the tuyeres: a great steady roar, breathing a little.
      roar(out, rate, 330, 0.15, (t) => 0.85 + 0.15 * turns(0.5, t));
      roar(out, rate, 1500, 0.04);
      break;
    case 'shafting':
      // Belts slapping on their pulleys, and the shafts' rumble.
      roar(out, rate, 200, 0.12);
      for (const [per, pitch, loud] of [[2.25, 190, 0.22], [3.5, 310, 0.12], [5.25, 240, 0.08]] as const) {
        const n = Math.round(seconds * per);
        for (let k = 0; k < n; k++) tick(ch, at((k * seconds) / n), rate, pitch, 1, loud, 0.07, [1]);
      }
      break;
    case 'steamEngine':
      // A mill or pumping engine at a stroke a second: the soft exhaust of each, and the valve gear's click.
      for (let k = 0; k < seconds * 2; k++) {
        const t = k / 2;
        for (let j = 0; j < 5; j++) tick(ch, at(t + j * 0.02), rate, 300 + 60 * j, 0.6, 0.2 - j * 0.03, 0.2, [1]);
        ring(ch, at(t + 0.21), rate, k % 2 ? 940 : 1030, 0.02, 0.08, [1]);
      }
      roar(out, rate, 130, 0.08);
      break;
    case 'craneMotor':
      // Electric: the motor's growl, and its spur gears' teeth.
      hum(out, rate, 92, [0.09, 0.07, 0.05, 0.03, 0.025, 0.015]);
      hum(out, rate, 644, [0.03, 0.012]);
      roar(out, rate, 900, 0.03);
      break;
    case 'girders':
      // A train on an iron bridge: its girders kept ringing on their own deep notes, and the roar of it underneath.
      for (const [freq, loud] of [[49, 0.5], [73, 0.45], [98, 0.4], [146, 0.25], [220, 0.12]] as const) {
        for (let k = 0; k < seconds * 6; k++) tick(ch, at(rnd(0, seconds)), rate, freq * rnd(0.985, 1.015), 14, rnd(0.4, 1) * loud * 3, 0.7, [1]);
      }
      roar(out, rate, 110, 0.1);
      roar(out, rate, 480, 0.025);
      break;
    case 'water':
      // Lapping under a quay: slow slops and their trickle back.
      for (let k = 0; k < 9; k++) {
        const t = rnd(0, seconds);
        for (let j = 0; j < 14; j++) tick(ch, at(t + j * rnd(0.02, 0.05)), rate, rnd(300, 900), 2.2, 0.12 * Math.sin((Math.PI * (j + 1)) / 15), 0.09, [1]);
      }
      roar(out, rate, 350, 0.02);
      break;
  }
  // All to the same loudness: how loud each is heard is for whoever plays them.
  const loud = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / out.length);
  for (let i = 0; i < out.length; i++) out[i]! *= 0.1 / loud;
  return buffer;
}
