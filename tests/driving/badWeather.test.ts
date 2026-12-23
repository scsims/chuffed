import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, Timetable, type RailCondition, type RailwayEvent } from '../../src/sim';
import { allYards, dayTimetable, generateNetwork, type RegionKind, quayName } from '../../src/world';

const DT = 1 / 30;

/** Forty minutes of a railway's morning worked by the computer in the worst of the weather: what went wrong, and how late the trains were. */
function work(seed: number, region: RegionKind, rail: RailCondition, wind: { x: number; z: number } | null, leaves: boolean) {
  const n = generateNetwork(seed, region);
  const [start, end] = [8 * 3600, 8 * 3600 + 40 * 60];
  const railway = new Railway(n.track);
  railway.railCondition = rail;
  if (wind) railway.windAt = () => wind;
  // Two hundred metres in every five hundred: more than any autumn's.
  if (leaves) railway.leavesOn = ({ s }) => s % 500 < 200;
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
  const boxes = [
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
    ...n.minerals.map((m) => buildJunctionBox(railway, m.layout, m.junction, { ...describe, branch: m.description })),
  ];
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: dayTimetable(n).filter((t) => t.enters.time >= start && t.enters.time < end) });
  const trouble: string[] = [];
  const late: number[] = [];
  for (let now = start; now < end; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
    }
    for (const e of railway.drainEvents() as RailwayEvent[]) if (e.type === 'points-run-through' || e.type === 'coupling-broken') trouble.push(e.type);
    for (const e of timetable.drainEvents()) if (e.type === 'arrived') late.push(e.late);
  }
  return { trouble, late };
}

describe('the trains in bad weather', () => {
  it.each([
    ['snow', 'mill', 1934, 'snow', null, false],
    ['leaves on a damp rail', 'mill', 1934, 'damp', null, true],
    ['leaves on a damp rail by the sea', 'coast', 1934, 'damp', null, true],
    ['a gale from the west', 'coast', 1934, 'wet', { x: 20, z: 0 }, false],
    ['a gale from the east', 'coast', 1934, 'wet', { x: -20, z: 0 }, false],
  ] as const)('keep running, and stop where they should: %s', (_, region, seed, rail, wind, leaves) => {
    const { trouble, late } = work(seed, region, rail, wind, leaves);
    expect(trouble).toEqual([]);
    expect(late.length).toBeGreaterThan(5);
    // Later than on a good day, but not by much.
    expect(Math.max(...late), late.map(Math.round).join(' ')).toBeLessThan(6 * 60);
  }, 600_000);
});
