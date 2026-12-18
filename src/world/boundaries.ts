import type { City, DistrictKind, Vec2 } from './city';
import { sampleTrack } from './index';
import type { Network } from './network';
import { TRACK_SPACING } from './network';
import { mulberry32, type Rng } from './random';

/**
 * The railway's boundary. By law the line had to be fenced off from the
 * public all along, and the companies did it in whatever suited the
 * neighbourhood: concrete posts and wire across open ground (the LMS cast
 * its own), timber post-and-rail and dry-stone walls in the hills, brick
 * walls along the town's back streets, spear-topped iron railings where
 * the better-off lived, old sleepers stood on end and corrugated iron
 * round the works and the yards. Viaducts and platforms are walled
 * already, and the docks have an estate of their own.
 *
 * Each side of the line the boundary follows the edge of the railway's
 * land, a few metres beyond its outermost track or building (the signal
 * boxes among them), out round the yards (with a gate on to the cart road) and along the top of the
 * cuttings.
 */

export type BoundaryStyle = 'postAndWire' | 'postAndRail' | 'railings' | 'brickWall' | 'stoneWall' | 'sleeperFence' | 'paling' | 'corrugated';

export interface BoundaryPoint {
  x: number;
  y: number;
  z: number;
}

export interface BoundaryRun {
  style: BoundaryStyle;
  /** North (+1) or south (−1) of the line. */
  side: 1 | -1;
  points: BoundaryPoint[];
}

export interface BoundaryGate {
  /** The middle of the opening, the way the boundary runs there, and how wide. */
  x: number;
  y: number;
  z: number;
  angle: number;
  width: number;
}

export interface Boundaries {
  runs: BoundaryRun[];
  gates: BoundaryGate[];
}

/** Height and the like for each style, for the renderer and the tests. */
export const BOUNDARY_HEIGHT: Record<BoundaryStyle, number> = {
  postAndWire: 1.4,
  postAndRail: 1.25,
  railings: 1.7,
  brickWall: 2.1,
  stoneWall: 1.35,
  sleeperFence: 2.0,
  paling: 1.8,
  corrugated: 2.2,
};

const HALF = TRACK_SPACING / 2;
/** Chainage between the boundary's points, m. */
const STEP = 5;
/** From the outermost track or railway building to the boundary, m. */
const MARGIN = 4;
/** Railway ground reaching further out than this is an estate of its own (the docks): no boundary there, m. */
const ESTATE = 45;
/** From a signal box's middle out round its stairs and walkway, m. */
const BOX_REACH = 6.5;
/** Below this formation height the line is on the ground; above, a viaduct's walls fence it, m. */
const ON_GROUND = 0.3;
/** Each style holds for at least this far along before the neighbourhood may change it, m. */
const RUN_MIN = 60;
/** Even in one neighbourhood the boundary changes with whose land is next door: every so far, m. */
const PROPERTY: [number, number] = [120, 380];

type Context = 'yard' | 'terminus' | 'hill' | DistrictKind | 'open';

/** The styles a context may use, with weights. */
const STYLES: Record<Context, Array<[BoundaryStyle, number]>> = {
  yard: [
    ['sleeperFence', 0.6],
    ['brickWall', 0.25],
    ['corrugated', 0.15],
  ],
  terminus: [['brickWall', 1]],
  hill: [
    ['stoneWall', 0.6],
    ['postAndRail', 0.4],
  ],
  centre: [
    ['brickWall', 0.8],
    ['railings', 0.2],
  ],
  tenements: [
    ['brickWall', 0.6],
    ['postAndWire', 0.2],
    ['sleeperFence', 0.2],
  ],
  terraces: [
    ['brickWall', 0.45],
    ['paling', 0.25],
    ['postAndWire', 0.3],
  ],
  industrial: [
    ['brickWall', 0.3],
    ['postAndWire', 0.25],
    ['sleeperFence', 0.25],
    ['corrugated', 0.2],
  ],
  villas: [
    ['railings', 0.45],
    ['paling', 0.3],
    ['postAndWire', 0.25],
  ],
  open: [
    ['postAndWire', 0.8],
    ['postAndRail', 0.2],
  ],
};

function weighted(rng: Rng, list: Array<[BoundaryStyle, number]>): BoundaryStyle {
  const total = list.reduce((n, [, w]) => n + w, 0);
  let r = rng() * total;
  for (const [s, w] of list) if ((r -= w) <= 0) return s;
  return list[list.length - 1]![0];
}

export function planBoundaries(network: Network, city: City, seed = network.seed): Boundaries {
  const rng = mulberry32(seed ^ 0xfe9ce);
  const { terrain } = network;
  const frame = terrain.line;
  const bins = Math.floor(network.length / STEP) + 1;
  const binOf = (c: number) => Math.round(c / STEP);
  // How far out the railway's land reaches each side, chainage by chainage.
  const reach = { 1: new Float64Array(bins).fill(HALF), [-1]: new Float64Array(bins).fill(HALF) } as Record<1 | -1, Float64Array>;
  const estate = { 1: new Uint8Array(bins), [-1]: new Uint8Array(bins) } as Record<1 | -1, Uint8Array>;
  const claim = (p: Vec2) => {
    const f = frame.locate(p.x, p.z);
    if (!f) return;
    const b = binOf(f.c);
    if (b < 0 || b >= bins) return;
    const side = f.t >= 0 ? 1 : -1;
    const t = Math.abs(f.t);
    if (t > 60) return;
    if (t > ESTATE) estate[side][b] = 1;
    else reach[side][b] = Math.max(reach[side][b]!, t);
  };
  for (const p of sampleTrack(network.track, 2)) claim(p);
  for (const p of network.reserved) claim(p);
  for (const b of network.buildings) {
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) claim({ x: b.x + (u * b.length * c) / 2 - (v * b.depth * s) / 2, z: b.z + (u * b.length * s) / 2 + (v * b.depth * c) / 2 });
  }
  // The signal boxes, with the stairs up their backs.
  for (const box of [...network.yards, ...network.junctions, ...network.minerals].map((x) => x.layout.box)) {
    for (let i = 0; i < 12; i++) claim({ x: box.x + Math.cos((i * Math.PI) / 6) * BOX_REACH, z: box.z + Math.sin((i * Math.PI) / 6) * BOX_REACH });
  }
  // The yards' cart roads are railway land too, out to the yard's far side.
  const yardSpans: Array<[number, number]> = [];
  const gatesAt: Array<{ c: number; side: 1 | -1 }> = [];
  for (const y of network.yards) {
    const f = y.layout.frame;
    const at = (x: number, z: number) => ({ x: f.x + x * Math.cos(f.heading) + z * Math.sin(f.heading), z: f.z + x * Math.sin(f.heading) - z * Math.cos(f.heading) });
    for (let x = -100; x <= 262; x += 4) claim(at(x, 21.5));
    const c0 = frame.locate(at(-100, 0).x, at(-100, 0).z)?.c ?? 0;
    const c1 = frame.locate(at(262, 0).x, at(262, 0).z)?.c ?? 0;
    yardSpans.push([Math.min(c0, c1), Math.max(c0, c1)]);
    // The goods yard's gate, off the cart road near its far end; or, where a works's ground lies beyond the far
    // end (the works's own, unfenced by the railway), near the weighbridge.
    const g = at(y.works ? 30 : 235, 22);
    const gc = frame.locate(g.x, g.z);
    if (gc) gatesAt.push({ c: gc.c, side: gc.t >= 0 ? 1 : -1 });
  }
  // Smooth outwards, so the boundary steps out ahead of what it goes round.
  const out = { 1: new Float64Array(bins), [-1]: new Float64Array(bins) } as Record<1 | -1, Float64Array>;
  for (const side of [1, -1] as const) {
    for (let b = 0; b < bins; b++) {
      let m = 0;
      let e = 0;
      for (let k = -4; k <= 4; k++) {
        const j = b + k;
        if (j < 0 || j >= bins) continue;
        m = Math.max(m, reach[side][j]!);
        e = Math.max(e, estate[side][j]!);
      }
      out[side][b] = e ? NaN : m + MARGIN;
    }
  }

  const stationAt = (c: number) => network.stations.some((s) => c >= s.from - 10 && c <= s.to + 10);
  const yardAt = (c: number) => yardSpans.some(([a, b]) => c >= a - 20 && c <= b + 20);
  const terminusTo = 980;
  const nearestDistrict = (p: Vec2) => {
    let best: City['districts'][number] | null = null;
    let d = Infinity;
    for (const q of city.districts) {
      const dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (dd < d) {
        d = dd;
        best = q;
      }
    }
    return best && d < 450 * 450 ? best.kind : null;
  };

  // The formation's height, chainage by chainage: above the ground on the viaducts.
  const formation = new Float64Array(bins);
  {
    const cl = network.centreline;
    let k = 0;
    for (let b = 0; b < bins; b++) {
      const c = b * STEP;
      while (k < cl.length - 2 && cl[k + 1]!.chainage < c) k++;
      const a = cl[k]!;
      const z = cl[k + 1] ?? a;
      const f = z.chainage > a.chainage ? Math.max(0, Math.min(1, (c - a.chainage) / (z.chainage - a.chainage))) : 0;
      formation[b] = a.y + (z.y - a.y) * f;
    }
  }

  const runs: BoundaryRun[] = [];
  const gates: BoundaryGate[] = [];
  for (const side of [1, -1] as const) {
    let run: BoundaryRun | null = null;
    let context: Context | null = null;
    let since = 0;
    let until = 0;
    const end = () => {
      if (run && run.points.length > 1) runs.push(run);
      run = null;
    };
    for (let b = 0; b < bins; b++) {
      const c = b * STEP;
      const line = frame.at(c);
      let offset = out[side][b]!;
      // Not over the tunnels, along the viaducts and platforms (walled already), or across an estate.
      // (An embankment isn't walled: the fence runs along its foot.)
      const raised = Math.max(formation[b]!, formation[Math.max(0, b - 1)]!, formation[Math.min(bins - 1, b + 1)]!) > ON_GROUND && !terrain.embanked(c);
      if (Number.isNaN(offset) || terrain.inTunnel(c) || raised || stationAt(c) || c < 2 || c > network.length - 2) {
        end();
        continue;
      }
      // In a cutting, out to its top: where the ground stops climbing so steeply.
      const ground = (t: number) => terrain.heightAt(line.x + Math.sin(line.heading) * t * side, line.z - Math.cos(line.heading) * t * side);
      // Along an embankment, out to its foot.
      if (terrain.embanked(c)) for (let k = 0; k < 30 && ground(offset) > 0.2; k++) offset += 1;
      // The floor runs level a little way past the track before the bank rises.
      if (ground(offset + 14) - ground(offset) > 1.5) {
        for (let k = 0; k < 14 && ground(offset + 1) - ground(offset) < 0.15; k++) offset += 1;
        for (let k = 0; k < 60 && ground(offset + 2) - ground(offset) > 0.3; k++) offset += 1;
      }
      const p = { x: line.x + Math.sin(line.heading) * offset * side, z: line.z - Math.cos(line.heading) * offset * side };
      const y = ground(offset);
      // What the boundary passes: the neighbourhood decides the style.
      const here: Context = c < terminusTo ? 'terminus' : yardAt(c) && side === 1 ? 'yard' : y > 2.5 ? 'hill' : (nearestDistrict(p) ?? 'open');
      if (!run || (here !== context && c - since >= RUN_MIN) || c >= until) {
        const last: BoundaryPoint | undefined = run ? (run as BoundaryRun).points[(run as BoundaryRun).points.length - 1] : undefined;
        end();
        context = here;
        since = c;
        until = c + PROPERTY[0] + rng() * (PROPERTY[1] - PROPERTY[0]);
        run = { style: weighted(rng, STYLES[here]), side, points: last ? [last] : [] };
      }
      // A gate: leave the opening.
      const gate = gatesAt.find((g) => g.side === side && Math.abs(g.c - c) < STEP / 2);
      if (gate) {
        const width = 6;
        gates.push({ ...p, y, angle: line.heading, width });
        const r: BoundaryRun = run;
        r.points.push({ x: p.x - Math.cos(line.heading) * (width / 2), y, z: p.z - Math.sin(line.heading) * (width / 2) });
        end();
        run = { style: r.style, side, points: [{ x: p.x + Math.cos(line.heading) * (width / 2), y, z: p.z + Math.sin(line.heading) * (width / 2) }] };
        continue;
      }
      run.points.push({ ...p, y });
    }
    end();
  }
  return { runs, gates };
}

/** For tests and the like: whether a style is a solid wall rather than a see-through fence. */
export const isWall = (s: BoundaryStyle) => s === 'brickWall' || s === 'stoneWall' || s === 'sleeperFence' || s === 'paling' || s === 'corrugated';
