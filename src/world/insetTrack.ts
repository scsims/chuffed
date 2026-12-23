import type { SegmentId } from '../sim';
import { quayTrack } from './fishQuay';
import { inPolygon } from './harbour';
import { crossingFrom } from './levelCrossings';
import type { Network } from './network';
import { besideWall, PORT, PROMENADE, wallAt } from './seaside';

/**
 * Where a quay's siding runs through paving: over the promenade and the road
 * behind it, along the quay, and over the road to a goods yard. The rails
 * are let into it there, setts up to them each side and between, so that
 * carts can be got across.
 */
export interface InsetTrack {
  seg: SegmentId;
  /** From and to, along the segment, m. */
  from: number;
  to: number;
  /** How high the paving about it lies, m above the ground. */
  paving: number;
}

/** Looked at every so often along the track, m. */
const STEP = 2;
/** How far beyond the kerb the road behind a promenade is laid, m. */
const UNDER_PAVEMENTS = 9;

/** The paving at a point, m above the ground, if there's any. */
function pavingAt(network: Network, p: { x: number; z: number }): number | null {
  if (network.harbour && inPolygon(p, network.harbour.quay)) return 0.06;
  for (const c of network.levelCrossings) {
    const { u, v } = crossingFrom(c, p.x, p.z);
    if (Math.abs(u) < c.gate + 1 && Math.abs(v) < c.reach + 1) return 0.06;
    if (u >= c.gate && u < c.lane.to && Math.abs(v - c.lane.v) < c.lane.width / 2 + 1) return 0.06;
  }
  const on = network.shore && network.terrain.line.locate(p.x, p.z);
  if (!on) return null;
  for (const { wall } of network.shore!.fronts) {
    if (on.c < wall[0]!.c || on.c > wall.at(-1)!.c) continue;
    const w = wallAt(wall, on.c);
    const foot = besideWall(w, 0, 0);
    const inland = (p.x - foot.x) * Math.sin(w.heading) - (p.z - foot.z) * Math.cos(w.heading);
    const near = wall.reduce((a, b) => (Math.abs(b.c - on.c) < Math.abs(a.c - on.c) ? b : a));
    if (near.kind === 'quay') return inland < PORT.quay ? 0.07 : null;
    if (inland < PROMENADE.kerb + 0.5) return 0.16;
    if (inland < PROMENADE.road + UNDER_PAVEMENTS) return 0.05;
  }
  return null;
}

export function insetTrack(network: Network): InsetTrack[] {
  const out: InsetTrack[] = [];
  for (const q of network.fishQuays ?? []) {
    for (const seg of quayTrack(network.track, q)) {
      const { length } = network.track.segment(seg);
      const n = Math.max(1, Math.round(length / STEP));
      let run: InsetTrack | null = null;
      for (let i = 0; i < n; i++) {
        const [from, to] = [(length * i) / n, (length * (i + 1)) / n];
        const paving = pavingAt(network, network.track.poseAt({ seg, s: (from + to) / 2, dir: 1 }));
        if (run && run.paving === paving) run.to = to;
        else if (paving === null) run = null;
        else out.push((run = { seg, from, to, paving }));
      }
    }
  }
  return out;
}
