import { describe, expect, it } from 'vitest';
import { aboutDay, dateFrom, dayTimetable, generateNetwork, playerDuties } from '../../src/world';

const on = (d: string) => dateFrom(d)!;

describe.each([1934, 7, 99])('excursions to the coast (seed %i)', (seed) => {
  const n = generateNetwork(seed, 'coast');
  const terminus = n.places.find((p) => p.kind === 'terminus' && !p.branch)!.id;
  const wakes = (d: string) => dayTimetable(n, { date: on(d) }).filter((t) => /^[DU]W/.test(t.id));

  it('has a carriage road that holds the whole train', () => {
    const throat = n.terminus.throat!;
    const coaches = wakes('1934-08-04')[0]!.formation.filter((v) => !v.spec.traction && v.spec.kind !== 'tender');
    const length = coaches.reduce((sum, v) => sum + v.spec.lengthOverBuffers + 0.3, 0);
    for (const seg of [throat.roads.one, throat.roads.two]) expect(n.track.segment(seg).length).toBeGreaterThan(length + 20);
  });

  it('runs one out and home in the summer, but not on Sundays nor in the winter', () => {
    for (const d of ['1934-08-04', '1934-08-07', '1934-06-12']) {
      const [a, b] = wakes(d).sort((x, y) => x.enters.time - y.enters.time);
      expect(a!.id.startsWith('U'), d).toBe(true);
      expect(b!.id.startsWith('D'), d).toBe(true);
      // The same coaches, after a day by the sea.
      const coaches = (t: typeof a) => t!.formation.map((v) => v.label).filter((l) => /^LMS (1184|2561)\d$/.test(l!)).sort();
      expect(coaches(a)).toHaveLength(8);
      expect(coaches(b)).toEqual(coaches(a));
      expect(b!.enters.time - a!.calls.at(-1)!.arrive!).toBeGreaterThan(4 * 3600);
    }
    expect(wakes('1934-08-05')).toEqual([]);
    expect(wakes('1934-01-16')).toEqual([]);
  });

  it("keeps the platforms clear for its coaches to be put away and brought in", () => {
    const day = dayTimetable(n, { date: on('1934-08-04') });
    const out = wakes('1934-08-04').find((t) => t.id.startsWith('U'))!.calls.at(-1)!.arrive!;
    const home = wakes('1934-08-04').find((t) => t.id.startsWith('D'))!.calls[0]!.depart!;
    const others = day.filter((t) => !/^[DU]W/.test(t.id));
    const ends = others.filter((t) => t.id.startsWith('U') && t.calls.at(-1)!.place === terminus).map((t) => t.calls.at(-1)!.arrive!);
    const starts = others.filter((t) => t.id.startsWith('D') && t.calls[0]!.place === terminus).map((t) => t.calls[0]!.depart!);
    expect(ends.filter((t) => t > out && t < out + 11 * 60)).toEqual([]);
    expect(starts.filter((t) => t > home - 17 * 60 && t < home)).toEqual([]);
  });

  it('offers it as one turn, in place of both trains', () => {
    const day = dayTimetable(n, { date: on('1934-08-04') });
    const duty = playerDuties(n, day).find((d) => d.id.startsWith('EX'))!;
    expect(duty.replaces!.slice().sort()).toEqual(wakes('1934-08-04').map((t) => t.id).sort());
    expect(duty.tasks).toHaveLength(4);
    expect(duty.train!.calls.filter((c) => c.work.some((w) => w.type === 'carriages'))).toHaveLength(1);
    expect(playerDuties(n, dayTimetable(n, { date: on('1934-01-16') })).some((d) => d.id.startsWith('EX'))).toBe(false);
  });
});

it("leaves the mill towns' stations as they were", () => {
  const n = generateNetwork(1930, 'mill');
  expect(n.terminus.throat).toBeUndefined();
  expect(dayTimetable(n, { date: on('1934-08-04') }).some((t) => /^[DU]W/.test(t.id))).toBe(false);
});

it('says so in the day', () => {
  expect(aboutDay(on('1934-08-04'), 'coast')).toMatch(/excursion from the mill towns/);
  expect(aboutDay(on('1934-01-16'), 'coast')).not.toMatch(/excursion/);
});
