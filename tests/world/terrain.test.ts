import { describe, expect, it } from 'vitest';
import { CUTTING_HALF_WIDTH, generateNetwork, TUNNEL_COVER } from '../../src/world';

describe('terrain', () => {
  it.each([1930, 42, 7, 1234])('raises hills north of the line, which it tunnels or cuts through on the level (seed %i)', (seed) => {
    const network = generateNetwork(seed);
    const { terrain } = network;
    expect(terrain.hills.length).toBeGreaterThan(0);
    expect(terrain.tunnels.length).toBeGreaterThan(0);
    for (const t of terrain.tunnels) {
      expect(t.c1 - t.c0).toBeGreaterThan(60);
      expect(t.c1 - t.c0).toBeLessThan(500);
    }
    for (const hill of terrain.hills) {
      for (let c = hill.c0; c <= hill.c1; c += 10) {
        const p = terrain.at(c);
        // Outside the tunnels the rails are never buried: the cutting's floor is below them.
        if (!terrain.inTunnel(c)) expect(terrain.heightAt(p.x, p.z)).toBeLessThanOrEqual(p.y);
        // At the cutting's edge the sides have hardly begun to rise.
        if (!terrain.inTunnel(c)) {
          const side = CUTTING_HALF_WIDTH - 1;
          expect(terrain.heightAt(p.x + Math.sin(p.heading) * side, p.z - Math.cos(p.heading) * side)).toBeLessThanOrEqual(p.y + 0.5);
        }
      }
    }
    for (const t of terrain.tunnels) {
      const p = terrain.at((t.c0 + t.c1) / 2);
      expect(terrain.heightAt(p.x, p.z) - p.y).toBeGreaterThan(TUNNEL_COVER);
    }
  });

  it('keeps the ground level at the stations, yards, docks and terminus', () => {
    const network = generateNetwork(42);
    const { terrain } = network;
    for (const s of network.stations) {
      for (let c = s.from; c <= s.to; c += 20) {
        const p = terrain.at(c);
        expect(terrain.heightAt(p.x, p.z + 30)).toBe(0);
      }
    }
    for (const y of network.yards) expect(terrain.heightAt(y.layout.frame.x, y.layout.frame.z)).toBe(0);
    expect(terrain.heightAt(network.centreline[20]!.x, network.centreline[20]!.z)).toBe(0);
  });

  it('falls to nothing south of the line, short of the river', () => {
    const network = generateNetwork(42);
    for (const p of network.docks.water) expect(network.terrain.heightAt(p.x, p.z)).toBe(0);
  });
});
