import { describe, expect, it } from 'vitest';
import { generateCity, generateNetwork, mulberry32, parkInStreets, PointField, sampleTrack, dockVehicles, ROAD_VEHICLE_LENGTH } from '../../src/world';

describe('road vehicles', () => {
  const network = generateNetwork(77);
  const rail = sampleTrack(network.track);
  const city = generateCity({ seed: 77, rail: [...rail, ...network.reserved], line: network.centreline });

  it('parks plenty in the streets, every kind among them', () => {
    const parked = parkInStreets(city, mulberry32(1));
    expect(parked.length).toBeGreaterThan(300);
    expect(new Set(parked.map((v) => v.kind)).size).toBe(Object.keys(ROAD_VEHICLE_LENGTH).length);
  });

  it('keeps them off the railway', () => {
    const field = new PointField(20);
    for (const p of sampleTrack(network.track, 2)) field.add(p.x, p.z);
    for (const v of [...parkInStreets(city, mulberry32(1)), ...dockVehicles(network.docks, mulberry32(2))]) {
      expect(field.distance(v.x, v.z, 10)).toBeGreaterThan(3.5);
    }
  });

  it('parks them in the road, not on the pavement', () => {
    for (const v of parkInStreets(city, mulberry32(3))) {
      const inside = city.blocks.some((b) => {
        const [a, p, , d] = b.corners;
        const ux = p.x - a.x;
        const uz = p.z - a.z;
        const vx = d.x - a.x;
        const vz = d.z - a.z;
        const s = ((v.x - a.x) * ux + (v.z - a.z) * uz) / (ux * ux + uz * uz);
        const t = ((v.x - a.x) * vx + (v.z - a.z) * vz) / (vx * vx + vz * vz);
        return s > 0 && s < 1 && t > 0 && t < 1;
      });
      expect(inside).toBe(false);
    }
  });
});
