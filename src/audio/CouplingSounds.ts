import type { Coupling, Railway } from '../sim';
import type { Soundscape, Vec3 } from './Soundscape';

/** Couplings this near are listened to, m; and which those are is looked at again this often, s. */
const AUDIBLE = 110;
const LOOK_AGAIN = 0.5;
/** Pulled out to this much of its slack a coupling's tight, and let in to this much it's hanging loose. */
const TIGHT = 0.96;
const LOOSE = 0.6;
/** Slower than this, m/s, it's drawn up without a sound. */
const SILENT = 0.015;

/**
 * The chains between wagons: each rattled out and pulled up tight as a
 * train takes the strain, one after another along it, and its links falling
 * slack as the wagons close up again.
 */
export class CouplingSounds {
  private near: Coupling[] = [];
  private until = 0;
  private readonly was = new Map<Coupling, { gap: number; tight: boolean }>();

  /** `dt` is how much of the railway's time has gone by, s: none while it's stopped. */
  update(dt: number, railway: Railway, sound: Pick<Soundscape, 'chain'>, listener: Vec3): void {
    if (dt <= 0) return;
    this.until -= dt;
    if (this.until <= 0) {
      this.until = LOOK_AGAIN;
      this.near = railway.couplings.filter((c) => {
        const p = railway.bodyPose(c.a);
        return Math.hypot(p.x - listener.x, p.z - listener.z) < AUDIBLE;
      });
      const kept = new Set(this.near);
      for (const c of this.was.keys()) if (!kept.has(c)) this.was.delete(c);
    }
    for (const c of this.near) {
      const a = railway.bodyPose(c.a);
      const b = railway.bodyPose(c.b);
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - c.a.halfLength - c.b.halfLength;
      const was = this.was.get(c);
      if (!was) {
        this.was.set(c, { gap, tight: gap >= TIGHT * c.slack });
        continue;
      }
      const speed = (gap - was.gap) / dt;
      was.gap = gap;
      const at = { x: (a.x + b.x) / 2, y: a.y + 1, z: (a.z + b.z) / 2 };
      if (!was.tight && gap >= TIGHT * c.slack) {
        was.tight = true;
        if (speed > SILENT) sound.chain(at, speed, 'tight');
      } else if (was.tight && gap < LOOSE * c.slack) {
        was.tight = false;
        if (-speed > SILENT) sound.chain(at, -speed, 'loose');
      }
    }
  }
}
