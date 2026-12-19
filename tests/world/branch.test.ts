import { describe, expect, it } from 'vitest';
import { COUNTRY_REACH, Countryside, dayTimetable, generateNetwork, generateTowns, LineFrame, sampleTrack, signedDistance } from '../../src/world';

const SEEDS = [1930, 1, 4, 7, 42, 1066];
const networks = new Map(SEEDS.map((s) => [s, generateNetwork(s)]));

describe('the branch line', () => {
  it('runs some ten kilometres out to a town of its own, by a village, clear of the main line, its hills and the river', () => {
    for (const n of networks.values()) {
      const b = n.branches[0]!;
      const length = b.centreline.at(-1)!.chainage;
      expect(length).toBeGreaterThan(8500);
      expect(length).toBeLessThan(15500);
      expect(b.stations).toHaveLength(1);
      expect(b.stations[0]!.from).toBeGreaterThan(3000);
      expect(b.terminus.from - b.stations[0]!.to).toBeGreaterThan(3000);
      for (const p of b.centreline.filter((q) => q.chainage > 400 && q.chainage % 20 === 0)) {
        const f = n.terrain.line.locate(p.x, p.z);
        if (f) expect(n.country.some(([c0, c1]) => f.c > c0 && f.c < c1 && Math.abs(f.t) < COUNTRY_REACH)).toBe(false);
        if (n.river && p.chainage % 200 === 0) expect(signedDistance(p, [...n.river.west, ...[...n.river.east].reverse()])).toBeGreaterThan(250);
        // The ground's just under the rails all the way, up hill and down, but where there's a viaduct or a tunnel.
        const { dale } = n.terrain.dales[0]!;
        if (dale.onViaduct(p.chainage) || dale.inTunnel(p.chainage)) continue;
        expect(n.terrain.heightAt(p.x, p.z)).toBeLessThanOrEqual(Math.max(0.01, p.y - 0.29));
        expect(n.terrain.heightAt(p.x, p.z)).toBeGreaterThanOrEqual(p.y - 0.35);
      }
      // The town's a kind of its own; a port's a small plain one.
      expect(b.town.name).toBe(b.name);
      if (n.harbour) expect(b.town.kind).toBe('market');
      else expect(['market', 'mill', 'steel']).toContain(b.town.kind);
    }
  });

  it('climbs over the hills to its town, between fells, by cuttings and banks, no steeper than the main line', () => {
    for (const n of networks.values()) {
      const b = n.branches[0]!;
      const line = new LineFrame(b.centreline);
      const [c0, c1] = b.upland;
      const summit = Math.max(...b.centreline.map((p) => p.y));
      expect(summit).toBeGreaterThan(28);
      for (let i = 1; i < b.centreline.length; i++) {
        const [p, q] = [b.centreline[i - 1]!, b.centreline[i]!];
        expect(Math.abs(q.y - p.y) / (q.chainage - p.chainage)).toBeLessThanOrEqual(1 / 72 + 1e-6);
      }
      // On the level at the village, and at the town.
      for (const s of [...b.stations, b.terminus]) for (const c of [s.from - 100, s.to + 20]) expect(line.at(c).y).toBe(0);
      const ground = (c: number, t: number) => {
        const p = line.at(c);
        return n.terrain.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t) - p.y;
      };
      let cuttings = 0;
      let banks = 0;
      let fells = 0;
      let tried = 0;
      const { viaduct, shoulder } = n.terrain.dales[0]!.dale.plan;
      for (let c = c0 + 1000; c < c1 - 1000; c += 40) {
        // The works have a test of their own.
        if (Math.abs(c - viaduct.mid) < 220 || Math.abs(c - shoulder.mid) < shoulder.half + 40) continue;
        for (const side of [-1, 1]) {
          const near = ground(c, side * 18);
          if (near > 1.5) cuttings++;
          if (near < -1.5) banks++;
          // Elsewhere, never too deep to be cut, nor so high it would want a viaduct.
          expect(near).toBeLessThan(13);
          expect(near).toBeGreaterThan(-16);
        }
        tried++;
        if (ground(c, 450) > 25 && ground(c, -450) > 25) fells++;
      }
      expect(cuttings).toBeGreaterThan(8);
      expect(banks).toBeGreaterThan(8);
      expect(fells / tried).toBeGreaterThan(0.8);
    }
  }, 120_000);

  it('crosses a side valley on a viaduct and tunnels through a shoulder of the fell, either side of the summit', () => {
    for (const n of networks.values()) {
      const b = n.branches[0]!;
      const { dale } = n.terrain.dales[0]!;
      const { viaduct, summit, beck } = dale.plan;
      const ground = (c: number, t: number) => {
        const p = dale.line.at(c);
        return n.terrain.heightAt(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t);
      };
      const over = (c: number) => dale.line.at(c).y - ground(c, 0);
      expect(dale.line.at(summit).y).toBe(Math.max(...b.centreline.map((p) => p.y)));
      expect((viaduct.mid - summit) * (dale.tunnel.c0 - summit)).toBeLessThan(0);
      // A tall viaduct, meeting the hillside at both ends, the stream under its middle arch.
      expect(viaduct.arches % 2).toBe(1);
      expect(over(viaduct.mid)).toBeGreaterThan(14);
      for (const c of [viaduct.c0, viaduct.c1]) expect(over(c)).toBeCloseTo(0.3, 1);
      for (const r of [-4, 0, 4]) expect(Math.abs(dale.streamAt(r) - viaduct.mid)).toBeLessThan(1);
      // A tunnel under enough ground, open to the cutting at both ends.
      const length = dale.tunnel.c1 - dale.tunnel.c0;
      expect(length).toBeGreaterThan(120);
      expect(length).toBeLessThan(400);
      for (let c = dale.tunnel.c0; c <= dale.tunnel.c1; c += 5) expect(over(c)).toBeLessThan(-13);
      for (const c of [dale.tunnel.c0 - 1, dale.tunnel.c1 + 1]) expect(over(c)).toBeCloseTo(0.3, 1);
      const mid = dale.line.at((dale.tunnel.c0 + dale.tunnel.c1) / 2);
      expect(n.terrain.underground(mid.x, mid.y + 3, mid.z)).toBe(true);
      expect(n.terrain.underground(mid.x, mid.y + 20, mid.z)).toBe(false);
      const high = dale.line.at(viaduct.mid);
      expect(n.terrain.underground(high.x, high.y + 3, high.z)).toBe(false);
      // The becks run downhill in their beds all the way to the fields, and the side stream down to the beck.
      for (const { from, to } of dale.becks) {
        const way = Math.sign(to - from);
        let last = Infinity;
        for (let c = from + 5 * way; way * (to - c) > 5; c += 5 * way) {
          const bed = ground(c, beck * dale.beckOff(c));
          expect(bed).toBeLessThanOrEqual(last + 1e-6);
          // With banks above the water, but where the side stream comes in.
          if (Math.abs(c - viaduct.mid) > 30) for (const e of [-5, 5]) expect(ground(c, beck * (dale.beckOff(c) + e))).toBeGreaterThan(bed + 0.5);
          last = bed;
        }
        expect(last).toBeLessThan(2.5);
      }
      for (let r = dale.streamHead - 20; r > -dale.beckOff(viaduct.mid) + 10; r -= 5) expect(dale.streamBed(r - 5)).toBeLessThanOrEqual(dale.streamBed(r));
      // Its gradient posts: the foot of the climb, either end of the summit's level, and the foot of the far side.
      expect(b.grades.map((g) => [g.before, g.after])).toEqual([[0, 72], [72, 0], [0, -72], [-72, 0]]);
    }
  }, 120_000);

  it('has a church, a shop or more and more than one pub in every village, none built into another', () => {
    let spires = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const n = networks.get(seed) ?? generateNetwork(seed);
      for (const b of n.branches) {
        expect(b.villages).toHaveLength(b.stations.length);
        for (const g of b.villages) {
          const village = n.buildings.filter((x) => Math.hypot(x.x - g.x, x.z - g.z) < g.r);
          const of = (kind: string) => village.filter((x) => x.kind === kind);
          expect(of('church')).toHaveLength(1);
          if (of('church')[0]!.tower!.spire) spires++;
          expect(of('shop').length).toBeGreaterThanOrEqual(1);
          expect(of('pub').length).toBeGreaterThanOrEqual(2);
          expect(of('terrace').length).toBeGreaterThan(3);
          // Each pub with a name of its own.
          expect(new Set(of('pub').map((x) => x.sign!.variant)).size).toBe(of('pub').length);
          // All square to the line, so their footprints are boxes in its frame.
          const h = b.stations[0]!.path[0]!.heading;
          const boxes = village.map((x) => {
            const turned = Math.abs(Math.sin(x.angle - h)) > 0.5;
            const u = x.x * Math.cos(h) + x.z * Math.sin(h);
            const v = -x.x * Math.sin(h) + x.z * Math.cos(h);
            return { u, v, hu: (turned ? x.depth : x.length) / 2, hv: (turned ? x.length : x.depth) / 2, kind: x.kind };
          });
          boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => expect(Math.abs(p.u - q.u) >= p.hu + q.hu || Math.abs(p.v - q.v) >= p.hv + q.hv, `seed ${seed}: ${p.kind} and ${q.kind}`).toBe(true)));
        }
      }
    }
    // Some have a spire, some a plain tower.
    expect(spires).toBeGreaterThan(5);
    expect(spires).toBeLessThan(35);
  }, 120_000);

  it('has farmland along it, but for the railway\u2019s own land, the village and the town', () => {
    for (const [seed, n] of networks) {
      const b = n.branches[0]!;
      const side = new Countryside(n.terrain, seed);
      const line = new LineFrame(b.centreline);
      const off = (c: number, t: number) => {
        const p = line.at(c);
        return side.farmland(p.x + Math.sin(p.heading) * t, p.z - Math.cos(p.heading) * t);
      };
      const village = b.stations[0]!;
      let farmed = 0;
      let tried = 0;
      for (let c = 3000; c < b.country[1] - 100; c += 50) {
        expect(off(c, 0)).toBe(false);
        if (c > village.from - 300 && c < village.to + 300) continue;
        for (const t of [-300, -60, 60, 300]) {
          tried++;
          if (off(c, t)) farmed++;
        }
      }
      expect(farmed / tried).toBeGreaterThan(0.75);
      for (const g of b.villages) expect(side.farmland(g.x, g.z)).toBe(false);
      // Laid out a tile at a time, all of it reached.
      const p = line.at(village.to + 600);
      const at = { x: p.x + Math.sin(p.heading) * 100, z: p.z - Math.cos(p.heading) * 100 };
      if (side.farmland(at.x, at.z)) expect(side.tiles().some(([tx, tz]) => tx === Math.floor(at.x / 320) && tz === Math.floor(at.z / 320))).toBe(true);
    }
  }, 120_000);

  it('ends in streets and houses, none of them on the railway', () => {
    for (const seed of [1930, 1]) {
      const n = networks.get(seed)!;
      const b = n.branches[0]!;
      const rail = sampleTrack(n.track);
      const city = generateTowns(n, seed, [...rail, ...n.reserved]);
      const mid = b.terminus.path[Math.floor(b.terminus.path.length / 2)]!;
      const town = city.buildings.filter((x) => Math.hypot(x.x - mid.x, x.z - mid.z) < 1000);
      expect(town.length).toBeGreaterThan(100);
      const near = rail.filter((p) => Math.hypot(p.x - mid.x, p.z - mid.z) < 1300);
      for (const h of town) for (const p of near) expect(Math.hypot(h.x - p.x, h.z - p.z)).toBeGreaterThan(5);
      // Nor any of them, here or in the towns on the main, in the branch's fields.
      const side = new Countryside(n.terrain, seed);
      const line = new LineFrame(b.centreline);
      for (const h of city.buildings) if (line.locate(h.x, h.z)) expect(side.farmland(h.x, h.z)).toBe(false);
      // Nor the villages' cottages on it, nor on each other's doorsteps.
      for (const c of n.buildings.filter((x) => b.villages.some((g) => Math.hypot(x.x - g.x, x.z - g.z) < g.r))) {
        for (const p of rail.filter((q) => Math.hypot(q.x - c.x, q.z - c.z) < 60)) expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeGreaterThan(c.depth / 2 + 3);
      }
    }
  }, 120_000);

  it('brings every town within reach of every other by the day\u2019s trains', () => {
    for (const n of networks.values()) {
      const day = dayTimetable(n).filter((t) => t.kind === 'stopping' || t.kind === 'express');
      // Which places each train calls at, and so which can be got to, changing where need be.
      const after = new Map<string, Set<string>>();
      for (const t of day) {
        const calls = [...new Set(t.calls.filter((c) => c.pass === undefined).map((c) => c.place))];
        calls.forEach((from, i) => calls.slice(i + 1).forEach((to) => (after.get(from) ?? after.set(from, new Set()).get(from)!).add(to)));
      }
      const reach = (from: string) => {
        const seen = new Set([from]);
        for (const p of seen) for (const q of after.get(p) ?? []) seen.add(q);
        return seen;
      };
      const stationsOf = [
        ...n.towns.map((t) => n.places.filter((p) => !p.branch && (p.kind === 'station' || p.kind === 'terminus') && p.chainage >= t.c0 - 1 && p.chainage <= (t.c1 || Infinity))),
        ...n.branches.map((b) => n.places.filter((p) => p.branch === b.name && p.kind === 'terminus')),
      ];
      expect(stationsOf.length).toBe(4);
      for (const a of stationsOf) for (const b of stationsOf) {
        if (a === b) continue;
        expect(a.some((p) => b.some((q) => reach(p.id).has(q.id)))).toBe(true);
      }
      // The branch's calls at its village each way, every hour.
      const village = n.places.find((p) => p.branch === n.branches[0]!.name && p.kind === 'station')!;
      expect(day.filter((t) => t.calls.some((c) => c.place === village.id && c.arrive !== undefined)).length).toBe(2 * 16);
    }
  }, 120_000);
});
