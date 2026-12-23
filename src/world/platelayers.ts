import type { TrackPosition } from '../sim';
import type { City, Vec2 } from './city';
import { crossingFrom } from './levelCrossings';
import { allYards, TRACK_SPACING, type Network } from './network';
import { PointField } from './PointField';
import { mulberry32, range } from './random';
import type { LineFrame } from './terrain';

/**
 * The platelayers' huts. Each gang had its length of line to walk and keep,
 * two or three miles of it, with huts along it to eat and shelter in and
 * keep the tools: one every mile or so, hard by the track, a stove in the
 * corner and a heap of old sleepers outside. Some were knocked together
 * from sleepers, some the company built in brick, and the newest came as a
 * kit of concrete panels.
 */

export type HutStyle = 'sleeper' | 'brick' | 'concrete';

export interface PlatelayersHut extends Vec2 {
  /** The ground at its door. */
  y: number;
  /** The way its front faces: the turn about the vertical that brings +z round to the line. */
  facing: number;
  style: HutStyle;
  /** Which line it's on, and how far along. */
  line: string;
  chainage: number;
  seed: number;
}

/** The hut along the line and back from it, m. */
export const HUT = { length: 3.6, depth: 2.4 } as const;
/** Along the line each side of its middle, kept clear for the hut and what lies about it, m. */
const PLOT = 6.5;
/** From the centre of a double line to the hut's middle, m: its front clear of the trains, its back still on the railway's ground. */
const OFFSET = TRACK_SPACING / 2 + 2.3 + HUT.depth / 2;
/** No nearer the middle of any track than this, m. */
export const HUT_CLEAR = 2.2;
/** About this far apart, m, and how far either way one's shifted to find room. */
const APART = 1900;
const SHIFT = 700;

export function planPlatelayersHuts(network: Network, city: Pick<City, 'buildings' | 'canals'>, rail: Vec2[]): PlatelayersHut[] {
  const { terrain } = network;
  const rng = mulberry32(network.seed ^ 0x9a27);
  const tracks = new PointField(10);
  for (const p of rail) tracks.add(p.x, p.z);
  const built = new PointField(25);
  for (const b of city.buildings) {
    // Points over each building's footprint.
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    const [nu, nv] = [Math.ceil(b.length / 6), Math.ceil(b.depth / 6)];
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const u = (i / nu - 0.5) * b.length;
        const v = (j / nv - 0.5) * b.depth;
        built.add(b.x + u * c - v * s, b.z + u * s + v * c);
      }
  }
  for (const p of network.reserved) built.add(p.x, p.z);
  for (const { path } of city.canals) path.forEach((a, i) => {
    const b = path[i + 1] ?? a;
    for (let k = 0; k < 4; k++) built.add(a.x + ((b.x - a.x) * k) / 4, a.z + ((b.z - a.z) * k) / 4);
  });
  // Not under a signal, nor by a box, whose men have their own stove.
  const signals = new PointField(25);
  const boxes = new PointField(50);
  /** Every signal in a box's sites, however they're grouped. */
  const standing = (sites: object): void => {
    if ('seg' in sites) {
      const p = network.track.poseAt(sites as TrackPosition);
      signals.add(p.x, p.z);
    } else for (const x of Object.values(sites)) if (x && typeof x === 'object') standing(x);
  };
  for (const x of [...allYards(network), ...network.junctions, ...network.minerals]) {
    boxes.add(x.layout.box.x, x.layout.box.z);
    standing(x.layout.sites);
  }
  if (network.docks) {
    boxes.add(network.docks.junction.box.x, network.docks.junction.box.z);
    standing(network.docks.junction.sites);
  }
  for (const q of network.fishQuays ?? []) {
    boxes.add(q.junction.box.x, q.junction.box.z);
    standing(q.junction.sites);
  }
  if (network.river?.great) standing(network.river.great.signals.sites);
  const out: PlatelayersHut[] = [];
  const styles = ['sleeper', 'sleeper', 'brick', 'concrete'] as const;

  const lines: Array<{ name: string; frame: LineFrame; from: number; to: number; stations: Array<{ from: number; to: number }>; inTunnel: (c: number) => boolean }> = [
    { name: 'main', frame: terrain.line, from: 1200, to: network.length - 300, stations: network.stations, inTunnel: (c) => terrain.inTunnel(c) },
  ];
  [...network.branches, ...(network.crossCountry ? [network.crossCountry] : [])].forEach((b, i) => {
    const v = terrain.valleys[i]!;
    const bore = v.dale?.tunnel;
    lines.push({ name: b.name, frame: v.line, from: b.country[0] + 150, to: b.country[1] - 100, stations: b.stations, inTunnel: (c) => !!bore && c > bore.c0 - 12 && c < bore.c1 + 12 });
  });

  for (const line of lines) {
    /** The hut's place at a chainage on one side, if there's room for it and its ground's level with the line. */
    const place = (c: number, side: 1 | -1): PlatelayersHut | null => {
      if (line.inTunnel(c) || line.stations.some((s) => c > s.from - 70 && c < s.to + 70)) return null;
      const p = line.frame.at(c);
      const n = { x: Math.sin(p.heading) * side, z: -Math.cos(p.heading) * side };
      const spot = (u: number, t: number): Vec2 => ({ x: p.x + Math.cos(p.heading) * u + n.x * t, z: p.z + Math.sin(p.heading) * u + n.z * t });
      const mid = spot(0, OFFSET);
      if (built.near(mid.x, mid.z, 13) || signals.near(mid.x, mid.z, 16) || boxes.near(mid.x, mid.z, 45)) return null;
      if (terrain.fromWater(mid.x, mid.z) < 25 || terrain.beckNear(mid.x, mid.z)) return null;
      if (network.levelCrossings.some((x) => ((q) => Math.hypot(q.u, q.v) < 40)(crossingFrom(x, mid.x, mid.z)))) return null;
      for (let u = -PLOT; u <= PLOT; u += 2)
        for (const t of [OFFSET - HUT.depth / 2, OFFSET, OFFSET + HUT.depth / 2]) {
          const q = spot(u, t);
          if (tracks.near(q.x, q.z, HUT_CLEAR)) return null;
          const h = terrain.heightAt(q.x, q.z) - p.y;
          if (h < -0.45 || h > 0.45) return null;
        }
      // Beside the line itself, not out across a yard.
      if (!tracks.near(mid.x, mid.z, OFFSET)) return null;
      const y = Math.max(terrain.heightAt(mid.x, mid.z), p.y - 0.05);
      return { ...mid, y, facing: Math.atan2(-n.x, -n.z), style: styles[Math.floor(rng() * styles.length)]!, line: line.name, chainage: c, seed: Math.floor(rng() * 1e9) };
    };
    for (let c0 = line.from + range(rng, 0, APART / 2); c0 < line.to; c0 += APART * range(rng, 0.85, 1.15)) {
      const first: 1 | -1 = rng() < 0.5 ? 1 : -1;
      let found: PlatelayersHut | null = null;
      for (let d = 0; d <= SHIFT && !found; d += 20)
        for (const c of d ? [c0 + d, c0 - d] : [c0]) {
          if (found || c < line.from || c > line.to) continue;
          const last = out[out.length - 1];
          if (last && last.line === line.name && c - last.chainage < APART * 0.45) continue;
          found = place(c, first) ?? place(c, -first as 1 | -1);
        }
      if (found) out.push(found);
    }
  }
  return out;
}

/** The corners of a hut's plot, for keeping the fences and the bushes off it. */
export function hutCorners(h: PlatelayersHut): Vec2[] {
  const [c, s] = [Math.cos(h.facing), Math.sin(h.facing)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const x = u! * PLOT;
    const z = (v! * HUT.depth) / 2;
    return { x: h.x + x * c + z * s, z: h.z - x * s + z * c };
  });
}
