import type { VehicleSpec } from '../sim';
import type { CabSpec } from './vehicleMesh';

export type Place = { x: number; y: number; z: number };

/** The side an engine's driven from: the left (-1), or on the Great Western the right (1). */
export const driversSide = (spec: VehicleSpec): 1 | -1 => (spec.name.startsWith('GWR') ? 1 : -1);
/** What works the reverser: a screw, or, on Swindon's tank engines and Moguls, a lever in a notched rack. */
export const reversedBy = (spec: VehicleSpec): 'screw' | 'lever' => (/^GWR (5700|5101|4300) /.test(spec.name) ? 'lever' : 'screw');
/** The vacuum the Great Western worked its brakes with, inches of mercury: more than the others' 21. */
export const SWINDON_VACUUM = 25;
/** The vacuum in the train pipe with the brake this hard on, 0 to 1, inches. */
export const pipeVacuum = (brake: number) => SWINDON_VACUUM * (1 - Math.min(1, Math.max(0, brake)));

/** One of the cab's windows: a lookout at the front, or the opening in a side; on the left (-1) or the right (1). */
export interface CabWindow {
  at: 'lookout' | 'side';
  side: 1 | -1;
}
/** How far wide of a window a tap may come and still be for it, m. */
const WIDE = 0.07;

/** The window a line from the eye goes out by, if any: in the engine's frame, heights from the rails. */
export function windowSeen(c: CabSpec, eye: Place, way: Place): CabWindow | null {
  const { pane, r } = c.lookout as { pane?: { half: number; sill: number; outer: number; inner: number }; r?: number };
  const [low, high, half] = pane ? [pane.sill, Math.max(pane.outer, pane.inner), pane.half] : [c.lookout.y - (r ?? 0.17), c.lookout.y + (r ?? 0.17), r ?? 0.17];
  if (way.x > 1e-6) {
    const t = (c.front - eye.x) / way.x;
    const [y, z] = [eye.y + way.y * t, eye.z + way.z * t];
    if (t > 0 && y > low - WIDE && y < high + WIDE && Math.abs(Math.abs(z) - c.lookout.z) < half + WIDE) return { at: 'lookout', side: z < 0 ? -1 : 1 };
  }
  if (Math.abs(way.z) > 1e-6) {
    const side = way.z < 0 ? -1 : 1;
    const t = (side * c.halfWidth - eye.z) / way.z;
    const [x, y] = [eye.x + way.x * t - c.back, eye.y + way.y * t];
    const { x0, x1, y0, y1 } = c.opening;
    if (t > 0 && x > x0 - WIDE && x < Math.max(x1, c.window?.x1 ?? 0) + WIDE && y > y0 - WIDE && y < y1 + WIDE) return { at: 'side', side };
  }
  return null;
}
