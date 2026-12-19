import { describe, expect, it } from 'vitest';
import { AutoFireman, Driver, goodsTrain, JINTY, MPH, Railway, SwingBridge } from '../../src/sim';
import { Air, bookedPast, dayTimetable, generateNetwork, inPolygon, mulberry32, SHIP, Shipping, signedDistance } from '../../src/world';

const DT = 1 / 30;
const network = generateNetwork(4);
const great = network.river!.great!;
const setUp = () => {
  const railway = new Railway(network.track);
  return { railway, bridge: new SwingBridge(railway, great.signals, 'Swing Bridge') };
};
const run = (bridge: SwingBridge, seconds: number) => {
  for (let t = 0; t < seconds; t += DT) {
    bridge.update(DT);
    bridge.signalman.update(DT);
  }
};

describe('the swing bridge', () => {
  it('locks its bolts and its signals against each other', () => {
    const { bridge } = setUp();
    const { box } = bridge;
    expect(box.pull(2, 'reverse').ok).toBe(true);
    expect(box.pull(3, 'reverse').ok).toBe(false);
    bridge.wanted = true;
    run(bridge, 60);
    expect(bridge.state).toBe('shut');
    expect(box.pull(2, 'normal').ok).toBe(true);
    let most = 0;
    for (let t = 0; t < 400; t += DT) {
      if (t > 200) bridge.wanted = false;
      bridge.update(DT);
      most = Math.max(most, bridge.turn);
      // Never a signal off, nor the bolts shot, while it's anything but shut.
      if (bridge.state !== 'shut') {
        expect(box.check(2, 'reverse').ok).toBe(false);
        expect(box.check(4, 'reverse').ok).toBe(false);
      }
      if (bridge.turn > 0) expect(box.check(3, 'normal').ok).toBe(false);
    }
    expect(most).toBe(1);
    expect(bridge.state).toBe('shut');
    expect(box.check(4, 'reverse').ok).toBe(true);
  });

  it("isn't opened with a train between its signals", () => {
    const { railway, bridge } = setUp();
    const { downHome } = great.signals.sites;
    const on = network.track.move(downHome, great.signals.between / 2).position;
    railway.addVehicle(JINTY, on);
    bridge.wanted = true;
    run(bridge, 60);
    expect(bridge.state).toBe('shut');
    expect(bridge.box.check(3, 'reverse')).toEqual({ ok: false, reason: "there's a train on the bridge" });
  });

  it('holds a train at its home till the ship is by, then lets it over', () => {
    const { railway, bridge } = setUp();
    const { downHome } = great.signals.sites;
    const start = network.track.move({ ...downHome, dir: -downHome.dir as 1 | -1 }, 1500).position;
    const formation = goodsTrain(0, [{ place: 'a', count: 10 }, { place: 'b', count: 10 }]);
    const rake = railway.placeRake({ ...start, dir: downHome.dir }, formation.map((c) => [c.spec, c.label] as [typeof c.spec, string]));
    rake.forEach((v, i) => (v.load = v.spec.capacity * formation[i]!.load));
    rake.find((v) => v.engine)!.autoFireman = new AutoFireman();
    const vehicles = rake.reverse();
    const driver = new Driver(railway, vehicles, { lineSpeed: 30 * MPH, boxes: [bridge.box], stops: [] });
    bridge.wanted = true;
    const trouble: string[] = [];
    let held = false;
    let over = false;
    for (let t = 0; t < 1200 && !over; t += DT) {
      if (t > 420) bridge.wanted = false;
      driver.update(DT);
      railway.step(DT);
      bridge.update(DT);
      bridge.signalman.update(DT);
      for (const e of bridge.signalman.drainEvents()) if (e.type === 'spad') trouble.push(e.signal.name);
      if (bridge.turn > 0 && bridge.occupied()) trouble.push('on the bridge with it open');
      if (t > 300 && bridge.state === 'open' && Math.abs(vehicles[0]!.velocity) < 0.1) held = true;
      over = held && t > 500 && !bridge.occupied() && network.terrain.line.locate(railway.bodyPose(vehicles[0]!).x, railway.bodyPose(vehicles[0]!).z)!.c > network.river!.c1 + 300;
    }
    expect(trouble).toEqual([]);
    expect(held).toBe(true);
    expect(over).toBe(true);
  });
});

describe('ships on the estuary', () => {
  it('have a channel with water all the way, through one side of the span', () => {
    for (const seed of [4, 9, 25, 32]) {
      const n = seed === 4 ? network : generateNetwork(seed);
      const g = n.river!.great!;
      for (const p of g.channel) {
        expect(inPolygon(p, n.docks.water), `seed ${seed}`).toBe(true);
        expect(Math.abs(signedDistance(p, n.docks.water))).toBeGreaterThan(SHIP.beam * 2);
      }
      const under = n.terrain.line.locate(g.channel[g.under]!.x, g.channel[g.under]!.z)!;
      expect(Math.abs(under.t)).toBeLessThan(1);
      // Clear of the jetty about the pivot, and of the pier at the span's end.
      expect(under.c - SHIP.beam / 2 - g.swing.pivot).toBeGreaterThan(8);
      expect(g.swing.c1 - under.c - SHIP.beam / 2).toBeGreaterThan(8);
      // Too tall to go under it shut.
      expect(SHIP.depth - SHIP.draught + SHIP.mast).toBeGreaterThan(n.river!.height - n.river!.waterLevel);
    }
  }, 120_000);

  it('go through all day, only with the span right open, and only between the trains', () => {
    const { railway, bridge } = setUp();
    const booked = bookedPast(network, dayTimetable(network), great.swing.pivot);
    expect(booked.length).toBeGreaterThan(60);
    const start = 6 * 3600;
    const shipping = new Shipping(network, railway, bridge, booked, mulberry32(3), start);
    let next = booked.findIndex((b) => b > start);
    for (let now = start; now < start + 12 * 3600; now += 0.5) {
      shipping.update(0.5, now, null);
      bridge.update(0.5);
      const { ship } = shipping;
      if (ship) {
        const p = shipping.pose(ship);
        const u = great.channel[great.under]!;
        if (Math.hypot(p.x - u.x, p.z - u.z) < SHIP.length / 2 + 45) expect(bridge.turn).toBe(1);
      }
      // Shut again in good time for each train.
      if (next >= 0 && next < booked.length && now >= booked[next]! - 60) {
        expect(bridge.state).toBe('shut');
        next++;
      }
    }
    expect(shipping.passed).toBeGreaterThanOrEqual(5);
  }, 120_000);

  it('comes on only out of sight, further off where the air is clear', () => {
    const n = generateNetwork(4);
    const railway = new Railway(n.track);
    const great = n.river!.great!;
    const start = 3600;
    const from = great.channel[0]!;
    /** Whether a ship comes on within the hour, with somebody looking on from so far off her way in who can see so far. */
    const comes = (off: number, sight?: number) => {
      const bridge = new SwingBridge(railway, great.signals, 'Swing Bridge');
      const shipping = new Shipping(n, railway, bridge, [], mulberry32(7), start);
      const observer = { x: from.x + off, z: from.z, ...(sight ? { sight } : {}) };
      for (let t = 0; t < 1800; t++) {
        shipping.update(1, start + t, observer);
        if (shipping.ship) return true;
      }
      return false;
    };
    expect(comes(300)).toBe(false);
    expect(comes(900)).toBe(true);
    expect(comes(900, 1300)).toBe(false);
    // From the bridge itself on the clearest of days there, they still come.
    const { c0, c1 } = great.swing;
    const p = n.terrain.at((c0 + c1) / 2);
    const sight = new Air(n).at(p).sight + 30;
    for (const end of [great.channel[0]!, great.channel.at(-1)!]) expect(Math.hypot(end.x - p.x, end.z - p.z)).toBeGreaterThan(sight);
  });
});
