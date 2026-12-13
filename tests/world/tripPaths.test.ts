import { expect, it } from 'vitest';
import { generateNetwork, workingDay } from '../../src/world';

/** A passenger train isn't timed at a works's junction: but a trip mustn't come off the branch, or go up it, just in front of one. */
it.each([1930, 42, 7, 5])('the mineral trips join and leave the main clear of the trains running by (seed %i)', (seed) => {
  const n = generateNetwork(seed);
  const { trains } = workingDay(n);
  const chainage = new Map(n.places.filter((p) => !p.branch && p.kind !== 'works').map((p) => [p.id, p.chainage]));
  const timed = trains.filter((t) => t.kind !== 'goods' && t.kind !== 'mineral' && t.route !== 'branch');
  let checked = 0;
  for (const trip of trains.filter((t) => t.kind === 'mineral')) {
    const works = trip.calls.findIndex((c) => c.work.some((w) => w.type === 'exchange'));
    for (const [call, line] of [[trip.calls[works - 1]!, 'D'], [trip.calls[works + 1]!, 'U']] as const) {
      const at = chainage.get(call.place)!;
      for (const o of timed.filter((t) => t.id[0] === line)) {
        const m = o.calls.flatMap((c) => [c.arrive, c.pass, c.depart].flatMap((x) => (x !== undefined && chainage.has(c.place) ? [[chainage.get(c.place)!, x] as const] : [])));
        for (let i = 1; i < m.length; i++) {
          const [[a, ta], [b, tb]] = [m[i - 1]!, m[i]!];
          if ((at - a) * (at - b) >= 0) continue;
          checked++;
          expect(Math.abs(ta + ((tb - ta) * (at - a)) / (b - a) - call.pass!), `${o.name} and ${trip.name} at ${call.name}`).toBeGreaterThanOrEqual(120);
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(20);
});
