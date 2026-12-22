import { FOOT, type Railway, type Vehicle } from '../sim';
import { onIron, type IronSpan } from '../world';
import type { Soundscape, Vec3 } from './Soundscape';

/** British bullhead rail of the period came in 60 ft lengths. */
const RAIL_LENGTH = 60 * FOOT;
/** Only vehicles this close to the listener are worth clicking for, m; and for the roar of one on an iron bridge. */
const AUDIBLE = 90;
const BRIDGE_AUDIBLE = 300;
/** An axle with this much on it, kg, strikes a joint at full strength. */
const HEAVY_AXLE = 15_000;
/** One struck longer ago than this, s, is let go: after a long frame they'd all come at once. */
const TOO_LATE = 0.1;

/**
 * The clickety-clack: each axle strikes as it crosses a rail joint. The
 * joints are where they lie along the track, so every wheel of a train
 * finds the same ones, in the rhythm of its wheelbases. On an iron bridge
 * the girders boom under each, and roar for as long as there's a train on.
 */
export class RailJoints {
  private readonly last = new Map<Vehicle, { seg: number; joints: number[] }>();

  constructor(private readonly iron: readonly IronSpan[] = []) {}

  update(railway: Railway, sound: Pick<Soundscape, 'railJoint' | 'girders'>, listener: Vec3): void {
    const spans = this.iron.filter((s) => Math.hypot(s.x - listener.x, s.z - listener.z) < BRIDGE_AUDIBLE + s.length / 2);
    let roar = 0;
    let from: Vec3 | null = null;
    let nearest = Infinity;
    for (const v of railway.vehicles) {
      if (Math.abs(v.velocity) < 0.3) continue;
      const pose = railway.bodyPose(v);
      const away = Math.hypot(pose.x - listener.x, pose.z - listener.z);
      if (away > (spans.length ? BRIDGE_AUDIBLE : AUDIBLE)) {
        this.last.delete(v);
        continue;
      }
      const bridged = spans.length > 0 && onIron(spans, pose.x, pose.z);
      if (bridged) {
        roar += ((v.spec.tareMass + v.load) / 60_000) * Math.min(1.5, Math.abs(v.velocity) / 10);
        if (away < nearest) {
          nearest = away;
          from = { x: pose.x, y: pose.y, z: pose.z };
        }
      }
      if (away > AUDIBLE) {
        this.last.delete(v);
        continue;
      }
      const { seg, s, dir } = v.position;
      const { axleOffsets } = v.spec;
      const heft = Math.min(1.2, 0.5 + (0.7 * (v.spec.tareMass + v.load)) / axleOffsets.length / HEAVY_AXLE);
      const joints = axleOffsets.map((offset) => Math.floor((s + dir * offset) / RAIL_LENGTH));
      const before = this.last.get(v);
      // Which way it's going along the track's own measure.
      const onward = dir * v.velocity > 0;
      this.last.set(v, { seg, joints });
      if (!before) continue;
      const strike = (offset: number, ago = 0) => {
        if (ago > TOO_LATE) return;
        const at = { x: pose.x + Math.cos(pose.heading) * offset, y: pose.y, z: pose.z + Math.sin(pose.heading) * offset };
        sound.railJoint(at, v.velocity, heft, bridged || (spans.length > 0 && onIron(spans, at.x, at.z)), ago);
      };
      // On to another length of track (at points, most often): its joint, and the count begun again.
      if (before.seg !== seg) strike(0);
      else
        joints.forEach((j, i) => {
          if (j === before.joints[i]) return;
          // How long since the wheel was at the joint: several go over between one frame and the next, and none of them together.
          const along = s + dir * axleOffsets[i]!;
          const past = onward ? along - j * RAIL_LENGTH : (j + 1) * RAIL_LENGTH - along;
          strike(axleOffsets[i]!, past / Math.abs(v.velocity));
        });
    }
    sound.girders(from, Math.min(1, roar));
  }
}
