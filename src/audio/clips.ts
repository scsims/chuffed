/**
 * Short sounds worked out once, as samples, instead of built from live
 * filters each time they're heard: raindrops and rail joints come by the
 * dozen every second, and a graph of nodes for each is more than the
 * browser's audio can keep up with.
 */

/** Add a burst of noise through a band-pass filter (two poles), dying away over `decay` s. */
function tick(out: Float32Array[], at: number, rate: number, freq: number, q: number, peak: number, decay: number, pans: number[]): void {
  const w = (2 * Math.PI * Math.min(freq, rate * 0.45)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const [b0, a1, a2] = [alpha / a0, (-2 * Math.cos(w)) / a0, (1 - alpha) / a0];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  const attack = 0.001 * rate;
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

/** Add a ringing note, dying away over `decay` s. */
function ring(out: Float32Array[], at: number, rate: number, freq: number, peak: number, decay: number, pans: number[]): void {
  const fall = Math.exp(-9.2 / (decay * rate));
  let level = peak;
  const n = out[0]!.length;
  for (let i = 0; i < decay * rate; i++) {
    const s = Math.sin((2 * Math.PI * freq * i) / rate) * level;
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

/** A wheel knocking over a rail joint, at full strength. */
export function railJointClip(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(0.06 * rate), rate);
  const out = [buffer.getChannelData(0)];
  tick(out, 0, rate, 860 + Math.random() * 80, 1.2, 0.35, 0.05, [1]);
  ring(out, 0, rate, 140, 0.15, 0.05, [1]);
  return buffer;
}
