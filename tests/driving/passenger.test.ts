import { describe, expect, it } from 'vitest';
import {
  buildYardBox,
  Driver,
  FOWLER_4P_TANK,
  LMS_BRAKE_THIRD,
  LMS_THIRD,
  MPH,
  Railway,
  startAt,
  Track,
  Traffic,
  type RailwayEvent,
} from '../../src/sim';
import { generateNetwork, passengerRoutes } from '../../src/world';

const DT = 1 / 30;

describe('vacuum brake', () => {
  it('applies on every fitted vehicle of the train, and only when coupled to an engine', () => {
    const track = new Track();
    startAt(track, 0, 0).straight(1000);
    const railway = new Railway(track);
    const [brake, third, engine] = railway.placeRake({ seg: 0, s: 50, dir: 1 }, [LMS_BRAKE_THIRD, LMS_THIRD, FOWLER_4P_TANK]);
    const [loose] = railway.placeRake({ seg: 0, s: 600, dir: 1 }, [LMS_THIRD]);
    engine!.controls!.brake = 1;
    for (let t = 0; t < 6; t += DT) railway.step(DT);
    expect(brake!.trainBrake).toBeGreaterThan(0.95);
    expect(third!.trainBrake).toBeGreaterThan(0.95);
    expect(loose!.trainBrake).toBe(0);
    engine!.controls!.brake = 0;
    for (let t = 0; t < 20; t += DT) railway.step(DT);
    expect(third!.trainBrake).toBeLessThan(0.05);
  });
});

describe('automatic driver', () => {
  it('stops at a platform mark, waits, then goes on', () => {
    const track = new Track();
    startAt(track, 0, 0).straight(3000);
    const railway = new Railway(track);
    const rake = railway.placeRake({ seg: 0, s: 20, dir: 1 }, [LMS_BRAKE_THIRD, LMS_THIRD, FOWLER_4P_TANK]);
    const driver = new Driver(railway, [...rake].reverse(), {
      lineSpeed: 40 * MPH,
      boxes: [],
      stops: [{ name: 'Halt', at: { seg: 0, s: 1500, dir: 1 }, dwell: 20 }],
    });
    const engine = rake[2]!;
    const events: string[] = [];
    let stoppedAt = NaN;
    for (let t = 0; t < 400; t += DT) {
      driver.update(DT);
      railway.step(DT);
      for (const e of driver.drainEvents()) {
        events.push(e.type);
        if (e.type === 'arrived') stoppedAt = engine.position.s + engine.halfLength;
      }
    }
    expect(events).toEqual(['arrived', 'departed']);
    expect(Math.abs(stoppedAt - 1500)).toBeLessThan(5);
    expect(engine.position.s).toBeGreaterThan(1600);
  });
});

describe('passenger traffic', () => {
  it('runs trains both ways, calling at every station, with no SPADs, run-throughs or collisions', () => {
    const network = generateNetwork(1930);
    const railway = new Railway(network.track);
    const boxes = network.yards.map((y) => buildYardBox(railway, y.layout, y.name));
    const traffic = new Traffic(railway, { boxes: boxes.map((b) => b.box), routes: passengerRoutes(network, 240, 0) });
    const calls = new Map<string, number>();
    let appeared = 0;
    let gone = 0;
    const trouble: string[] = [];
    for (let t = 0; t < 900; t += DT) {
      traffic.update(DT, null);
      railway.step(DT);
      for (const b of boxes) {
        b.signalman.update(DT);
        for (const e of b.signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
      }
      for (const e of railway.drainEvents() as RailwayEvent[]) {
        if (e.type === 'points-run-through') trouble.push(e.type);
        if (e.type === 'buffer-impact' && e.speed > 1.5) trouble.push('hard buffer impact');
      }
      for (const e of traffic.drainEvents()) e.type === 'appeared' ? appeared++ : gone++;
      for (const train of traffic.trains)
        for (const e of train.driver.drainEvents())
          if (e.type === 'arrived') calls.set(`${train.route.name} ${e.stop.name}`, (calls.get(`${train.route.name} ${e.stop.name}`) ?? 0) + 1);
    }
    expect(trouble).toEqual([]);
    expect(appeared).toBeGreaterThanOrEqual(4);
    expect(gone).toBeGreaterThanOrEqual(2);
    for (const s of network.stations) {
      expect(calls.get(`Down ${s.name}`) ?? 0).toBeGreaterThan(0);
      expect(calls.get(`Up ${s.name}`) ?? 0).toBeGreaterThan(0);
    }
    // Nothing left behind: every vehicle on the railway belongs to a running train.
    expect(railway.vehicles.length).toBe(traffic.trains.reduce((n, t) => n + t.vehicles.length, 0));
  }, 60000);

  it('does not bring a train on in sight of the observer', () => {
    const network = generateNetwork(1930);
    const railway = new Railway(network.track);
    const traffic = new Traffic(railway, { boxes: [], routes: passengerRoutes(network, 240, 0).slice(0, 1) });
    const at = railway.track.poseAt(network.starts.down);
    for (let t = 0; t < 20; t += DT) traffic.update(DT, at);
    expect(traffic.trains.length).toBe(0);
    // Once nobody's watching, it comes on at the next try.
    for (let t = 0; t < 6; t += DT) traffic.update(DT, null);
    expect(traffic.trains.length).toBe(1);
  });
});
