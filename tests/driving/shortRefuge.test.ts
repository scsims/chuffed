import { expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, Timetable, yardPilots, type SignallingEvent, type Vehicle } from '../../src/sim';
import { allYards, generateNetwork, workingDay, quayName } from '../../src/world';

const DT = 1 / 30;

/**
 * A goods that's put wagons off is short enough to stand wholly beyond the
 * crossover's disc as well as the yard's: its whistle's for the yard, and it
 * sets back in, not given the road over on to the Up.
 */
it('a goods shortened by its call sets back into the yard, out of the way', () => {
  const n = generateNetwork(42);
  const goods = workingDay(n).trains.find((t) => t.id.startsWith('DM') && t.calls.some((c, i) => i > 0 && c.work.some((w) => w.type === 'refuge')))!;
  const at = goods.calls.findIndex((c, i) => i > 0 && c.work.some((w) => w.type === 'refuge'));
  const call = goods.calls[at]!;
  const railway = new Railway(n.track);
  let timetable: Timetable | null = null;
  const describe = { describe: (v: Vehicle) => timetable?.routeOf(v) };
  const boxes = [
    ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
    ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
    ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
  ];
  const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
  timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: [goods], pilots });
  const signalling: SignallingEvent[] = [];
  let inside: number | null = null;
  let snapped: string | undefined;
  let late: number | null = null;
  for (let now = goods.enters.time - 600; now < call.depart! + 10 * 60 && late === null; now += DT) {
    timetable.update(DT, now, null);
    railway.step(DT);
    for (const b of boxes) {
      b.signalman.update(DT);
      signalling.push(...b.signalman.drainEvents());
    }
    railway.drainEvents();
    const r = timetable.trains[0];
    if (r?.refuge?.snapped) snapped = r.refuge.snapped;
    if (inside === null && now > call.arrive! - 5 * 60 && r?.refuge && !r.refuge.goingIn) inside = now;
    for (const e of timetable.drainEvents()) if (e.type === 'departed' && e.call.name === call.name) late = e.late;
  }
  expect(snapped).toBeUndefined();
  expect(signalling.some((e) => e.type === 'signalman' && /Down main to Up main/.test(e.text))).toBe(false);
  expect(signalling.some((e) => e.type === 'spad')).toBe(false);
  expect(inside).not.toBeNull();
  expect(inside! - call.arrive!).toBeLessThan(6 * 60);
  expect(late).toBeLessThan(120);
}, 600_000);
