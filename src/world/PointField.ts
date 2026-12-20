/**
 * A cloud of points in the ground plane, bucketed for quick "is anything
 * within r of here?" questions: used to keep buildings off the railway and
 * out of the canal.
 */
export class PointField {
  private readonly cells = new Map<number, Cell>();
  /** The cells with points in them, in blocks of `BLOCK` by `BLOCK`: so wide empty ground is passed over at once. */
  private readonly blocks = new Map<number, Cell[]>();

  constructor(private readonly cell = 25) {}

  private key(ix: number, iz: number): number {
    return (ix + 50_000) * 100_000 + (iz + 50_000);
  }

  add(x: number, z: number): void {
    const i = Math.floor(x / this.cell);
    const j = Math.floor(z / this.cell);
    const k = this.key(i, j);
    let cell = this.cells.get(k);
    if (!cell) {
      this.cells.set(k, (cell = { x: i * this.cell, z: j * this.cell, points: [] }));
      const b = this.key(Math.floor(i / BLOCK), Math.floor(j / BLOCK));
      const block = this.blocks.get(b);
      if (block) block.push(cell);
      else this.blocks.set(b, [cell]);
    }
    cell.points.push(x, z);
  }

  /**
   * Distance to the nearest point, or `max` if none is closer. The point's
   * own block of cells first, then those about it, each only if it could
   * hold anything nearer than what's been found.
   */
  distance(x: number, z: number, max: number): number {
    const size = this.cell * BLOCK;
    const bi = Math.floor(x / size);
    const bj = Math.floor(z / size);
    let best = this.within(bi, bj, x, z, max * max);
    const i1 = Math.floor((x + max) / size);
    const j1 = Math.floor((z + max) / size);
    for (let i = Math.floor((x - max) / size); i <= i1; i++) {
      for (let j = Math.floor((z - max) / size); j <= j1; j++) {
        if ((i !== bi || j !== bj) && apart(i * size, j * size, size, x, z) < best) best = this.within(i, j, x, z, best);
      }
    }
    return Math.sqrt(best);
  }

  /** The square of the distance to the nearest point in a block, if it's less than `best`. */
  private within(i: number, j: number, x: number, z: number, best: number): number {
    const block = this.blocks.get(this.key(i, j));
    if (!block) return best;
    for (const c of block) {
      if (apart(c.x, c.z, this.cell, x, z) >= best) continue;
      const { points } = c;
      for (let n = 0; n < points.length; n += 2) {
        const dx = points[n]! - x;
        const dz = points[n + 1]! - z;
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
    }
    return best;
  }

  near(x: number, z: number, r: number): boolean {
    return this.distance(x, z, r) < r;
  }
}

interface Cell {
  /** Its least corner. */
  x: number;
  z: number;
  points: number[];
}

const BLOCK = 8;

/** The square of how far a point is from a square of ground, by its least corner and its size: a hair less, so rounding never leaves out what's on its edge. */
function apart(x0: number, z0: number, size: number, x: number, z: number): number {
  const dx = Math.max(x0 - x, 0, x - x0 - size);
  const dz = Math.max(z0 - z, 0, z - z0 - size);
  return Math.max(0, dx * dx + dz * dz - 1e-6);
}
