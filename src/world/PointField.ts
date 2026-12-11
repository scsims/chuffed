/**
 * A cloud of points in the ground plane, bucketed for quick "is anything
 * within r of here?" questions: used to keep buildings off the railway and
 * out of the canal.
 */
export class PointField {
  private readonly cells = new Map<number, number[]>();

  constructor(private readonly cell = 25) {}

  private key(ix: number, iz: number): number {
    return (ix + 50_000) * 100_000 + (iz + 50_000);
  }

  add(x: number, z: number): void {
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    let bucket = this.cells.get(k);
    if (!bucket) this.cells.set(k, (bucket = []));
    bucket.push(x, z);
  }

  /**
   * Distance to the nearest point, or `max` if none is closer. Searched ring
   * by ring outward from the point's own cell, stopping once no further ring
   * could hold anything nearer than what's been found.
   */
  distance(x: number, z: number, max: number): number {
    let best = max * max;
    const span = Math.ceil(max / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const visit = (i: number, j: number) => {
      const bucket = this.cells.get(this.key(i, j));
      if (!bucket) return;
      for (let n = 0; n < bucket.length; n += 2) {
        const dx = bucket[n]! - x;
        const dz = bucket[n + 1]! - z;
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
    };
    for (let k = 0; k <= span; k++) {
      // Nothing in ring k is nearer than k - 1 cells.
      const gap = (k - 1) * this.cell;
      if (k > 1 && gap * gap >= best) break;
      if (k === 0) {
        visit(cx, cz);
        continue;
      }
      for (let i = cx - k; i <= cx + k; i++) {
        visit(i, cz - k);
        visit(i, cz + k);
      }
      for (let j = cz - k + 1; j <= cz + k - 1; j++) {
        visit(cx - k, j);
        visit(cx + k, j);
      }
    }
    return Math.sqrt(best);
  }

  near(x: number, z: number, r: number): boolean {
    return this.distance(x, z, r) < r;
  }
}
