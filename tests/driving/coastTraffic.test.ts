import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, Timetable, type RailwayEvent } from '../../src/sim';
import { allYards, dateFrom, dayTimetable, generateNetwork, playerDuties, quayName, specialTo, type RegionKind } from '../../src/world';

const DT = 1 / 30;

/** The coast's railway worked by the computer from one time to another: what went wrong, and how late each train was at each call. */
function work(seed: number, date: string, from: (day: ReturnType<typeof dayTimetable>) => [number, number], needed: (id: string) => boolean = () => true, region: RegionKind = 'coast') {
  const n = generateNetwork(seed, region);
  const day = dayTimetable(n, { date: dateFrom(date)! });
  const [start, end] = from(day);
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
  const boxes = [
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
  ];
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day.filter((t) => t.enters.time >= start && t.enters.time < end) });
  const trouble: string[] = [];
  const late: Array<{ id: string; at: string; by: number; end: boolean }> = [];
  for (let now = start; now < end; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
    }
    for (const e of railway.drainEvents() as RailwayEvent[]) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
    for (const e of timetable.drainEvents()) {
      if (e.type === 'cancelled' && needed(e.train.id)) trouble.push(`${e.train.id} cancelled`);
      if (e.type === 'arrived' || e.type === 'departed') late.push({ id: e.train.train.id, at: `${e.type} ${e.call.name}`, by: e.late, end: e.call === e.train.record.at(-1)!.call });
    }
  }
  return { trouble, late };
}

describe("the coast's traffic", () => {
  // Each from ten minutes before it's got ready to when it's run, among the other trains.
  it.each([
    [1930, '1934-05-22', 'UF'],
    [1930, '1934-08-04', 'DF'],
    [42, '1934-01-16', 'DV'],
    [3, '1934-08-04', 'DK'],
  ])('runs what will not keep to its time, seed %i on %s (%s)', (seed, date, kind) => {
    let id = '';
    const { trouble, late } = work(seed, date, (day) => {
      const t = day.find((x) => x.id.startsWith(kind))!;
      id = t.id;
      const last = t.calls.at(-1)!;
      return [t.enters.time - 10 * 60, (last.arrive ?? last.pass)! + 8 * 60];
    });
    expect(trouble).toEqual([]);
    const mine = late.filter((x) => x.id === id);
    // Away from the yard, or into it at the end.
    expect(mine.length, JSON.stringify(late)).toBeGreaterThan(0);
    for (const x of mine) expect(x.by, `${x.id} ${x.at}`).toBeLessThan(5 * 60);
    // And holds nobody else up by more than a few minutes.
    for (const x of late) expect(x.by, `${x.id} ${x.at}`).toBeLessThan(8 * 60);
  }, 900_000);

  // Out to the town with the ground or the course, or back there for the crowd after.
  it.each([
    [2134, 'wakes', '1934-10-13', 'DZ', 'football'],
    [7, 'mill', '1934-10-13', 'UZ', 'football'],
    [7, 'coast', '1934-04-11', 'DZ', 'races'],
    [2134, 'wakes', '1934-04-11', 'UZ', 'races'],
    [1930, 'mill', '1934-05-14', 'DZ', 'circus'],
  ] as const)('runs a special to where it is wanted, among the rest: seed %i, %s, on %s, %s for the %s', (seed, region, date, kind, what) => {
    let id = '';
    const { trouble, late } = work(
      seed,
      date,
      (day) => {
        const t = day.find((x) => x.id.startsWith(kind))!;
        id = t.id;
        const last = t.calls.at(-1)!;
        return [t.enters.time - 10 * 60, (last.arrive ?? last.depart ?? last.pass)! + 5 * 60];
      },
      undefined,
      region,
    );
    expect(trouble).toEqual([]);
    const n = generateNetwork(seed, region);
    const place = n.places.find((p) => p.id === specialTo(n, what))!.name;
    const mine = late.filter((x) => x.id === id);
    expect(mine.map((x) => x.at)).toEqual(expect.arrayContaining([`arrived ${place}`, `departed ${place}`]));
    for (const x of mine) expect(x.by, `${x.id} ${x.at}`).toBeLessThan(5 * 60);
    for (const x of late) expect(x.by, `${x.id} ${x.at}`).toBeLessThan(8 * 60);
  }, 900_000);

  it("works a summer Saturday, reliefs and all", () => {
    const { trouble, late } = work(1934, '1934-08-04', () => [10.6 * 3600, 11.8 * 3600]);
    expect(trouble).toEqual([]);
    expect(late.some((x) => /^.R/.test(x.id))).toBe(true);
    for (const x of late) expect(x.by, `${x.id} ${x.at}`).toBeLessThan(6 * 60);
  }, 900_000);

  it('works a line from the mills to the sea', () => {
    const { trouble, late } = work(7, '1934-08-07', () => [11 * 3600, 12.2 * 3600], undefined, 'wakes');
    expect(trouble).toEqual([]);
    expect(late.length).toBeGreaterThan(40);
    for (const x of late) expect(x.by, `${x.id} ${x.at}`).toBeLessThan(6 * 60);
  }, 900_000);

  it('offers them as turns', () => {
    const n = generateNetwork(1930, 'coast');
    const offered = (date: string) => playerDuties(n, dayTimetable(n, { date: dateFrom(date)! }));
    const kinds = (date: string) => offered(date).map((d) => d.id.slice(0, 2));
    for (const k of ['UF', 'DF', 'DV', 'DK', 'DR']) expect(kinds('1934-08-04')).toContain(k);
    expect(kinds('1934-01-16')).not.toContain('DR');
    expect(offered('1934-01-16').find((d) => d.id.startsWith('DV'))!.summary).toMatch(/broccoli.*cut this morning/);
    expect(offered('1934-08-04').find((d) => d.id.startsWith('DF'))!.summary).toMatch(/catch is in ice and loaded: 5 fish vans on the Market road/);
  }, 60_000);
});
