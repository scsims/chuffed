import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { SegmentId, Track, TrackPosition } from '../track/Track';
import type { Call, GameTime } from '../timetable/types';
import type { Duty, DutyTask, TaskCheck } from './types';

/**
 * The player's turn as it goes: which jobs are done, when the train got to
 * and left each call, signals passed at danger and rough shunts. At the end
 * it makes out the driver's ticket.
 */

export interface CallRecord {
  call: Call;
  arrived?: GameTime;
  departed?: GameTime;
  /** At a refuge: when the whole train was first in off the main. Made up in a yard and away over the crossover: when it first stood back beyond the crossover's disc. */
  inside?: GameTime;
  /** For a call passed without stopping. */
  passed?: GameTime;
  /** Stood with the work there done and the train made up: the next move's away. (Buffering up to couple isn't leaving.) */
  ready?: boolean;
}

export interface Ticket {
  duty: string;
  lines: Array<{ place: string; booked: string; actual: string; late: number | null }>;
  tasksDone: number;
  tasksTotal: number;
  spads: number;
  roughShunts: number;
  /** Minutes late at the last call, if there was a train. */
  finalLate: number | null;
  remark: string;
}

/** The next job with wagons in it: what it is, and those of them not yet where, or as, it wants them. */
export interface WagonJob {
  text: string;
  wagons: Vehicle[];
  /** The track they're to be left on, anywhere on any of it; none if it's only to couple on to them. */
  to: SegmentId[];
}

/** Near enough a call's mark to count as being there, m, either way along the line. */
const AT_CALL = 60;
/** Set back beyond a crossover's disc by less than this, m, a train's there to go over it. */
const BACK_OF_DISC = 150;
/** Buffing up harder than this, m/s (4 mph), is a rough shunt. */
const ROUGH = 1.8;

export class DutyRun {
  readonly done: boolean[];
  readonly calls: CallRecord[];
  spads = 0;
  roughShunts = 0;
  private finishedAt: GameTime | null = null;
  /** Where the engine's to stand to go over the crossover, if the train's made up in a yard and goes out that way. */
  private readonly beyondDisc: Array<{ seg: number; lo: number; hi: number }> | null;
  private readonly spans: Array<Array<{ seg: number; lo: number; hi: number }>>;

  constructor(
    readonly railway: Railway,
    readonly duty: Duty,
    readonly engine: Vehicle,
  ) {
    const over = duty.train?.calls[0]?.work.flatMap((w) => (w.type === 'refuge' && w.start && w.over ? [w.over.back] : []))[0];
    this.beyondDisc = over ? around(railway.track, over, BACK_OF_DISC, [-1]) : null;
    this.done = duty.tasks.map(() => false);
    this.calls = (duty.train?.calls ?? []).map((call) => ({ call }));
    this.spans = this.calls.map((c) => (c.call.at ? around(railway.track, c.call.at, AT_CALL) : []));
  }

  /** The vehicles moving with the engine. */
  get train(): Vehicle[] {
    return this.railway.coupledSet(this.engine);
  }

  /** The first call not yet finished with, or null. */
  get nextCall(): CallRecord | null {
    return this.calls.find((c, i) => !this.callDone(c, i)) ?? null;
  }

  get finished(): boolean {
    return this.finishedAt !== null;
  }

  /** The train's description for the signalmen: its own, or once it's away from where it ran round to go on another way, that one's. */
  get route(): string | undefined {
    // Out of a yard to cross over: shunting, till it's stood at the crossover.
    if (this.beyondDisc && this.calls[0]!.inside === undefined) return 'main:cross';
    let route = this.duty.train?.route;
    for (const c of this.calls) for (const w of c.call.work) if (w.type === 'run-round' && w.route !== undefined && c.departed !== undefined) route = w.route;
    return route;
  }

  /** Jobs still to do, in order. */
  get openTasks(): DutyTask[] {
    return this.duty.tasks.filter((_, i) => !this.done[i]);
  }

  /** What to shunt next, for the player to find: null once there's nothing left to move. */
  get wagonJob(): WagonJob | null {
    const ours = new Set(this.train);
    for (const t of this.openTasks) {
      const k = t.check;
      if (k.type !== 'stand' && k.type !== 'coupled' && k.type !== 'run-round') continue;
      // Running round, it's the far end of the train she's to go to.
      const labels = k.type === 'run-round' ? [k.next] : k.labels;
      const wagons = this.railway.vehicles.filter((v) => labels.includes(v.label) && (k.type === 'stand' ? !standsAs(k, v, ours) || (k.on !== undefined && !this.railway.coupledSet(v).some((x) => x.label === k.on)) : k.type === 'run-round' || !ours.has(v)));
      if (wagons.length) return { text: t.text, wagons, to: k.type === 'stand' ? k.segments : [] };
    }
    return null;
  }

  /** A train vehicle of ours passed a signal at danger, or buffered up hard: tell the run. */
  spad(vehicle: Vehicle): void {
    if (this.train.includes(vehicle)) this.spads++;
  }

  impact(a: Vehicle, b: Vehicle | null, speed: number): void {
    const ours = this.train;
    if (speed > ROUGH && (ours.includes(a) || (b !== null && ours.includes(b)))) this.roughShunts++;
  }

  /** Call each frame with the game time. Returns what's newly done, for the player to be told. */
  update(now: GameTime): string[] {
    const news: string[] = [];
    if (this.finishedAt !== null) return news;
    this.duty.tasks.forEach((t, i) => {
      if (!this.done[i] && (!t.last || this.done.every((d, k) => d || k === i)) && this.check(t)) {
        this.done[i] = true;
        const late = t.by === undefined ? 0 : Math.round((now - t.by) / 60);
        news.push(`Done: ${t.text}${t.by === undefined ? '' : late > 0 ? ` (${late} min late)` : `, with ${-late} min in hand`}`);
      }
    });

    const train = this.train;
    const speed = Math.abs(this.engine.velocity);
    const there = (i: number) => train.some((v) => this.spans[i]!.some((s) => s.seg === v.position.seg && v.position.s >= s.lo && v.position.s <= s.hi));
    // Calls in order: only the next one counts, so a platform passed on the way back doesn't.
    const i = this.calls.findIndex((c, k) => !this.callDone(c, k));
    const c = this.calls[i];
    if (c) {
      const stops = c.call.pass === undefined;
      // A refuge's train is in once it stands with the engine, going in last, on the exit road or the headshunt.
      const refuge = c.call.work.find((w) => w.type === 'refuge');
      const { seg, s } = this.engine.position;
      const in_ = i === 0 && this.beyondDisc ? this.beyondDisc.some((x) => x.seg === seg && s >= x.lo && s <= x.hi) : refuge?.type === 'refuge' && [refuge.exit.seg, refuge.headshunt].includes(seg);
      if (refuge && c.arrived !== undefined && c.inside === undefined && speed < 0.1 && in_) c.inside = now;
      if (stops) {
        // Where the train's made up it's there to begin with, however far a short one stands from the mark.
        const startsHere = i === 0 && this.duty.train!.enters.place === c.call.place;
        if (c.arrived === undefined && speed < 0.1 && (startsHere || there(i))) {
          c.arrived = now;
          if (c.call.depart !== undefined || i === 0) news.push(`At ${c.call.name}`);
        } else if (c.arrived !== undefined && c.departed === undefined && c.call.depart !== undefined) {
          if (!this.readyToGo(c)) c.ready = false;
          else if (speed < 0.1) c.ready = true;
          if (c.ready && speed > 0.5) {
            c.departed = now;
            const late = Math.round((now - c.call.depart) / 60);
            news.push(late < 0 ? `Left ${c.call.name} ${-late} min early!` : `Left ${c.call.name}${late > 0 ? `, ${late} late` : ', right time'}`);
          }
        }
      } else if (c.passed === undefined && there(i)) {
        c.passed = now;
        const late = Math.round((now - c.call.pass!) / 60);
        news.push(`Passed ${c.call.name}${late > 0 ? `, ${late} late` : late < 0 ? `, ${-late} early` : ', right time'}`);
      }
    }

    const tasksDone = this.done.every(Boolean);
    const callsDone = this.calls.every((x, k) => this.callDone(x, k));
    if (tasksDone && callsDone) {
      this.finishedAt = now;
      news.push('Turn finished');
    }
    return news;
  }

  /**
   * Away from a call only with the work there done and the train made up
   * again (its last vehicle behind the engine): shunting the yard is not
   * leaving it.
   */
  private readyToGo(c: CallRecord): boolean {
    const work = this.duty.tasks.every((t, k) => t.call !== c.call.place || this.done[k]);
    const rear = this.duty.rearFrom?.[c.call.place] ?? this.duty.train?.formation[0]?.label;
    // Setting back into a refuge isn't leaving it: coming out is.
    if (c.call.work.some((w) => w.type === 'refuge') && c.inside === undefined) return false;
    return work && (rear === undefined || this.train.some((v) => v.label === rear));
  }

  private callDone(c: CallRecord, i: number): boolean {
    if (c.call.pass !== undefined) return c.passed !== undefined;
    const last = i === this.calls.length - 1;
    // The last call ends the turn on arrival; others once the train's away again.
    return last || c.call.depart === undefined ? c.arrived !== undefined : c.departed !== undefined;
  }

  private check(t: DutyTask): boolean {
    const k = t.check;
    const e = this.engine.engine!;
    switch (k.type) {
      case 'stand': {
        const ours = new Set(this.train);
        return k.labels.every((label) => {
          const v = this.railway.vehicles.find((x) => x.label === label);
          return v !== undefined && standsAs(k, v, ours) && (!k.on || this.railway.coupledSet(v).some((x) => x.label === k.on));
        });
      }
      case 'at': {
        const v = this.railway.vehicles.find((x) => x.label === k.label);
        if (!v || Math.abs(v.velocity) > 0.1) return false;
        const { track } = this.railway;
        const front = track.poseAt(track.move(v.position, v.halfLength).position);
        const mark = track.poseAt(k.at);
        return Math.hypot(front.x - mark.x, front.z - mark.z) <= k.within;
      }
      case 'engine':
        return k.segments.includes(this.engine.position.seg) && Math.abs(this.engine.velocity) < 0.1;
      case 'coupled': {
        const ours = this.train;
        return k.labels.every((label) => ours.some((v) => v.label === label));
      }
      case 'run-round': {
        const ours = this.train;
        // Her front to them, as she came in; or if she's been turned, her tender.
        const tender = (['front', 'rear'] as const).map((end) => this.railway.couplingAt(this.engine, end)).flatMap((c) => (c ? [c.a, c.b] : [])).find((v) => v.spec.kind === 'tender');
        const on = [this.engine, ...(tender ? [tender] : [])].flatMap((v) => (['front', 'rear'] as const).map((end) => this.railway.couplingAt(v, end))).flatMap((c) => (c ? [c.a, c.b] : []));
        return k.labels.every((label) => ours.some((v) => v.label === label)) && on.some((v) => v.label === k.next);
      }
      case 'steam':
        return e.pressureGauge >= k.pressure;
      case 'fire':
        return e.fireMass >= k.mass;
      case 'glass':
        return e.glassLevel >= k.level;
      case 'tanks':
        return e.tankWater >= e.spec.tankCapacity * k.fraction;
    }
  }

  /** The driver's ticket for the turn so far. */
  ticket(): Ticket {
    const time = (t: number | undefined) => (t === undefined ? '—' : clock(t));
    const lines = this.calls.map((r) => {
      const booked = r.call.depart ?? r.call.pass ?? r.call.arrive;
      const actual = r.call.depart !== undefined ? r.departed : r.call.pass !== undefined ? r.passed : r.arrived;
      return {
        place: r.call.name,
        booked: `${r.call.pass !== undefined ? 'pass ' : r.call.depart !== undefined ? 'dep ' : 'arr '}${time(booked)}`,
        actual: time(actual),
        late: booked !== undefined && actual !== undefined ? Math.round((actual - booked) / 60) : null,
      };
    });
    const last = [...lines].reverse().find((l) => l.late !== null);
    const finalLate = this.calls.length > 0 ? (last?.late ?? null) : null;
    const tasksDone = this.done.filter(Boolean).length;
    return {
      duty: this.duty.title,
      lines,
      tasksDone,
      tasksTotal: this.done.length,
      spads: this.spads,
      roughShunts: this.roughShunts,
      finalLate,
      remark: remark(this.spads, this.roughShunts, finalLate, tasksDone === this.done.length),
    };
  }
}

/** Whether a vehicle stands where and as a job wants it, `ours` being what's coupled to the engine. */
function standsAs(k: Extract<TaskCheck, { type: 'stand' }>, v: Vehicle, ours: ReadonlySet<Vehicle>): boolean {
  return k.segments.includes(v.position.seg) && (!k.detached || !ours.has(v)) && (!k.empty || (v.load === 0 && v.tilt === 0));
}

/** The stretch of line within `d` metres of a position, both ways (or one: 1 the way it faces). */
function around(track: Track, at: TrackPosition, d: number, ways: Array<1 | -1> = [1, -1]): Array<{ seg: number; lo: number; hi: number }> {
  const out: Array<{ seg: number; lo: number; hi: number }> = [];
  for (const dir of ways) {
    track.walk(at.seg, at.s, (at.dir * dir) as 1 | -1, d, (s) => void out.push({ seg: s.seg, lo: Math.min(s.from, s.to), hi: Math.max(s.from, s.to) }));
  }
  return out;
}

function clock(seconds: number): string {
  const m = Math.floor((((seconds / 60) % 1440) + 1440) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`;
}

/** What the shed foreman has to say. */
function remark(spads: number, rough: number, late: number | null, allDone: boolean): string {
  if (spads > 0) return 'Passed a signal at danger. You\'ll be seeing the District Superintendent about that.';
  if (!allDone) return 'Work left undone. Somebody else will have to finish it.';
  if (rough > 2) return 'The guard says he\'s still picking himself up off the van floor. Gently with them.';
  if (late !== null && late > 5) return 'Lost time. The Control will want to know why.';
  if (late !== null && late <= 0 && rough === 0) return 'Right time and not a bump. A credit to the shed.';
  return 'A fair turn. Book off and get your tea.';
}
