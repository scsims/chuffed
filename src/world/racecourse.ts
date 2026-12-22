import type { Vec2 } from './city';
import { Countryside } from './country';
import type { Place } from './places';
import type { Terrain } from './terrain';

/**
 * The racecourse: a grass oval on level farmland beside the main line, as
 * near a station as there's room, its stands on the far side facing the
 * railway across the course. Worked out from the ground once everything
 * else is laid, so a seed's railway is just as it was without it.
 */
export interface Racecourse extends Vec2 {
  name: string;
  /** The way its length runs, with the line. */
  angle: number;
  /** The whole ground, m: the course and its stands. */
  length: number;
  depth: number;
  /** Which side the stands are on, across `angle`: the side away from the railway. */
  stands: 1 | -1;
  /** The station for it. */
  station: string;
}

/** The ground behind the outer rail on the stands' side, and round the rest of it, m. */
export const RACE_GROUND = { stands: 62, margin: 12, track: 18 } as const;
const SIZES = [
  { length: 660, depth: 300 },
  { length: 560, depth: 265 },
  { length: 450, depth: 235 },
];
/** No more than this between its lowest ground and its highest, m. */
const FALL = 7;
/** Nearest edge this far off the line, m. */
const OFF_LINE = 46;
/** The river's strip south of the line, which `farmland` leaves out: on the far side of it, too. */
const BEYOND_RIVER = 300;
/** No further from a station than this, m, or it's not that station's. */
const REACH = 4500;

export function planRacecourse(terrain: Terrain, places: Place[], length: number): Racecourse | null {
  const side = new Countryside(terrain, 0);
  const stations = places.filter((p) => p.kind === 'station' && !p.branch);
  for (const size of SIZES) {
    const half = { l: size.length / 2, d: size.depth / 2 };
    const sites: Array<{ c: number; t: number; cost: number; station: Place }> = [];
    for (let c = half.l; c < length - half.l; c += 60) {
      const station = stations.reduce((a, s) => (Math.abs(s.chainage - c) < Math.abs(a.chainage - c) ? s : a));
      const to = Math.abs(station.chainage - c);
      if (to > REACH) continue;
      for (const t of [OFF_LINE + half.d, OFF_LINE + half.d + 80, -(OFF_LINE + half.d), -(BEYOND_RIVER + half.d), OFF_LINE + half.d + 200]) {
        // Rather by the line, to be seen from it, than a little nearer the station.
        sites.push({ c, t, cost: to + Math.abs(t) * 3, station });
      }
    }
    // The best first, and the first that fits.
    const best = sites.sort((a, b) => a.cost - b.cost).find(({ c, t }) => fits(side, square(terrain, c, t), half));
    if (best) {
      const { station } = best;
      return { ...square(terrain, best.c, best.t), ...size, stands: best.t > 0 ? -1 : 1, station: station.id, name: `${station.name.split(' ')[0]} Racecourse` };
    }
  }
  return null;
}

/** The middle of some ground `t` north of the line at `c`, square to it. */
function square(terrain: Terrain, c: number, t: number): Vec2 & { angle: number } {
  const [a, b] = [terrain.at(c - 60), terrain.at(c + 60)];
  const at = terrain.at(c);
  const angle = Math.atan2(b.z - a.z, b.x - a.x);
  return { x: at.x + Math.sin(angle) * t, z: at.z - Math.cos(angle) * t, angle };
}

/** Somewhere on the ground, from its middle: along it, and across. */
export function onCourse(r: Vec2 & { angle: number }, along: number, across: number): Vec2 {
  const [c, s] = [Math.cos(r.angle), Math.sin(r.angle)];
  return { x: r.x + along * c - across * s, z: r.z + along * s + across * c };
}

function fits(side: Countryside, ground: Vec2 & { angle: number }, half: { l: number; d: number }): boolean {
  let [lo, hi] = [Infinity, -Infinity];
  // The corners first, which rule most out.
  const steps = (h: number) => {
    const n = Math.ceil((2 * h) / 22);
    return Array.from({ length: n + 1 }, (_, i) => -h + (2 * h * i) / n).sort((a, b) => Math.abs(b) - Math.abs(a));
  };
  const across = steps(half.d);
  for (const u of steps(half.l)) {
    for (const v of across) {
      const p = onCourse(ground, u, v);
      if (!side.farmland(p.x, p.z) || side.terrain.beckNear(p.x, p.z)) return false;
      const h = side.terrain.heightAt(p.x, p.z);
      [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
      if (hi - lo > FALL) return false;
    }
  }
  return true;
}
