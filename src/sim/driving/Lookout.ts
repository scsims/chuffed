import type { Railway } from '../rolling/Railway';
import type { Vehicle, VehicleEnd } from '../rolling/Vehicle';
import type { SignalBox } from '../signalling/SignalBox';
import type { TrackPosition } from '../track/Track';
import { indexSignals, signalsAhead, type SignalIndex } from './lookahead';

/**
 * Keeps a lookout ahead of the player's train, so that time run faster can
 * drop back to normal when something wants attention: a signal at caution
 * or danger coming into sight, the buffer stops or vehicles on the line
 * ahead, or another train close by.
 *
 * It reports only what has newly come into view, so once the player has
 * seen something and put the rate back up, it doesn't stop them again for
 * the same thing.
 */

export interface Sighting {
  /** Stable while the thing stays in view (a signal changing aspect is a new sighting). */
  id: string;
  /** For the player: "Stoneburn Sidings Down distant at caution". */
  text: string;
}

export interface LookoutOptions {
  /** How far ahead a signal can be seen, m, before allowing for the speed. */
  sighting?: number;
  /** How close another train has to come to count, m. */
  trainRange?: number;
  /** Deceleration the braking distance is reckoned on, m/s². */
  decel?: number;
}

/** The leading end of whatever the engine is coupled to, going its way or the other; `front`, that end's place on the track, facing on. */
export function leadingEnd(railway: Railway, engine: Vehicle, forward: boolean): { lead: Vehicle; end: VehicleEnd; front: TrackPosition } {
  let lead = engine;
  let end: VehicleEnd = forward ? 'front' : 'rear';
  for (let i = 0; i < 200; i++) {
    const c = railway.couplingAt(lead, end);
    if (!c) break;
    const [next, nextEnd] = c.a === lead && c.aEnd === end ? [c.b, c.bEnd] : [c.a, c.aEnd];
    lead = next;
    end = nextEnd === 'front' ? 'rear' : 'front';
  }
  const p = lead.position;
  const facing = end === 'front' ? p : { ...p, dir: (-p.dir) as 1 | -1 };
  return { lead, end, front: railway.track.move(facing, lead.halfLength).position };
}

export class Lookout {
  private seen = new Set<string>();
  private readonly signals: SignalIndex;
  private readonly sighting: number;
  private readonly trainRange: number;
  private readonly decel: number;

  constructor(
    readonly railway: Railway,
    boxes: SignalBox[],
    options: LookoutOptions = {},
  ) {
    this.signals = indexSignals(boxes);
    this.sighting = options.sighting ?? 400;
    this.trainRange = options.trainRange ?? 400;
    this.decel = options.decel ?? 0.5;
  }

  /** How far ahead it looks at this speed, m: sighting distance plus braking distance. */
  range(speed: number): number {
    return this.sighting + (speed * speed) / (2 * this.decel);
  }

  /**
   * Look again from `engine`, the way it's going (or, standing, the way its
   * reverser is set). `others` are the other trains about. Returns what has
   * come into view since the last look.
   */
  watch(engine: Vehicle, others: Array<{ name: string; vehicles: Vehicle[] }> = [], marks: Array<{ id: string; text: string; at: TrackPosition }> = []): Sighting[] {
    const now = this.look(engine, others, marks);
    const fresh = now.filter((s) => !this.seen.has(s.id));
    this.seen = new Set(now.map((s) => s.id));
    return fresh;
  }

  private look(engine: Vehicle, others: Array<{ name: string; vehicles: Vehicle[] }>, marks: Array<{ id: string; text: string; at: TrackPosition }>): Sighting[] {
    const out: Sighting[] = [];
    const { railway } = this;
    const { track } = railway;
    const forward = Math.abs(engine.velocity) > 0.05 ? engine.velocity > 0 : (engine.controls?.reverser ?? 1) >= 0;
    const range = this.range(Math.abs(engine.velocity));

    const { lead, end, front } = leadingEnd(railway, engine, forward);

    for (const a of signalsAhead(track, this.signals, front, range)) {
      if (a.sig.kind === 'shunt') continue;
      if (a.sig.kind === 'distant' ? a.aspect !== 'caution' : a.aspect !== 'danger') continue;
      out.push({ id: `signal:${a.box.name}:${a.sig.lever}:${a.aspect}`, text: `${a.box.name} ${a.sig.name} at ${a.aspect}` });
    }

    // Places to stop at: a call coming up, say.
    if (marks.length > 0) {
      track.walk(front.seg, front.s, front.dir, range, (span) => {
        for (const m of marks) {
          if (m.at.seg !== span.seg || m.at.dir !== span.travel) continue;
          const lo = Math.min(span.from, span.to);
          const hi = Math.max(span.from, span.to);
          if (m.at.s >= lo && m.at.s <= hi) out.push({ id: `mark:${m.id}`, text: m.text });
        }
      });
    }

    const link = railway.neighbourAt(lead, end, range);
    if (link && link.gap < range) {
      if (link.b) out.push({ id: `vehicle:${link.b.id}`, text: `${link.b.label} on the line ahead` });
      else out.push({ id: `buffers:${track.move(front, Math.max(0, link.gap)).position.seg}`, text: 'Buffer stops ahead' });
    }

    const at = railway.bodyPose(engine);
    for (const t of others) {
      if (t.vehicles.includes(engine)) continue;
      const near = t.vehicles.some((v) => {
        const q = railway.bodyPose(v);
        return Math.hypot(q.x - at.x, q.z - at.z) < this.trainRange;
      });
      if (near && t.vehicles[0]) out.push({ id: `train:${t.vehicles[0].id}`, text: `${t.name} close by` });
    }
    return out;
  }
}
