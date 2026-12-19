import { fbm, noise, smoothstep } from './relief';
import { COUNTRY_REACH, CUTTING_HALF_WIDTH, CUTTING_SLOPE, EMBANKMENT_HALF_WIDTH, EMBANKMENT_SLOPE, TUNNEL_COVER, type LineFrame } from './terrain';

/**
 * Where a branch goes over the hills: up a dale, over the summit at its head
 * and down another. The line climbs with the dale's floor, in a cutting
 * where the ground comes up and on a bank where it falls away; a fell rises
 * on one side, and on the other the ground drops to a beck before it rises.
 *
 * Each side of the summit has a work of its own. On one, a side valley comes
 * down off the fell to the beck, and the line crosses it on a stone viaduct,
 * a stream running under the middle arch. On the other a shoulder of the
 * fell comes right down across the line, which tunnels through it, the beck
 * finding its way round the end.
 */
export interface Upland {
  /** Along the line, chainage. */
  c0: number;
  c1: number;
  /** The summit, half way over, and the fell it's named for. */
  summit: number;
  name: string;
  /** The beck's side of the line: 1 to its left (north), -1 to its right. */
  beck: 1 | -1;
  /** How high the fells stand over the line, each side, m. */
  fells: { left: number; right: number };
  /** The viaduct: its middle, end to end, chainage, and its arches. */
  viaduct: { mid: number; c0: number; c1: number; arches: number };
  /** The fell's shoulder across the line: its middle, how far it reaches either way along it, and its height over the rails, m. */
  shoulder: { mid: number; half: number; height: number };
  seed: number;
}

/** The viaduct's arches, middle of pier to middle of pier, m. */
export const ARCH_PITCH = 14;

/** The upland's ground comes up from the valley floor in this distance at either end, m. */
const FADE = 700;
/** How far the ground at the line wanders above and below its rails, m. */
const SWELL = 9;
/** The becks rise this far either side of the summit, and are led away under the fields this far from the upland's ends, m. */
const SPRING = 200;
const CULVERT = 450;
/** A beck's bed, half its width, and where its banks top out, m from its middle; and their height over the bed. */
export const BED = 1.5;
export const BANK = 2.7;
export const BECK_BANK = 1;
/** The water's depth, and the half width it lies across, m. */
export const BECK_DEPTH = 0.28;
export const BECK_HALF = 2;
/** The side valley's stream rises this far up the fell from the line, m. */
const STREAM_HEAD = 380;
/** The beck's bed where the side stream joins it, and where it's led away, above the valley floor, m. */
const JOINS = 3;
const ENDS = 0.9;

const FELLS = ['Harrop Fell', 'Cold Moor', 'Raven Fell', 'Whin Moor', 'Thorny Fell', 'Gale Moor', 'Blackthwaite Fell', 'Hagg Moor', 'Windy Fell', 'Ling Moor'];

export function planUpland([c0, c1]: [number, number], rng: () => number): Upland {
  const r = (a: number, b: number) => a + rng() * (b - a);
  const beck = rng() < 0.5 ? 1 : -1;
  const fells = { left: r(55, 115), right: r(55, 115) };
  const seed = Math.floor(rng() * 1e6);
  const summit = (c0 + c1) / 2;
  const way = rng() < 0.5 ? 1 : -1;
  // An odd number of arches, so that the stream has the middle one.
  const arches = rng() < 0.5 ? 11 : 13;
  const mid = summit + way * r(680, 820);
  return {
    c0,
    c1,
    summit,
    name: FELLS[Math.floor(rng() * FELLS.length)]!,
    beck,
    fells,
    viaduct: { mid, c0: mid - (arches * ARCH_PITCH) / 2, c1: mid + (arches * ARCH_PITCH) / 2, arches },
    shoulder: { mid: summit - way * r(640, 860), half: r(240, 290), height: r(28, 34) },
    seed,
  };
}

/** Running water: its bed's height at a point, and how far off its middle that is, m. */
export interface Water {
  e: number;
  bed: number;
}

/** A smooth lesser of two heights, rounding the corner between them by about `k`. */
const lesser = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

/** An upland's ground, its becks and its works, worked out in the line's own frame: c along it, t north of it. */
export class Dale {
  /** The tunnel through the fell's shoulder, portal to portal. */
  readonly tunnel: { c0: number; c1: number };

  constructor(
    readonly plan: Upland,
    readonly line: LineFrame,
  ) {
    const { mid, half } = plan.shoulder;
    let [c0, c1] = [Infinity, -Infinity];
    for (let c = Math.ceil((mid - half) / 5) * 5; c <= mid + half; c += 5) {
      if (this.natural(c, 0, line.at(c)) - line.at(c).y <= TUNNEL_COVER) continue;
      c0 = Math.min(c0, c);
      c1 = Math.max(c1, c);
    }
    this.tunnel = { c0, c1 };
  }

  /** The stretches of beck, one down each side of the summit, from spring to culvert. */
  get becks(): Array<{ from: number; to: number }> {
    const { c0, c1, summit } = this.plan;
    return [
      { from: summit - SPRING - 1, to: c0 + CULVERT + 1 },
      { from: summit + SPRING + 1, to: c1 - CULVERT - 1 },
    ];
  }

  hasBeck(c: number): boolean {
    const { c0, c1, summit } = this.plan;
    return c >= c0 + CULVERT && c <= c1 - CULVERT && Math.abs(c - summit) >= SPRING;
  }

  inTunnel(c: number): boolean {
    return c >= this.tunnel.c0 && c <= this.tunnel.c1;
  }

  onViaduct(c: number): boolean {
    return c > this.plan.viaduct.c0 && c < this.plan.viaduct.c1;
  }

  /** How far off the line the beck runs, m. */
  beckOff(c: number): number {
    const { seed, shoulder } = this.plan;
    return 98 + 24 * noise(c / 260, seed * 0.01 + 5) + 5 * noise(c / 55, seed * 0.01 + 6) + 38 * (1 - smoothstep(shoulder.half * 0.35, shoulder.half + 160, Math.abs(c - shoulder.mid)));
  }

  /** The beck's bed's height: downhill all the way from its spring. */
  beckBed(c: number): number {
    const { c0, c1, summit, viaduct } = this.plan;
    const down = (at: number) => {
      const rails = this.line.at(at).y;
      return rails - Math.min(11, 0.55 * rails);
    };
    const way = Math.sign(c - summit) || 1;
    if (way !== Math.sign(viaduct.mid - summit)) return Math.max(ENDS, down(c));
    // Quickly down to the foot of the side valley, then gently on to the fields.
    const s = Math.abs(c - summit);
    const join = Math.abs(viaduct.mid - summit);
    const end = (c1 - c0) / 2 - CULVERT;
    const spring = down(summit + way * SPRING);
    if (s < join) return JOINS + (spring - JOINS) * (1 - (s - SPRING) / (join - SPRING)) ** 1.25;
    return Math.max(ENDS, JOINS + ((ENDS - JOINS) * (s - join)) / (end - join));
  }

  /** The side valley's stream: how far along the line from the viaduct's middle it runs, r m off the line towards the fell (negative: towards the beck). */
  streamAt(r: number): number {
    return this.plan.viaduct.mid + 13 * noise(r / 70, this.plan.seed * 0.01 + 9) * smoothstep(8, 60, Math.abs(r));
  }

  /** A place along the line moved to run with the stream near it, r m off the line, and left where it is further off: for drawing the ground along its banks. */
  withStream(c: number, r: number): number {
    const off = Math.abs(c - this.plan.viaduct.mid);
    return off > 32 ? c : c + (this.streamAt(r) - this.plan.viaduct.mid) * (1 - smoothstep(5, 32, off));
  }

  streamBed(r: number): number {
    const { mid } = this.plan.viaduct;
    return this.beckBed(mid) + 0.012 * (Math.min(r, 30) + this.beckOff(mid)) + 0.16 * Math.max(0, r - 30);
  }

  get streamHead(): number {
    return STREAM_HEAD;
  }

  /** The running water nearest a place, if any's near. */
  water(c: number, t: number): Water | null {
    const { beck, viaduct } = this.plan;
    const r = -t * beck;
    let best: Water | null = null;
    if (r < 0 && this.hasBeck(c)) {
      // Across the beck, where it runs at a slant to the line.
      const slope = (this.beckOff(c + 4) - this.beckOff(c - 4)) / 8;
      const e = Math.abs(-r - this.beckOff(c)) / Math.hypot(1, slope);
      if (e < 60) best = { e, bed: this.beckBed(c) };
    }
    if (Math.abs(c - viaduct.mid) < 90 && r < STREAM_HEAD && r > -this.beckOff(viaduct.mid)) {
      const slope = (this.streamAt(r + 4) - this.streamAt(r - 4)) / 8;
      const e = Math.abs(c - this.streamAt(r)) / Math.hypot(1, slope);
      if (e < 60 && (!best || e < best.e)) best = { e, bed: this.streamBed(r) };
    }
    return best;
  }

  /** Whether the ground here's drawn with the beck or the side stream, as finely as they need, and not with the fields. */
  byWater(c: number, t: number): boolean {
    const { c0, c1, beck, summit, viaduct } = this.plan;
    const r = -t * beck;
    if (r < 0) return c > c0 + CULVERT - 10 && c < c1 - CULVERT + 10 && Math.abs(c - summit) > SPRING - 10 && -r < this.beckOff(c) + 18;
    return r < STREAM_HEAD - 5 && Math.abs(c - this.streamAt(r)) < 18 && Math.abs(c - viaduct.mid) < 60;
  }

  /** The ground before the railway and the running water cut it. */
  private natural(c: number, t: number, at: { x: number; z: number }): number {
    const k = this.plan;
    const w = smoothstep(k.c0, k.c0 + FADE, c) * (1 - smoothstep(k.c1 - FADE, k.c1, c));
    const rails = this.line.at(c).y - 0.3;
    const d = Math.abs(t);
    const side = t >= 0 ? 1 : -1;
    const wander = (i: number, over: number) => noise(c / over + i * 17.3, k.seed * 0.001 + i);
    const v = k.viaduct;
    const span = (v.c1 - v.c0) / 2;
    const u = (c - k.shoulder.mid) / k.shoulder.half;
    // The dale's floor, coming up over the rails and falling away under them; steady by the works.
    const steady = smoothstep(span + 10, span + 120, Math.abs(c - v.mid)) * smoothstep(0.6, 1.3, Math.abs(u));
    let h = rails + SWELL * wander(0, 230) * steady;
    // The shoulder of the fell across the line.
    if (Math.abs(u) < 1) h += k.shoulder.height * Math.cos((Math.PI / 2) * u) ** 3;
    // Up the fell from near the line; on the beck's side, from beyond it.
    const beck = side === k.beck;
    const off = beck ? this.beckOff(c) : 0;
    const fell = side > 0 ? k.fells.left : k.fells.right;
    const foot = (beck ? off + 28 : 24) + 16 * wander(side > 0 ? 1 : 2, 600);
    h += fell * (1 + 0.35 * wander(side > 0 ? 3 : 4, 900)) * smoothstep(foot, foot + 280, d) * (1 - smoothstep(COUNTRY_REACH - 400, COUNTRY_REACH, d));
    h = Math.max(0, w * h * (1 + 0.05 * fbm(at.x, at.z)));
    if (beck) {
      // Down to the beck, and up from it.
      const [b0, b1] = [k.c0 + CULVERT, k.c1 - CULVERT];
      const runs = smoothstep(b0 - 110, b0 - 10, c) * (1 - smoothstep(b1 + 10, b1 + 110, c)) * smoothstep(SPRING - 130, SPRING - 10, Math.abs(c - k.summit));
      const near = smoothstep(16, off - 20, d) * (1 - smoothstep(off + 20, off + 100, d)) * runs;
      if (near > 0) h += (this.beckBed(Math.abs(c - k.summit) < SPRING ? k.summit + (c < k.summit ? -SPRING : SPRING) : c) + BECK_BANK - h) * near;
    }
    // The side valley, from up on the fell down to the beck: as deep under the rails as the viaduct's tall.
    const r = -t * k.beck;
    const along = Math.abs(c - v.mid);
    if (along < 420 && r < STREAM_HEAD + 250) {
      const e = Math.abs(c - this.streamAt(r));
      const deep = rails - 1.3 - (this.streamBed(0) + BECK_BANK);
      const valley = this.streamBed(r) + BECK_BANK + deep * Math.max(0, (e - 5) / (span - 5)) ** 1.35 + 0.5 * Math.max(0, r - STREAM_HEAD) + 0.8 * Math.max(0, -r - this.beckOff(v.mid));
      h = lesser(h, valley, 4);
    }
    return h * (1 - smoothstep(COUNTRY_REACH - 150, COUNTRY_REACH, d));
  }

  /** The ground's height: cut and banked for the line, and for the running water. 0 off its ends. */
  heightAt(x: number, z: number): number {
    const f = this.line.locate(x, z);
    const { c0, c1, viaduct } = this.plan;
    if (!f || f.c <= c0 || f.c >= c1) return 0;
    let h = this.natural(f.c, f.t, { x, z });
    const water = this.water(f.c, f.t);
    if (water) h = Math.min(h, water.bed + (BECK_BANK * Math.max(0, water.e - BED)) / (BANK - BED));
    // Over the tunnel the fell's whole.
    if (this.inTunnel(f.c)) return h;
    // The railway's bank, where it's above the ground (sloping down under the viaduct's ends); its cutting, where it's below.
    const d = Math.abs(f.t);
    const rails = this.line.at(f.c).y - 0.3;
    const top = rails - (this.onViaduct(f.c) ? Math.min(f.c - viaduct.c0, viaduct.c1 - f.c) / EMBANKMENT_SLOPE : 0);
    h = Math.max(h, top - Math.max(0, d - EMBANKMENT_HALF_WIDTH) / EMBANKMENT_SLOPE);
    return Math.min(h, rails + Math.max(0, d - CUTTING_HALF_WIDTH) / CUTTING_SLOPE);
  }
}
