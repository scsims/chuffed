import { describe, expect, it } from 'vitest';
import { CUTTING_HALF_WIDTH, EMBANKMENT_HALF_WIDTH, EMBANKMENT_SLOPE, generateNetwork, mulberry32, TUNNEL_COVER } from '../../src/world';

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

  it.each([1930, 42, 7])('shapes the country: valley sides rising off the line, spurs cut or tunnelled through, level by the towns (seed %i)', (seed) => {
    const network = generateNetwork(seed);
    const { terrain } = network;
    expect(terrain.country).toHaveLength(network.country.length);
    const across = (c: number, t: number) => {
      const p = terrain.at(c);
      return terrain.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t);
    };
    for (const k of terrain.country) {
      const mid = (k.c0 + k.c1) / 2;
      // Up on the valley sides, both north and south (beyond the river).
      const north = Math.max(...[700, 800, 900].map((t) => across(mid, t)));
      const south = Math.max(...[-700, -800, -900].map((t) => across(mid, t)));
      expect(north).toBeGreaterThan(10);
      expect(south).toBeGreaterThan(10);
      for (let c = k.c0; c <= k.c1; c += 10) {
        const p = terrain.at(c);
        // The rails never buried outside the tunnels, and the river on the valley floor.
        if (!terrain.inTunnel(c)) expect(terrain.heightAt(p.x, p.z)).toBeLessThanOrEqual(p.y);
        for (const t of [-160, -200, -250]) expect(across(c, t)).toBe(0);
      }
      // Level where it meets the towns, but for an embankment carrying the line down off a viaduct.
      for (const t of [-600, 0, 600]) {
        for (const c of [k.c0 + 100, k.c1 - 100]) if (t !== 0 || !terrain.embanked(c)) expect(across(c, t)).toBe(0);
      }
    }
    // Some of the country's spurs are deep enough for a tunnel.
    expect(terrain.tunnels.some((t) => terrain.country.some((k) => t.c0 > k.c0 && t.c1 < k.c1))).toBe(true);
  });

  it('finds where a point is along the line, as a search of every point would', () => {
    const network = generateNetwork(1930);
    const line = network.centreline;
    const rng = mulberry32(5);
    for (let n = 0; n < 400; n++) {
      const q = line[Math.floor(rng() * line.length)]!;
      const x = q.x + (rng() - 0.5) * 2000;
      const z = q.z + (rng() - 0.5) * 2000;
      let best = line[0]!;
      for (const p of line) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (best.x - x) ** 2 + (best.z - z) ** 2) best = p;
      const f = network.terrain.line.locate(x, z);
      if (Math.hypot(best.x - x, best.z - z) > 1200) continue;
      expect(f).not.toBeNull();
      const fx = Math.cos(best.heading);
      const fz = Math.sin(best.heading);
      expect(f!.c).toBeCloseTo(best.chainage + (x - best.x) * fx + (z - best.z) * fz, 6);
    }
  });

  // Seeds whose city's last station stands on a viaduct.
  it.each([1930, 2])('carries the line down off a town viaduct on an embankment, soon after the town (seed %i)', (seed) => {
    const { terrain, river } = generateNetwork(seed);
    expect(terrain.embankments.length).toBeGreaterThan(0);
    for (const [c0, c1] of terrain.embankments) {
      // (The line's climb to the river bridge out in the country is the river test's.)
      if (river && c0 < river.c1 + river.height * 72 + 20 && c1 > river.c0 - river.height * 72 - 20) continue;
      const k = terrain.country.find((x) => c0 >= x.c0 && c1 <= x.c1)!;
      expect(k).toBeDefined();
      // Down within a ramp's length of the town, not halfway across the country.
      expect(c1 - k.c0).toBeLessThan(600);
      // From just past the viaduct's end, where its abutment stands.
      for (let c = c0 + 2; c <= c1; c += 20) {
        const p = terrain.at(c);
        const ground = (t: number) => terrain.heightAt(p.x - Math.sin(p.heading) * t, p.z + Math.cos(p.heading) * t);
        // The formation just under the rails, both sides; falling away to the valley floor at its foot.
        for (const t of [-4, 4]) expect(ground(t)).toBeCloseTo(p.y - 0.3, 1);
        const foot = EMBANKMENT_HALF_WIDTH + p.y * EMBANKMENT_SLOPE + 2;
        for (const t of [-foot, foot]) expect(ground(t)).toBeLessThan(0.3);
      }
    }
  });
});
