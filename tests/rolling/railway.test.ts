import { describe, expect, it } from 'vitest';
import {
  BRAKE_VAN_20T,
  buildSmallYard,
  GRAVITY,
  JINTY,
  LONG_TON,
  OPEN_WAGON_12T,
  Railway,
  startAt,
  Track,
  type Vehicle,
} from '../../src/sim';

/** A single straight line, buffer stops at both ends. */
function line(length = 1000, grade = 0) {
  const track = new Track();
  startAt(track, 0, 0).straight(length, { grade });
  return { track, railway: new Railway(track) };
}

function run(railway: Railway, seconds: number, each?: (t: number) => void) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    railway.step(dt);
    each?.(t);
  }
}

describe('a single wagon', () => {
  it('coasts to a stop in the distance rolling resistance allows', () => {
    const { railway } = line();
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 100, dir: 1 });
    w.velocity = 2;
    run(railway, 120);
    const s = OPEN_WAGON_12T;
    const decel = (s.rollingResistance * GRAVITY) / (1 + s.rotationalMassFactor);
    expect(w.velocity).toBe(0);
    expect(w.position.s - 100).toBeCloseTo(4 / (2 * decel), 0);
  });

  it('runs away down a 1 in 100 with the brake off', () => {
    const { railway } = line(1000, 1 / 100);
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    run(railway, 10);
    const s = OPEN_WAGON_12T;
    const accel = (GRAVITY * (1 / 100 - s.rollingResistance)) / (1 + s.rotationalMassFactor);
    expect(w.velocity).toBeCloseTo(-accel * 10, 1);
  });

  it('is held on a 1 in 100 when its brake is pinned down, even loaded', () => {
    const { railway } = line(1000, 1 / 100);
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 500, dir: 1 });
    w.load = 12 * LONG_TON;
    w.handBrakeOn = true;
    run(railway, 30);
    expect(w.velocity).toBe(0);
    expect(w.position.s).toBe(500);
  });

  it('stops at a buffer stop without going through it', () => {
    const { railway } = line(100);
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 80, dir: 1 });
    w.velocity = 1.5;
    let furthest = 0;
    run(railway, 20, () => (furthest = Math.max(furthest, w.position.s + w.halfLength)));
    expect(furthest).toBeGreaterThan(100); // the buffers compressed
    expect(furthest).toBeLessThan(100.3);
    expect(w.velocity).toBeLessThanOrEqual(0);
    expect(railway.drainEvents()).toContainEqual(expect.objectContaining({ type: 'buffer-impact', b: null }));
  });
});

describe('buffers and couplings', () => {
  it('conserves momentum when a loose wagon strikes a standing one', () => {
    const { railway } = line();
    const a = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 100, dir: 1 });
    const b = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 115, dir: 1 });
    a.velocity = 2;
    // Run until just after they part again.
    let touched = false;
    run(railway, 6, () => {
      if (railway.links.some((l) => l.b && l.gap < 0)) touched = true;
    });
    expect(touched).toBe(true);
    const p = a.velocity + b.velocity; // equal masses
    // A little is lost to rolling resistance over 6 s.
    expect(p).toBeGreaterThan(2 * 0.85);
    expect(p).toBeLessThanOrEqual(2);
    expect(b.velocity).toBeGreaterThan(a.velocity); // they bounced apart
  });

  it('never gains energy in a chain of buffer impacts', () => {
    const { railway } = line();
    const loco = railway.addVehicle(JINTY, { seg: 0, s: 60, dir: 1 });
    const wagons = [0, 1, 2].map((i) => railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 70 + i * 7, dir: 1 }));
    wagons[2]!.handBrakeOn = true;
    loco.velocity = 2;
    const all = [loco, ...wagons];
    const kinetic = () => all.reduce((k, v) => k + 0.5 * v.effectiveMass * v.velocity ** 2, 0);

    // Compare only at moments when no buffers are compressed, so no energy
    // is stored in the springs.
    let previous = kinetic();
    let impacts = 0;
    run(railway, 30, () => {
      if (railway.links.some((l) => l.gap < 0)) return;
      const now = kinetic();
      expect(now).toBeLessThanOrEqual(previous + 1e-6);
      previous = now;
    });
    impacts = railway.drainEvents().filter((e) => e.type === 'buffer-impact').length;
    expect(impacts).toBeGreaterThanOrEqual(3);
  });

  it('can see a neighbour well beyond touching distance', () => {
    const { railway } = line();
    const a = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 100, dir: 1 });
    const b = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 150, dir: 1 });
    expect(railway.neighbourAt(a, 'front')?.b).toBe(b);
    expect(railway.neighbourAt(a, 'front')!.gap).toBeCloseTo(50 - a.spec.lengthOverBuffers);
    expect(railway.neighbourAt(a, 'front', 10)?.b).toBeUndefined();
  });

  it('only lets a shunter couple wagons whose buffers are close enough', () => {
    const { railway } = line();
    const a = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 100, dir: 1 });
    const b = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 100 + a.spec.lengthOverBuffers + 2, dir: 1 });
    expect(railway.couple(a, 'front')).toMatchObject({ ok: false });

    // c faces towards A, so its rear end looks towards B, where d stands
    // facing B: the two are rear to rear, 0.1 m apart.
    const c = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 300, dir: -1 });
    const d = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 300 + c.spec.lengthOverBuffers + 0.1, dir: 1 });
    const r = railway.couple(c, 'rear');
    expect(r).toMatchObject({ ok: true });
    expect(railway.couplingAt(d, 'rear')).toBeDefined();
    expect(railway.couplingAt(d, 'front')).toBeUndefined();
    expect(railway.coupledSet(c)).toHaveLength(2);
    expect(b).toBeDefined();
  });

  it('steps along the track from vehicle to vehicle, ahead and behind as the engine faces', () => {
    const { railway } = line();
    const at = (s: number, dir: 1 | -1) => railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s, dir });
    // Facing down the line, whichever way the wagons do, and coupled or not.
    const me = at(400, -1);
    const near = at(440, 1);
    const far = at(600, -1);
    const ahead = at(350, 1);
    expect(railway.nextAlong(me, me, false)).toBe(near);
    expect(railway.nextAlong(near, me, false)).toBe(far);
    expect(railway.nextAlong(far, me, false)).toBeNull();
    expect(railway.nextAlong(far, me, true)).toBe(near);
    expect(railway.nextAlong(near, me, true)).toBe(me);
    expect(railway.nextAlong(me, me, true)).toBe(ahead);
    expect(railway.nextAlong(me, me, true, 20)).toBeNull();
  });

  it('couples whichever end has something against it, and says which end has nothing', () => {
    const { railway } = line();
    const at = (s: number) => railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s, dir: 1 });
    const length = OPEN_WAGON_12T.lengthOverBuffers;
    const a = at(100);
    const b = at(100 + length + 0.1);
    // B's rear is against A; nothing's ahead of it.
    expect(railway.coupleEitherEnd(b, 'front')).toMatchObject({ ok: true, end: 'rear', coupling: { b: a } });
    expect(railway.coupleEitherEnd(b, 'front')).toMatchObject({ ok: false, reason: expect.stringMatching(/nothing at the front .* rear is coupled already/) });
    // With something in reach at both, the end asked for.
    const c = at(300);
    const d = at(300 + length + 0.1);
    at(300 + 2 * (length + 0.1));
    expect(railway.coupleEitherEnd(d, 'rear')).toMatchObject({ ok: true, end: 'rear', coupling: { b: c } });
    // Too far off at either: how far, at the nearer.
    const e = at(500);
    at(500 + length + 6);
    expect(railway.coupleEitherEnd(e, 'rear')).toMatchObject({ ok: false, reason: expect.stringMatching(/^6\.0 m too far .* at the front/) });
  });

  it('takes up the slack wagon by wagon when an engine starts a loose-coupled train', () => {
    const { railway } = line();
    const rake = railway.placeRake({ seg: 0, s: 10, dir: 1 }, [
      BRAKE_VAN_20T,
      OPEN_WAGON_12T,
      OPEN_WAGON_12T,
      OPEN_WAGON_12T,
      OPEN_WAGON_12T,
      JINTY,
    ]);
    const loco = rake[rake.length - 1]!;
    loco.controls!.reverser = 1;
    loco.controls!.regulator = 0.3;

    const started = new Map<Vehicle, number>();
    let t = 0;
    run(railway, 30, (time) => {
      t = time;
      for (const v of rake) if (!started.has(v) && v.velocity > 0.01) started.set(v, t);
    });

    // Front to back, each vehicle starts after the one ahead of it.
    const order = [...rake].reverse().map((v) => started.get(v)!);
    for (let i = 1; i < order.length; i++) expect(order[i]!).toBeGreaterThan(order[i - 1]!);

    // Once moving, the train moves as one, couplings taut but intact.
    for (const v of rake) expect(v.velocity).toBeCloseTo(loco.velocity, 1);
    expect(railway.couplings).toHaveLength(5);
    for (const link of railway.links.filter((l) => l.coupling)) {
      expect(link.gap).toBeGreaterThan(link.coupling!.slack - 0.01);
      expect(link.gap).toBeLessThan(link.coupling!.slack + 0.05);
    }
  });

  it('leaves an uncoupled wagon behind', () => {
    const { railway } = line();
    const [wagon, loco] = railway.placeRake({ seg: 0, s: 10, dir: 1 }, [OPEN_WAGON_12T, JINTY]);
    railway.uncouple(loco!, 'rear');
    loco!.controls!.reverser = 1;
    loco!.controls!.regulator = 0.2;
    run(railway, 10);
    expect(loco!.velocity).toBeGreaterThan(1);
    expect(wagon!.velocity).toBe(0);
  });
});

describe('in the yard', () => {
  it('locks points while a vehicle stands on them', () => {
    const { track } = buildSmallYard();
    const railway = new Railway(track);
    const leg = track.points('P1').normal.seg;
    const w = railway.addVehicle(OPEN_WAGON_12T, { seg: leg, s: 7, dir: 1 });
    expect(railway.throwPoints('P1')).toMatchObject({ ok: false });
    expect(railway.throwPoints('P2')).toMatchObject({ ok: true });

    const road1 = track.segments.find((s) => s.name === 'Road 1')!;
    w.position = { seg: road1.id, s: 50, dir: 1 };
    expect(railway.throwPoints('P1')).toMatchObject({ ok: true });
  });

  it('propels a coupled rake through the ladder into Road 3 in one piece', () => {
    const { track } = buildSmallYard();
    const railway = new Railway(track);
    track.setPoints('P2', 'reverse');
    const head = track.segments.find((s) => s.name === 'Headshunt')!;
    const rake = railway.placeRake({ seg: head.id, s: 5, dir: 1 }, [JINTY, OPEN_WAGON_12T, OPEN_WAGON_12T, OPEN_WAGON_12T]);
    const loco = rake[0]!;
    const front = rake[rake.length - 1]!;
    loco.controls!.reverser = 1;

    const onRoad3 = (v: Vehicle) => track.segment(v.position.seg).name?.startsWith('Road 3') ?? false;
    run(railway, 240, () => {
      if (rake.every(onRoad3)) {
        loco.controls!.regulator = 0;
        loco.controls!.brake = 1;
      } else {
        loco.controls!.regulator = loco.velocity < 2 ? 0.3 : 0;
      }
    });

    expect(rake.every(onRoad3)).toBe(true);
    expect(front.velocity).toBe(0);
    expect(railway.couplings).toHaveLength(3);
    expect(railway.drainEvents().filter((e) => e.type === 'points-run-through')).toEqual([]);
  });
});

describe('vehicles put straight by hand', () => {
  it('stay coupled when wagons that stood the other way round are laid with the rest', () => {
    const { railway } = line();
    const seg = 0;
    const rake = railway.placeRake({ seg, s: 100, dir: -1 }, [[OPEN_WAGON_12T, 'A'], [OPEN_WAGON_12T, 'B'], [OPEN_WAGON_12T, 'C']]);
    expect(railway.coupledSet(rake[0]!)).toHaveLength(3);
    // Laid the other end first: each is turned about.
    railway.teleport([...rake].reverse(), { seg, s: 200, dir: 1 });
    for (let i = 0; i < 30; i++) railway.step(1 / 30);
    expect(railway.drainEvents().filter((e) => e.type === 'coupling-broken')).toEqual([]);
    expect(railway.coupledSet(rake[0]!)).toHaveLength(3);
    expect(railway.uncouple(rake[0]!, 'rear')).toBe(true);
    expect(railway.coupledSet(rake[0]!)).toHaveLength(1);
  });
});
