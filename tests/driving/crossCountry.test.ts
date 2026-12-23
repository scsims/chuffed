import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, Timetable, type RailwayEvent, type SignalBox, type Vehicle } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, quayName } from '../../src/world';

const DT = 1 / 30;

describe('the line across the country', () => {
  it.each([1930, 1, 2, 4, 42])('has trains each way, clear of the others in its town and at its junctions (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const day = dayTimetable(n);
    const x = n.crossCountry!;
    const end = n.places.find((p) => p.kind === 'terminus' && p.branch)!;
    const mine = day.filter((t) => t.route === x.description);
    expect(mine.filter((t) => t.id.startsWith('D')).length).toBeGreaterThanOrEqual(3);
    expect(mine.filter((t) => t.id.startsWith('U')).length).toBeGreaterThanOrEqual(2);
    for (const t of mine) {
      // Between the branch's town and the last, by the line's own stations, never by the city.
      const names = t.calls.map((c) => c.name);
      expect([names[0], names.at(-1)]).toContain(end.name);
      for (const name of [...x.stations.map((s) => s.name), x.junctions.branch, x.junctions.main]) expect(names).toContain(name);
      expect(names).not.toContain(n.terminus.name);
      const at = (o: typeof t) => (t.id.startsWith('D') ? o.calls[0]! : o.calls.at(-1)!);
      const when = (o: typeof t) => at(o).depart ?? at(o).arrive!;
      for (const o of day) if (o !== t && at(o).place === end.id) expect(Math.abs(when(o) - when(t))).toBeGreaterThanOrEqual(12 * 60);
    }
  });

  it.each([1930, 42])('runs a train each way to time, safely, among the others (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const whole = dayTimetable(n);
    const x = n.crossCountry!;
    const out = whole.find((t) => t.route === x.description && t.id.startsWith('DX') && t.enters.time > 9 * 3600)!;
    const back = whole.find((t) => t.route === x.description && t.id.startsWith('UX') && t.enters.time > out.enters.time)!;
    const start = out.enters.time - 60;
    const over = back.calls.at(-1)!.arrive! + 6 * 60;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
    const boxes = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
      ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
    ];
    // Those out of its town, and those coming on at the main's east end: what it meets.
    const trains = whole.filter((t) => t.kind !== 'goods' && t.kind !== 'mineral' && t.enters.time >= start && t.enters.time < over && !t.id.startsWith('D')).concat(out);
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains });
    const trouble: string[] = [];
    const late = new Map<string, number[]>();
    const done = new Set<string>();
    const been = new Map<string, Set<string>>();
    for (let now = start; now < over; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      for (const r of timetable.trains) {
        if (r.train.route !== x.description) continue;
        if (!been.has(r.train.id)) been.set(r.train.id, new Set());
        been.get(r.train.id)!.add(n.track.segment(r.vehicles[0]!.position.seg).name ?? '');
      }
      for (const b of boxes) {
        b.signalman.update(DT);
        for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
      }
      for (const e of railway.drainEvents() as RailwayEvent[]) {
        if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
        if (e.type === 'buffer-impact' && e.speed > 1.5) trouble.push('hard buffer impact');
      }
      for (const e of timetable.drainEvents()) {
        if (e.type === 'cancelled') trouble.push(`cancelled ${e.train.name}`);
        if (e.type !== 'arrived') continue;
        const { train } = e.train;
        late.set(train.id, [...(late.get(train.id) ?? []), e.late]);
        if (e.call.place === train.calls.at(-1)!.place) done.add(train.id);
      }
    }
    expect(trouble).toEqual([]);
    for (const t of [out, back]) {
      expect(done.has(t.id), `${t.name}: ${late.get(t.id)}`).toBe(true);
      expect(Math.max(...late.get(t.id)!), `${t.name}: ${late.get(t.id)}`).toBeLessThan(4 * 60);
      expect([...been.get(t.id)!]).toEqual(expect.arrayContaining([`Branch ${t === out ? 'Down' : 'Up'}`, `${t === out ? 'Down' : 'Up'} main`]));
    }
  }, 600_000);

  it('locks a branch off to the right by its diamond over the Up main', () => {
    const n = generateNetwork(1930);
    const railway = new Railway(n.track);
    const boxOf = (name: string): SignalBox => buildJunctionBox(railway, n.junctions.find((j) => j.name === name)!.layout, name, { describe: () => undefined }).box;
    const main = boxOf(n.crossCountry!.junctions.main);
    const branch = boxOf(n.crossCountry!.junctions.branch);
    const lever = (b: SignalBox, k: number) => b.levers.find((l) => l.number === k)!.requires!.map((r) => r.lever);
    expect(lever(main, 3)).toContain(8);
    expect(lever(main, 8)).toContain(3);
    expect(lever(main, 2)).not.toContain(6);
    expect(lever(main, 6)).not.toContain(2);
    expect(lever(branch, 2)).toContain(6);
    expect(lever(branch, 6)).toContain(2);
    expect(lever(branch, 3)).not.toContain(8);
  });
});
