import * as THREE from 'three/webgpu';
import type { Track } from '../sim';
import type { InsetTrack } from '../world';
import { MeshBuilder, streetSurface, worldQuad, type V3 } from './cityMesh';
import { RAIL_TOP } from './trackMesh';

/** Just below the rails' tops, the setts: and across from the track's centre, between the rails, outside them, and down to the paving, m. */
const TOP = RAIL_TOP - 0.03;
const BETWEEN = 0.65;
const OUTSIDE = [0.79, 1.5] as const;
const DOWN_TO = 2.6;
/** A length laid in one, m: short enough to follow the curves. */
const PIECE = 4;

/** Track let into paving (`src/world/insetTrack.ts`): setts between the rails and beside them, sloping down to what's about it. */
export function createInsetTrack(track: Track, pieces: InsetTrack[]): THREE.Mesh | null {
  const m = new MeshBuilder();
  for (const { seg, from, to, paving } of pieces) {
    const n = Math.max(1, Math.ceil((to - from) / PIECE));
    for (let i = 0; i < n; i++) {
      const [a, b] = [0, 1].map((k) => track.poseAt({ seg, s: from + ((to - from) * (i + k)) / n, dir: 1 }));
      const at = (p: typeof a, across: number, y: number): V3 => [p!.x - Math.sin(p!.heading) * across, p!.y + y, p!.z + Math.cos(p!.heading) * across];
      const strip = (z0: number, y0: number, z1: number, y1: number) => worldQuad(m, at(a, z0, y0), at(a, z1, y1), at(b, z1, y1), at(b, z0, y0), 0.92);
      strip(-BETWEEN, TOP, BETWEEN, TOP);
      strip(OUTSIDE[0], TOP, OUTSIDE[1], TOP);
      strip(-OUTSIDE[1], TOP, -OUTSIDE[0], TOP);
      strip(OUTSIDE[1], TOP, DOWN_TO, paving - 0.01);
      strip(-DOWN_TO, paving - 0.01, -OUTSIDE[1], TOP);
    }
  }
  if (m.empty) return null;
  const mesh = new THREE.Mesh(m.build(), streetSurface('setts'));
  mesh.name = 'inset track';
  mesh.receiveShadow = true;
  return mesh;
}
