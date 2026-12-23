import { describe, expect, it } from 'vitest';
import { buildJunctionBox, buildQuayBox, buildYardBox, Railway, REFUGE_LIMIT, Timetable, yardPilots, type Refuge, type RailwayEvent, type SignallingEvent } from '../../src/sim';
import { allYards, generateNetwork, workingDay, quayName } from '../../src/world';

const DT = 1 / 30;

/**
 * When a refuge goes wrong the line isn't held up: a goods that can't get
 * inside (here, a signalman who never gives it the road in) is put straight
 * in, and one that can't get out (one who never gives it the road out) is
 * put straight back where it stood on the main, and goes.
 */
describe('a refuge that gets stuck', () => {
  it.each([
    [1930, 'D', 'in'],
    [7, 'U', 'in'],
    [1930, 'D', 'out'],
    [7, 'U', 'out'],
  ] as const)('is finished at a stroke (seed %i, %s goods, stuck going %s)', (seed, line, stuck) => {
    const n = generateNetwork(seed);
    const { trains } = workingDay(n);
    // A refuge on the way: not the depot the goods is made up in, or goes into at the end.
    const onTheWay = (c: (typeof trains)[number]['calls'][number]) => c.work.some((w) => w.type === 'refuge') && c.arrive !== undefined && c.depart !== undefined;
    const goods = trains.find((t) => t.id.startsWith(`${line}G`) && t.calls.some(onTheWay))!;
    const call = goods.calls.find(onTheWay)!;
    const yard = n.yards.find((y) => call.name.startsWith(`${y.name} Sidings`))!;
    const railway = new Railway(n.track);
    let timetable: Timetable | null = null;
    const describe = { describe: (v: Parameters<Timetable['routeOf']>[0]) => timetable?.routeOf(v) };
    const boxes = [
      ...allYards(n).map((y) => ({ y, ...buildYardBox(railway, y.layout, `${y.name} Sidings`, describe) })),
      ...n.junctions.map((j) => ({ y: null, ...buildJunctionBox(railway, j.layout, j.name, describe) })),
      ...(n.fishQuays ?? []).map((q) => ({ y: null, ...buildQuayBox(railway, q.junction, quayName(q.town), describe) })),
    ];
    const pilots = yardPilots(railway, n.yards.slice(1).map((y) => y.layout));
    const day = trains.filter((t) => (line === 'U' || t.id[0] === 'D') && t.enters.time >= goods.enters.time - 15 * 60 && t.enters.time <= call.depart! + 20 * 60);
    timetable = new Timetable(railway, { boxes: boxes.map((b) => b.box), trains: day, pilots });
    const rail: RailwayEvent[] = [];
    const signalling: SignallingEvent[] = [];
    let refuge: Refuge | undefined;
    let wentInside = false;
    let departed: number | undefined;
    let away = false;
    const stand = n.track.poseAt(call.at!);
    const until = call.depart! + REFUGE_LIMIT + 20 * 60;
    for (let now = goods.enters.time - 15 * 60; now < until && !away; now += DT) {
      timetable.update(DT, now, null);
      railway.step(DT);
      const r = timetable.running.find((x) => x.train === goods);
      refuge = r?.refuge ?? refuge;
      if (r?.refuge?.phase === 'inside') wentInside = true;
      const goingIn = r?.refuge && ['over', 'crossing', 'in', 'back'].includes(r.refuge.phase);
      const comingOut = r?.refuge && ['out', 'backOut', 'leave'].includes(r.refuge.phase);
      for (const b of boxes) {
        // The yard's signalman never gives it the road in (the disc), or never the road out (the exit signal).
        if (b.y === yard && stuck === 'in' && goingIn) b.box.giveUps.push(4);
        if (b.y === yard && stuck === 'out' && comingOut) b.box.giveUps.push(7);
        b.signalman.update(DT);
        signalling.push(...b.signalman.drainEvents());
      }
      rail.push(...railway.drainEvents());
      for (const e of timetable.drainEvents()) {
        if (e.type === 'cancelled' || e.type === 'running-late' || e.train.train !== goods) continue;
        if (e.type === 'departed' && e.call.name === call.name) departed = now;
      }
      // Well on its way, a kilometre from where it stood to go in.
      if (departed !== undefined && r) {
        const p = n.track.poseAt(r.vehicles.at(-1)!.position);
        away = Math.hypot(p.x - stand.x, p.z - stand.z) > 1000;
      }
    }
    expect(refuge?.snapped).toBe(stuck);
    // Got inside either way (put there, or went in itself), and away again soon after it was given up.
    expect(wentInside).toBe(true);
    expect(departed).toBeDefined();
    // Away no later than its time and the time it took to give up (going in, put inside by then: it comes out late, but comes out).
    expect(departed! - call.depart!).toBeLessThan(REFUGE_LIMIT + 3 * 60);
    expect(away).toBe(true);
    expect(signalling.filter((e) => e.type === 'spad')).toEqual([]);
    expect(rail.filter((e) => e.type === 'points-run-through' || e.type === 'coupling-broken')).toEqual([]);
  }, 600000);
});
