import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildYardBox, DutyRun, Railway, Timetable, type RailwayEvent, type SignallingEvent } from '../../src/sim';
import { generateNetwork, playerDuties, workingDay } from '../../src/world';

const DT = 1 / 30;

describe('a goods refuging in a yard', () => {
  it.each([1930, 42])('sets back inside off the main, lets the train behind by, and comes out on time (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    const goods = trains.find((t) => t.id.startsWith('DG') && t.calls.some((c) => c.work.some((w) => w.type === 'refuge')))!;
    expect(goods).toBeDefined();
    const refuge = goods.calls.find((c) => c.work.some((w) => w.type === 'refuge'))!;
    // The trains that overtake it: on its line, behind it at the start and ahead at the end.
    const end = (t: (typeof trains)[number]) => { const c = t.calls.at(-1)!; return c.arrive ?? c.pass!; };
    const by = trains.filter((t) => t.id[0] === 'D' && t !== goods && t.enters.time > goods.enters.time && end(t) < end(goods) && t.calls[0]!.place === goods.calls[0]!.place);
    expect(by.length).toBeGreaterThan(0);

    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
    const boxes = [
      ...n.yards.map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ];
    // The goods, and the Down trains from just before it to the last one it lets by.
    const until = refuge.depart! + 15 * 60;
    const day = trains.filter((t) => t.id[0] === 'D' && t.enters.time >= goods.enters.time - 15 * 60 && t.enters.time <= until);
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day });
    const rail: RailwayEvent[] = [];
    const signalling: SignallingEvent[] = [];
    let now = goods.enters.time - 15 * 60;
    let inside = false;
    // The turn as the player would have it, watching this train: but for the wagons, which the computer leaves on.
    const turn = playerDuties(n, trains).find((d) => d.id === goods.id);
    let run: DutyRun | null = null;
    const news: string[] = [];
    let mainClearWhileInside = true;
    const overtook = new Set<string>();
    const disc = (refuge.work.find((w) => w.type === 'refuge') as { disc: Parameters<typeof n.track.poseAt>[0] }).disc;
    const discAt = n.track.poseAt(disc);
    for (; now < until; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const b of boxes) {
        b.signalman.update(DT);
        signalling.push(...b.signalman.drainEvents());
      }
      rail.push(...railway.drainEvents());
      const r = timetable.running.find((x) => x.train === goods);
      if (turn && r && !run) run = new DutyRun(railway, { ...turn, tasks: [] }, r.vehicles.find((v) => v.engine)!);
      if (run) news.push(...run.update(now));
      if (r?.refuge?.phase === 'inside') {
        inside = true;
        if (r.vehicles.some((v) => n.track.segment(v.position.seg).name === 'Down main')) mainClearWhileInside = false;
        // Anything else going by on the main, past the yard.
        for (const o of timetable.running) {
          if (o === r) continue;
          const p = n.track.poseAt(o.vehicles[0]!.position);
          if (Math.hypot(p.x - discAt.x, p.z - discAt.z) < 30) overtook.add(o.train.id);
        }
      }
    }
    const gr = timetable.running.find((x) => x.train === goods);
    const record = gr?.record.find((x) => x.call === refuge || x.call.name === refuge.name);
    expect(inside).toBe(true);
    expect(mainClearWhileInside).toBe(true);
    expect([...overtook]).toEqual(expect.arrayContaining(by.filter((t) => t.enters.time < refuge.depart!).slice(0, 1).map((t) => t.id)));
    expect(overtook.size).toBeGreaterThan(0);
    // Away again, on its way to the next call.
    expect(record?.departed).toBeDefined();
    expect(record!.departed! - refuge.depart!).toBeLessThan(6 * 60);
    // The turn counts the train away from the refuge only once it's been inside and comes out.
    if (turn) {
      const c = run!.calls.find((x) => x.call.name === refuge.name)!;
      expect(c.inside).toBeDefined();
      expect(c.departed).toBeGreaterThan(c.inside!);
      expect(c.departed! - refuge.depart!).toBeGreaterThan(-60);
      expect(news.filter((x) => /early/.test(x))).toEqual([]);
    }
    expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
    expect(rail.filter((e) => e.type === 'points-run-through').map((e) => (e as { points: string }).points)).toEqual([]);
    expect(signalling.some((e) => e.type === 'signalman' && /into the yard/.test(e.text))).toBe(true);
  }, 300000);
});
