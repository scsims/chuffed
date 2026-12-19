import type { Vehicle } from '../sim';
import type { Soundscape, Vec3 } from './Soundscape';

type Sounds = Pick<Soundscape, 'squeak' | 'lever' | 'ratchet' | 'fireDoors'>;

/** A handle that goes by degrees: how it squeaks as it's moved, and how it knocks when it's let go. */
interface Handle {
  read(): number;
  /** Its whole travel. */
  lo: number;
  hi: number;
  /** The squeak's pitch, Hz, and how loud. */
  pitch: number;
  squeak: number;
  /** How heavy a piece of iron it is, 0–1. */
  weight: number;
  /** A screw, or a lever in a notched quadrant: it clicks round as well. */
  clicks?: true;
}
/** And one that's over or back. */
interface Switch {
  read(): boolean;
  play(at: Vec3, on: boolean): void;
}

/** Moved this much of its travel, it squeaks again; and less than this in all is nothing. */
const EVERY = 0.14;
const NOTHING = 0.012;
/** Still this long, s, it's been let go. */
const LET_GO = 0.12;

/**
 * Everything worked in the cab, heard: whoever moves it, with the keys, the
 * mouse or the fireman's hand. Handles squeak in their glands as they go
 * over and clank as they're let go or come up against the stop; valves
 * squeak, screws click round, the firehole doors clang.
 */
export class CabSounds {
  private readonly handles: Array<{ h: Handle; last: number; moved: number; squeaked: number; still: number; ringing: boolean }>;
  private readonly switches: Array<{ s: Switch; last: boolean }>;

  constructor(loco: Vehicle, private readonly sound: Sounds, /** The hand brake's: the tender's, if she has one. */ braked: Vehicle = loco) {
    const c = loco.controls!;
    const e = loco.engine!;
    const f = e.fireman;
    const handles: Handle[] = [
      { read: () => c.regulator, lo: 0, hi: 1, pitch: 520, squeak: 0.8, weight: 0.8 },
      { read: () => c.reverser, lo: -1, hi: 1, pitch: 340, squeak: 0.6, weight: 1, clicks: true },
      { read: () => c.brake, lo: 0, hi: 1, pitch: 860, squeak: 0.5, weight: 0.45 },
      { read: () => f.damper, lo: 0, hi: 1, pitch: 410, squeak: 0.9, weight: 0.9, clicks: true },
      { read: () => f.blower, lo: 0, hi: 1, pitch: 1250, squeak: 0.6, weight: 0.2 },
    ];
    const valve = (pitch: number) => (at: Vec3) => {
      sound.squeak(at, pitch, 0.28, 0.6);
      sound.lever(at, 0.25, 0.26);
    };
    const switches: Switch[] = [
      { read: () => f.fireholeDoor, play: (at, open) => sound.fireDoors(at, open) },
      { read: () => f.injectors[0], play: valve(1080) },
      { read: () => f.injectors[1], play: valve(1190) },
      {
        read: () => loco.sanding,
        play: (at) => {
          sound.squeak(at, 700, 0.14, 0.5);
          sound.lever(at, 0.4, 0.12);
        },
      },
      {
        // A long rod down to the cylinders: the lever over, then the slack taken up all along it.
        read: () => e.cylinderCocks,
        play: (at) => {
          sound.squeak(at, 460, 0.2, 0.8);
          sound.lever(at, 0.8, 0.16);
          sound.lever(at, 0.35, 0.27);
        },
      },
      {
        read: () => braked.handBrakeOn,
        play: (at, on) => {
          sound.ratchet(at, 9, 0.9);
          sound.squeak(at, on ? 300 : 360, 0.8, 0.8);
          if (on) sound.lever(at, 0.9, 0.95);
        },
      },
      { read: () => c.whistle, play: (at, on) => sound.lever(at, on ? 0.15 : 0.22, 0) },
    ];
    this.handles = handles.map((h) => ({ h, last: h.read(), moved: 0, squeaked: 0, still: Infinity, ringing: false }));
    this.switches = switches.map((s) => ({ s, last: s.read() }));
  }

  update(dt: number, at: Vec3): void {
    for (const x of this.handles) {
      const { h } = x;
      const v = h.read();
      const by = Math.abs(v - x.last) / (h.hi - h.lo);
      x.last = v;
      if (by > 1e-5) {
        if (x.still > LET_GO) x.moved = x.squeaked = 0;
        x.still = 0;
        x.moved += by;
        x.ringing = x.moved > NOTHING;
        if (x.ringing && (x.squeaked === 0 || x.moved - x.squeaked > EVERY)) {
          x.squeaked = x.moved;
          this.sound.squeak(at, h.pitch, 0.14 + Math.min(0.2, by), h.squeak);
          if (h.clicks) this.sound.ratchet(at, 3, 0.16);
        }
        // Hard up against the end of its travel.
        if (x.ringing && (v <= h.lo || v >= h.hi)) {
          this.sound.lever(at, h.weight, 0.05);
          x.ringing = false;
        }
      } else if (x.still !== Infinity) {
        x.still += dt;
        if (x.still > LET_GO && x.ringing) {
          this.sound.lever(at, h.weight * 0.6, 0);
          x.ringing = false;
        }
      }
    }
    for (const x of this.switches) {
      const on = x.s.read();
      if (on !== x.last) x.s.play(at, on);
      x.last = on;
    }
  }
}
