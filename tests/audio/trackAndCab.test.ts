import { describe, expect, it } from 'vitest';
import { CabSounds } from '../../src/audio/CabSounds';
import { CouplingSounds } from '../../src/audio/CouplingSounds';
import { RailJoints } from '../../src/audio/RailJoints';
import { FOOT, JINTY, OPEN_WAGON_12T, Railway, startAt, Track } from '../../src/sim';
import { generateNetwork, generateTowns, ironBridges, onIron, sampleTrack } from '../../src/world';

const AT = { x: 0, y: 0, z: 0 };

/** Writes down what it's asked to play. */
function listening() {
  const heard: Array<{ what: string; args: unknown[] }> = [];
  const note = (what: string) => (...args: unknown[]) => void heard.push({ what, args });
  const sounds = { squeak: note('squeak'), lever: note('lever'), ratchet: note('ratchet'), fireDoors: note('fireDoors'), chain: note('chain'), railJoint: note('railJoint'), girders: note('girders') };
  return { sounds, take: () => heard.splice(0) };
}

/** A mile of plain line along x. */
function line() {
  const track = new Track();
  startAt(track, 0, 0).straight(1600);
  return new Railway(track);
}

describe('sounds of the cab and the line', () => {
  it('every control in the cab squeaks, clicks or clanks, whoever moves it', () => {
    const railway = line();
    const loco = railway.addVehicle(JINTY, { seg: 0, s: 200, dir: 1 });
    const { sounds, take } = listening();
    const cab = new CabSounds(loco, sounds);
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) cab.update(1 / 60, AT);
      return take().map((h) => h.what);
    };
    // Nothing touched, nothing heard.
    expect(run(2)).toEqual([]);
    const c = loco.controls!;
    const f = loco.engine!.fireman;
    const moves: Array<[string, () => void, string[]]> = [
      ['regulator', () => (c.regulator = 0.3), ['squeak', 'lever']],
      ['reverser', () => (c.reverser = c.reverser > 0 ? 0.25 : 0.5), ['squeak', 'ratchet', 'lever']],
      ['brake', () => (c.brake = 0.5), ['squeak', 'lever']],
      ['damper', () => (f.damper = 0.75), ['squeak', 'ratchet', 'lever']],
      ['blower', () => (f.blower = 0.5), ['squeak', 'lever']],
      ['firehole doors', () => (f.fireholeDoor = true), ['fireDoors']],
      ['injector 1', () => (f.injectors[0] = true), ['squeak', 'lever']],
      ['injector 2', () => (f.injectors[1] = true), ['squeak', 'lever']],
      ['sanders', () => (loco.sanding = true), ['squeak', 'lever']],
      ['cylinder cocks', () => (loco.engine!.cylinderCocks = !loco.engine!.cylinderCocks), ['squeak', 'lever', 'lever']],
      ['hand brake', () => (loco.handBrakeOn = !loco.handBrakeOn), ['ratchet', 'squeak']],
      ['whistle', () => (c.whistle = true), ['lever']],
    ];
    for (const [name, move, expected] of moves) {
      move();
      expect(run(1).slice(0, expected.length), name).toEqual(expected);
    }
    // Drawn slowly all the way over, it squeaks as it goes, and knocks once, against the stop.
    const slow: string[] = [];
    for (let k = 0; k < 70; k++) {
      c.regulator = Math.min(1, c.regulator + 0.01);
      cab.update(1 / 60, AT);
      slow.push(...take().map((h) => h.what));
    }
    slow.push(...run(1));
    expect(slow.filter((w) => w === 'squeak').length).toBeGreaterThanOrEqual(2);
    // But not over and over, like mice.
    expect(slow.filter((w) => w === 'squeak').length).toBeLessThanOrEqual(3);
    expect(slow.filter((w) => w === 'lever')).toHaveLength(1);
  });

  it('the couplings are heard drawn tight one after another as a train sets off, and loose as it closes up', () => {
    const railway = line();
    const rake = railway.placeRake({ seg: 0, s: 300, dir: 1 }, [...Array.from({ length: 5 }, () => OPEN_WAGON_12T), JINTY]);
    const loco = rake.find((v) => v.engine)!;
    loco.engine!.standIdle();
    const { sounds, take } = listening();
    const chains = new CouplingSounds();
    const ear = { x: 320, y: 0, z: 5 };
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        railway.step(1 / 60);
        chains.update(1 / 60, railway, sounds, ear);
      }
      return take().map((h) => ({ x: (h.args[0] as { x: number }).x, how: h.args[2] }));
    };
    run(1);
    Object.assign(loco.controls!, { regulator: 0.4, reverser: 1, brake: 0 });
    const tight = run(12).filter((h) => h.how === 'tight');
    expect(new Set(tight.map((h) => Math.round(h.x / 6))).size).toBe(5);
    // From the engine back.
    expect(tight[0]!.x).toBeGreaterThan(tight.at(-1)!.x);
    Object.assign(loco.controls!, { regulator: 0, brake: 1 });
    expect(run(12).some((h) => h.how === 'loose')).toBe(true);
    // The railway stopped, or far off: nothing.
    chains.update(0, railway, sounds, ear);
    expect(take()).toEqual([]);
  });

  it("every axle of a train finds the same joints, 60 ft apart, and the girders boom only on iron", () => {
    const railway = line();
    const v = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 100, dir: 1 });
    const { sounds, take } = listening();
    const joints = new RailJoints([{ x: 220, z: 0, angle: 0, length: 40, width: 8 }]);
    const struck: Array<{ x: number; iron: boolean }> = [];
    let roared = false;
    for (let s = 100; s < 350; s += 0.2) {
      v.position = { seg: 0, s, dir: 1 };
      v.velocity = 12;
      joints.update(railway, sounds, { x: s, y: 0, z: 2 });
      for (const h of take()) {
        if (h.what === 'railJoint') struck.push({ x: (h.args[0] as { x: number }).x, iron: h.args[3] as boolean });
        else if ((h.args[1] as number) > 0) {
          roared = true;
          expect(Math.abs(s - 220)).toBeLessThanOrEqual(20.3);
        }
      }
    }
    // Each where a joint is, whichever axle.
    const rail = 60 * FOOT;
    for (const h of struck) expect(Math.abs(h.x / rail - Math.round(h.x / rail)) * rail).toBeLessThan(0.3);
    expect(struck.length).toBeGreaterThanOrEqual(2 * Math.floor(250 / rail) - 1);
    expect(roared).toBe(true);
    for (const h of struck) if (Math.abs(h.x - 220) > 23) expect(h.iron).toBe(false);
    expect(struck.some((h) => h.iron)).toBe(true);
  });

  it('sounds each wheel when it was at the joint, however few the frames, whichever way it runs', () => {
    const rail = 60 * FOOT;
    for (const way of [1, -1]) for (const dir of [1, -1] as const) {
      const railway = line();
      const v = railway.addVehicle(OPEN_WAGON_12T, { seg: 0, s: 800, dir });
      const { sounds, take } = listening();
      const joints = new RailJoints();
      const speed = 25;
      const frame = 0.09;
      const at: number[] = [];
      for (let t = 0; t < 6; t += frame) {
        v.position = { seg: 0, s: 800 + way * speed * t, dir };
        v.velocity = way * dir * speed;
        joints.update(railway, sounds, { x: v.position.s, y: 0, z: 2 });
        for (const h of take()) {
          if (h.what !== 'railJoint') continue;
          const ago = h.args[4] as number;
          expect(ago).toBeGreaterThanOrEqual(0);
          expect(ago).toBeLessThanOrEqual(frame + 1e-6);
          at.push(t - ago);
        }
      }
      // Each of the two axles over every joint, a wheelbase apart and never together.
      at.sort((a, b) => a - b);
      expect(at.length).toBeGreaterThanOrEqual(2 * Math.floor((speed * 5.5) / rail));
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThan(0.05);
    }
  });

  it('knows the iron bridges: over the canals, and over the river where there is one', () => {
    for (const seed of [42, 1930]) {
      const n = generateNetwork(seed);
      const city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
      const spans = ironBridges(n, city);
      expect(spans.length).toBeGreaterThan(city.canals.length ? 0 : -1);
      for (const s of spans) expect(onIron(spans, s.x, s.z)).toBe(true);
      if (n.river) {
        const mid = n.terrain.at((n.river.w0 + n.river.w1) / 2);
        expect(onIron(spans, mid.x, mid.z)).toBe(true);
        const off = n.terrain.at(n.river.c0 - 20);
        expect(onIron(spans, off.x, off.z)).toBe(false);
      }
      // The line runs over every one.
      const rail = sampleTrack(n.track);
      for (const s of spans) expect(rail.some((p) => onIron([s], p.x, p.z))).toBe(true);
    }
  }, 120_000);
});
