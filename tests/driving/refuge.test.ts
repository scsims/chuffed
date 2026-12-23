import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, DutyRun, Railway, Timetable, yardPilots, type RailwayEvent, type SignallingEvent, type TrackPosition } from '../../src/sim';
import { allYards, depotOf, generateNetwork, playerDuties, workingDay, quayName } from '../../src/world';

const DT = 1 / 30;

describe('a goods refuging in a yard', () => {
  it.each([
    [1930, 'D'],
    [42, 'D'],
    // (An Up goods only stops at a yard to refuge, and on many seeds its path needs none.)
    [42, 'U'],
    [5, 'U'],
  ] as const)('gets inside off the main without waiting for the pilot, lets the train behind by, and comes out on time (seed %i, %s goods)', (seed, line) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    // The trains that overtake a goods: on its line, behind it at the start and ahead at the end, and not from a branch on the way.
    const city = new Set([n.places.find((p) => p.kind === 'terminus' && !p.branch)!.id, depotOf(n).place.id]);
    const end = (t: (typeof trains)[number]) => {
      const c = t.calls.at(-1)!;
      return c.arrive ?? c.pass!;
    };
    const overtakers = (g: (typeof trains)[number]) =>
      trains.filter(
        (t) =>
          t.id[0] === line &&
          t !== g &&
          t.enters.time > g.enters.time &&
          end(t) < end(g) &&
          // From the city end (the terminus, or the goods depot beside it), or to it.
          (line === 'D' ? t.enters.place !== undefined : !t.enters.place && city.has(t.calls.at(-1)!.place)),
      );
    // A refuge on the way: not the depot a goods is made up in, or goes into at the end.
    const onTheWay = (c: (typeof trains)[number]['calls'][number]) => c.work.some((w) => w.type === 'refuge') && c.arrive !== undefined && c.depart !== undefined;
    const goods = trains.find((t) => t.id.startsWith(`${line}G`) && t.calls.some(onTheWay) && overtakers(t).length > 0)!;
    expect(goods).toBeDefined();
    const refuge = goods.calls.find(onTheWay)!;
    const work = refuge.work.find((w) => w.type === 'refuge')!;
    expect(work.type === 'refuge' && work.over !== undefined).toBe(line === 'U');
    const disc = (work as { disc: TrackPosition }).disc;
    const by = overtakers(goods);
    expect(by.length).toBeGreaterThan(0);

    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
    const boxes = [
      ...allYards(n).map((y) => buildYardBox(railway, y.layout, `${y.name} Sidings`, describe)),
      ...n.junctions.map((j) => buildJunctionBox(railway, j.layout, j.name, describe)),
      ...(n.fishQuays ?? []).map((q) => buildQuayBox(railway, q.junction, quayName(q.town), describe)),
    ];
    // The goods, and the trains from just before it until it's away again: an Up goods crosses the Down main, so both lines.
    const until = refuge.depart! + 15 * 60;
    const day = trains.filter((t) => (line === 'U' || t.id[0] === 'D') && t.enters.time >= goods.enters.time - 15 * 60 && t.enters.time <= until);
    // With the yards' pilots, as in the game: a goods going inside asks its yard's to get out of the headshunt first.
    const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day, pilots });
    const rail: RailwayEvent[] = [];
    const signalling: SignallingEvent[] = [];
    // The turn as the player would have it, watching this train: but for the wagons, which the computer leaves on.
    const turn = playerDuties(n, trains).find((d) => d.id === goods.id);
    let run: DutyRun | null = null;
    const news: string[] = [];
    let inside = false;
    let mainClearWhileInside = true;
    const overtook = new Set<string>();
    /** How long it stood on the main for the yard's pilot to get out of the headshunt, s. */
    let waitedForPilot = 0;
    const discAt = n.track.poseAt(disc);
    /** Off its own line: a Down goods once inside, an Up goods once over on the Down main. */
    const offLine = line === 'D' ? ['inside'] : ['in', 'back', 'inside', 'out', 'backOut', 'leave'];
    for (let now = goods.enters.time - 15 * 60; now < until; now += DT) {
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
      if (!r?.refuge) continue;
      const pilot = r.refuge.pilot;
      if (pilot && ['over', 'crossing', 'in'].includes(r.refuge.phase) && pilot.phase !== 'parked' && Math.abs(r.vehicles[0]!.velocity) < 0.05) waitedForPilot += DT;
      if (r.refuge.phase === 'inside') {
        inside = true;
        if (r.vehicles.some((v) => ['Down main', 'Up main'].includes(n.track.segment(v.position.seg).name ?? ''))) mainClearWhileInside = false;
      }
      if (!offLine.includes(r.refuge.phase)) continue;
      // Anything else on its line going by the yard meanwhile.
      for (const o of timetable.running) {
        if (o === r || o.train.id[0] !== line) continue;
        const p = n.track.poseAt(o.vehicles[0]!.position);
        if (Math.hypot(p.x - discAt.x, p.z - discAt.z) < 30) overtook.add(o.train.id);
      }
    }
    const gr = timetable.running.find((x) => x.train === goods);
    const record = gr?.record.find((x) => x.call === refuge || x.call.name === refuge.name);
    expect(inside).toBe(true);
    expect(mainClearWhileInside).toBe(true);
    // The pilot sent out of the headshunt ahead of it, an Up goods doesn't stand on the main waiting for him. A Down goods
    // refuges where it's just put wagons off: it waits while he puts them away, a minute or so, as that's work, not waiting.
    expect(waitedForPilot).toBeLessThan(line === 'U' ? 20 : 2 * 60);
    // Something faster went by meanwhile.
    expect([...overtook].some((id) => by.some((t) => t.id === id))).toBe(true);
    // Away again, on its way to the next call, about on time.
    expect(record?.departed).toBeDefined();
    expect(Math.abs(record!.departed! - refuge.depart!)).toBeLessThan(3 * 60);
    // The turn counts the train away from the refuge only once it's been inside and comes out.
    if (turn) {
      const c = run!.calls.find((x) => x.call.name === refuge.name)!;
      expect(c.inside).toBeDefined();
      expect(c.departed).toBeGreaterThan(c.inside!);
      expect(c.departed! - refuge.depart!).toBeGreaterThan(-60);
      expect(news.filter((x) => /^Left .* early/.test(x))).toEqual([]);
    }
    expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
    expect(rail.filter((e) => e.type === 'points-run-through').map((e) => (e as { points: string }).points)).toEqual([]);
    expect(signalling.some((e) => e.type === 'signalman' && /into the yard/.test(e.text))).toBe(true);
    if (line === 'U') expect(signalling.some((e) => e.type === 'signalman' && /Up main to Down main/.test(e.text))).toBe(true);
  }, 600000);
});
