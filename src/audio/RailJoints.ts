import { FOOT, type Railway } from '../sim';
import type { Soundscape, Vec3 } from './Soundscape';

/** British bullhead rail of the period came in 60 ft lengths. */
const RAIL_LENGTH = 60 * FOOT;
/** Only vehicles this close to the listener are worth clicking for, m. */
const AUDIBLE = 90;

/**
 * The clickety-clack: each axle clicks as it crosses a rail joint. Joints
 * are placed along each vehicle's own distance run, offset per vehicle, which
 * sounds right without modelling where the joints are on the track.
 */
export class RailJoints {
  private lastJoint = new Map<string, number>();

  update(railway: Railway, sound: Soundscape, listener: Vec3): void {
    for (const v of railway.vehicles) {
      if (Math.abs(v.velocity) < 0.3) continue;
      const pose = railway.bodyPose(v);
      if (Math.hypot(pose.x - listener.x, pose.z - listener.z) > AUDIBLE) continue;
      v.spec.axleOffsets.forEach((offset, i) => {
        const key = `${v.id}:${i}`;
        const joint = Math.floor((v.odometer + offset + v.id * 7.3) / RAIL_LENGTH);
        const last = this.lastJoint.get(key);
        this.lastJoint.set(key, joint);
        if (last === undefined || last === joint) return;
        sound.railJoint(
          { x: pose.x + Math.cos(pose.heading) * offset, y: pose.y, z: pose.z + Math.sin(pose.heading) * offset },
          v.velocity,
        );
      });
    }
  }
}
