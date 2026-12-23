import type { Railway } from '../rolling/Railway';
import { CONFLAT } from '../rolling/stock';
import type { Cargo, Vehicle } from '../rolling/Vehicle';
import { ownerOf } from '../timetable/WagonStock';
import type { SegmentId } from '../track/Track';

/** What the works on a private siding does. */
export type SidingTrade = 'mill' | 'foundry' | 'gasWorks' | 'brewery' | 'creamery';

/** How fast a gang works, kg/s: a twelve-ton wagon shovelled out in about forty minutes. */
const GANG = 5;
const GANGS = 2;
/** The day shift, hours, and its dinner; a gas works never stops. */
const SHIFT = { from: 7.5, to: 17.5, dinner: [12, 13] } as const;
/** Put out on a yard road this long, or ready with nowhere to go this long, it's gone with a trip working once nobody's looking, s. */
const COLLECTED = 60 * 60;
const STRANDED = 3 * 60 * 60;

interface Sent {
  stage: 'sent' | 'loading' | 'ready' | 'out';
  /** What it goes away with. */
  away: { cargo: Cargo; load: number };
  /** How long it's been at that stage, s (counted once it's ready). */
  since: number;
}

/**
 * The siding of a works by a town yard: a mill, a foundry, a gas works or a
 * brewery. What it's been sent is emptied by hand, two wagons at a time from
 * the yard end, in working hours; what can go away loaded is (cloth, beer,
 * castings), and the rest goes home empty. The yard's pilot brings the
 * wagons in and takes the ready ones out (`YardPilot.siding`).
 */
export class PrivateSiding {
  private readonly wagons = new Map<Vehicle, Sent>();
  private count = 0;
  /** Told of a wagon put out on a road, where the yard has it collected; without, it's gone after a while. */
  out?: (v: Vehicle) => void;
  /** Told of wagons that go once nobody's looking. */
  away: (wagons: Vehicle[]) => void = () => {};

  constructor(
    readonly railway: Railway,
    readonly segment: SegmentId,
    readonly trade: SidingTrade,
  ) {}

  /** Wagons for the works, wherever they are now. One sent empty has been dealt with already. */
  send(wagons: Vehicle[]): void {
    for (const v of wagons) if (!this.wagons.has(v)) this.wagons.set(v, { stage: v.load > 0 ? 'sent' : 'ready', away: this.awayWith(v), since: 0 });
  }

  /** It's the works's, and not been there yet or not done with. */
  wants(v: Vehicle): boolean {
    const s = this.wagons.get(v)?.stage;
    return s === 'sent' || s === 'loading';
  }

  /** Done with, to come out: as is any that's no business there. */
  finished(v: Vehicle): boolean {
    return !this.wants(v);
  }

  /** Brought out on to one of the yard's roads. */
  putOut(v: Vehicle): void {
    const w = this.wagons.get(v);
    if (w?.stage !== 'ready') return;
    [w.stage, w.since] = ['out', 0];
    if (!this.out) return;
    this.wagons.delete(v);
    this.out(v);
  }

  /** What's in the siding, from the yard end. */
  standing(): Vehicle[] {
    return this.railway.vehicles.filter((v) => v.position.seg === this.segment).sort((a, b) => a.position.s - b.position.s);
  }

  /** `now` is the game time, s. `unseen`: whether nobody's looking at it. */
  update(dt: number, now: number, unseen: (v: Vehicle) => boolean): void {
    const hour = (now / 3600) % 24;
    const atWork = this.trade === 'gasWorks' || (hour >= SHIFT.from && hour < SHIFT.to && !(hour >= SHIFT.dinner[0] && hour < SHIFT.dinner[1]));
    let gangs = atWork ? GANGS : 0;
    if (gangs) for (const v of this.standing()) {
      if (!gangs) break;
      const w = this.wagons.get(v);
      if (!w || !this.wants(v) || Math.abs(v.velocity) > 0.02 || this.railway.coupledSet(v).some((o) => o.engine)) continue;
      gangs--;
      if (w.stage === 'sent') {
        v.load = Math.max(0, v.load - GANG * dt);
        if (v.load > 0) continue;
        v.cargo = w.away.cargo;
        w.stage = w.away.load > 0 ? 'loading' : 'ready';
      } else {
        const full = v.spec.capacity * w.away.load;
        v.load = Math.min(full, v.load + GANG * dt);
        if (v.load >= full) w.stage = 'ready';
      }
    }
    let gone: Vehicle[] | null = null;
    for (const [v, w] of this.wagons) {
      if (w.stage !== 'out' && w.stage !== 'ready') continue;
      w.since += dt;
      if (w.since < (w.stage === 'out' ? COLLECTED : STRANDED)) continue;
      // (Looked at again in a while, if somebody's about or has an engine on it.)
      if (this.railway.coupledSet(v).some((o) => o.engine) || !unseen(v)) w.since -= 60;
      else (gone ??= []).push(v);
    }
    if (gone) {
      for (const v of gone) this.wagons.delete(v);
      this.away(gone);
      this.railway.removeVehicles(gone);
    }
  }

  private awayWith(v: Vehicle): Sent['away'] {
    this.count++;
    // An owner's own wagon goes home empty for more coal, and so do half the foundry's opens.
    const loaded = v.spec.kind === 'covered-van' || v.spec === CONFLAT || (this.trade === 'foundry' && !ownerOf(v.label) && this.count % 2 === 0);
    return loaded ? { cargo: 'merchandise', load: 0.55 } : { cargo: v.cargo, load: 0 };
  }
}
