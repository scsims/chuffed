import { describe, expect, it } from 'vitest';
import { buildYardBox, JINTY, Railway } from '../../src/sim';
import { blockSections, generateNetwork, lineSignals, occupied, placeVehicle } from '../../src/world';

describe('block sections', () => {
  const network = generateNetwork(1930);
  const railway = new Railway(network.track);
  const boxes = network.yards.map((y) => buildYardBox(railway, y.layout, y.name).box);
  const signals = lineSignals(network.terrain.line, railway, boxes);
  const sections = blockSections(signals, network.length);

  it('finds each yard box’s distant, home and starter on the Down line, in order', () => {
    expect(signals.filter((s) => s.line === 'down').map((s) => s.spec.name)).toEqual(boxes.flatMap(() => ['Down distant', 'Down home', 'Down starter']));
    for (const s of signals) expect(s.chainage).toBeGreaterThan(0);
  });

  it('finds each box’s Up distant, home and starter on the Up line, in its direction of travel', () => {
    const up = signals.filter((s) => s.line === 'up').reverse();
    expect(up.map((s) => s.spec.name)).toEqual(boxes.flatMap(() => ['Up distant', 'Up home', 'Up starter']));
  });

  it('divides each line end to end at its stop signals', () => {
    for (const line of ['down', 'up'] as const) {
      const own = sections.filter((s) => s.line === line).sort((a, b) => a.from - b.from);
      expect(own[0]!.from).toBe(0);
      expect(own[own.length - 1]!.to).toBe(network.length);
      for (let i = 1; i < own.length; i++) expect(own[i]!.from).toBeCloseTo(own[i - 1]!.to);
    }
    for (const line of ['down', 'up'] as const) expect(sections.filter((s) => s.line === line).length).toBe(1 + 2 * boxes.length);
  });

  it('shows a section occupied while a train is in it, and only that one', () => {
    const v = railway.addVehicle(JINTY, network.starts.down);
    const placed = placeVehicle(network.terrain.line, railway, v)!;
    expect(placed.line).toBe('down');
    const busy = sections.filter((s) => occupied(s, [placed]));
    expect(busy).toHaveLength(1);
    expect(busy[0]!.from).toBe(0);
  });
});
