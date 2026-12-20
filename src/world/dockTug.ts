import { DOCK, type Docks } from './docks';

/**
 * The docks' steam tug. She lies against the river wall by the entrance, and
 * takes a line from the end of a steamer that's out in the river to haul
 * it round: ahead of one that's come out bows first or astern of the other,
 * always pulling along the river, where there's room for her. Coasters
 * manage without.
 */

export const TUG = { length: 24, beam: 6.2, depth: 3.6, draught: 2.5 } as const;
/** The line between her and the ship, m. */
const LINE = 20;
/** Her best speed about the docks, m/s, how she gathers and loses it, m/s\u00b2, and how fast she turns, rad/s. */
const SPEED = 2.2;
const WAY = 0.08;
const TURN = 0.06;
/** How far out she keeps from the river wall, to turn: her middle, from the line, m. */
const OFF = 168;

/** What a ship wants of her: which way along the river she's to pull (1 east), and where the end she pulls is, in the docks' frame; null till it's out in the river. */
export interface Tow {
  pull: 1 | -1;
  end: { x: number; z: number } | null;
  /** The ship's done with her. */
  done: boolean;
  /** Where the ship's middle is, to keep out of her way. */
  ship: { x: number; z: number };
}

export class Tug {
  x: number;
  z: number;
  heading = Math.PI;
  vx = 0;
  vz = 0;
  /** The end of the ship her line's on. */
  line: { x: number; z: number } | null = null;
  readonly home: { x: number; z: number };

  constructor(private readonly docks: Docks) {
    this.home = { x: docks.channel.x1 + 48, z: DOCK.river.north + TUG.beam / 2 + 0.8 };
    this.x = this.home.x;
    this.z = this.home.z;
  }

  /** Where she waits for a ship: to the side of the entrance she's to pull to, in by the river wall. */
  private waiting(pull: 1 | -1): { x: number; z: number } {
    return { x: (this.docks.channel.x0 + this.docks.channel.x1) / 2 + pull * 75, z: OFF };
  }

  /** Ready by the entrance for a ship that's to be pulled this way. */
  ready(pull: 1 | -1): boolean {
    const w = this.waiting(pull);
    return this.line !== null || Math.hypot(this.x - w.x, this.z - w.z) < 4;
  }

  get busy(): boolean {
    return Math.hypot(this.x - this.home.x, this.z - this.home.z) > 1;
  }

  update(dt: number, tow: Tow | null): void {
    let to = this.home;
    let head: number | null = Math.PI;
    this.line = null;
    if (tow && !tow.done) {
      to = this.waiting(tow.pull);
      head = tow.pull === 1 ? 0 : Math.PI;
      if (tow.end) {
        this.line = tow.end;
        to = { x: tow.end.x + tow.pull * (LINE + TUG.length / 2), z: tow.end.z };
      }
    } else if (tow && Math.abs(tow.ship.x - this.x) < 160 && this.x < this.docks.channel.x0 && tow.ship.z > 160) {
      // In by the wall till she's by.
      to = { x: this.x, z: OFF };
    }
    // Out from the wall before she goes anywhere, and back in to it only once she's abreast of her place and lying square.
    const turned = Math.abs(Math.sin(this.heading / 2 - Math.PI / 2)) > 0.02;
    if (Math.abs(to.x - this.x) > 3 && this.z < OFF - 4) to = { x: this.x, z: OFF };
    else if (to === this.home && (Math.abs(to.x - this.x) > 3 || turned)) to = { x: to.x, z: OFF };
    const dx = to.x - this.x;
    const dz = to.z - this.z;
    const far = Math.hypot(dx, dz);
    const v = Math.min(SPEED, Math.sqrt(2 * WAY * 0.5 * far));
    const want = far > 0.05 ? { x: (dx / far) * v, z: (dz / far) * v } : { x: 0, z: 0 };
    const ax = want.x - this.vx;
    const az = want.z - this.vz;
    const a = Math.min(1, (WAY * dt) / Math.max(1e-9, Math.hypot(ax, az)));
    this.vx += ax * a;
    this.vz += az * a;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // Under way she points where she's going; on a line, or nearly there, as she's to lie.
    if (!this.line && far > 15) head = Math.atan2(this.vz, this.vx);
    if (this.z < OFF - 4) head = Math.PI;
    let off = (head - this.heading) % (2 * Math.PI);
    if (off > Math.PI) off -= 2 * Math.PI;
    if (off < -Math.PI) off += 2 * Math.PI;
    this.heading += Math.max(-TURN * dt, Math.min(TURN * dt, off));
  }
}
