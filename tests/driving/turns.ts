import { type Company, buildDockBox, buildJunctionBox, buildQuayBox, buildYardBox, CarriageWork, CrossoverHands, describeRunning, DutyRun, engineAtFront, InternalPilot, InternalShift, MineralSidings, OPEN_WAGON_12T, Railway, RunRound, StationMan, SwingBridge, Timetable, WagonStock, worksEngine, WorksPilot, YardGoods, YardPilot, yardPilots, PrivateSiding, type Duty, type TimetabledTrain, type Vehicle } from '../../src/sim';
import { allYards, asItTurnsOut, dateFrom, dayTimetable, DayWeather, dockEngine, dockWaiting, DockWork, generateNetwork, hasDocks, internalEngine, internalRailwaySpecs, mineralSidingsSpec, mulberry32, pilotShift, playerDuties, quayName, standStock, standWarehouse, standYardWagons, stockPlaces, trainsFrom, worksPilotSpec, type Network, type RegionKind } from '../../src/world';
import { workBreakdown } from './assistance';
import { DocksHand, WorksHand } from './hands';
import { YardShunter } from './yardShunter';

const DT = 1 / 30;

/** How a turn went: what was wrong with it (nothing, it's hoped), and how late it was at worst and at the end, min. */
export interface Worked {
  id: string;
  engine: string;
  trouble: string[];
  finished: boolean;
  /** Jobs done, of how many. */
  done: number;
  of: number;
  worst: number;
  final: number | null;
  /** How long it took, min. */
  minutes: number;
  /** The calls and their times, for finding out what happened. */
  log: string;
}

/** The turns there are on a railway on a day, as the start screen offers them. */
export function turnsOn(seed: number, region: RegionKind, date: string, company: Company = 'lms'): { network: Network; day: TimetabledTrain[]; duties: Duty[] } {
  const network = generateNetwork(seed, region);
  network.company = company;
  const day = dayTimetable(network, { date: dateFrom(date)! });
  return { network, day, duties: playerDuties(network, day) };
}

/** Works one of them by computer from booking on to the end, as its card says to. */
export function workTurn(seed: number, region: RegionKind, date: string, id: string, company: Company = 'lms'): Worked {
  const { network, day, duties } = turnsOn(seed, region, date, company);
  const duty = duties.find((d) => d.id === id);
  if (!duty) throw new Error(`no ${id} on ${date}, seed ${seed} (${region})`);
  if (duty.failed) {
    const r = workBreakdown(network, day, duty);
    return { id, engine: duty.engine, trouble: [...r.trouble, ...(r.roughShunts ? ['a rough shunt'] : [])], finished: r.finished, done: r.done.filter(Boolean).length, of: r.done.length, worst: 0, final: null, minutes: r.minutes, log: r.driver };
  }
  return duty.train ? workTrain(network, day, duty, seed, date) : shunt(network, day, duty, seed);
}

const result = (run: DutyRun, trouble: string[], minutes: number, log = ''): Worked => {
  const ticket = run.ticket();
  return {
    id: run.duty.id,
    engine: run.duty.engine,
    trouble: [...trouble, ...(run.roughShunts ? [`${run.roughShunts} rough shunts`] : [])],
    finished: run.finished,
    done: ticket.tasksDone,
    of: ticket.tasksTotal,
    worst: Math.max(0, ...ticket.lines.map((l) => l.late ?? 0)),
    final: ticket.finalLate,
    minutes,
    log,
  };
};

/** The turns that never leave their yard, works or docks: with nobody else about. */
function shunt(network: Network, day: TimetabledTrain[], duty: Duty, seed: number): Worked {
  const railway = new Railway(network.track);
  const others: Array<{ update(dt: number): void }> = [];
  let run: DutyRun;
  let finished = () => true;
  if (duty.works) {
    const m = network.minerals.find((x) => x.name === duty.works!.name)!;
    const spec = internalRailwaySpecs(m)[duty.works.line]!;
    const own = internalEngine(network, m, duty.works.line);
    const hand = new WorksHand(railway, spec, own.spec, own.label);
    others.push(hand, new InternalShift(railway, spec, OPEN_WAGON_12T, hand.engine));
    run = new DutyRun(railway, duty, hand.engine);
    hand.plan(run);
  } else if (duty.docks && hasDocks(network)) {
    const hand = new DocksHand(railway, network);
    standWarehouse(railway, network.docks);
    others.push(hand, new DockWork(railway, network.docks, mulberry32(seed), dockWaiting(network)));
    run = new DutyRun(railway, duty, hand.engine);
    hand.plan(run);
  } else if (duty.sorting) {
    const i = network.yards.findIndex((y) => `${y.name} Sidings` === duty.sorting!.yard);
    const { layout } = network.yards[i]!;
    const pilot = yardPilots(railway, [layout], network.company).get(layout.headshunt)!;
    const items = day.find((t) => t.id === duty.sorting!.train)!.formation.filter((c) => c.sortTo !== undefined);
    const seg = duty.sorting.road;
    const placed = railway.placeRake({ seg, s: network.track.segment(seg).length - 3, dir: -1 }, items.map((c) => [c.spec, c.label]));
    placed.forEach((v, k) => (v.load = v.spec.capacity * items[k]!.load));
    placed[0]!.handBrakeOn = true;
    const to = new Map(items.map((c) => [c.label, c.sortTo!]));
    pilot.receive([...placed].reverse(), (v) => to.get(v.label));
    others.push(pilot);
    run = new DutyRun(railway, duty, pilot.engine);
    finished = () => pilot.snaps === 0;
  } else {
    const { layout } = network.yards[0]!;
    const { spec, label } = duty.engines![0]!;
    const loco = railway.placeRake({ seg: layout.headshunt, s: 20, dir: 1 }, engineAtFront(spec, label).map((c) => [c.spec, c.label])).at(-1)!;
    const { roads, jobs } = pilotShift(network, duty.id === 'pilot-night' ? 'night' : 'day');
    roads.forEach((wagons, i) => standYardWagons(railway, layout.roadSegments[i]!, wagons));
    const routeTo = (k: number) => YardPilot.prototype.routeTo.call({ yard: layout, railway } as unknown as YardPilot, k);
    others.push(new YardShunter(railway, loco, layout, routeTo, jobs.flatMap((j) => j.moves)));
    run = new DutyRun(railway, duty, loco);
  }
  const trouble: string[] = [];
  let t = 0;
  for (; t < 3 * 3600 && !run.finished && !trouble.length; t += DT) {
    for (const o of others) o.update(DT);
    railway.step(DT);
    for (const e of railway.drainEvents()) {
      if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(`${e.type} at ${(t / 60).toFixed(1)} min`);
      if (e.type === 'buffer-impact') run.impact(e.a, e.b, e.speed);
    }
    run.update(duty.bookOn + t);
  }
  if (!finished()) trouble.push('put straight by hand');
  return result(run, trouble, t / 60, run.openTasks.map((x) => x.text).join('; '));
}

/** A train's turn, among the day's others as they turn out, with all the yards and works at work. */
function workTrain(network: Network, day: TimetabledTrain[], duty: Duty, seed: number, date: string): Worked {
  const { track } = network;
  const railway = new Railway(track);
  let traffic: Timetable | null = null;
  let run: DutyRun | null = null;
  // Its own train's described to the signalmen as the player's is, by the turn; the rest by the timetable.
  const describe = {
    describe: (v: Vehicle) => {
      const set = run && railway.coupledSet(v);
      if (!run || !set!.includes(run.engine)) return traffic?.routeOf(v);
      if (duty.train!.kind === 'mineral') return duty.train!.route;
      const rears = [run.duty.train!.formation[0]!.label, ...Object.values(run.duty.rearFrom ?? {})];
      return describeRunning(run.route, set!.some((x) => rears.includes(x.label)));
    },
  };
  const station = network.terminus.throat ? new StationMan(railway, network.terminus.throat, network.terminus.name) : null;
  const great = network.river?.great;
  const boxes = [
    ...allYards(network).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...network.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...network.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    ...(hasDocks(network) ? [buildDockBox(railway, network.docks.junction, network.docks.name, describe)] : []),
    ...(network.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
    ...(station ? [station] : []),
    ...(great ? [new SwingBridge(railway, great.signals, 'Swing Bridge', describe)] : []),
  ];
  // The computer's men on it; made up already, as it is for the player.
  const mine: TimetabledTrain = { ...duty.train!, crew: 'ai', calls: duty.train!.calls.map((c, i) => (i ? c : { ...c, work: c.work.map((w) => (w.type === 'refuge' && w.makeUp ? { ...w, makeUp: undefined } : w)) as typeof c.work })) };
  // What's for a works's siding is put in there by the yard's pilot, after the computer's train has gone on.
  const worked: Duty = { ...duty, tasks: duty.tasks.map(({ call, ...t }) => (t.check.type === 'stand' && network.yards.some((y) => y.layout.works && t.check.type === 'stand' && t.check.segments.includes(y.layout.works.siding)) ? t : { ...t, ...(call ? { call } : {}) })) };
  const start = Math.min(duty.bookOn, mine.enters.time) - 5 * 60;
  const pilots = yardPilots(railway, network.yards.slice(1).map((y) => y.layout), network.company);
  for (const y of network.yards) {
    const pilot = pilots.get(y.layout.headshunt);
    if (!pilot || y.kind === 'marshalling') continue;
    if (y.works && y.layout.works) {
      pilot.siding = new PrivateSiding(railway, y.layout.works.siding, y.works.kind);
      pilot.siding.out = (v) => pilot.goods?.done(v);
    }
    pilot.goods = new YardGoods(railway, y.layout.roadSegments, (v) => pilot.siding?.wants(v) ?? false);
  }
  const sidings = network.minerals.map((m) => new MineralSidings(railway, mineralSidingsSpec(network, m, day, start)));
  const works = network.minerals.map((m, i) => {
    const { spec, label } = worksEngine(m.kind, m.name, 1 + ((network.seed + i) % 3));
    return new WorksPilot(railway, worksPilotSpec(network, m), sidings[i]!, spec, label);
  });
  // (A works's own engines only where the turn goes there: nothing else sees them.)
  const internal = network.minerals.flatMap((m, i) => {
    if (m.description !== mine.route) return [];
    const own = internalRailwaySpecs(m).map((x, k) => {
      const { spec, label } = internalEngine(network, m, k);
      return new InternalPilot(railway, x, OPEN_WAGON_12T, spec, label);
    });
    works[i]!.ignore = (v) => own.some((p) => p.owns(v));
    return own;
  });
  // What's standing about, as the game has it.
  pilotShift(network, 'day').roads.forEach((wagons, i) => standYardWagons(railway, network.yards[0]!.layout.roadSegments[i]!, wagons));
  const when = dateFrom(date)!;
  standStock(railway, network, { day, date: when });
  for (const p of pilots.values()) p.siding?.send(p.siding.standing());
  let docks: DockWork | null = null;
  if (hasDocks(network)) {
    docks = new DockWork(railway, network.docks, mulberry32((seed ^ 0xd0c5) >>> 0), dockWaiting(network));
    standWarehouse(railway, network.docks);
    const own = dockEngine(network);
    railway.addVehicle(own.spec, own.at, own.label).handBrakeOn = true;
  }
  const weather = new DayWeather(when, network.region, seed);
  // (Some end by running on off the end of the line.)
  const last = mine.calls.at(-1)!;
  const end = (last.arrive ?? last.depart ?? last.pass)! + 30 * 60;
  const others = trainsFrom(asItTurnsOut(day, when, seed, weather), start).filter((t) => t.id !== mine.id && t.enters.time < end && !duty.replaces?.includes(t.id) && !t.formation.some((c) => c.label === duty.engine));
  traffic = new Timetable(railway, {
    boxes: boxes.map((b) => b.box),
    pilots,
    sidings,
    works,
    internal,
    ...(station ? { station } : {}),
    stock: new WagonStock(stockPlaces(network)),
    caution: () => 1 - 0.3 * weather.at(now / 3600).fog,
    trains: [mine, ...others],
  });
  const trouble: string[] = [];
  let round: RunRound | null = null;
  let hands: CrossoverHands[] | null = null;
  let snapped = false;
  let rested = false;
  let putAway = false;
  let slept = 0;
  let now = start;
  for (; now < end && !run?.finished; now += DT) {
    traffic.update(DT, now, null);
    railway.step(DT);
    docks?.update(DT);
    const running = traffic.running.find((r) => r.train.id === mine.id);
    const engine = running?.vehicles.find((v) => v.engine);
    if (engine) {
      run ??= new DutyRun(railway, asMadeUp(worked, running!.train), engine);
      hands ??= network.branches.map((b) => new CrossoverHands(railway, b.crossovers, engine));
      // (The run-round works them itself: the station's men only once it's away.)
      if (round?.done && !running!.exchange) for (const h of hands) h.update();
    }
    if (running?.exchange instanceof RunRound) round = running.exchange;
    snapped ||= !!running?.exchange?.snapped || !!running?.refuge?.snapped;
    if (running?.exchange instanceof CarriageWork && running.exchange.phase === 'rest' && !rested) {
      rested = true;
      const till = mine.calls.find((c) => c.work.some((w) => w.type === 'carriages'))!.depart! - 45 * 60;
      slept = till - now;
      now = till;
      traffic.pass(now);
    }
    const ours = (v: Vehicle) => !!running?.vehicles.includes(v);
    for (const b of boxes) {
      b.signalman.update(DT);
      for (const e of b.signalman.drainEvents()) if (e.type === 'spad') {
        const by = traffic.running.find((r) => r.vehicles.includes(e.vehicle));
        trouble.push(`${railwayClock(now)} ${e.vehicle.label} of ${by ? `${by.train.id} (${by.driver.status}; ${by.refuge ? `refuge ${by.refuge.phase}` : by.exchange ? 'exchange' : 'running'})` : 'no train'} passed ${e.signal.name} (${b.box.name}) at danger`);
      }
    }
    for (const e of railway.drainEvents()) {
      if (e.type === 'points-run-through') trouble.push(`${railwayClock(now)} ${e.vehicle.label}${ours(e.vehicle) ? ' (ours)' : ''} ran through ${e.points}`);
      if (e.type === 'coupling-broken') trouble.push(`${railwayClock(now)} ${e.a.label} and ${e.b.label}${ours(e.a) ? ' (ours)' : ''} broke apart`);
      if (e.type === 'buffer-impact' && (ours(e.a) || (e.b && ours(e.b)))) run?.impact(e.a, e.b, e.speed);
    }
    let gone = false;
    for (const e of traffic.drainEvents()) {
      if (e.type === 'cancelled') {
        const at = track.poseAt(e.train.enters.at);
        const near = [...new Set(railway.vehicles.flatMap((v) => {
          const p = track.poseAt(v.position);
          const by = traffic!.running.find((r) => r.vehicles.includes(v));
          return Math.hypot(p.x - at.x, p.z - at.z) < 450 ? [`${by ? by.train.id : v.label} on ${track.segment(v.position.seg).name}`] : [];
        }))];
        trouble.push(`${railwayClock(now)} ${e.train.id} cancelled, to start on ${track.segment(e.train.enters.at.seg).name}: near it ${near.slice(0, 12).join(', ')}`);
      }
      if (e.type === 'gone' && e.train.train.id === mine.id) {
        gone = true;
        putAway = e.train.refuge?.phase === 'inside';
      }
    }
    run?.update(now);
    // (There may be wagons it put off still to be seen to.)
    if (gone && (putAway || run?.nextCall)) break;
  }
  // Inside the yard at the end of its run, there was only the engine to take off.
  // (Nor need the yards' pilots have got round to what's for a works's siding, if they've been busy.)
  const done = run?.finished || (putAway && !run?.nextCall && !!run?.openTasks.every((t) => !t.call || t.call === last.place));
  if (snapped) trouble.push('put straight by hand');
  if (!run) return { id: duty.id, engine: duty.engine, trouble: [...trouble, 'never came on'], finished: false, done: 0, of: duty.tasks.length, worst: 0, final: null, minutes: 0, log: '' };
  const log = run.ticket().lines.map((l) => `${l.place} ${l.booked} ${l.actual}`).join('; ');
  return { ...result(run, trouble, (now - start - slept) / 60, `${log}${run.openTasks.length ? ` | to do: ${run.openTasks.map((t) => t.text).join('; ')}` : ''}`), finished: done };
}

/** The turn with the wagons its train was really made up of, from what was in the yard, in place of those on the card. */
function asMadeUp(duty: Duty, real: TimetabledTrain): Duty {
  const label = new Map(duty.train!.formation.map((c, i) => [c.label, real.formation[i]?.label ?? c.label]));
  const now = (l: string) => label.get(l) ?? l;
  const tasks = duty.tasks.map((t) => {
    const k = t.check;
    if (k.type === 'stand' || k.type === 'coupled') return { ...t, check: { ...k, labels: k.labels.map(now) } };
    return k.type === 'run-round' ? { ...t, check: { ...k, labels: k.labels.map(now), next: now(k.next) } } : t;
  });
  const rearFrom = duty.rearFrom && Object.fromEntries(Object.entries(duty.rearFrom).map(([place, l]) => [place, now(l)]));
  return { ...duty, tasks, ...(rearFrom ? { rearFrom } : {}), train: { ...duty.train!, formation: duty.train!.formation.map((c) => ({ ...c, label: now(c.label) })) } };
}

const railwayClock = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}.${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;
