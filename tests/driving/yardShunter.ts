import { AutoFireman, beyond, easing, type Railway, ShuntingHands, type Vehicle, type YardPilot } from '../../src/sim';
import type { PilotMove } from '../../src/world';

/**
 * The computer at a home yard pilot's jobs: the moves they were worked out
 * from, driven as the player would, wagons coupled and uncoupled by hand
 * and the points set by hand with nothing on them.
 */
export class YardShunter {
  private readonly hands: ShuntingHands;
  private held: Vehicle[] = [];
  private stage: 'out' | 'in' = 'out';
  done = 0;

  constructor(
    readonly railway: Railway,
    readonly engine: Vehicle,
    readonly yard: { headshunt: number; roadSegments: number[] },
    readonly routeTo: YardPilot['routeTo'],
    readonly moves: PilotMove[],
  ) {
    engine.autoFireman = new AutoFireman();
    this.hands = new ShuntingHands(engine);
  }

  get finished(): boolean {
    return this.done >= this.moves.length && this.stage === 'out' && this.clear() >= 0 && this.hands.stopped;
  }

  /** What's farthest from the engine, and its end away from it. */
  private get lead(): Vehicle {
    return this.held.at(-1) ?? this.engine;
  }
  private outer(v: Vehicle): 'front' | 'rear' {
    const { track } = this.railway;
    return Math.cos(track.poseAt(v.position).heading - track.poseAt(this.engine.position).heading) > 0 ? 'front' : 'rear';
  }

  /** How far the whole train's back over the headshunt, clear of the ladder, m. */
  private clear(): number {
    const { track } = this.railway;
    const toe = { seg: this.yard.headshunt, s: track.segment(this.yard.headshunt).length, dir: -1 as const };
    return beyond(track, toe, this.lead.position) - this.lead.halfLength;
  }

  update(dt: number): void {
    const move = this.moves[this.done];
    const r = this.railway;
    if (this.stage === 'out') {
      const left = 1 - this.clear();
      if (left > 0) return this.hands.drive(-easing(left), dt);
      this.hands.stand();
      if (!move || !this.hands.stopped || !this.routeTo(move.road)) return;
      this.stage = 'in';
      return;
    }
    const gap = r.neighbourAt(this.lead, this.outer(this.lead), 400);
    const by = (label: string) => r.vehicles.find((v) => v.label === label)!;
    if (move!.type === 'take') {
      if ((gap?.gap ?? 9) > 0.25 || !r.couple(this.lead, this.outer(this.lead)).ok) return this.hands.drive(easing(Math.max(0, (gap?.gap ?? 50) - 0.1), 2.5), dt);
      const set = move!.labels.map(by);
      for (const v of set) v.handBrakeOn = false;
      // Those standing apart on the road are run together as he goes: here they're all coupled as they were left.
      const last = set.at(-1)!;
      r.uncouple(last, this.outer(last));
      const got = r.coupledSet(this.engine).filter((v) => v.spec.kind !== 'tender' && v !== this.engine);
      if (got.length !== set.length || !set.every((v) => got.includes(v))) throw new Error(`took ${got.map((v) => v.label)} for ${move!.labels}`);
      this.held = set;
    } else {
      // Up to what's there and on to it, or to just short of the buffers.
      const wagon = gap?.b;
      const left = (gap?.gap ?? 50) - (wagon ? 0.1 : 3);
      if (wagon ? gap!.gap > 0.25 : left > 0) return this.hands.drive(easing(Math.max(0, left), 2.5), dt);
      this.hands.stand();
      if (!this.hands.stopped) return;
      if (wagon && !r.couple(this.lead, this.outer(this.lead)).ok) return this.hands.drive(0.3, dt);
      const cut = this.held.splice(this.held.length - move!.labels.length);
      if (cut.map((v) => v.label).join() !== move!.labels.join()) throw new Error(`leaving ${cut.map((v) => v.label)} for ${move!.labels}`);
      const next = this.held.at(-1) ?? this.engine;
      r.uncouple(next, this.outer(next));
    }
    this.done++;
    this.stage = 'out';
  }
}
