import { describe, expect, it } from 'vitest';
import { BOAT, dockToWorld, DOCK, generateNetwork, inPolygon, OPENING, type Docks, type MooredShip } from '../../src/world';

/** The least a ship must have between her and the quays, or the other ships, all the way, m. */
const ROOM = 1;
const CELL = 1;
const TURN = Math.PI / 120;

/**
 * Whether a ship can be warped from her berth out into the river, turned
 * any way she needs, past everything else that's moored: a search through
 * every place and heading, her hull a rank of circles down her middle.
 */
function getsOut(docks: Docks, ship: MooredShip): boolean {
  const { basin, channel } = docks;
  const X0 = basin.x0;
  const Z0 = basin.z0;
  const nx = Math.round((channel.x1 + 110 - X0) / CELL);
  const nz = Math.round((DOCK.river.south - Z0) / CELL);
  const nt = Math.round(Math.PI / TURN);
  // The water's edge near the docks, in their frame.
  const { x, z, heading } = docks.origin;
  const local = docks.water.map((p) => ({ x: (p.x - x) * Math.cos(heading) + (p.z - z) * Math.sin(heading), z: -(p.x - x) * Math.sin(heading) + (p.z - z) * Math.cos(heading) }));
  const near = (p: { x: number; z: number }) => p.x > X0 - 20 && p.x < X0 + nx + 20 && p.z > Z0 - 20 && p.z < DOCK.river.south + 20;
  const edges = local.map((p, i) => [p, local[(i + 1) % local.length]!] as const).filter(([a, b]) => near(a) || near(b));
  const boxes = [
    ...docks.ships.filter((s) => s !== ship).map((s) => [s.x, s.z, s.spec.length / 2, s.spec.beam / 2] as const),
    ...docks.boats.map((b) => [b.x, b.z, BOAT.length / 2, BOAT.beam / 2] as const),
  ];
  const room = new Float32Array(nx * nz);
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const p = { x: X0 + i * CELL, z: Z0 + k * CELL };
      let d = -1;
      if (inPolygon(p, local)) {
        d = Infinity;
        for (const [a, b] of edges) {
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          d = Math.min(d, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
        }
        for (const [bx, bz, hx, hz] of boxes) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(p.x - bx) - hx), Math.max(0, Math.abs(p.z - bz) - hz)));
      }
      room[i * nz + k] = d;
    }
  }
  const r = ship.spec.beam / 2 + ROOM;
  const half = (ship.spec.length - ship.spec.beam) / 2;
  const n = Math.ceil(half);
  const ranks = Array.from({ length: nt }, (_, t) => Array.from({ length: n + 1 }, (_, j) => {
    const u = -half + (2 * half * j) / n;
    return [Math.round((u * Math.cos(t * TURN)) / CELL), Math.round((u * Math.sin(t * TURN)) / CELL)] as const;
  }));
  const fits = (t: number, i: number, k: number) => ranks[t]!.every(([a, b]) => i + a >= 0 && i + a < nx && k + b >= 0 && k + b < nz && room[(i + a) * nz + k + b]! >= r);
  // Off her quay to begin with, as her ropes let her go.
  const off = ship.quay === 'north' ? 1 : -1;
  const i0 = Math.round((ship.x - X0) / CELL);
  const k0 = [0, 1, 2, 3, 4].map((m) => Math.round((ship.z + off * m - Z0) / CELL)).find((k) => fits(0, i0, k));
  if (k0 === undefined) return false;
  const seen = new Uint8Array(nt * nx * nz);
  const stack: Array<readonly [number, number, number]> = [[0, i0, k0]];
  while (stack.length) {
    const [t, i, k] = stack.pop()!;
    // Clear out in midstream, lying along it.
    if (t === 0 && Math.abs(Z0 + k * CELL - (DOCK.river.north + DOCK.river.south) / 2) < 10) return true;
    for (const [a, b, c] of [[(t + 1) % nt, i, k], [(t + nt - 1) % nt, i, k], [t, i + 1, k], [t, i - 1, k], [t, i, k - 1], [t, i, k + 1]] as const) {
      if (b < 0 || c < 0 || b >= nx || c >= nz) continue;
      const at = (a * nx + b) * nz + c;
      if (seen[at]) continue;
      seen[at] = 1;
      if (fits(a, b, c)) stack.push([a, b, c]);
    }
  }
  return false;
}

describe("the ships' way to the docks", () => {
  it.each([42, 3, 1924, 7])('has room for every ship out of the basin, past the rest (seed %i)', (seed) => {
    const { docks } = generateNetwork(seed);
    for (const ship of docks.ships) expect(getsOut(docks, ship), `${ship.name}, ${ship.spec.length.toFixed(0)} m`).toBe(true);
  }, 300_000);

  it('keeps the South quay\'s road and cranes off the cut corner', () => {
    const { docks, track } = generateNetwork(42);
    const { x, z, heading } = docks.origin;
    const seg = track.segment(docks.quays.south);
    const end = track.poseAt({ seg: seg.id, s: seg.length, dir: 1 });
    const along = (end.x - x) * Math.cos(heading) + (end.z - z) * Math.sin(heading);
    // The quay's edge there, and a wagon's width and more from it.
    const edge = docks.channel.x0 - DOCK.corner + (docks.roads.south - docks.basin.z1);
    expect(along).toBeLessThan(edge - 4);
    expect(inPolygon(dockToWorld(docks, docks.channel.x0 - 3, docks.basin.z1 + 2), docks.water)).toBe(true);
  });

  it('opens every bridge between them and the sea, and those down from an estuary', () => {
    const widest = (d: Docks) => Math.max(...d.ships.map((s) => s.spec.beam));
    for (const seed of [42, 1930, 4, 9]) {
      const n = generateNetwork(seed);
      const line = n.terrain.line;
      const c = (p: { x: number; z: number }) => line.locate(p.x, p.z)!.c;
      const docks = c(n.docks.origin);
      const estuary = n.river?.great?.swing.pivot;
      const open = n.bridges.filter((b) => b.opens);
      expect(open.length).toBeGreaterThan(0);
      for (const b of n.bridges) expect(!!b.opens, `seed ${seed}`).toBe(c(b) < docks || (estuary !== undefined && c(b) < estuary));
      // Either side of the jetty, more than a ship's beam and half as much again; and the piers still in the river.
      expect(OPENING.half - OPENING.jetty).toBeGreaterThan(widest(n.docks) * 1.5);
      for (const b of open) expect(OPENING.half + OPENING.pier).toBeLessThan(b.span / 2 - 10);
    }
  }, 120_000);
});
