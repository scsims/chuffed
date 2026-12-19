import { describe, expect, it } from 'vitest';
import { buildJunctionBox, Driver, FOWLER_4P_TANK, LMS_BRAKE_THIRD, LMS_THIRD, Railway, type Direction, type TrackPosition, type Vehicle } from '../../src/sim';
import { generateNetwork } from '../../src/world';

const DT = 1 / 30;

function junction(seed = 1930) {
  const n = generateNetwork(seed);
  const railway = new Railway(n.track);
  const j = n.junctions[0]!;
  const described = new Map<Vehicle, string>();
  const { box, signalman } = buildJunctionBox(railway, j.layout, j.name, { describe: (v) => described.get(v) });
  return { n, railway, j, box, signalman, described };
}

/** A short train, its rear `back` metres behind a place, facing on past it. */
function trainBehind(railway: Railway, at: TrackPosition, back: number): Vehicle[] {
  const behind = railway.track.move({ ...at, dir: (-at.dir) as Direction }, back).position;
  const rear = { ...behind, dir: at.dir };
  return railway.placeRake(rear, [LMS_BRAKE_THIRD, LMS_THIRD, FOWLER_4P_TANK]).reverse();
}

/** Run a train under a driver, with the box worked by its signalman; returns the lines its front ran on. */
function run(railway: Railway, train: Vehicle[], signalman: ReturnType<typeof junction>['signalman'], seconds: number) {
  const driver = new Driver(railway, train, { lineSpeed: 18, boxes: [signalman.box], stops: [] });
  const lines: string[] = [];
  const trouble: string[] = [];
  for (let t = 0; t < seconds; t += DT) {
    driver.update(DT);
    railway.step(DT);
    signalman.update(DT);
    for (const e of signalman.drainEvents()) if (e.type === 'spad') trouble.push(`SPAD ${e.signal.name}`);
    for (const e of railway.drainEvents()) if (e.type === 'points-run-through') trouble.push(e.type);
    const name = railway.track.segment(train[0]!.position.seg).name ?? '';
    if (lines.at(-1) !== name) lines.push(name);
  }
  return { lines, trouble };
}

describe('a double junction', () => {
  it('locks conflicting routes against each other', () => {
    const { box } = junction();
    // The Down main and the branch Up cross on the diamond: each home locks the other.
    expect(box.pull(2, 'reverse').ok).toBe(true);
    expect(box.pull(5, 'reverse').ok).toBe(true);
    expect(box.check(6, 'reverse')).toMatchObject({ ok: false });
    // With the Down main home off, the facing points are held for the main.
    expect(box.check(4, 'reverse')).toMatchObject({ ok: false });
    expect(box.pull(2, 'normal').ok).toBe(true);
    expect(box.pull(6, 'reverse').ok).toBe(true);
    expect(box.check(2, 'reverse')).toMatchObject({ ok: false });
    // The Up main home needs the trailing points for the main, which the branch home holds over.
    expect(box.check(8, 'reverse')).toMatchObject({ ok: false });
    expect(box.check(5, 'normal')).toMatchObject({ ok: false });
    // The branch arm of the bracket only with the facing points over; the distant only for the main.
    expect(box.check(3, 'reverse')).toMatchObject({ ok: false });
    expect(box.pull(4, 'reverse').ok).toBe(true);
    expect(box.pull(3, 'reverse').ok).toBe(true);
    expect(box.check(1, 'reverse')).toMatchObject({ ok: false });
  });

  it('reads the bracket arm for the way the facing points lie', () => {
    const { box, railway, j } = junction();
    const [main, branch] = [box.signal(2), box.signal(3)];
    expect(box.applies(main)).toBe(true);
    expect(box.applies(branch)).toBe(false);
    railway.track.setPoints(j.layout.points.facing, 'reverse');
    expect(box.applies(main)).toBe(false);
    expect(box.applies(branch)).toBe(true);
  });

  it('routes a branch train off the Down main, and back over the diamond on to the Up main', () => {
    const { railway, j, n, signalman, described } = junction();
    const down = trainBehind(railway, j.layout.sites.downDistant, 300);
    for (const v of down) described.set(v, 'branch');
    const out = run(railway, down, signalman, 420);
    expect(out.trouble).toEqual([]);
    expect(out.lines).toContain('Branch Down');
    expect(out.lines).not.toContain('Branch Up');

    // From the branch terminus: no description needed, every train on the branch Up goes to the main.
    const up = railway.placeRake(n.branches[0]!.start, [LMS_BRAKE_THIRD, LMS_THIRD, FOWLER_4P_TANK]).reverse();
    const back = run(railway, up, signalman, 1000);
    expect(back.trouble).toEqual([]);
    expect(back.lines).toContain(`${j.layout.points.trailing} reverse`);
    expect(back.lines.at(-1)).toBe('Up main');
  }, 120000);

  it('keeps a train it knows nothing of on the main', () => {
    const { railway, j, signalman } = junction();
    const down = trainBehind(railway, j.layout.sites.downDistant, 300);
    const out = run(railway, down, signalman, 240);
    expect(out.trouble).toEqual([]);
    expect(out.lines).toContain(`${j.layout.points.facing} normal`);
    expect(out.lines.some((x) => x.startsWith('Branch'))).toBe(false);
    expect(out.lines.at(-1)).toBe('Down main');
  }, 120000);
});
