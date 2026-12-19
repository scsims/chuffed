import { expect, it } from 'vitest';
import { buildYardBox, DutyRun, Guard, Railway, Timetable, type SignallingEvent, type TimetabledTrain, type Vehicle } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, playerDuties } from '../../src/world';


/** The player's train, driven here by a steady driver who leaves the yard work to the test: no put-offs of his own. */
const byHand = (t: TimetabledTrain): TimetabledTrain => ({
  ...t,
  calls: t.calls.map((c) => ({ ...c, work: c.work.map((w) => (w.type === 'detach' ? { type: w.type, vehicles: w.vehicles, count: w.count, road: w.road } : w)) })),
});
const DT = 1 / 30;

/**
 * The pick-up goods's work at a yard, done as a driver would: uncouple
 * behind the wagons for it, draw them past the disc and whistle, set them
 * back into the headshunt, come out at the exit signal and set back on to
 * the train. Every move under the signalman's routes, nothing run through,
 * no signal passed at danger.
 */
it('puts off a yard\'s wagons under the signalman, and gets back to its train', () => {
  const n = generateNetwork(1930);
  const duty = playerDuties(n, dayTimetable(n)).find((d) => d.id.startsWith('DG'))!;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const boxes = allYards(n).map((y) => ({ y, ...buildYardBox(railway, y.layout, `${y.name} Sidings`, { describe: (v) => timetable?.routeOf(v) }) }));
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [{ ...byHand(duty.train!), crew: 'ai' }] });
  const first = duty.train!.calls.find((c) => c.arrive !== undefined && c.name.endsWith('Sidings'))!;
  const yard = boxes.find((b) => `${b.y.name} Sidings` === first.name)!;
  const signalling: SignallingEvent[] = [];
  const runThrough: string[] = [];
  let driven: Vehicle | null = null;
  let run: DutyRun | null = null;
  let guard: Guard | null = null;
  let speed = 0;
  let now = duty.train!.enters.time;
  const step = () => {
    if (driven) {
      // Regulator and reverser for the speed wanted along her front, or the brake.
      const c = driven.controls!;
      const v = driven.velocity;
      if (speed !== 0) c.reverser = Math.sign(speed) * 0.75;
      const short = Math.sign(speed) * (speed - v);
      c.regulator = speed !== 0 && short > 0.3 ? Math.min(0.5, 0.15 + short * 0.2) : 0;
      c.brake = speed === 0 || short < -0.5 ? Math.min(1, 0.3 + Math.abs(v) * 0.3) : 0;
    }
    now += DT;
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    for (const e of railway.drainEvents()) if (e.type === 'points-run-through') runThrough.push(`${e.points} by ${e.vehicle.label}`);
    run?.update(now);
    guard?.update();
  };
  /** Drive at `v` until `done`, then stand. */
  const drive = (v: number, done: () => boolean, max = 240) => {
    speed = v;
    let t = 0;
    for (; t < max && !done(); t += DT) step();
    speed = 0;
    for (let k = 0; k < 4; k += DT) step();
    return t < max;
  };
  const whistle = (engine: Vehicle) => {
    engine.controls!.whistle = true;
    for (let t = 0; t < 0.5; t += DT) step();
    engine.controls!.whistle = false;
    for (let t = 0; t < 20; t += DT) step();
  };
  const said = () => signalling.filter((e) => e.type === 'signalman').map((e) => (e as { text: string }).text);
  const seg = (v: Vehicle) => n.track.segment(v.position.seg).name;

  // A steady driver brings her in to the yard.
  let record = null as Timetable['running'][number]['record'][number] | null;
  for (let t = 0; t < 40 * 60 && record?.arrived === undefined; t += DT) {
    timetable.update(DT, now, null);
    step();
    const e = timetable.running[0]?.vehicles.find((v) => v.engine);
    if (!run && e) run = new DutyRun(railway, duty, e);
    if (!guard && e) guard = new Guard(railway, timetable.running[0]!.vehicles.at(-1)!);
    record = timetable.running[0]?.record.find((r) => r.call.place === first.place) ?? null;
  }
  expect(record?.arrived).toBeDefined();
  const train = timetable.running[0]!.vehicles; // front first
  const engine = train.find((v) => v.engine)!;
  const brakeVan = train.at(-1)!;
  // From here the player drives: the timetable's driver is done with.
  expect(run!.calls.find((c) => c.call.place === first.place)!.arrived).toBeDefined();
  driven = engine;
  const task = duty.tasks.find((t) => t.call === first.place)!;
  if (task.check.type !== 'stand') throw new Error('a stand check');
  const labels = task.check.labels;

  // Uncouple behind the yard's wagons, and draw them forward past the disc.
  // The labels are listed rear first, as the formation is: the first is furthest from the engine.
  const last = train.find((v) => v.label === labels[0])!;
  expect(train.indexOf(last)).toBe(1 + labels.length);
  expect(railway.uncouple(last, 'rear')).toBe(true);
  const cut = railway.coupledSet(engine);
  const disc = n.track.poseAt(yard.y.layout.sites.mainToYard);
  const beyond = (v: Vehicle) => {
    const p = n.track.poseAt(v.position);
    return -((p.x - disc.x) * Math.cos(disc.heading) + (p.z - disc.z) * Math.sin(disc.heading)) - v.halfLength;
  };
  expect(drive(2.5, () => beyond(last) > 6)).toBe(true);
  whistle(engine);
  expect(said().at(-1)).toMatch(/into the yard/);

  // Back into the headshunt.
  // The hand points by the headshunt: the yard's points are named after its connection's, P5.
  n.track.setPoints(yard.y.layout.junction.points.replace(/P5$/, 'P0'), 'reverse');
  const headshunt = yard.y.layout.headshunt;
  drive(-2, () => last.position.seg === headshunt && (railway.neighbourAt(last, 'rear', 30)?.gap ?? 99) < 8);
  expect(cut.filter((v) => labels.includes(v.label)).every((v) => v.position.seg === headshunt)).toBe(true);
  const tender = cut.find((v) => !v.engine && !labels.includes(v.label))!;
  railway.uncouple(tender, 'rear');
  step();
  expect(run!.done[duty.tasks.indexOf(task)]).toBe(true);

  // Not away from the yard yet, shunting about in it.
  expect(run!.calls.find((c) => c.call.place === first.place)!.departed).toBeUndefined();

  // Out at the exit signal on to the main, clear of the points, and back on to the train.
  // Up to the exit signal, and whistle.
  const exit = n.track.poseAt(yard.y.layout.sites.yardExit);
  const toExit = () => {
    const p = n.track.poseAt(engine.position);
    return Math.hypot(p.x - exit.x, p.z - exit.z);
  };
  expect(drive(2, () => toExit() < 25, 120)).toBe(true);
  whistle(engine);
  expect(said().at(-1)).toMatch(/back to the train/);
  expect(drive(3, () => seg(engine) === 'Down main' && seg(tender) === 'Down main', 120)).toBe(true);
  drive(3, () => yard.box.levers.every((l) => l.state === 'normal'), 30);
  expect(yard.box.lever(5).state).toBe('normal');
  const front = railway.coupledSet(brakeVan);
  const gap = () => railway.neighbourAt(tender, 'rear', 30)?.gap ?? 99;
  expect(drive(-2, () => gap() < 1, 200)).toBe(true);
  // Buffer up gently, and couple.
  drive(-1, () => gap() < 0.05, 30);
  const coupled = railway.couple(tender, 'rear');
  expect(coupled.ok ? 'coupled' : coupled.reason).toBe('coupled');
  expect(railway.coupledSet(engine).length).toBe(front.length + 2);

  // Away from the yard, now the work's done and she's made up again.
  drive(3, () => Math.abs(engine.velocity) > 1, 60);
  expect(run!.calls.find((c) => c.call.place === first.place)!.departed).toBeDefined();
  expect(runThrough).toEqual([]);
  expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
}, 180000);
