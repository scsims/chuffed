import { describe, expect, it } from 'vitest';
import { startAt, Track } from '../../src/sim';
import { dateOn, DayWeather, exposure, LeafFall, leavesDown, ORDINARY, railOf, SKIES, tellWind, windVector, type DayKind, type RegionKind } from '../../src/world';

const HOURS = Array.from({ length: 96 }, (_, i) => i / 4);

/** Every day of a month for twenty seeds. */
const month = (m: number, region: RegionKind) =>
  Array.from({ length: 20 }, (_, seed) => Array.from({ length: 28 }, (_, d) => new DayWeather(dateOn(m, d + 1)!, region, seed))).flat();
const count = (days: DayWeather[], kind: DayKind) => days.filter((d) => d.kind === kind).length;

describe("the day's weather", () => {
  it('is the same every time for the same day, and its own for another', () => {
    const at = (day: number, seed = 7) => JSON.stringify(HOURS.map(new DayWeather(dateOn(5, day)!, 'mill', seed).at));
    expect(at(3)).toBe(at(3));
    expect(at(4)).not.toBe(at(3));
    expect(at(3, 8)).not.toBe(at(3));
  });

  it('goes smoothly through the day, and round midnight', () => {
    let [least, most, step, warming, wind] = [1, 0, 0, 0, 0];
    for (const d of [...month(1, 'mill'), ...month(8, 'coast')]) {
      for (let h = 0; h < 24; h += 0.25) {
        const [a, b] = [d.at(h), d.at(h + 0.25)];
        for (const k of ['cloud', 'fog', 'rain', 'snow'] as const) {
          least = Math.min(least, a[k]);
          most = Math.max(most, a[k]);
        }
        step = Math.max(step, Math.abs(a.cloud - b.cloud), Math.abs(a.fog - b.fog), Math.abs(a.rain + a.snow - b.rain - b.snow));
        warming = Math.max(warming, Math.abs(a.temperature - b.temperature));
        wind = Math.max(wind, a.wind.speed);
      }
    }
    expect(least).toBeGreaterThanOrEqual(0);
    expect(most).toBeLessThanOrEqual(1);
    expect(step).toBeLessThan(0.35);
    expect(warming).toBeLessThan(1.5);
    expect(wind).toBeLessThan(26);
  });

  it('goes by the month and the region', () => {
    const [january, july, coast] = [month(1, 'mill'), month(7, 'mill'), month(1, 'coast')];
    expect(count(january, 'snow')).toBeGreaterThan(count(coast, 'snow'));
    expect(count(july, 'snow')).toBe(0);
    expect(count(january, 'fog')).toBeGreaterThan(count(coast, 'fog'));
    expect(count(july, 'settled')).toBeGreaterThan(count(january, 'settled'));
    const frosts = (days: DayWeather[]) => days.filter((d) => d.rail(6) === 'frost').length;
    expect(frosts(january)).toBeGreaterThan(frosts(coast));
    expect(frosts(july)).toBe(0);
    // Off the rails by the middle of an ordinary cold day.
    expect(january.filter((d) => d.rail(12) === 'frost').length).toBeLessThan(frosts(january) / 3);
  });

  it('tells which way the wind blows', () => {
    const west = windVector({ speed: 10, from: 1.5 * Math.PI });
    expect(west.x).toBeCloseTo(10);
    expect(west.z).toBeCloseTo(0);
    expect(windVector({ speed: 10, from: 0 }).z).toBeCloseTo(10);
    expect(tellWind({ speed: 6, from: 1.25 * Math.PI })).toBe('a moderate south-westerly');
    // An address with no date has the light westerly there always was.
    expect(windVector(ORDINARY.wind).x).toBeCloseTo(1.2, 1);
    expect(windVector(ORDINARY.wind).z).toBeCloseTo(0.7, 1);
  });

  it('puts its mark on the rails', () => {
    const sky = (name: string) => SKIES.find((s) => s.name === name)!.weather;
    expect(['clear', 'overcast', 'drizzle', 'heavy rain', 'fog', 'frost', 'snow'].map((s) => railOf(sky(s), 6))).toEqual(['dry', 'dry', 'damp', 'wet', 'damp', 'frost', 'snow']);
    expect(railOf(ORDINARY, 12)).toBe('dry');
    // Not dried off yet.
    expect(railOf(ORDINARY, 12, sky('heavy rain'))).toBe('damp');
  });
});

describe('the wind and the ground', () => {
  it('blows harder up on a viaduct than down in a cutting', () => {
    const level = () => 10;
    expect(exposure(level, 0, 10, 0)).toBe(1);
    expect(exposure(level, 0, 22, 0)).toBeGreaterThan(1.3);
    expect(exposure(level, 0, 2, 0)).toBeLessThan(0.8);
  });

  it('lays the leaves by the trees, thickest in a cutting', () => {
    const track = new Track();
    startAt(track, 0, 0).straight(600);
    const seg = track.segments[0]!.id;
    const trees = [{ x: 100, z: 8 }, { x: 400, z: 8 }, { x: 402, z: -8 }, { x: 405, z: 9 }];
    const open = new LeafFall(track, trees, () => 0);
    expect(open.on({ seg, s: 402, dir: 1 })).toBe(true);
    expect(open.on({ seg, s: 100, dir: 1 })).toBe(false);
    expect(open.on({ seg, s: 250, dir: 1 })).toBe(false);
    const cutting = new LeafFall(track, trees, (_, z) => (Math.abs(z) > 4 ? 5 : 0));
    expect(cutting.on({ seg, s: 100, dir: 1 })).toBe(true);
    expect(cutting.total).toBeGreaterThan(open.total);
    // And by a wood, whose edge is well back from the line.
    expect(new LeafFall(track, [], () => 0, (x, z) => x > 200 && x < 300 && z > 26).on({ seg, s: 250, dir: 1 })).toBe(true);
    expect(leavesDown(dateOn(10, 20)!)).toBe(true);
    expect(leavesDown(dateOn(7, 20)!)).toBe(false);
  });
});
