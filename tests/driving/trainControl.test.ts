import { describe, expect, it } from 'vitest';
import { buildYardBox, engineAtFront, MOGUL, Railway, TrainControl } from '../../src/sim';
import { generateNetwork } from '../../src/world';

const DT = 1 / 30;

/** A Mogul coming up to a yard's Down distant, one way or the other, with the arm as it is. */
function comingUp({ off = false, back = false } = {}) {
  const n = generateNetwork(1930, 'coast');
  const railway = new Railway(n.track);
  const { box } = buildYardBox(railway, n.yards[0]!.layout, 'the yard');
  const distant = box.signals.find((s) => s.kind === 'distant' && s.name.startsWith('Down'))!;
  if (off) {
    for (const l of box.lever(distant.lever).requires ?? []) expect(box.pull(l.lever, l.state).ok).toBe(true);
    expect(box.pull(distant.lever, 'reverse').ok).toBe(true);
  }
  const at = n.track.move({ ...distant.at, dir: (distant.at.dir * (back ? 1 : -1)) as 1 | -1 }, 80).position;
  const train = railway.placeRake({ ...at, dir: distant.at.dir }, engineAtFront(MOGUL, 'GWR 6306').map((c) => [c.spec, c.label]));
  for (const v of train) {
    v.velocity = back ? -20 : 20;
    v.handBrakeOn = false;
  }
  const engine = train.find((v) => v.engine)!;
  const control = new TrainControl(railway, [box], engine);
  const heard: string[] = [];
  return {
    engine,
    control,
    heard,
    tender: train.find((v) => !v.engine)!,
    run(seconds: number) {
      for (let t = 0; t < seconds; t += DT) {
        railway.step(DT);
        control.update(DT);
        heard.push(...control.drainEvents().map((e) => e.type));
      }
    },
  };
}

describe('automatic train control', () => {
  it('lays a ramp just short of every distant, facing the trains it speaks to', () => {
    for (const seed of [1930, 1934]) {
      const n = generateNetwork(seed, 'coast');
      const railway = new Railway(n.track);
      const boxes = n.yards.map((y) => buildYardBox(railway, y.layout, y.name).box);
      const distants = boxes.flatMap((b) => b.signals.filter((s) => s.kind === 'distant'));
      const { ramps } = new TrainControl(railway, boxes, railway.addVehicle(MOGUL, { seg: n.yards[0]!.layout.headshunt, s: 20, dir: 1 }));
      expect(distants.length).toBeGreaterThan(1);
      for (const d of distants) {
        const its = ramps.filter((r) => r.signal === d);
        expect(its.length).toBeGreaterThan(0);
        const signal = n.track.poseAt(d.at);
        for (const r of its) {
          const p = n.track.poseAt(r.at);
          const ahead = (signal.x - p.x) * Math.cos(p.heading) + (signal.z - p.z) * Math.sin(p.heading);
          expect(ahead).toBeGreaterThan(8);
          expect(ahead).toBeLessThan(20);
        }
      }
    }
  });

  it('rings the bell for a distant that is off, and leaves the brakes alone', () => {
    const x = comingUp({ off: true });
    x.run(20);
    expect(x.heard).toEqual(['bell']);
    expect(x.engine.trainBrake).toBe(0);
    expect(x.engine.velocity).toBeGreaterThan(15);
  });

  it('says nothing to an engine going the other way', () => {
    const x = comingUp({ back: true });
    x.run(12);
    expect(x.heard).toEqual([]);
  });

  it('sounds the siren for one at caution, and stops the train if nobody answers', () => {
    const x = comingUp();
    x.run(4.5);
    expect(x.heard).toEqual(['siren']);
    // A moment's warning first.
    expect(x.engine.warningBrake).toBe(0);
    x.run(60);
    expect(x.engine.velocity).toBe(0);
    expect(x.control.sounding).not.toBeNull();
    expect(x.tender.trainBrake).toBeGreaterThan(0.9);
    // Standing there, it's answered at last, and she's free to go.
    expect(x.control.acknowledge()).toBe(true);
    x.run(30);
    expect(x.tender.trainBrake).toBeLessThan(0.01);
    expect(x.heard).toEqual(['siren']);
  });

  it('leaves it to the driver once they have acknowledged it', () => {
    const x = comingUp();
    x.run(4.5);
    expect(x.control.acknowledge()).toBe(true);
    x.run(15);
    expect(x.engine.trainBrake).toBeLessThan(0.01);
    expect(x.engine.velocity).toBeGreaterThan(15);
    // What they do with the brake themselves is as it was.
    x.engine.controls!.brake = 0.5;
    expect(x.engine.engineBrake).toBe(0.5);
    expect(x.control.acknowledge()).toBe(false);
  });
});
