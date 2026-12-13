import { describe, expect, it } from 'vitest';
import {
  buildBlackbrook,
  buildSmallYard,
  JINTY,
  OPEN_WAGON_12T,
  Railway,
  type RailwayEvent,
  type SignallingEvent,
  type TrackPosition,
  type Vehicle,
} from '../../src/sim';

function setup() {
  const yard = buildSmallYard();
  const railway = new Railway(yard.track);
  const { box, signalman } = buildBlackbrook(railway, yard);
  const railEvents: RailwayEvent[] = [];
  const events: SignallingEvent[] = [];
  /** Step everything; `drive` holds the given train at a steady speed (m/s, along the loco's front). */
  const run = (seconds: number, drive?: { train: Vehicle[]; speed: number }, each?: () => void) => {
    const dt = 1 / 30;
    for (let t = 0; t < seconds; t += dt) {
      if (drive) for (const v of drive.train) v.velocity = drive.speed * (v.position.dir === drive.train[0]!.position.dir ? 1 : -1);
      railway.step(dt);
      signalman.update(dt);
      railEvents.push(...railway.drainEvents());
      events.push(...signalman.drainEvents());
      each?.();
    }
  };
  /** Sound the whistle for a moment. */
  const whistle = (loco: Vehicle) => {
    loco.controls!.whistle = true;
    run(0.5);
    loco.controls!.whistle = false;
  };
  /** A position `distance` back from `at` (against its direction). */
  const behind = (at: TrackPosition, distance: number) => yard.track.move(at, -distance).position;
  const state = (n: number) => box.lever(n).state;
  const said = () => events.filter((e) => e.type === 'signalman').map((e) => (e as { text: string }).text);
  const spads = () => events.filter((e) => e.type === 'spad');
  return { yard, railway, box, signalman, run, whistle, behind, state, said, spads, railEvents, events };
}

describe('interlocking', () => {
  it('starts with everything normal and the trap open', () => {
    const { yard, box } = setup();
    expect(box.levers.every((l) => l.state === 'normal')).toBe(true);
    expect(yard.track.points('T6').setting).toBe('reverse'); // lying for the trap siding
    expect(yard.track.points('P5').setting).toBe('normal');
  });

  it('only lets the exit signal off once the connection and trap are set', () => {
    const { box, yard } = setup();
    expect(box.check(7, 'reverse')).toEqual({ ok: false, reason: '7 needs 5 reverse' });
    expect(box.pull(6, 'reverse').ok).toBe(false); // trap needs the connection first
    expect(box.pull(5, 'reverse').ok).toBe(true);
    expect(box.pull(6, 'reverse').ok).toBe(true);
    expect(yard.track.points('T6').setting).toBe('normal'); // trap closed: through to the main
    expect(box.pull(7, 'reverse').ok).toBe(true);
    // While 7 is off, the points it reads over are locked.
    expect(box.check(5, 'normal')).toEqual({ ok: false, reason: '5 is locked by 6' });
    expect(box.check(6, 'normal')).toEqual({ ok: false, reason: '6 is locked by 7' });
    // And the opposing disc can't come off.
    expect(box.check(4, 'reverse').ok).toBe(false);
  });

  it('keeps the main line signals at danger while the connection is set', () => {
    const { box } = setup();
    box.pull(5, 'reverse');
    expect(box.check(2, 'reverse')).toEqual({ ok: false, reason: '2 needs 5 normal' });
    box.pull(5, 'normal');
    expect(box.check(1, 'reverse').ok).toBe(false); // distant needs home and starter off
    box.pull(3, 'reverse');
    box.pull(2, 'reverse');
    expect(box.pull(1, 'reverse').ok).toBe(true);
    expect(box.check(2, 'normal')).toEqual({ ok: false, reason: '2 is locked by 1' });
    expect(box.check(5, 'reverse')).toEqual({ ok: false, reason: '5 is locked by 2' });
  });

  it('will not clear a signal over points that are not lying right', () => {
    const { box, yard } = setup();
    box.pull(5, 'reverse');
    box.pull(6, 'reverse');
    yard.track.setPoints('P5', 'normal'); // as if run through
    expect(box.check(7, 'reverse').ok).toBe(false);
  });

  it('will not move points with a vehicle standing on them', () => {
    const { box, yard, railway } = setup();
    const leg = yard.track.segments.find((s) => s.name === 'P5 normal')!;
    railway.addVehicle(OPEN_WAGON_12T, { seg: leg.id, s: 7, dir: 1 });
    expect(box.check(5, 'reverse')).toEqual({ ok: false, reason: 'P5 is occupied' });
  });
});

describe('the signalman', () => {
  it('gives a train in the yard the road when it whistles, and puts everything back behind it', () => {
    const t = setup();
    const { yard, railway, box } = t;
    yard.track.setPoints('P0', 'reverse'); // the shunter's hand points, set for the exit
    const train =railway.placeRake(t.behind(yard.sites.yardExit, 60), [OPEN_WAGON_12T, OPEN_WAGON_12T, OPEN_WAGON_12T, JINTY]);
    const loco = train[train.length - 1]!;
    t.whistle(loco);
    expect(t.said()[0]).toMatch(/Yard to Down main/);
    t.run(15);
    expect(t.state(7)).toBe('reverse');
    expect(t.state(3)).toBe('reverse');
    expect(yard.track.points('T6').setting).toBe('normal');

    // Away she goes: the exit signal goes back as soon as she's passed it.
    let backBeforeTailPassed = false;
    t.run(100, { train: [loco, ...train.slice(0, -1)], speed: 5 }, () => {
      if (t.state(7) === 'normal' && t.state(5) === 'reverse') backBeforeTailPassed = true;
    });
    expect(backBeforeTailPassed).toBe(true);
    expect(t.spads()).toEqual([]);
    expect(
      t.railEvents.filter((e) => e.type === 'points-run-through').map((e) => [e.points, e.vehicle.label, e.vehicle.position.s]),
    ).toEqual([]);
    // All clear behind her: signals and points back to normal, trap open again.
    expect(box.levers.every((l) => l.state === 'normal')).toBe(true);
    expect(yard.track.points('T6').setting).toBe('reverse');
    expect(yard.track.segment(loco.position.seg).name).toBe('Down main');
  });

  it('reports a train passing the exit signal at danger, and the trap catches it', () => {
    const t = setup();
    const loco = t.railway.addVehicle(JINTY, t.behind(t.yard.sites.yardExit, 20));
    t.run(40, { train: [loco], speed: 3 });
    expect(t.spads()).toHaveLength(1);
    expect(t.said().some((s) => /passed 7 signal at danger/.test(s))).toBe(true);
    expect(t.yard.track.segment(loco.position.seg).name).toBe('Trap siding');
  });

  it('counts a signal passed by the leading end: one standing part-way past it at danger may go on', () => {
    // As a goods back on its train, the front wagons put off, can stand: its nose just by the home, and the signal put back.
    for (const [nose, spads] of [[1, 0], [-1, 1]] as const) {
      const t = setup();
      const home = t.yard.sites.downHome;
      const loco = t.railway.addVehicle(JINTY, t.yard.track.move(home, nose - JINTY.lengthOverBuffers / 2).position);
      t.run(4, { train: [loco], speed: 1.5 });
      expect(t.spads()).toHaveLength(spads);
    }
  });

  it('clears the home again for a train that has passed it and set back behind it', () => {
    const t = setup();
    const loco = t.railway.addVehicle(JINTY, t.behind(t.yard.sites.downHome, 200));
    const drive = (seconds: number, speed: number) => t.run(seconds, { train: [loco], speed });
    drive(45, 5); // past the home, short of the starter
    expect(t.state(2)).toBe('normal');
    expect(t.state(3)).toBe('reverse');
    drive(10, -5);
    t.run(0.1, { train: [loco], speed: 0 });
    expect(t.state(2)).toBe('normal');
    t.run(40, { train: [loco], speed: 0 });
    expect(t.state(2)).toBe('reverse');
    drive(30, 5);
    expect(t.spads()).toEqual([]);
  });

  it('puts a signal back after a train that had passed it before and was put straight back in rear of it', () => {
    const t = setup();
    const start = t.behind(t.yard.sites.downHome, 100);
    const loco = t.railway.addVehicle(JINTY, start);
    for (let k = 0; k < 2; k++) {
      t.run(40, { train: [loco], speed: 0 });
      expect(t.state(2)).toBe('reverse');
      t.run(75, { train: [loco], speed: 5 });
      expect([t.state(2), t.state(3)]).toEqual(['normal', 'normal']);
      t.railway.teleport([loco], start);
    }
    expect(t.spads()).toEqual([]);
  });

  it('sets the road back into the yard for a train standing on the main', () => {
    const t = setup();
    const { yard, railway } = t;
    yard.track.setPoints('P0', 'reverse');
    // Facing east, standing beyond the disc.
    const disc = yard.sites.mainToYard;
    const loco = railway.addVehicle(JINTY, yard.track.move({ ...disc, dir: (-disc.dir) as 1 | -1 }, 50).position);
    t.whistle(loco);
    expect(t.said()[0]).toMatch(/into the yard/);
    t.run(12);
    expect(t.state(4)).toBe('reverse');
    t.run(130, { train: [loco], speed: -3 });
    expect(t.spads()).toEqual([]);
    expect(t.railEvents.filter((e) => e.type === 'points-run-through')).toEqual([]);
    expect(yard.track.segment(loco.position.seg).name).toBe('Headshunt');
    expect(t.box.levers.every((l) => l.state === 'normal')).toBe(true);
  });

  it('clears the main line signals for a train approaching on the Down main', () => {
    const t = setup();
    const { yard, railway } = t;
    const home = yard.sites.downHome;
    const loco = railway.addVehicle(JINTY, t.behind(home, 750));
    let distantSeenClear = false;
    t.run(150, { train: [loco], speed: 8 }, () => {
      if (t.box.aspect(t.box.signal(1)) === 'clear') distantSeenClear = true;
    });
    expect(distantSeenClear).toBe(true);
    expect(t.spads()).toEqual([]);
    expect(t.box.levers.every((l) => l.state === 'normal')).toBe(true);
    // She ran straight past the junction along the main.
    expect(yard.track.segment(loco.position.seg).name).toBe('Down main');
  });

  it('will not clear the exit signal with the line ahead occupied', () => {
    const t = setup();
    const { yard, railway } = t;
    const starter = yard.sites.downStarter;
    railway.addVehicle(OPEN_WAGON_12T, t.behind(starter, 40));
    const loco = railway.addVehicle(JINTY, t.behind(yard.sites.yardExit, 20));
    t.whistle(loco);
    t.run(25);
    expect(t.state(7)).toBe('normal');
    expect(t.said().some((s) => /occupied ahead of 7/.test(s))).toBe(true);
    // He's put the points back.
    expect(t.box.levers.every((l) => l.state === 'normal')).toBe(true);
  });
});
