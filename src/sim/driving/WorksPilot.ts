import type { Railway } from '../rolling/Railway';
import type { Vehicle, VehicleEnd, VehicleSpec } from '../rolling/Vehicle';
import type { PointsId, SegmentId, TrackPosition } from '../track/Track';
import type { MineralSidings } from './Exchange';
import { CLEAR_OF_TOES as CLEAR, LineShunter, LONG_MOVES as TOP, type ShuntingStep as Step } from './LineShunter';

/**
 * The works's own engine, turning the exchange sidings round between trips.
 *
 * A trip leaves its wagons on Road 1, its van at the near (west) end, and
 * takes away what stands in Road 3, its van at the buffer end. The order
 * can't be turned round by pushing and pulling alone, so the engine, from
 * its stand at the end of works siding 2:
 *
 *  1. runs round the wagons by Road 2, out on to the single line, and back
 *     on to the van;
 *  2. draws the van out on to the single line and sets it back into Road 3,
 *     down to the buffers, and leaves it there with its brake on;
 *  3. comes out, back on to the wagons on Road 1, and pushes them up the
 *     works line into works siding 1, to be loaded (or emptied: at a power
 *     station through the tippler there, each wagon in turn uncoupled in it,
 *     rolled over, and coupled up again);
 *  4. draws them out on to the single line, sets them back into Road 3 on
 *     to the van and couples them to it;
 *  5. and goes home: out, along Road 1, and back into works siding 2.
 *
 * Nothing's done while another train's about the works. If a cycle isn't
 * done in time, it's finished at a stroke, as the sidings were before the
 * works had an engine.
 */

/** The works's track as its engine knows it. */
export interface WorksPilotSpec {
  /** The hand points: the loop's near end (west), Road 3's off Road 2, the loop's far end (east), and the works sidings'. */
  points: { west: PointsId; road3: PointsId; east: PointsId; fan: PointsId };
  road1: SegmentId;
  /** Just short of the buffers of Road 3 and of each works siding, facing them. */
  road3Stand: TrackPosition;
  siding1Stand: TrackPosition;
  siding2Stand: TrackPosition;
  /** A wagon tippler on works siding 1: where a wagon's middle comes to be tipped. */
  tippler?: TrackPosition;
}

/** A wagon in the tippler: how far it's rolled over, rad; and the time it takes to go over, to empty, and to come back, s. */
const TIP = { angle: 2.4, over: 15, hold: 5, back: 13 };
/** Unhooking a wagon, or hooking it up again, s. */
const HOOK = 5;

/** Wagons on Road 1 must stand this long untouched, with nothing else about, before he starts, s. */
const SETTLE = 60;
/** Loading (or emptying) at the screens, the stage or the kilns, s. */
const LOADING = 8 * 60;
/** A whole cycle not done in this long, s, is finished at a stroke. */
export const WORKS_LIMIT = 50 * 60;
/** And one through a tippler, a wagon at a time. */
export const TIPPLER_LIMIT = 65 * 60;
/** How far round the works he looks for other trains, m: along it, and either side. */
const ABOUT = { west: 260, side: 45 };

export class WorksPilot extends LineShunter {
  /** At home, or working a cycle (the step it's at). */
  phase: 'home' | 'working' = 'home';
  /** Cycles finished at a stroke. */
  snaps = 0;
  /** Cycles done. */
  cycles = 0;
  private cycleTime = 0;
  private settled = 0;
  private van: Vehicle | null = null;
  private wagons: Vehicle[] = [];
  /** The wagon in the tippler, and for how long. */
  private tipping: { wagon: Vehicle; time: number } | null = null;
  /** Not trains about the works, but its own: another engine's and its wagons. */
  ignore: (v: Vehicle) => boolean = () => false;

  constructor(
    railway: Railway,
    readonly spec: WorksPilotSpec,
    readonly sidings: MineralSidings,
    engineSpec: VehicleSpec,
    label: string,
  ) {
    // At the end of works siding 2.
    super(railway, { from: spec.points.west, to: spec.siding1Stand, home: spec.siding2Stand, engine: engineSpec, label });
  }

  /** Call each step. */
  update(dt: number): void {
    if (this.phase === 'home') {
      this.hands.stand();
      if (this.ready(dt)) this.begin();
      return;
    }
    this.cycleTime += dt;
    this.tip(dt);
    if (this.cycleTime > (this.spec.tippler ? TIPPLER_LIMIT : WORKS_LIMIT)) {
      this.snap();
      return;
    }
    this.work(dt);
  }

  /** Wagons on Road 1 and none in Road 3, settled, with no other engine about the works. */
  private ready(dt: number): boolean {
    const r = this.railway;
    // What stands on Road 1, and anything coupled to it hanging over its ends.
    const on1 = r.vehicles.find((v) => v.position.seg === this.spec.road1);
    const road1 = on1 ? r.coupledSet(on1) : [];
    const road3 = r.vehicles.filter((v) => v.position.seg === this.spec.road3Stand.seg);
    const about = r.vehicles.filter((v) => v !== this.engine && !road1.includes(v) && !this.ignore(v) && this.x(v.position) > -ABOUT.west && this.side(v.position) < ABOUT.side);
    const ok = road1.length > 0 && !road1.some((v) => v.engine || v.spec.kind === 'tender') && road3.length === 0 && about.length === 0 && road1.every((v) => Math.abs(v.velocity) < 0.01);
    this.settled = ok ? this.settled + dt : 0;
    return this.settled > SETTLE;
  }

  private begin(): void {
    const r = this.railway;
    const rake = r.coupledSet(r.vehicles.find((v) => v.position.seg === this.spec.road1)!);
    const vans = rake.filter((v) => v.spec.kind === 'brake-van');
    // The van's at the near end; any wagons not on Road 1 with the rest are left be.
    this.van = vans.sort((a, b) => this.x(a.position) - this.x(b.position))[0] ?? null;
    this.wagons = rake.filter((v) => v !== this.van);
    const { west, road3, east, fan } = this.spec.points;
    const out = () => this.east(this.set) - (-CLEAR);
    const eng = () => [this.engine, ...this.set.filter((v) => v.spec.kind === 'tender')];
    this.steps = [
      // Round the wagons, by Road 2 and out on to the single line.
      { kind: 'set', points: [[fan, 'reverse'], [east, 'reverse'], [road3, 'normal'], [west, 'reverse']] },
      { kind: 'run', left: () => this.east(eng()) + CLEAR, top: TOP },
      { kind: 'set', points: [[west, 'normal']] },
      ...(this.van
        ? ([
            // On to the van, and away with it alone.
            { kind: 'couple' },
            { kind: 'do', act: () => this.detachVan() },
            { kind: 'run', left: () => out() },
            // Back into Road 3 with it, down to the buffers, and leave it there.
            { kind: 'set', points: [[west, 'reverse'], [road3, 'reverse']] },
            { kind: 'run', left: () => -(this.x(this.spec.road3Stand) - this.east(this.set)), top: TOP },
            { kind: 'do', act: () => this.leave(this.van!) },
            { kind: 'run', left: () => out(), top: TOP },
            { kind: 'set', points: [[west, 'normal']] },
          ] satisfies Step[])
        : []),
      // On to the wagons, and up into works siding 1 with them.
      { kind: 'couple' },
      { kind: 'set', points: [[east, 'normal'], [fan, 'normal']] },
      ...(this.spec.tippler
        ? this.throughTippler(this.spec.tippler)
        : ([
            { kind: 'run', left: () => -(this.x(this.spec.siding1Stand) - this.east(this.set)), top: TOP },
            { kind: 'wait', seconds: LOADING },
          ] satisfies Step[])),
      { kind: 'do', act: () => this.load() },
      // Out on to the single line with them, and back into Road 3 on to the van.
      { kind: 'run', left: () => out(), top: TOP },
      { kind: 'set', points: [[west, 'reverse'], [road3, 'reverse']] },
      ...(this.van
        ? ([
            { kind: 'run', left: () => -(this.x(this.spec.road3Stand) - this.east(this.set) - this.van!.spec.lengthOverBuffers - 4), top: TOP },
            { kind: 'couple' },
          ] satisfies Step[])
        : ([{ kind: 'run', left: () => -(this.x(this.spec.road3Stand) - this.east(this.set)), top: TOP }] satisfies Step[])),
      { kind: 'do', act: () => this.leave(this.wagons[0]!) },
      // Home: out, along Road 1, and back into works siding 2.
      { kind: 'run', left: () => out(), top: TOP },
      { kind: 'set', points: [[west, 'normal'], [east, 'normal'], [fan, 'reverse']] },
      { kind: 'run', left: () => -(this.x(this.spec.siding2Stand) - 1 - this.east(this.set)), top: TOP },
      { kind: 'do', act: () => this.home() },
    ];
    this.phase = 'working';
    this.restart();
    this.cycleTime = 0;
  }

  /** The tippler's angle now, rad. */
  get tipplerAngle(): number {
    return this.tipping?.wagon.tilt ?? 0;
  }

  /** Every wagon up to the tippler in turn, the furthest first, pushed on through as the next comes to it. */
  private throughTippler(at: TrackPosition): Step[] {
    const r = this.railway;
    /** Its neighbours, as it was coupled to them. */
    let ends: VehicleEnd[] = [];
    // The slack runs in and out of the train after it's stopped: not touched till it's still.
    const still = () => this.set.every((v) => Math.abs(v.velocity) < 0.002);
    return [...this.wagons]
      .sort((a, b) => this.x(b.position) - this.x(a.position))
      .flatMap((w): Step[] => [
        { kind: 'run', left: () => this.x(w.position) - this.x(at), top: TOP, within: 0.12 },
        { kind: 'until', done: still },
        // Eased up, or back, to stand truly in it.
        { kind: 'run', left: () => this.x(w.position) - this.x(at), top: 0.3, within: 0.3 },
        { kind: 'until', done: still },
        { kind: 'wait', seconds: HOOK },
        {
          kind: 'do',
          act: () => {
            ends = (['front', 'rear'] as const).filter((e) => r.couplingAt(w, e));
            for (const e of ends) r.uncouple(w, e);
            this.tipping = { wagon: w, time: 0 };
          },
        },
        { kind: 'until', done: () => this.tipping === null },
        { kind: 'wait', seconds: HOOK },
        {
          kind: 'do',
          act: () => {
            for (const e of ends) r.couple(w, e);
          },
        },
      ]);
  }

  /** The tippler turned: over, its coal away as it goes, and back. */
  private tip(dt: number): void {
    const t = this.tipping;
    if (!t) return;
    t.time += dt;
    const { angle, over, hold, back } = TIP;
    const w = t.wagon;
    const part = t.time < over ? t.time / over : t.time < over + hold ? 1 : Math.max(0, 1 - (t.time - over - hold) / back);
    w.tilt = angle * part * part * (3 - 2 * part);
    if (w.tilt > 0.7 && w.load > 0) w.load = Math.max(0, w.load - (w.spec.capacity * dt) / 8);
    if (t.time >= over + hold + back) {
      w.tilt = 0;
      w.load = 0;
      this.tipping = null;
    }
  }

  /** The van off the wagons: the engine keeps it. */
  private detachVan(): void {
    const van = this.van!;
    for (const end of ['front', 'rear'] as VehicleEnd[]) {
      const n = this.railway.couplingAt(van, end);
      if (n && this.wagons.some((w) => w === n.a || w === n.b)) this.railway.uncouple(van, end);
    }
  }

  /** Uncouple from what he's brought, leaving it with a brake on. */
  private leave(v: Vehicle): void {
    this.railway.uncouple(this.engine, 'rear');
    const set = this.railway.coupledSet(v);
    const van = set.find((x) => x.spec.kind === 'brake-van');
    (van ?? v).handBrakeOn = true;
  }

  private load(): void {
    for (const w of this.wagons) {
      w.load = w.spec.capacity * this.sidings.spec.load;
      w.cargo = this.sidings.spec.cargo;
    }
  }

  private home(): void {
    for (const p of Object.values(this.spec.points)) this.railway.track.setPoints(p, 'normal');
    this.phase = 'home';
    this.steps = [];
    this.van = null;
    this.wagons = [];
    this.cycles++;
  }

  /**
   * Gone wrong: the wagons and van are put straight in Road 3, loaded, the
   * van at the buffer end, as the sidings were turned round before; and he's
   * put back at home.
   */
  snap(): void {
    const r = this.railway;
    if (this.tipping) this.tipping.wagon.tilt = 0;
    this.tipping = null;
    for (const v of [this.engine, ...this.wagons, ...(this.van ? [this.van] : [])]) for (const end of ['front', 'rear'] as VehicleEnd[]) r.uncouple(v, end);
    const order = [...this.wagons, ...(this.van ? [this.van] : [])];
    if (order.length) {
      const stand = this.spec.road3Stand;
      r.teleport(order, r.track.move(stand, -r.layLength(order)).position);
      for (let i = 0; i < order.length - 1; i++) r.couple(order[i]!, 'front');
      this.load();
      if (this.van) this.van.handBrakeOn = true;
    }
    this.putHome();
    this.snaps++;
    this.home();
  }
}
