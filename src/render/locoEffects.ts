import { endPressure, PSI, type Railway, type Vehicle } from '../sim';
import type { Beat } from './exhaustBeats';
import type { ParticleSystem } from './particles';
import { RAIL_TOP } from './trackMesh';
import { engineFittings, type EngineFittings } from './vehicleMesh';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const STEAM = [0.93, 0.93, 0.9] as const;
const SMOKE = [0.34, 0.32, 0.3] as const;
const BLACK = [0.09, 0.085, 0.08] as const;

/** Mix of exhaust steam and coal smoke; darker the worse the firing. */
function exhaustColour(smoke: number, base: number): [number, number, number] {
  const darkness = Math.min(1, base + 0.7 * smoke);
  const s = smoke > 0.5 ? (smoke - 0.5) * 2 : 0;
  return [0, 1, 2].map((k) => {
    const smoky = SMOKE[k]! + (BLACK[k]! - SMOKE[k]!) * s;
    return STEAM[k]! + (smoky - STEAM[k]!) * darkness;
  }) as [number, number, number];
}


/**
 * Smoke and steam from one engine: chimney puffs on the exhaust beats, a
 * lazy drift from the blower or a hot fire when standing, the safety
 * valves' jet, the whistle, and the jets from the cylinder cocks.
 */
export class LocoEffects {
  private wispTimer = 0;
  private valveTimer = 0;
  private whistleTimer = 0;
  private cockTimers: number[] = [];
  /** How hard the cylinder cocks are blowing this frame, 0–1: rises and falls with the strokes. */
  cocksBlowing = 0;
  /** Where things are on the engine, in its own frame (x forward, y up from rail). */
  private readonly fittings: EngineFittings;

  constructor(
    private readonly particles: ParticleSystem,
    private readonly railway: Railway,
    private readonly loco: Vehicle,
  ) {
    this.fittings = engineFittings(loco.spec);
  }

  /** World position of a point on the engine. */
  private at(local: { x: number; y: number; z?: number }, out = { x: 0, y: 0, z: 0 }) {
    const pose = this.railway.bodyPose(this.loco);
    const z = local.z ?? 0;
    out.x = pose.x + Math.cos(pose.heading) * local.x - Math.sin(pose.heading) * z;
    out.y = pose.y + RAIL_TOP + local.y;
    out.z = pose.z + Math.sin(pose.heading) * local.x + Math.cos(pose.heading) * z;
    return out;
  }

  /** The engine's velocity as a world vector. */
  private velocity() {
    const heading = this.railway.bodyPose(this.loco).heading;
    const v = this.loco.velocity;
    return { x: Math.cos(heading) * v, z: Math.sin(heading) * v };
  }

  update(dt: number, beats: Beat[]): void {
    const e = this.loco.engine;
    if (!e) return;
    const t = e.telemetry;
    const lv = this.velocity();
    const chimney = this.at(this.fittings.chimney);

    // ---- Exhaust beats --------------------------------------------------------
    for (const { steam } of beats) {
      if (steam < 0.004) continue;
      const strength = Math.min(1.5, Math.sqrt(steam / 0.4));
      const [r, g, b] = exhaustColour(t.smoke, 0.32);
      const n = 2 + Math.round(strength * 4);
      for (let i = 0; i < n; i++) {
        const up = (4 + 11 * strength) * rand(0.75, 1.2);
        this.particles.spawn({
          x: chimney.x + rand(-0.15, 0.15),
          y: chimney.y + rand(0, 0.3),
          z: chimney.z + rand(-0.15, 0.15),
          vx: lv.x + rand(-0.8, 0.8),
          vy: up,
          vz: lv.z + rand(-0.8, 0.8),
          size: 0.6 + 0.6 * strength,
          endSize: 3.5 + 3.5 * strength * rand(0.8, 1.2),
          life: rand(3.5, 5.5),
          alpha: 0.6,
          r,
          g,
          b,
          drag: 1.3,
          buoyancy: 0.5,
        });
      }
    }

    // ---- A lazy column when the blast isn't lifting it ------------------------------
    const beating = t.exhaust > 0.05;
    if (!beating && e.burning > 1) {
      const rate = 1.5 + 4 * t.draught + 6 * t.smoke;
      this.wispTimer += dt * rate;
      while (this.wispTimer >= 1) {
        this.wispTimer -= 1;
        const [r, g, b] = exhaustColour(t.smoke, 0.45);
        this.particles.spawn({
          x: chimney.x + rand(-0.1, 0.1),
          y: chimney.y,
          z: chimney.z + rand(-0.1, 0.1),
          vx: lv.x,
          vy: 1.5 + 2 * e.fireman.blower + rand(0, 0.8),
          vz: lv.z,
          size: 0.5,
          endSize: rand(2.5, 4),
          life: rand(4, 6),
          alpha: 0.3 + 0.4 * t.smoke,
          r,
          g,
          b,
          drag: 0.8,
          buoyancy: 0.3,
        });
      }
    }

    // ---- Safety valves blowing off ---------------------------------------------
    if (e.safetyValvesLifted) {
      const valves = this.at(this.fittings.safetyValves);
      this.valveTimer += dt * 70;
      while (this.valveTimer >= 1) {
        this.valveTimer -= 1;
        this.particles.spawn({
          x: valves.x + rand(-0.05, 0.05),
          y: valves.y,
          z: valves.z + rand(-0.05, 0.05),
          vx: lv.x + rand(-1, 1),
          vy: rand(10, 15),
          vz: lv.z + rand(-1, 1),
          size: 0.25,
          endSize: rand(1.8, 2.6),
          life: rand(1.2, 1.8),
          alpha: 0.5,
          r: 0.96,
          g: 0.96,
          b: 0.95,
          drag: 1.8,
          buoyancy: 1,
        });
      }
    }

    this.blowCocks(dt, lv);

    // ---- Whistle --------------------------------------------------------------
    if (e.whistleSounding) {
      const w = this.at(this.fittings.whistle);
      this.whistleTimer += dt * 40;
      while (this.whistleTimer >= 1) {
        this.whistleTimer -= 1;
        this.particles.spawn({
          x: w.x,
          y: w.y,
          z: w.z,
          vx: lv.x + rand(-0.5, 0.5),
          vy: rand(2.5, 4),
          vz: lv.z + rand(-0.5, 0.5),
          size: 0.15,
          endSize: 1.2,
          life: 0.9,
          alpha: 0.5,
          r: 0.97,
          g: 0.97,
          b: 0.96,
          drag: 2,
          buoyancy: 0.5,
        });
      }
    }
  }

  /**
   * Steam from the open cylinder cocks: each end of each cylinder blows
   * while there's steam in it, so the jets shift from end to end and side
   * to side as the wheels turn. Wet and heavy while there's water in her.
   */
  private blowCocks(dt: number, lv: { x: number; z: number }): void {
    const e = this.loco.engine!;
    this.cocksBlowing = 0;
    if (!e.cylinderCocks || e.telemetry.cocks < 0.002) return;
    const gauge = e.chestPressure - (e.pressure - e.pressureGauge);
    const pressure = Math.min(1, gauge / (100 * PSI));
    const gear = this.loco.controls!.reverser;
    // In mid gear the valves just crack the ports.
    const cutoff = Math.max(0.05, e.telemetry.cutoff);
    const open = e.telemetry.cutoff > 0.01 ? 1 : 0.35;
    const angle = -this.loco.wheelTravel / (this.loco.spec.wheelDiameter / 2);
    const heading = this.railway.bodyPose(this.loco).heading;
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    const wet = Math.min(1, e.cylinderWetness * 2);
    const cocks = this.fittings.cocks;
    cocks.forEach((c, i) => {
      const steam = endPressure(c.crank + angle, c.end, gear, cutoff, e.spec.clearance) * pressure * open;
      this.cocksBlowing += steam / (cocks.length / 2);
      if (steam < 0.03) return;
      const from = this.at(c);
      const side = Math.sign(c.z);
      // However fast time runs, no more than a moment's steam a frame.
      let due = (this.cockTimers[i] ?? Math.random()) + Math.min(dt, 0.1) * (14 + 34 * steam);
      for (; due >= 1; due--) {
        const speed = (4 + 8 * Math.sqrt(steam)) * rand(0.75, 1.15);
        // Out to the side, a little ahead, and down at the ballast.
        const ahead = speed * rand(0.2, 0.5);
        const out = side * speed * rand(0.7, 0.95);
        this.particles.spawn({
          x: from.x,
          y: from.y,
          z: from.z,
          vx: lv.x + cos * ahead - sin * out,
          vy: rand(-0.4, 0.5) - 0.4 * wet,
          vz: lv.z + sin * ahead + cos * out,
          size: 0.08,
          endSize: rand(1.6, 3) * (0.6 + 0.4 * Math.sqrt(steam)),
          life: rand(1.2, 2.6),
          alpha: 0.26 + 0.14 * wet,
          r: 0.95,
          g: 0.95,
          b: 0.94,
          drag: 2.6,
          buoyancy: 1.9 - 0.8 * wet,
          floor: from.y - c.y - RAIL_TOP,
        });
      }
      this.cockTimers[i] = due;
    });
  }
}
