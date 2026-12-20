import type { Railway } from '../rolling/Railway';
import { CATTLE_WAGON } from '../rolling/stock';
import type { Cargo, Vehicle } from '../rolling/Vehicle';
import type { SegmentId } from '../track/Track';
import { loadedAgain } from '../timetable/WagonStock';

/** How fast a gang works, kg/s, and how many there are: merchants' men and carters at the coal drops, the dock and the shed. */
const GANG = 5;
const GANGS = 3;
/** The hours they work. */
const HOURS = [6, 20] as const;
/** How often it's looked at, s. */
const EVERY = 2;

interface Stood {
  stage: 'unload' | 'load' | 'done';
  away: { cargo: Cargo; load: number };
}

/**
 * The wagons standing on a small yard's roads, worked by the town: unloaded
 * into carts and lorries a few at a time, and what can go away loaded is
 * loaded again. Once finished with, they're for the next train that collects
 * (`YardPilot.bring`).
 */
export class YardGoods {
  private readonly stood = new Map<Vehicle, Stood>();
  private due = 0;

  constructor(
    readonly railway: Railway,
    readonly roads: SegmentId[],
    /** Wagons that aren't the yard's to see to: on their way to a works on its siding. */
    private readonly notMine: (v: Vehicle) => boolean = () => false,
  ) {}

  /** Finished with, whatever's in it: one a works on the yard's siding has done with. */
  done(v: Vehicle): void {
    this.stood.set(v, { stage: 'done', away: { cargo: v.cargo, load: 0 } });
  }

  /** Ready to be taken away. */
  finished(v: Vehicle): boolean {
    return this.stood.get(v)?.stage === 'done' && !this.notMine(v);
  }

  /** `now` is the game time, s. */
  update(dt: number, now: number): void {
    this.due += dt;
    if (this.due < EVERY) return;
    const spent = this.due;
    this.due = 0;
    const hour = (now / 3600) % 24;
    let gangs = hour >= HOURS[0] && hour < HOURS[1] ? GANGS : 0;
    const here = new Set(this.railway.vehicles);
    for (const v of this.stood.keys()) if (!here.has(v)) this.stood.delete(v);
    for (const v of this.railway.vehicles) {
      if (!this.roads.includes(v.position.seg) || v.engine || v.spec.capacity <= 0 || v.spec.kind === 'tender' || v.spec.kind === 'brake-van' || this.notMine(v)) continue;
      let s = this.stood.get(v);
      if (!s) {
        // Come empty, it's for cattle; or it's only waiting to go home.
        s = { stage: v.load > 0 ? 'unload' : v.spec === CATTLE_WAGON ? 'load' : 'done', away: loadedAgain(v.spec, v.label, v.cargo) };
        this.stood.set(v, s);
      }
      if (s.stage === 'done' || !gangs || Math.abs(v.velocity) > 0.02 || this.railway.coupledSet(v).some((o) => o.engine)) continue;
      gangs--;
      if (s.stage === 'unload') {
        v.load = Math.max(0, v.load - GANG * spent);
        if (v.load > 0) continue;
        v.cargo = s.away.cargo;
        s.stage = s.away.load > 0 ? 'load' : 'done';
      } else {
        const full = v.spec.capacity * s.away.load;
        v.load = Math.min(full, v.load + GANG * spent);
        if (v.load >= full) s.stage = 'done';
      }
    }
  }
}
