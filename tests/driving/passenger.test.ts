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
  Timetable,
  type RailwayEvent,
} from '../../src/sim';
import { dayTimetable, generateNetwork } from '../../src/world';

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

describe('timetabled trains coming on', () => {
  it('does not bring a train on in sight of the observer, and gives up on one held off too long', () => {
    const network = generateNetwork(1930);
    const railway = new Railway(network.track);
    const [first, second] = dayTimetable(network).filter((t) => t.id.startsWith('U'));
    const timetable = new Timetable(railway, { boxes: [], trains: [first!, second!], giveUpAfter: 600 });
    const at = railway.track.poseAt(first!.enters.at);
    let now = first!.enters.time;
    for (let t = 0; t < 20; t += DT) timetable.update(DT, (now += DT), at);
    expect(timetable.running.length).toBe(0);
    // Once nobody's watching, it comes on.
    timetable.update(DT, (now += DT), null);
    expect(timetable.running.map((r) => r.train.id)).toEqual([first!.id]);
    // The next is held off in sight until it's too late, and cancelled.
    now = second!.enters.time + 601;
    railway.removeVehicles(timetable.running[0]!.vehicles);
    timetable.update(DT, now, at);
    expect(timetable.drainEvents().some((e) => e.type === 'cancelled' && e.train.id === second!.id)).toBe(true);
  });
});
