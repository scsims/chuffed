import { describe, expect, it } from 'vitest';
import { buildYardBox, CATTLE_WAGON, DutyRun, JINTY, OPEN_WAGON_12T, Railway, Timetable, type Duty, type TimetabledTrain } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, playerDuties, withPreparation } from '../../src/world';


/**
 * The player's train, driven here by a steady driver who puts nothing off:
 * no put-offs of his own, and no refuges (their stands are for the train
 * once it's shorter).
 */
const byHand = (t: TimetabledTrain): TimetabledTrain => ({
  ...t,
  calls: t.calls.filter((c) => !c.work.some((w) => w.type === 'refuge')).map((c) => ({ ...c, work: c.work.map((w) => (w.type === 'detach' ? { type: w.type, vehicles: w.vehicles, count: w.count, road: w.road } : w)) })),
});
const DT = 1 / 30;

describe('turns of duty', () => {
  it.each([1930, 42])('offers the yard pilot and trains from the day, for the main, the branch and across the country, goods among them, two mineral trips, the engine of a large works, the docks and three long turns (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const duties = playerDuties(n, dayTimetable(n));
    // A Down and an Up stopper, the Down express, and the branch train, from the early afternoon.
    expect(duties.filter((d) => !d.night).map((d) => d.id.replace(/\d+$/, ''))).toEqual(['pilot', 'DS', 'US', 'DE', 'DB', 'DX', 'DG', 'DM', 'DL', 'marshalling-pilot', 'MT', 'MT', seed === 1930 ? 'works-pit' : 'works-ash', ...(seed === 1930 ? [] : ['UQ']), 'docks', 'LB', 'LB', 'RX', 'breakdown']);
    // Each the first of its kind from its time: within the hour, as every pattern runs stoppers and branch trains at least
    // hourly; the express within two, as some run every other hour between the peaks.
    for (const [d, after, within] of [[duties[1]!, 1315, 100], [duties[2]!, 1315, 100], [duties[3]!, 1315, 200], [duties[4]!, 1400, 100]] as const) {
      expect(Number(d.id.slice(2))).toBeGreaterThanOrEqual(after);
      expect(Number(d.id.slice(2))).toBeLessThan(after + within);
    }
    const branch = duties.find((d) => d.id.startsWith('DB'))!;
    // The express runs the length of the line.
    expect(duties.find((d) => d.id.startsWith('DE'))!.summary).toContain(`${Math.round(n.length / 100) / 10} km`);
    expect(branch.train!.route).toBe('branch');
    expect(branch.summary).toContain(n.junctions[0]!.name);
    // The branch's goods: the whole train to be left in the yard at its town, van and all.
    const local = duties.find((d) => d.id.startsWith('DL'))!;
    const { yard } = n.branches[0]!;
    expect(local.summary).toContain(yard.name);
    expect(local.tasks).toHaveLength(1);
    const put = local.tasks[0]!.check as { labels: string[]; segments: number[] };
    expect(put.labels).toHaveLength(local.train!.formation.filter((c) => c.for).length + 1);
    expect(put.segments).toContain(yard.layout.headshunt);
    expect(local.train!.calls.at(-1)!.place).toBe(local.tasks[0]!.call);
    // The trips: a morning and an afternoon, to two works, each to leave its wagons and come away with the ones waiting.
    const trips = duties.filter((d) => d.train?.kind === 'mineral');
    expect(trips[0]!.bookOn).toBeLessThan(9 * 3600);
    expect(trips[1]!.bookOn).toBeGreaterThan(13 * 3600);
    expect(new Set(trips.map((d) => d.train!.route)).size).toBe(2);
    for (const d of trips) {
      expect(d.tasks.map((t) => t.check.type)).toEqual(['stand', 'coupled']);
      expect(d.summary).toContain('staff');
      const works = d.train!.calls.find((c) => c.work.some((w) => w.type === 'exchange'))!.place;
      expect(d.rearFrom?.[works]).toBe((d.tasks[1]!.check as { labels: string[] }).labels.at(-1));
    }
    for (const d of duties.filter((x) => x.train)) {
      expect(d.train!.crew).toBe('player');
      expect(d.bookOn).toBeLessThanOrEqual(d.train!.enters.time + 60);
    }
  });

  it.each([1930, 42])("offers the marshalling yard's pilot, to sort a through goods, and a goods made up there (seed %i)", (seed) => {
    const n = generateNetwork(seed);
    const day = dayTimetable(n);
    const duties = playerDuties(n, day);
    const yard = n.yards.find((y) => y.kind === 'marshalling')!;
    const pilot = duties.find((d) => d.id === 'marshalling-pilot')!;
    const through = day.find((t) => t.id === pilot.sorting!.train)!;
    // Booked on once it's in, on Road 1, to put every wagon and the van on the road it's labelled for.
    expect(pilot.sorting).toMatchObject({ yard: `${yard.name} Sidings`, road: yard.layout.roadSegments[0] });
    expect(pilot.bookOn).toBeGreaterThan(through.calls.at(-1)!.arrive!);
    expect(pilot.train).toBeUndefined();
    const sorted = through.formation.filter((c) => c.sortTo !== undefined);
    expect(pilot.tasks.flatMap((t) => (t.check.type === 'stand' ? t.check.labels : [])).sort()).toEqual(sorted.map((c) => c.label).sort());
    for (const t of pilot.tasks) {
      const check = t.check as { labels: string[]; segments: number[] };
      const road = yard.layout.roadSegments.indexOf(check.segments[0]!) + 1;
      for (const l of check.labels) expect(sorted.find((c) => c.label === l)!.sortTo).toBe(road);
      expect(t.text).toContain(`Road ${road}`);
    }
    // Its goods, made up for the player at the exit signal.
    const goods = duties.find((d) => d.id.startsWith('DM'))!;
    expect(goods.summary).toContain('the marshalling yard');
    expect(goods.train!.calls[0]!.place).toBe(n.places.find((p) => p.name === `${yard.name} Sidings`)!.id);
    expect(goods.tasks.length).toBeGreaterThan(0);
  });

  it('ticks off the pilot jobs by where the wagons stand, and finishes when both are done', () => {
    const n = generateNetwork(1930);
    const railway = new Railway(n.track);
    const road = (k: number) => n.yards[0]!.layout.roadSegments[k - 1]!;
    // (Jobs of its own: the real turn's are made up for the seed.)
    const pilot: Duty = {
      ...playerDuties(n, dayTimetable(n))[0]!,
      tasks: [
        { text: "Road 3's wagons on to Road 2", check: { type: 'stand', labels: ['Hulme Gas Works 9', 'Irwell Chemical 33', 'Pendlebury Coal 270'], segments: [road(2)], detached: true } },
        { text: 'The cattle wagons from Road 1 on to Road 3', check: { type: 'stand', labels: ['LMS 14402', 'LMS 14517'], segments: [road(3)], detached: true } },
      ],
    };
    const engine = railway.addVehicle(JINTY, { seg: n.yards[0]!.layout.headshunt, s: 40, dir: 1 }, 'LMS 7456');
    const run = new DutyRun(railway, pilot, engine);
    ['Hulme Gas Works 9', 'Irwell Chemical 33', 'Pendlebury Coal 270'].forEach((l, i) => railway.addVehicle(OPEN_WAGON_12T, { seg: road(3), s: 70 + i * 7, dir: 1 }, l));
    const cattle = ['LMS 14402', 'LMS 14517'].map((l, i) => railway.addVehicle(CATTLE_WAGON, { seg: road(1), s: 50 + i * 8, dir: 1 }, l));
    expect(run.update(0)).toEqual([]);
    // The first job's wagons are the ones to find, wherever they are.
    const next = () => run.wagonJob?.wagons.map((v) => v.label).sort();
    expect(next()).toEqual(['Hulme Gas Works 9', 'Irwell Chemical 33', 'Pendlebury Coal 270']);
    expect(run.wagonJob).toMatchObject({ text: "Road 3's wagons on to Road 2", to: [road(2)] });
    // Shunted (here, simply put) on to Road 2.
    railway.removeVehicles(railway.vehicles.filter((v) => /Hulme|Irwell|Pendlebury/.test(v.label)));
    ['Hulme Gas Works 9', 'Irwell Chemical 33', 'Pendlebury Coal 270'].forEach((l, i) => railway.addVehicle(OPEN_WAGON_12T, { seg: road(2), s: 70 + i * 7, dir: 1 }, l));
    expect(run.update(60)).toEqual(["Done: Road 3's wagons on to Road 2"]);
    expect(run.finished).toBe(false);
    expect(next()).toEqual(['LMS 14402', 'LMS 14517']);
    expect(run.wagonJob!.to).toEqual([road(3)]);
    railway.removeVehicles([cattle[0]!]);
    railway.addVehicle(CATTLE_WAGON, { seg: road(3), s: 50, dir: 1 }, 'LMS 14402');
    // One there already: only the other's left to find.
    expect(next()).toEqual(['LMS 14517']);
    railway.removeVehicles(railway.vehicles.filter((v) => /^LMS 14/.test(v.label)));
    ['LMS 14402', 'LMS 14517'].forEach((l, i) => railway.addVehicle(CATTLE_WAGON, { seg: road(3), s: 50 + i * 8, dir: 1 }, l));
    expect(run.update(120)).toContain('Turn finished');
    expect(run.wagonJob).toBeNull();
    const ticket = run.ticket();
    expect(ticket.tasksDone).toBe(2);
    expect(ticket.lines).toEqual([]);
    expect(ticket.remark).toMatch(/credit|fair/i);
  });

  it('finds the engine cold when the player prepares it, and ticks the preparation off as she comes round', () => {
    const n = generateNetwork(1930);
    const railway = new Railway(n.track);
    const engine = railway.addVehicle(JINTY, { seg: n.yards[0]!.layout.headshunt, s: 40, dir: 1 }, 'LMS 7456');
    const e = engine.engine!;
    const duty = withPreparation(playerDuties(n, dayTimetable(n))[0]!, { workingPressure: e.spec.workingPressure, grateScale: e.grateScale });
    expect(duty.bookOn).toBe(13 * 3600 - 40 * 60);
    e.standCold(40 * 6894.757, 40, 0.3, 0.4);
    const run = new DutyRun(railway, duty, engine);
    run.update(0);
    expect(run.done.slice(0, 4)).toEqual([false, false, false, false]);
    e.standCold(e.spec.workingPressure - 5 * 6894.757, 200, 0.7, 1);
    run.update(1);
    expect(run.done.slice(0, 4)).toEqual([true, true, true, true]);
  });

  it('keeps the times of a train worked along the line, and makes out the ticket', () => {
    const n = generateNetwork(1930);
    const railway = new Railway(n.track);
    const boxes = allYards(n).map((y) => buildYardBox(railway, y.layout, y.name));
    const duty = playerDuties(n, dayTimetable(n)).find((d) => d.id.startsWith('DS'))!;
    // Let a steady driver work it, standing in for the player.
    const timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [{ ...byHand(duty.train!), crew: 'ai' }] });
    let now = duty.bookOn;
    let run: DutyRun | null = null;
    const news: string[] = [];
    for (let t = 0; t < 60 * 60 && !run?.finished; t += DT) {
      now += DT;
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) b.signalman.update(DT);
      const engine = timetable.running[0]?.vehicles.find((v) => v.engine);
      if (!run && engine) run = new DutyRun(railway, duty, engine);
      if (run) news.push(...run.update(now));
      for (const e of railway.drainEvents()) if (e.type === 'buffer-impact' && run) run.impact(e.a, e.b, e.speed);
    }
    expect(run?.finished).toBe(true);
    const ticket = run!.ticket();
    expect(ticket.lines.length).toBe(duty.train!.calls.length);
    for (const l of ticket.lines) expect(l.actual).not.toBe('—');
    expect(ticket.spads).toBe(0);
    expect(ticket.finalLate!).toBeLessThan(5);
    expect(news.some((x) => x.startsWith(`Left ${duty.train!.calls[0]!.name}`))).toBe(true);
  }, 120000);

  it("the pick-up goods puts off wagons at every yard, and isn't away from one until it has", () => {
    const n = generateNetwork(1930);
    const duty = playerDuties(n, dayTimetable(n)).find((d) => d.id.startsWith('DG'))!;
    const yards = duty.train!.calls.filter((c) => c.arrive !== undefined && c.name.endsWith('Sidings'));
    // Every goods yard but the home one by the terminus, where it starts; it runs by the marshalling yard.
    expect(yards.length).toBe(n.yards.filter((y) => y.kind !== 'marshalling').length - 1);
    // At a town yard, a second job: the wagons for its works, into the works's siding.
    const worksYard = n.yards.find((y) => y.works)!;
    const worksPlace = yards.find((c) => c.name === `${worksYard.name} Sidings`)!.place;
    expect(duty.tasks.map((t) => t.call)).toEqual(yards.flatMap((c) => (c.place === worksPlace ? [c.place, c.place] : [c.place])));
    for (const t of duty.tasks) {
      if (t.check.type !== 'stand') throw new Error('a stand check');
      expect(t.check.detached).toBe(true);
      const intoSiding = t.text.includes('into its siding');
      for (const l of t.check.labels) expect(duty.destinations[l]).toBe(intoSiding ? `${worksYard.works!.name} siding` : yards.find((c) => c.place === t.call)!.name);
      if (intoSiding) expect(t.check.segments).toEqual([worksYard.layout.works!.siding]);
    }
    // A steady driver works it to the first yard and on (whistling up the starter), never putting anything off: it's never away from there.
    const railway = new Railway(n.track);
    const boxes = allYards(n).map((y) => buildYardBox(railway, y.layout, y.name));
    const timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [{ ...byHand(duty.train!), crew: 'ai' }] });
    let now = duty.train!.enters.time;
    let run: DutyRun | null = null;
    const first = yards[0]!;
    let record = null as DutyRun['calls'][number] | null;
    for (let t = 0; t < 40 * 60; t += DT) {
      now += DT;
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) b.signalman.update(DT);
      const engine = timetable.running[0]?.vehicles.find((v) => v.engine);
      if (!run && engine) run = new DutyRun(railway, duty, engine);
      run?.update(now);
      record = run?.calls.find((c) => c.call.place === first.place) ?? null;
      if (record?.arrived !== undefined && now > first.depart! + 240) break;
    }
    expect(record?.arrived).toBeDefined();
    expect(Math.abs(timetable.running[0]!.vehicles[0]!.velocity)).toBeGreaterThan(0.5);
    expect(record?.departed).toBeUndefined();
    expect(run!.nextCall?.call.place).toBe(first.place);
  }, 120000);
});
