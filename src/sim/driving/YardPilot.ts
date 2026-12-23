import { AutoFireman } from '../steam/AutoFireman';
import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import { equalOf, gwrLabel, PANNIER, type Company } from '../rolling/greatWestern';
import { JINTY } from '../rolling/stock';
import type { SegmentId, TrackPosition } from '../track/Track';
import { RECEPTION_ROADS } from '../track/layouts/smallYard';
import type { PrivateSiding } from './PrivateSiding';
import type { YardGoods } from './YardGoods';
import { beyond, easing, ShuntingHands } from './shunting';

/**
 * A small yard's pilot: a tank engine that stands at the buffer end of the
 * headshunt, facing the yard. When a goods leaves wagons in the headshunt
 * it buffers up to them and pushes them through the ladder into whichever
 * road has most room, and stands there behind them till the headshunt is
 * clear to go back. A goods wanting the yard asks first: to put wagons off,
 * the pilot must be home, at the buffers; to wait in the headshunt, it must
 * be out of it, so it goes and stands on a road meanwhile.
 *
 * A marshalling yard's pilot sorts the trains left on its reception roads
 * (`receive`): he runs out on to the train, draws it back over the neck
 * clear of the ladder, and pushes it back into the fan, leaving the cut at
 * the far end on its road each time and drawing the rest back again, till
 * every wagon's on the road for where it's going. He never parks on a
 * reception road, nor puts wagons from the neck there, but to leave a train
 * made up there.
 *
 * He makes up the trains that leave it, too (`makeUp`): from each road in
 * turn he takes what's there, pushing what he has on to it and coupling up,
 * and draws the lot back over the neck; and a van from the vans' road. A
 * train to go out engine first from the neck he leaves there, for its engine
 * to come on to from the yard exit; one whose engine's to draw it out of
 * the yard he pushes on to a reception road and leaves there.
 *
 * Where a works has a siding off a town yard (`siding`), he serves it: its
 * wagons go straight in there off a goods, if there's time before the next,
 * or on to a road with the rest to be fetched when it's quiet; and when the
 * works has done with some, he draws them out and puts them on a road.
 *
 * For a goods that's to collect (`bring`), he draws out wagons the yard's
 * done with (`goods`) and has them ready in front of him in the headshunt.
 */

type Phase = 'home' | 'approach' | 'propel' | 'vacate' | 'parked' | 'returning' | 'fetch' | 'draw' | 'sort' | 'drop' | 'gather' | 'pick' | 'stow' | 'collect';
export interface PilotYard {
  headshunt: SegmentId;
  /** The hand points: P0 (headshunt and exit), then the ladder's P1–P3. */
  ladder: string[];
  /** Road 1 to Road 4, their dead-end segments, laid from the ladder end. */
  roadSegments: SegmentId[];
  /** A works's private siding off Road 4's approach: its points, set for Road 4 unless he's going in. */
  works?: { points: string; siding: SegmentId };
  /** A marshalling yard's engine siding, off the yard exit: for the engines that bring its trains in. */
  engineSiding?: { points: string; siding: SegmentId };
}

/**
 * A train to make up from the fan: everything on each of `roads` (from 0),
 * fetched in that order, up to `length` m; and a van off the vans' road
 * (`vans`), fetched first or last. With `stow` it's left on that reception
 * road; without, on the neck.
 */
export interface MakeUp {
  roads: number[];
  vans: number;
  van: 'first' | 'last';
  stow?: number;
  length: number;
}

/**
 * A train he's made up: its vehicles from the end its engine comes on to
 * (the neck's ladder end, or the reception road's) to the van; and the road
 * each came off.
 */
export interface MadeUp {
  vehicles: Vehicle[];
  roadOf: Map<Vehicle, number>;
}

/** A train left on a reception road for sorting: its vehicles, and the road (from 0) each is for. */
interface Arrival {
  vehicles: Vehicle[];
  roads: Map<Vehicle, number>;
}

/** He stands this far off the headshunt's buffers, m; and stops this short of wagons or buffers ahead on a road. */
const HOME_SHORT = 2;
const ROAD_SHORT = 2;
/** Wagons left standing this long, s, before he goes for them: their engine's away. */
const SETTLE = 10;
/** Room wanted on a road beyond what goes in, m. */
const SPARE = 4;
/**
 * A move of his not done in this long, s (each takes a few minutes), or
 * wagons he can't find room for waiting this long: something's gone wrong,
 * and the wagons go straight to a road (or away) and he straight home,
 * rather than hold up the yard and the goods using it.
 */
export const PILOT_LIMIT = 8 * 60;
/** And in a marshalling yard, whose roads and neck are three or four times as long. */
export const SORTING_LIMIT = 15 * 60;
/** Sent out of the headshunt ahead of a goods that's to refuge, he waits on his road this long for it at most, s. */
const OUT_FOR = 25 * 60;
/** Drawn back over the neck, the train's far end stands this far inside the ladder's first points, m. */
const CLEAR_OF_LADDER = 4;
/** Room wanted on a road beyond a cut, so it stands wholly clear of the ladder, m. */
const CLEAR_IN = 10;
/** His top speed sorting, over a marshalling yard's long roads and neck, m/s (about 9 mph). */
const SORTING_SPEED = 4;
/** What his brake does for the engine by itself, taken gently, m/s²: shared with the wagons, which have none. */
const BRAKING = 0.6;
/** The yard must be his for this long, s, before he starts on a works's siding: in and out twice, with time in hand. */
const WORKS_TRIP = 15 * 60;
/** The most he draws out for it, m: what a small yard's headshunt takes with him on it. */
const WORKS_CUT = 75;
/** This many ready, or this little room left in the siding, m, and he fetches them though others are still being seen to. */
const READY = 3;
const TIGHT = 40;
/** What he has ready for a goods that doesn't come is put away again after this, s. */
const OFFERED = 60 * 60;
/** He looks whether there's anything to do there this often, s. */
const LOOK_EVERY = 5;

export class YardPilot {
  phase: Phase = 'home';
  /** How many times he's given up a move and been put straight where he should be. */
  snaps = 0;
  readonly engine: Vehicle;
  /** Where he stands at home: his rear towards the buffers, facing the yard. */
  private readonly home: { seg: SegmentId; s: number; dir: 1 | -1 };
  /** How long he's been at his present move, s. */
  private moving = 0;
  private readonly hands: ShuntingHands;
  private cut: Vehicle[] = [];
  private still = 0;
  /** Held by a goods working in the yard: he keeps still. */
  private holder: object | null = null;
  /** A goods wants him out of the headshunt. */
  private wantedOut = false;
  /** How long he's been wanted out of the headshunt with nobody yet come for it, s. */
  private wantedFor = 0;
  /** The phase his move's time is being counted for. */
  private movingIn: Phase = 'home';
  /** How many of the roads, from Road 1, are reception roads: a marshalling yard's; none in a small yard. */
  readonly reception: number;
  /** Trains waiting on the reception roads to be sorted, oldest first. */
  private readonly arrivals: Arrival[] = [];
  /** Where each vehicle of the train he's sorting is for, by road. */
  private sorting: Map<Vehicle, number> | null = null;
  /** The cut he's putting away now, from the far end of the train. */
  private block: Vehicle[] = [];
  /** The toe of P0 on the headshunt, facing the buffers: what's beyond it is clear of the ladder. */
  private readonly toe: TrackPosition;
  /** Trains to make up, oldest first, each by the handle it was asked for with. */
  private readonly orders: Array<{ order: MakeUp; by: object }> = [];
  /** The one he's making up now: the roads he's yet to go to, what he's taken off which, and the room left in it, m. */
  private making: { order: MakeUp; by: object; roads: number[]; road: number; taken: Map<Vehicle, number>; room: number } | null = null;
  /** Trains made up, by handle: or given up. */
  private readonly made = new Map<object, MadeUp | 'failed'>();
  /** The works's siding he serves, if he does. */
  siding?: PrivateSiding;
  /** The yard's own traffic, if anything's to be collected from it. */
  goods?: YardGoods;
  /** Told of wagons there's no room for, that go as if a trip took them. */
  away: (wagons: Vehicle[]) => void = () => {};
  /** The goods he's fetching wagons for; and those he has ready in the headshunt, and who for. */
  private bringing: string | null = null;
  private offer: { by: string | object; cut: Vehicle[]; since: number } | null = null;
  /** Whether no goods wants the yard for so long, s. */
  freeFor: (seconds: number) => boolean = () => true;
  /** What he's fetching off a road or out of the siding: all of it from the ladder end. */
  private collecting: Vehicle[] = [];
  /** The road he last went on to, sorting (the siding is the one after the last). */
  /** Told to come nearer the wagon he's to couple on to than he usually stops. */
  private closer = false;
  private lastRoad = -1;
  private look = 0;

  constructor(
    readonly railway: Railway,
    readonly yard: PilotYard,
    label: string,
    spec = JINTY,
  ) {
    const track = railway.track;
    const seg = track.segment(yard.headshunt);
    const atA = track.isEndOfLine({ seg: yard.headshunt, end: 'A' });
    const half = spec.lengthOverBuffers / 2;
    // Facing the yard, away from the buffers.
    const s = atA ? HOME_SHORT + half : seg.length - HOME_SHORT - half;
    this.home = { seg: yard.headshunt, s: atA ? HOME_SHORT : seg.length - HOME_SHORT, dir: atA ? 1 : -1 };
    this.engine = railway.addVehicle(spec, { seg: yard.headshunt, s, dir: atA ? 1 : -1 }, label);
    this.reception = yard.roadSegments.length > 4 ? RECEPTION_ROADS : 0;
    this.toe = { seg: yard.headshunt, s: atA ? seg.length : 0, dir: atA ? -1 : 1 };
    this.engine.autoFireman = new AutoFireman();
    this.hands = new ShuntingHands(this.engine);
    this.hands.stand();
  }

  /**
   * A goods asks for the yard: `home` to put wagons off into the headshunt
   * (he must be at the buffers), otherwise to stand in it (he must be out of
   * it). True once it's theirs; till they release it he doesn't move.
   */
  claim(by: object, home: boolean): boolean {
    if (this.holder === by) return true;
    if (this.holder) return false;
    // Somebody else's turn: he puts away what he had ready.
    this.offer = null;
    const still = this.hands.stopped;
    if (home ? this.phase === 'home' && still : this.phase === 'parked' && still) {
      this.holder = by;
      this.wantedOut = false;
      return true;
    }
    if (!home && this.phase === 'home') this.wanted();
    return false;
  }

  /**
   * The signalman's word that a goods is coming to refuge: he gets out of the
   * headshunt now, so it can run straight in. If it hasn't come for the
   * headshunt in 25 minutes, he goes back.
   */
  sendOut(): void {
    if (!this.holder && !this.wantedOut) this.wanted();
  }

  private wanted(): void {
    this.offer = null;
    this.wantedOut = true;
    this.wantedFor = 0;
  }

  /**
   * A goods must have the headshunt now, its refuge given up being worked:
   * he's put straight on a road out of the way, with anything he had, and
   * the yard's theirs. False if there's no road with room for him.
   */
  forceOut(by: object): boolean {
    if (this.holder === by && this.phase === 'parked') return true;
    const r = this.railway;
    if (this.making) {
      this.made.set(this.making.by, 'failed');
      this.making = null;
    }
    if (this.cut.length) {
      r.uncouple(this.engine, 'front');
      if (!this.stable(this.cut)) r.removeVehicles(this.cut);
      this.cut = [];
    }
    this.sorting = null;
    this.block = [];
    this.bringing = null;
    this.offer = null;
    for (const end of ['front', 'rear'] as const) r.uncouple(this.engine, end);
    if (!this.stable([this.engine])) return false;
    this.engine.position = { ...this.engine.position, dir: (-this.engine.position.dir) as 1 | -1 };
    this.snaps++;
    this.phase = 'parked';
    this.moving = 0;
    this.wantedOut = false;
    this.holder = by;
    this.hands.stand();
    return true;
  }

  release(by: object): void {
    if (this.holder === by) this.holder = null;
    if (this.offer?.by === by) this.offer = null;
  }

  /**
   * A goods that's to collect (`by`, its name) is nearly due: he fetches what
   * the yard's done with, up to `most` m of it, into the headshunt, and stands
   * behind it. Asked again and again till it comes: true once he's off for
   * them, or has them ready.
   */
  bring(by: string, most: number): boolean {
    if (this.offer?.by === by || this.bringing === by) return true;
    if (!this.goods || this.phase !== 'home' || this.holder || this.wantedOut || this.offer || this.bringing || !this.headshuntEmpty()) return false;
    const r = this.railway;
    let best: { road: number; run: Vehicle[] } | null = null;
    for (const [road, seg] of this.yard.roadSegments.entries()) {
      const here = r.vehicles.filter((v) => v.position.seg === seg).sort((a, b) => a.position.s - b.position.s);
      // (Somebody at work there.)
      if (here.some((v) => v.engine && Math.abs(v.velocity) > 0.05)) continue;
      const run: Vehicle[] = [];
      let length = 0;
      for (const v of here) {
        length += 2 * v.halfLength + v.spec.couplingSlack;
        if (length > most || !this.goods.finished(v)) break;
        run.push(v);
      }
      if (run.length > (best?.run.length ?? 0)) best = { road, run };
    }
    if (!best || !this.routeTo(best.road)) return false;
    this.collecting = best.run;
    this.bringing = by;
    this.cut = [];
    this.lastRoad = best.road;
    this.phase = 'collect';
    return true;
  }

  /** Whether he has wagons ready for a goods that's to collect, or is still fetching them. */
  offered(by: string): 'ready' | 'coming' | null {
    if (this.bringing === by) return 'coming';
    return this.offer?.by === by && this.phase === 'home' ? 'ready' : null;
  }

  /** The goods's engine is coming in for what he has ready (`by`, its name): he keeps still for `to` till it's gone. */
  handOver(by: string, to: object): boolean {
    if (this.holder === to) return true;
    if (this.holder || this.offer?.by !== by || this.phase !== 'home' || !this.hands.stopped) return false;
    this.offer.by = to;
    this.holder = to;
    return true;
  }

  /**
   * A train left on a reception road, its engine gone: he's to sort it,
   * each vehicle to the road (numbered from 1) `roadOf` gives, or if none,
   * the last road but one.
   */
  receive(vehicles: Vehicle[], roadOf: (v: Vehicle) => number | undefined): void {
    const n = this.yard.roadSegments.length;
    const roads = new Map(vehicles.map((v) => {
      const k = (roadOf(v) ?? n - 1) - 1;
      return [v, k >= this.reception && k < n ? k : n - 2] as const;
    }));
    this.arrivals.push({ vehicles, roads });
  }

  /** How many trains are waiting to be sorted, and whether he's at one now. */
  get toSort(): number {
    return this.arrivals.length + (this.sorting ? 1 : 0);
  }

  /** Out of everybody's way, at home or on a road, and not moving: the points at the neck aren't his. */
  get stood(): boolean {
    return (this.phase === 'home' || this.phase === 'parked') && this.hands.stopped;
  }

  /** A train to make up (see `MakeUp`), once he's sorted what's waiting: `by` asks after it (`madeUp`). */
  makeUp(order: MakeUp, by: object): void {
    this.orders.push({ order, by });
  }

  /** The train made up for `by`, once it is; 'failed' if he gave it up; null while it's still to do. */
  madeUp(by: object): MadeUp | 'failed' | null {
    return this.made.get(by) ?? null;
  }

  /** Done with a train made up for `by`: forgotten, or no longer wanted. */
  forget(by: object): void {
    this.made.delete(by);
    const i = this.orders.findIndex((o) => o.by === by);
    if (i >= 0) this.orders.splice(i, 1);
  }

  update(dt: number): void {
    const c = this.engine.controls!;
    c.whistle = false;
    if (this.holder) {
      this.hands.stand();
      return;
    }
    if (this.wantedOut && (this.wantedFor += dt) > OUT_FOR) this.wantedOut = false;
    const r = this.railway;
    const busy = this.phase !== 'home' && this.phase !== 'parked';
    // Each move timed on its own.
    if (this.phase !== this.movingIn) [this.moving, this.movingIn] = [0, this.phase];
    this.moving = busy ? this.moving + dt : 0;
    const top = this.reception ? SORTING_SPEED : 1.8;
    if (this.moving > (this.reception ? SORTING_LIMIT : PILOT_LIMIT)) {
      this.snap();
      return;
    }
    switch (this.phase) {
      case 'home': {
        this.hands.stand();
        if (this.offer) {
          // Stood behind what he has ready, till it's fetched or nobody's come.
          if ((this.offer.since += dt) < OFFERED) return;
          this.offer = null;
        }
        if (this.fetchNext() || this.makeNext()) return;
        const cut = this.waiting();
        this.still = cut ? this.still + dt : 0;
        if (cut && this.still >= SETTLE && this.forWorks(cut)) {
          this.cut = cut;
          this.phase = 'approach';
          return;
        }
        if (!cut && (this.look -= dt) <= 0) {
          this.look = LOOK_EVERY;
          if (this.serveWorks()) return;
        }
        if (cut && this.still > PILOT_LIMIT) {
          // Nowhere to put them: they go away, as if a trip working took them.
          if (!this.stable(cut)) {
            this.away(cut);
            r.removeVehicles(cut);
          }
          this.snaps++;
          this.still = 0;
        } else if (cut && this.still >= SETTLE && this.setFor(cut)) {
          this.cut = cut;
          this.phase = 'approach';
        } else if (!cut && this.wantedOut && this.headshuntEmpty() && this.setFor([])) {
          this.cut = [];
          this.phase = 'vacate';
        }
        return;
      }
      case 'approach': {
        const gap = r.neighbourAt(this.engine, 'front', 120)?.gap ?? Infinity;
        if (gap < 0.3 && r.couple(this.engine, 'front').ok) {
          if (this.sorting) for (const v of this.cut) v.handBrakeOn = false;
          this.phase = this.sorting ? 'sort' : 'propel';
          return;
        }
        this.hands.drive(easing(Math.max(0, gap - 0.1), 1.2), dt);
        return;
      }
      case 'propel':
      case 'vacate': {
        // Into the road till the leading end is just short of what's there; in a marshalling yard, just clear of the ladder.
        const gap = Math.min(this.aheadGap() - ROAD_SHORT, this.phase === 'vacate' && this.reception ? this.clearOfLadder() : Infinity);
        if (gap <= 0) {
          this.hands.stand();
          if (this.hands.stopped) {
            if (this.cut.length) r.uncouple(this.engine, 'front');
            this.cut = [];
            this.phase = 'parked';
          }
        } else this.hands.drive(easing(gap, 1.8), dt);
        return;
      }
      case 'parked':
        this.hands.stand();
        // Back home once the headshunt's clear and nobody wants him out of it.
        if (!this.wantedOut && this.headshuntEmpty() && !r.pointsOccupied(this.yard.ladder[0]!)) {
          // The ladder set back for the road he's on: it may have been changed for someone else meanwhile.
          const on = this.engine.position.seg === this.yard.works?.siding ? this.yard.roadSegments.length : this.yard.roadSegments.indexOf(this.engine.position.seg);
          const k = on < 0 ? this.lastRoad : on;
          if (k < 0) r.track.setPoints(this.yard.ladder[0]!, 'normal');
          else if (!this.routeTo(k)) return;
          this.phase = 'returning';
        }
        return;
      case 'returning': {
        const gap = (r.neighbourAt(this.engine, 'rear', 400)?.gap ?? Infinity) - HOME_SHORT;
        if (gap <= 0) {
          this.hands.stand();
          if (!this.hands.stopped) return;
          if (this.bringing) {
            r.uncouple(this.engine, 'front');
            this.offer = { by: this.bringing, cut: this.cut, since: 0 };
            this.cut = [];
            this.bringing = null;
          }
          this.phase = 'home';
        } else this.hands.drive(-easing(gap, top), dt);
        return;
      }
      case 'fetch': {
        // Out on to the train on its reception road, and on to it.
        const gap = r.neighbourAt(this.engine, 'front', 2000)?.gap ?? Infinity;
        if (gap < 0.3 && r.couple(this.engine, 'front').ok) {
          this.cut = r.coupledSet(this.engine).filter((v) => v !== this.engine);
          // The shunter takes the brakes off, the van's too.
          for (const v of this.cut) v.handBrakeOn = false;
          this.phase = 'draw';
          return;
        }
        if (gap === Infinity) {
          // Gone from under him: back home.
          this.sorting = null;
          this.phase = 'returning';
          return;
        }
        this.hands.drive(easing(Math.max(0, gap - 0.1), top), dt);
        return;
      }
      case 'collect': {
        // On to the road or into the siding, coupling on to one lot after another till he has what he's come for.
        const lead = this.cut.length ? this.farthest() : this.engine;
        const end = this.cut.length ? this.outerEnd(lead) : 'front';
        if (this.collecting.every((v) => this.cut.includes(v))) {
          this.hands.stand();
          if (this.hands.stopped) this.phase = 'draw';
          return;
        }
        const link = r.neighbourAt(lead, end, 400);
        const gap = link?.gap ?? Infinity;
        if (!link?.b && gap < 300) {
          // Gone from under him.
          this.hands.stand();
          if (!this.hands.stopped) return;
          if (!this.cut.length) {
            this.sorting = null;
            this.bringing = null;
          }
          this.phase = this.cut.length ? 'draw' : 'parked';
          return;
        }
        if (link?.b && gap < (this.closer ? 0.05 : 0.3)) {
          this.hands.stand();
          if (!this.hands.stopped) return;
          const along = this.runFrom(link.b, lead);
          let take = along.length;
          while (take > 1 && !this.collecting.includes(along[take - 1]!)) take--;
          if (!r.couple(lead, end).ok) {
            // The slack's run out between what he has on as he stopped: a touch nearer.
            if (this.closer) this.snap();
            this.closer = !this.closer;
            return;
          }
          this.closer = false;
          const taken = along.slice(0, take);
          const beyondIt = along[take];
          if (beyondIt) this.part(taken.at(-1)!, beyondIt);
          for (const v of taken) v.handBrakeOn = false;
          this.cut.push(...taken);
          return;
        }
        this.hands.drive(easing(Math.max(0, gap - (this.closer ? 0 : 0.1)), top), dt);
        return;
      }
      case 'draw': {
        // Back over the neck with it, till its far end's clear of the ladder.
        const left = Math.max(...this.cut.map((v) => CLEAR_OF_LADDER + v.halfLength - beyond(r.track, this.toe, v.position)));
        const room = (r.neighbourAt(this.engine, 'rear', 500)?.gap ?? Infinity) - HOME_SHORT;
        if (left <= 0) {
          this.hands.stand();
          if (this.hands.stopped) this.phase = this.making ? 'gather' : this.bringing ? 'returning' : 'sort';
        } else if (room <= 0) {
          // Too long for the neck: put the rest away straight.
          this.snap();
        } else this.hands.drive(-easing(Math.min(left, room), top), dt);
        return;
      }
      case 'sort': {
        this.hands.stand();
        if (!this.hands.stopped) return;
        if (!this.cut.length) {
          this.sorting = null;
          // (In a small yard he stands where he is, if a goods is to come in.)
          this.phase = this.reception ? 'returning' : 'parked';
          return;
        }
        // A goods wants the neck: what's left goes straight to its roads.
        if (this.wantedOut && this.reception) {
          this.snap();
          return;
        }
        const chain = this.chain();
        const roadOf = (v: Vehicle) => this.sorting?.get(v) ?? this.yard.roadSegments.length - 2;
        const k = roadOf(chain.at(-1)!);
        let i = chain.length - 1;
        while (i > 0 && roadOf(chain[i - 1]!) === k) i--;
        const block = chain.slice(i);
        const length = block.reduce((s, v) => s + 2 * v.halfLength + v.spec.couplingSlack, 0) + ROAD_SHORT + CLEAR_IN;
        // Its own road if there's room; if not, whichever of the fan has most.
        const own = this.segmentOf(k);
        let road = own !== undefined && this.roomOn(own) >= length ? k : -1;
        if (road < 0) {
          let most = length;
          for (let j = this.reception; j < this.yard.roadSegments.length; j++) {
            const free = this.roomOn(this.yard.roadSegments[j]!);
            if (free >= most) [road, most] = [j, free];
          }
        }
        if (road < 0) {
          this.snap();
          return;
        }
        if (!this.routeTo(road)) return;
        this.block = block;
        this.lastRoad = road;
        this.phase = 'drop';
        return;
      }
      case 'drop': {
        // In till the cut's up to what's on the road, or nearly at its buffers.
        const gap = this.aheadGap() - ROAD_SHORT;
        if (gap <= 0) {
          this.hands.stand();
          if (!this.hands.stopped) return;
          const chain = this.chain();
          const first = chain.indexOf(this.block[0]!);
          this.part(this.block[0]!, chain[first - 1] ?? this.engine);
          if (this.lastRoad < this.yard.roadSegments.length) for (const v of this.block) this.siding?.putOut(v);
          const left = new Set(this.block);
          this.cut = this.cut.filter((v) => !left.has(v));
          this.block = [];
          this.phase = this.cut.length ? 'draw' : 'sort';
        } else this.hands.drive(Math.min(easing(gap, top), this.canStopIn(gap)), dt);
        return;
      }
      case 'gather': {
        // Making up a train: the next road with anything on it, or the train's done.
        this.hands.stand();
        if (!this.hands.stopped) return;
        const m = this.making!;
        if (this.wantedOut) {
          this.snap();
          return;
        }
        while (m.roads.length && this.roomOn(this.yard.roadSegments[m.roads[0]!]!) >= this.railway.track.segment(this.yard.roadSegments[m.roads[0]!]!).length - 0.01) m.roads.shift();
        const next = m.roads[0];
        if (next !== undefined) {
          if (!this.routeTo(next)) return;
          m.road = next;
          m.roads.shift();
          this.phase = 'pick';
          return;
        }
        // Nothing on any of them for it: there's no train to put anywhere.
        if (!this.cut.length) {
          this.finishMaking([]);
          this.phase = 'returning';
          return;
        }
        if (m.order.stow !== undefined) {
          if (!this.routeTo(m.order.stow)) return;
          this.phase = 'stow';
          return;
        }
        // Left on the neck for its engine: the van's next to him, its brake screwed down.
        const chain = this.chain();
        this.finishMaking([...chain].reverse());
        r.uncouple(this.engine, 'front');
        this.cut = [];
        this.phase = 'parked';
        return;
      }
      case 'pick': {
        // On to the road with what he has, coupling on to what's there as he comes to it.
        const m = this.making!;
        const lead = this.cut.length ? this.farthest() : this.engine;
        const end = this.cut.length ? this.outerEnd(lead) : 'front';
        const link = r.neighbourAt(lead, end, 400);
        const gap = link?.gap ?? Infinity;
        const vans = m.road === m.order.vans;
        // (An end of line at the edge of the look ahead may only be as far as it looks.)
        if (link && !link.b && gap < 300) {
          // Up to the buffers: all there was.
          this.hands.stand();
          if (this.hands.stopped) this.phase = 'draw';
          return;
        }
        if (link?.b && gap < 0.3) {
          this.hands.stand();
          if (!this.hands.stopped) return;
          const along = this.runFrom(link.b, lead);
          // A van alone off the vans' road; off any other, as much as there's room for.
          let take = 0;
          let length = 0;
          for (const v of along) {
            const l = 2 * v.halfLength + v.spec.couplingSlack;
            if (length + l > m.room || (vans && take >= 1)) break;
            length += l;
            take++;
          }
          if (take === 0 || !r.couple(lead, end).ok) {
            this.phase = 'draw';
            return;
          }
          const taken = along.slice(0, take);
          // Parted from the rest beyond.
          const beyondIt = along[take];
          if (beyondIt) this.part(taken.at(-1)!, beyondIt);
          for (const v of taken) {
            v.handBrakeOn = false;
            m.taken.set(v, m.road);
          }
          this.cut.push(...taken);
          m.room -= length;
          // Done with this road: a van taken, or the train full.
          if (vans || beyondIt) this.phase = 'draw';
          return;
        }
        // The next lot wouldn't go: back out with what he has.
        if (link?.b && gap < 30 && m.room < 2 * link.b.halfLength + link.b.spec.couplingSlack) {
          this.hands.stand();
          if (this.hands.stopped) this.phase = 'draw';
          return;
        }
        this.hands.drive(easing(Math.max(0, gap - 0.1), top), dt);
        return;
      }
      case 'stow': {
        // On to the reception road with the train, up near its buffers, and off it.
        const gap = this.aheadGap() - ROAD_SHORT;
        if (gap > 0) {
          this.hands.drive(easing(gap, top), dt);
          return;
        }
        this.hands.stand();
        if (!this.hands.stopped) return;
        this.finishMaking(this.chain());
        r.uncouple(this.engine, 'front');
        this.cut = [];
        this.phase = 'returning';
        return;
      }
    }
  }

  /** A road's dead end, or the works's siding for the one after the last. */
  private segmentOf(k: number): SegmentId | undefined {
    return k === this.yard.roadSegments.length ? this.yard.works?.siding : this.yard.roadSegments[k];
  }

  private part(v: Vehicle, from: Vehicle): void {
    for (const end of ['front', 'rear'] as const) {
      const c = this.railway.couplingAt(v, end);
      if (c && (c.a === from || c.b === from)) this.railway.uncouple(v, end);
    }
  }

  private static lengthOf(vehicles: Vehicle[]): number {
    return vehicles.reduce((s, v) => s + 2 * v.halfLength + v.spec.couplingSlack, 0);
  }

  /** Where each of a cut goes: what the works wants into its siding, the rest wherever there's most room. */
  private worksSorting(cut: Vehicle[]): Map<Vehicle, number> {
    return new Map(cut.map((v) => [v, this.siding!.wants(v) ? this.yard.roadSegments.length : -1]));
  }

  /** A cut in the headshunt with wagons for the works: true if he's to put them straight in, there being time and room. */
  private forWorks(cut: Vehicle[]): boolean {
    if (!this.siding || this.wantedOut) return false;
    const wanted = cut.filter((v) => this.siding!.wants(v));
    if (!wanted.length || this.roomOn(this.siding.segment) < YardPilot.lengthOf(wanted) + ROAD_SHORT + CLEAR_IN) return false;
    if (!this.freeFor(WORKS_TRIP)) return false;
    this.sorting = this.worksSorting(cut);
    return true;
  }

  /** With nothing else to do and time to do it: ready wagons out of the works's siding, or wagons for it off a road. True if he's off. */
  private serveWorks(): boolean {
    const { siding, yard, railway: r } = this;
    if (!siding || !yard.works || this.wantedOut || !this.headshuntEmpty()) return false;
    const segs = [...yard.roadSegments, siding.segment];
    // Somebody else at work in the yard.
    if (r.vehicles.some((v) => v.engine && v !== this.engine && Math.abs(v.velocity) > 0.05 && segs.includes(v.position.seg))) return false;
    const inside = siding.standing();
    const ready = inside.filter((v) => siding.finished(v)).length;
    const room = this.roomOn(siding.segment);
    if (ready && (ready >= READY || ready === inside.length || room < TIGHT)) {
      const cut = this.reach(inside, (v) => siding.finished(v));
      const out = cut?.filter((v) => siding.finished(v)) ?? [];
      const space = Math.max(...yard.roadSegments.map((seg) => this.roomOn(seg)));
      if (cut && space >= YardPilot.lengthOf(out) + ROAD_SHORT + CLEAR_IN) return this.collect(yard.roadSegments.length, cut);
    }
    for (const [k, seg] of yard.roadSegments.entries()) {
      const here = r.vehicles.filter((v) => v.position.seg === seg).sort((a, b) => a.position.s - b.position.s);
      const cut = this.reach(here, (v) => siding.wants(v));
      if (!cut || room < YardPilot.lengthOf(cut.filter((v) => siding.wants(v))) + ROAD_SHORT + CLEAR_IN) continue;
      return this.collect(k, cut);
    }
    return false;
  }

  /** What stands on a road from the ladder end as far as the last wanted he can draw out in one go; none if there's none, or an engine in the way. */
  private reach(standing: Vehicle[], wanted: (v: Vehicle) => boolean): Vehicle[] | null {
    let length = 0;
    let take = 0;
    for (const [i, v] of standing.entries()) {
      length += 2 * v.halfLength + v.spec.couplingSlack;
      if (length > WORKS_CUT || v.engine || v.spec.kind === 'tender') break;
      if (wanted(v)) take = i + 1;
    }
    return take ? standing.slice(0, take) : null;
  }

  private collect(road: number, cut: Vehicle[]): boolean {
    if (!this.freeFor(WORKS_TRIP) || !this.routeTo(road)) return false;
    this.collecting = cut;
    this.sorting = this.worksSorting(cut);
    this.cut = [];
    this.lastRoad = road;
    this.phase = 'collect';
    return true;
  }

  /** The next train to make up, if one's asked for and nothing's waiting to be sorted: he's off for its first road. True if so. */
  private makeNext(): boolean {
    const next = this.orders[0];
    if (!next || this.wantedOut || this.arrivals.length || !this.headshuntEmpty()) return false;
    this.orders.shift();
    const { order } = next;
    const roads = order.van === 'first' ? [order.vans, ...order.roads] : [...order.roads, order.vans];
    this.making = { order, by: next.by, roads, road: -1, taken: new Map(), room: order.length };
    this.cut = [];
    this.phase = 'gather';
    return true;
  }

  /** The train's made up, stood with its van's brake down: `vehicles` from the end its engine's to come on to, the van last. */
  private finishMaking(vehicles: Vehicle[]): void {
    const m = this.making!;
    const van = vehicles.at(-1);
    if (van) van.handBrakeOn = true;
    // (Nothing on the roads for it: there's no train.)
    this.made.set(m.by, vehicles.length ? { vehicles, roadOf: m.taken } : 'failed');
    this.making = null;
  }

  /** A vehicle and those coupled on beyond it, away from `from`, in order. */
  private runFrom(first: Vehicle, from: Vehicle): Vehicle[] {
    const r = this.railway;
    const out = [first];
    let prev = from;
    let at = first;
    for (;;) {
      const next = (['front', 'rear'] as const)
        .map((e) => r.couplingAt(at, e))
        .flatMap((c) => (c ? [c.a === at ? c.b : c.a] : []))
        .find((v) => v !== prev && !out.includes(v));
      if (!next) return out;
      out.push(next);
      [prev, at] = [at, next];
    }
  }

  /** The end of the farthest vehicle he has that's free: away from the rest. */
  private outerEnd(v: Vehicle): 'front' | 'rear' {
    return this.railway.couplingAt(v, 'front') ? 'rear' : 'front';
  }

  /**
   * Straight to the far end of the road with most room for them, if one has
   * enough: for when working them there has gone wrong. True if they're there.
   */
  stable(vehicles: Vehicle[]): boolean {
    const length = vehicles.reduce((s, v) => s + 2 * v.halfLength + v.spec.couplingSlack, 0) + ROAD_SHORT;
    let best: SegmentId | null = null;
    let room = length;
    for (const seg of this.yard.roadSegments.slice(this.reception)) {
      const free = this.roomOn(seg, vehicles);
      if (free >= room) [best, room] = [seg, free];
    }
    if (best === null) return false;
    // Laid from the far end back towards the ladder, the vehicles in the order they're coupled.
    this.railway.teleport(this.inOrder(vehicles), { seg: best, s: room - ROAD_SHORT, dir: -1 });
    return true;
  }

  /** Laid straight at the far end of a road, if there's room: true if they're there. */
  private stableOn(vehicles: Vehicle[], seg: SegmentId): boolean {
    const length = vehicles.reduce((s, v) => s + 2 * v.halfLength + v.spec.couplingSlack, 0) + ROAD_SHORT;
    const room = this.roomOn(seg, vehicles);
    if (room < length) return false;
    this.railway.teleport(vehicles, { seg, s: room - ROAD_SHORT, dir: -1 });
    return true;
  }

  /** The next train on a reception road, if one's waiting, stood with no engine: he sets the road and goes for it. True if he's off. */
  private fetchNext(): boolean {
    const next = this.arrivals[0];
    if (!next || this.wantedOut) return false;
    const r = this.railway;
    const here = next.vehicles.filter((v) => r.vehicles.includes(v));
    if (!here.length) {
      this.arrivals.shift();
      return false;
    }
    if (here.some((v) => Math.abs(v.velocity) > 0.05) || r.coupledSet(here[0]!).some((v) => v.engine)) return false;
    const k = this.yard.roadSegments.indexOf(here[0]!.position.seg);
    if (k < 0 || !this.headshuntEmpty() || !this.routeTo(k)) return false;
    this.arrivals.shift();
    this.sorting = next.roads;
    this.cut = [];
    this.phase = 'fetch';
    return true;
  }

  /** How far he has yet to go on to a road to stand wholly on it, clear of the ladder, m (Infinity while he's not on one). */
  private clearOfLadder(): number {
    const at = this.engine.position;
    if (!this.yard.roadSegments.includes(at.seg)) return Infinity;
    // Roads are laid from the ladder: s is how far along from it.
    return CLEAR_IN + this.engine.halfLength - at.s;
  }

  /** The vehicles coupled ahead of him, nearest first. */
  private chain(): Vehicle[] {
    const r = this.railway;
    const out: Vehicle[] = [];
    let at = this.engine;
    let by = r.couplingAt(this.engine, 'front');
    while (by) {
      const next = by.a === at ? by.b : by.a;
      if (out.includes(next)) break;
      out.push(next);
      const came = by;
      by = (['front', 'rear'] as const).map((e) => r.couplingAt(next, e)).find((c) => c !== undefined && c !== came);
      at = next;
    }
    return out;
  }

  /** Gives up the present move: what he's got straight to a road, and him straight home (or to a road, if he's wanted out). */
  private snap(): void {
    const r = this.railway;
    this.snaps++;
    this.closer = false;
    if (this.making) {
      // A train he was making up: given up, what he has put away again.
      this.made.set(this.making.by, 'failed');
      this.making = null;
    }
    if (this.sorting && this.cut.length) {
      // What's left of the train he's sorting, each cut straight to its road.
      const roads = this.sorting;
      const chain = this.chain();
      for (const v of this.cut) for (const end of ['front', 'rear'] as const) r.uncouple(v, end);
      const byRoad = new Map<number, Vehicle[]>();
      for (const v of chain) byRoad.set(roads.get(v) ?? this.yard.roadSegments.length - 2, [...(byRoad.get(roads.get(v) ?? this.yard.roadSegments.length - 2) ?? []), v]);
      for (const [k, group] of byRoad) {
        const seg = this.segmentOf(k);
        if ((seg === undefined || !this.stableOn(group, seg)) && !this.stable(group)) r.removeVehicles(group);
      }
      this.cut = [];
    }
    this.sorting = null;
    this.block = [];
    this.bringing = null;
    this.offer = null;
    if (this.cut.length) {
      r.uncouple(this.engine, 'front');
      if (!this.stable(this.cut)) r.removeVehicles(this.cut);
      this.cut = [];
    }
    for (const end of ['front', 'rear'] as const) r.uncouple(this.engine, end);
    if (this.wantedOut && this.stable([this.engine])) {
      // Laid facing the ladder: turned to face the buffers, the way he'd have run in.
      this.engine.position = { ...this.engine.position, dir: (-this.engine.position.dir) as 1 | -1 };
      this.phase = 'parked';
    } else {
      r.teleport([this.engine], this.home);
      this.phase = 'home';
    }
    this.moving = 0;
    this.hands.stand();
  }

  /** Coupled vehicles in their order along the line, rear first as `teleport` lays them: laid the other way about, their couplings would part. */
  private inOrder(vehicles: Vehicle[]): Vehicle[] {
    if (vehicles.length < 2) return vehicles;
    const set = new Set(vehicles);
    const linked = (v: Vehicle) =>
      (['front', 'rear'] as const).map((e) => this.railway.couplingAt(v, e)).flatMap((c) => (c ? [c.a === v ? c.b : c.a] : [])).filter((o) => set.has(o));
    const behind = (v: Vehicle) => {
      const c = this.railway.couplingAt(v, 'rear');
      return c !== undefined && set.has(c.a === v ? c.b : c.a);
    };
    const end = vehicles.find((v) => linked(v).length < 2 && !behind(v)) ?? vehicles[0]!;
    const out = [end];
    while (out.length < vehicles.length) {
      const next = linked(out.at(-1)!).find((o) => !out.includes(o));
      if (!next) break;
      out.push(next);
    }
    return out.length === vehicles.length ? out : vehicles;
  }

  /** Wagons left in the headshunt with no engine, stood still: what he's to put away. */
  private waiting(): Vehicle[] | null {
    const link = this.railway.neighbourAt(this.engine, 'front', 100);
    if (!link?.b) return null;
    const set = this.railway.coupledSet(link.b);
    if (set.some((v) => v.engine || v === this.engine)) return null;
    if (set.some((v) => Math.abs(v.velocity) > 0.05 || v.position.seg !== this.yard.headshunt)) return null;
    return set;
  }

  private headshuntEmpty(): boolean {
    return this.railway.vehicles.every((v) => v === this.engine || !this.railway.occupiedSegments(v).includes(this.yard.headshunt));
  }

  /** The leading end's gap to what's ahead: the far end of the cut, or the engine's own front. */
  private aheadGap(): number {
    const r = this.railway;
    if (!this.cut.length) return r.neighbourAt(this.engine, 'front', 400)?.gap ?? Infinity;
    // The far wagon's free end: the one not coupled.
    const lead = this.farthest();
    const outer = r.couplingAt(lead, 'front') ? 'rear' : 'front';
    return r.neighbourAt(lead, outer, 400)?.gap ?? Infinity;
  }

  /** The speed he can stop from in so far, m/s, on his own brake with all that's coupled on: less, the heavier the cut. */
  private canStopIn(distance: number): number {
    const all = this.railway.coupledSet(this.engine).reduce((s, v) => s + v.mass, 0);
    return Math.max(0.3, Math.sqrt(2 * BRAKING * (this.engine.mass / all) * Math.max(0, distance)));
  }

  private farthest(): Vehicle {
    const p = this.railway.bodyPose(this.engine);
    let best = this.cut[0]!;
    let d = -1;
    for (const v of this.cut) {
      const q = this.railway.bodyPose(v);
      const e = Math.hypot(q.x - p.x, q.z - p.z);
      if (e > d) [best, d] = [v, e];
    }
    return best;
  }

  /** Sets the hand points from the headshunt into the road with most room for what's going in, if there's one with enough. */
  private setFor(cut: Vehicle[]): boolean {
    const length = cut.reduce((s, v) => s + 2 * v.halfLength, 0) + 2 * this.engine.halfLength + SPARE + ROAD_SHORT;
    let best = -1;
    let room = length;
    this.yard.roadSegments.forEach((seg, k) => {
      const free = this.roomOn(seg);
      if (k >= this.reception && free >= room) [best, room] = [k, free];
    });
    if (best < 0) return false;
    return this.routeTo(best);
  }

  /** Sets the hand points from the headshunt into a road (from 0; the works's siding is the one after the last), if none is under a vehicle. */
  routeTo(to: number): boolean {
    const intoWorks = this.yard.works !== undefined && to === this.yard.roadSegments.length;
    // The siding's off Road 4's approach.
    const best = intoWorks ? 3 : to;
    const r = this.railway;
    const track = r.track;
    const [p0, ...ladder] = this.yard.ladder;
    // Road 1 is straight through the ladder; Road k leaves it by the (5−k)th turnout.
    const settings: Array<[string, 'normal' | 'reverse']> = [[p0!, 'normal']];
    ladder.forEach((id, i) => {
      const road = ladder.length - i + 1; // P1 → Road 4, P2 → Road 3, P3 → Road 2
      if (best === 0) settings.push([id, 'normal']);
      else if (road === best + 1) settings.push([id, 'reverse']);
      else if (road > best + 1) settings.push([id, 'normal']);
    });
    if (best === 3 && this.yard.works) settings.push([this.yard.works.points, intoWorks ? 'reverse' : 'normal']);
    if (settings.some(([id]) => r.pointsOccupied(id))) return false;
    for (const [id, s] of settings) track.setPoints(id, s);
    return true;
  }

  /** Clear length on a road from its ladder end up to the first vehicle or the buffers (other than `ignoring`), m. */
  roomOn(seg: SegmentId, ignoring: Vehicle[] = []): number {
    const s = this.railway.track.segment(seg);
    let free = s.length;
    for (const v of this.railway.vehicles) if (v.position.seg === seg && !ignoring.includes(v)) free = Math.min(free, v.position.s - v.halfLength);
    return free;
  }
}

/** The `i`th yard's pilot's number: an LMS 3F tank's. */
export const pilotLabel = (i: number, company: Company = 'lms') => (company === 'gwr' ? gwrLabel(PANNIER, i + 1) : `LMS ${7260 + ((i * 53) % 420)}`);
/** The home yard's pilot's, that's the player's. */
export const homePilot = (company: Company = 'lms') => (company === 'gwr' ? gwrLabel(PANNIER, 0) : 'LMS 7456');

/** A pilot for each yard, by its headshunt, numbered as the company's shunting tanks. */
export function yardPilots(railway: Railway, yards: PilotYard[], company: Company = 'lms'): Map<SegmentId, YardPilot> {
  return new Map(yards.map((y, i) => [y.headshunt, new YardPilot(railway, y, pilotLabel(i, company), equalOf(company, JINTY))]));
}
