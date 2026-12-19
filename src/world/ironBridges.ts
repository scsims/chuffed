import type { City, Vec2 } from './city';
import type { Network } from './network';

/** A stretch of line carried on iron: its middle, the way the rails run over it, how long it is and how far across, m. */
export interface IronSpan extends Vec2 {
  angle: number;
  length: number;
  width: number;
}

/** Every iron railway bridge: the girders over the towns' canals and the docks' arm, and the spans over a river. (The viaducts are brick and stone.) */
export function ironBridges(network: Pick<Network, 'river' | 'terrain'>, city: Pick<City, 'canals'>): IronSpan[] {
  const out: IronSpan[] = city.canals.flatMap((c) => c.underRail.map(({ x, z, angle, length, width }) => ({ x, z, angle, length, width })));
  const r = network.river;
  if (r) {
    // The line's straight over it.
    const a = network.terrain.at(r.w0);
    const b = network.terrain.at(r.w1);
    out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, angle: Math.atan2(b.z - a.z, b.x - a.x), length: Math.hypot(b.x - a.x, b.z - a.z), width: 12 });
  }
  return out;
}

/** Whether a place on the line is on one of them. */
export function onIron(spans: readonly IronSpan[], x: number, z: number): boolean {
  return spans.some((s) => {
    const [dx, dz] = [x - s.x, z - s.z];
    const [c, n] = [Math.cos(s.angle), Math.sin(s.angle)];
    return Math.abs(dx * c + dz * n) <= s.length / 2 && Math.abs(dz * c - dx * n) <= s.width / 2;
  });
}
