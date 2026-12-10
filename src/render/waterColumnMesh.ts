import * as THREE from 'three/webgpu';
import type { WaterColumn } from '../sim';
import { glowAtNight, haloSprite } from './lighting';

/**
 * Water columns: a fluted cast-iron standpipe on a plinth, a valve wheel at
 * its foot, an arm swinging on top with a leather bag hanging from its end,
 * and a fire devil (a brazier) beside it to keep the column from freezing,
 * glowing at night. When an engine takes water the arm swings over its
 * filler and the bag goes in.
 */

const IRON = new THREE.MeshStandardMaterial({ color: 0x2c2f31, roughness: 0.6, metalness: 0.4 });
const LEATHER = new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.85 });
const EMBERS = glowAtNight(new THREE.MeshStandardMaterial({ color: 0x3a1a0c, roughness: 0.9 }), 0xff5a18, 1.8);

/** The arm's height above the column's foot, and its length to the bag, m. */
const ARM_HEIGHT = 4.1;
const ARM_LENGTH = 2.3;

const shaft = new THREE.LatheGeometry(
  (
    [
      [0.24, 0],
      [0.24, 0.12],
      [0.17, 0.22],
      [0.15, 0.4],
      [0.12, 3.6],
      [0.16, 3.7],
      [0.16, 3.82],
      [0.1, 3.9],
      [0.1, ARM_HEIGHT + 0.12],
      [0, ARM_HEIGHT + 0.16],
    ] as const
  ).map(([r, h]) => new THREE.Vector2(r, h)),
  18,
);
const armPipe = new THREE.CylinderGeometry(0.075, 0.075, ARM_LENGTH, 12).rotateZ(Math.PI / 2).translate(ARM_LENGTH / 2 - 0.25, 0, 0);
const armElbow = new THREE.CylinderGeometry(0.1, 0.1, 0.35, 12);
const counterweight = new THREE.SphereGeometry(0.16, 12, 8);
/** A unit-length bag, hanging from y = 0 down to y = -1. */
const bagGeometry = new THREE.CylinderGeometry(0.09, 0.11, 1, 10).translate(0, -0.5, 0);

export interface WaterColumnViews {
  group: THREE.Group;
  /** Put column `i`'s bag in at a filler (world), or park it (null). */
  set(i: number, filler: { x: number; y: number; z: number } | null): void;
}

export function createWaterColumns(columns: readonly WaterColumn[]): WaterColumnViews {
  const group = new THREE.Group();
  group.name = 'water columns';
  const parts = columns.map((c) => {
    const g = new THREE.Group();
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = -c.heading;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.25, 0.7).translate(0, 0.125, 0), IRON));
    g.add(new THREE.Mesh(shaft, IRON));
    // The valve wheel, on a spindle at the foot.
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 18), IRON);
    wheel.position.set(0, 0.95, 0.3);
    g.add(wheel, new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6).rotateX(Math.PI / 2).translate(0, 0.95, 0.15), IRON));
    // The fire devil: a brazier on legs, its coals glowing after dark.
    const devil = new THREE.Group();
    devil.position.set(-0.9, 0, -0.5);
    devil.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.45, 10, 1, true).translate(0, 0.75, 0), IRON));
    devil.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10).translate(0, 0.9, 0), EMBERS));
    for (const a of [0, 2.1, 4.2]) devil.add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 4).translate(Math.cos(a) * 0.15, 0.27, Math.sin(a) * 0.15), IRON));
    const halo = haloSprite(0xff7a30, 1.4, 0.6);
    halo.position.set(0, 1.05, 0);
    devil.add(halo);
    g.add(devil);
    // The arm, on a pivot at the top.
    const pivot = new THREE.Group();
    pivot.position.y = ARM_HEIGHT;
    pivot.add(new THREE.Mesh(armPipe, IRON), new THREE.Mesh(armElbow, IRON));
    const weight = new THREE.Mesh(counterweight, IRON);
    weight.position.x = -0.45;
    pivot.add(weight);
    g.add(pivot);
    const bag = new THREE.Mesh(bagGeometry, LEATHER);
    g.add(bag);
    group.add(g);
    return { g, pivot, bag };
  });
  const up = new THREE.Vector3(0, 1, 0);
  const local = new THREE.Vector3();
  const end = new THREE.Vector3();
  const set: WaterColumnViews['set'] = (i, filler) => {
    const p = parts[i];
    if (!p) return;
    let angle = 0;
    if (filler) {
      p.g.updateMatrixWorld();
      local.set(filler.x, filler.y, filler.z);
      p.g.worldToLocal(local);
      angle = Math.atan2(-local.z, local.x);
    }
    p.pivot.rotation.y = angle;
    const reach = ARM_LENGTH - 0.3;
    end.set(Math.cos(angle) * reach, ARM_HEIGHT - 0.05, -Math.sin(angle) * reach);
    // Parked, the bag hangs straight down from the arm's end; in use it runs into the filler.
    const to = filler ? local : new THREE.Vector3(end.x, end.y - 1.5, end.z);
    const along = end.clone().sub(to);
    p.bag.position.copy(end);
    p.bag.quaternion.setFromUnitVectors(up, along.clone().normalize());
    p.bag.scale.set(1, along.length(), 1);
  };
  columns.forEach((_, i) => set(i, null));
  return { group, set };
}
