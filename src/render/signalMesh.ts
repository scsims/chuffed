import * as THREE from 'three/webgpu';
import type { Aspect, SignalBox, SignalSpec, Track } from '../sim';
import { createLamps, glowAtNight, haloSprite, OIL } from './lighting';

/**
 * LMS upper-quadrant semaphores and ground discs.
 *
 * Each signal stands to the left of the line it governs, its arm pointing
 * further left as the driver sees it. At danger the arm is horizontal; off,
 * it rises 45°. Stop arms are red with a white stripe, distants yellow with
 * a black chevron (here a stripe). A ground disc is a white disc with a red
 * bar that turns 45° to clear. Each has a lamp showing its aspect.
 */

const ARM_RISE = Math.PI / 4;
/** How quickly an arm swings to its new position, 1/s. */
const ARM_RATE = 5;

const LAMP_COLOURS: Record<Aspect, number> = { danger: 0xff3020, caution: 0xffb020, clear: 0x50ff80 };

const paint = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide });
const MATERIALS = {
  post: paint(0xcfcbc0),
  dark: paint(0x2a2826),
  red: paint(0xb3261e),
  yellow: paint(0xe0b020),
  white: paint(0xf2efe6),
  black: paint(0x151515),
};

interface SignalView {
  spec: SignalSpec;
  /** Rotates about the line's direction to move the arm or disc. */
  pivot: THREE.Object3D;
  lamp: THREE.MeshBasicMaterial;
  /** The lamp's halo at night, coloured with its aspect. */
  halo: THREE.Sprite;
  angle: number;
}

/** An invisible box round each signal, for clicking it in the world. */
const HIT_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });

export class SignalViews {
  readonly group = new THREE.Group();
  /** Something to click for each signal: post, arm and lamp together. */
  readonly hits: Array<{ spec: SignalSpec; object: THREE.Object3D }> = [];
  private readonly views: SignalView[];

  constructor(
    private readonly box: SignalBox,
    track: Track,
  ) {
    this.group.name = 'signals';
    this.views = box.signals.map((spec) => {
      const pose = track.poseAt(spec.at);
      const forward = new THREE.Vector3(Math.cos(pose.heading), 0, Math.sin(pose.heading));
      const left = new THREE.Vector3(Math.sin(pose.heading), 0, -Math.cos(pose.heading));
      const up = new THREE.Vector3(0, 1, 0);
      const root = new THREE.Group();
      // Local axes: x to the left of the line, y up, z the way trains go.
      root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, forward));
      // A junction bracket's arms stand side by side on their dolls, the branch's further out (it turns off to the left).
      const doll = spec.bracket === 'main' ? 0.9 : spec.bracket === 'branch' ? 2.3 : 0;
      const offset = (spec.kind === 'shunt' ? 1.5 : 2.3) + doll;
      root.position.set(pose.x + left.x * offset, pose.y, pose.z + left.z * offset);
      this.group.add(root);
      const view = spec.kind === 'shunt' ? buildDisc(root) : buildSemaphore(root, spec);
      if (spec.bracket === 'main') buildBracket(root, doll);
      // Local x is to the left of the line, where the arm points.
      const height = spec.kind === 'shunt' ? 1.3 : spec.smallArm ? 5 : 8;
      const hit = new THREE.Mesh(
        spec.kind === 'shunt' ? new THREE.BoxGeometry(1.1, height, 1) : new THREE.BoxGeometry(2.6, height, 1.2),
        HIT_MATERIAL,
      );
      hit.position.set(spec.kind === 'shunt' ? 0 : 0.6, height / 2, 0);
      root.add(hit);
      this.hits.push({ spec, object: hit });
      return { spec, ...view, angle: 0 };
    });
  }

  update(dt: number): void {
    const k = Math.min(1, dt * ARM_RATE);
    for (const v of this.views) {
      const aspect = this.box.aspect(v.spec);
      const target = aspect === 'clear' ? ARM_RISE : 0;
      v.angle += (target - v.angle) * k;
      v.pivot.rotation.z = v.angle;
      v.lamp.color.setHex(LAMP_COLOURS[aspect]);
      (v.halo.material as THREE.SpriteMaterial).color.setHex(LAMP_COLOURS[aspect]);
    }
  }
}

/** The bracket under a junction signal's dolls: a stout post beside the line, and a beam out to both dolls. */
function buildBracket(root: THREE.Object3D, doll: number): void {
  const beamAt = 4.6;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, beamAt, 0.26), MATERIALS.post);
  post.position.set(-doll, beamAt / 2, 0);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.4 + doll, 0.22, 0.5), MATERIALS.dark);
  beam.position.set((1.4 - doll) / 2, beamAt, 0);
  root.add(post, beam);
}

function buildSemaphore(root: THREE.Object3D, spec: SignalSpec): Omit<SignalView, 'spec' | 'angle'> {
  const small = spec.smallArm ?? false;
  // On a bracket, the main arm's doll stands taller than the branch's.
  const height = small ? 4.5 : spec.bracket === 'branch' ? 6.5 : 7.5;
  const armLength = small ? 0.8 : 1.3;
  const armWidth = small ? 0.18 : 0.26;

  const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, height, 0.18), MATERIALS.post);
  post.position.y = height / 2;
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 8), MATERIALS.dark);
  finial.position.y = height + 0.17;
  root.add(post, finial);

  // The arm, on the driver's side of the post, pivoting at its inner end.
  const pivot = new THREE.Group();
  pivot.position.set(0.05, height - 0.5, -0.14);
  const face = spec.kind === 'distant' ? MATERIALS.yellow : MATERIALS.red;
  const band = spec.kind === 'distant' ? MATERIALS.black : MATERIALS.white;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(armLength, armWidth, 0.03), face);
  arm.position.x = armLength / 2 + 0.1;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(armWidth * 0.5, armWidth * 1.01, 0.034), band);
  stripe.position.x = armLength - 0.15;
  pivot.add(arm, stripe);
  root.add(pivot);

  const lamp = new THREE.MeshBasicMaterial({ color: LAMP_COLOURS.danger });
  const lens = new THREE.Mesh(new THREE.SphereGeometry(small ? 0.07 : 0.09, 10, 8), lamp);
  lens.position.set(0.22, height - 0.95, -0.15);
  const halo = haloSprite(LAMP_COLOURS.danger, small ? 1 : 1.4, 0.9);
  halo.position.copy(lens.position).add(new THREE.Vector3(0, 0, -0.12));
  root.add(lens, halo);
  return { pivot, lamp, halo };
}

function buildDisc(root: THREE.Object3D): Omit<SignalView, 'spec' | 'angle'> {
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.3), MATERIALS.dark);
  base.position.y = 0.25;
  root.add(base);
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.85, -0.17);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.3, 24), MATERIALS.white);
  disc.rotation.y = Math.PI; // face the approaching driver (-z)
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.01), MATERIALS.red);
  bar.position.z = -0.01;
  pivot.add(disc, bar);
  root.add(pivot);
  const lamp = new THREE.MeshBasicMaterial({ color: LAMP_COLOURS.danger });
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), lamp);
  lens.position.set(0, 0.4, -0.17);
  const halo = haloSprite(LAMP_COLOURS.danger, 0.7, 0.8);
  halo.position.copy(lens.position).add(new THREE.Vector3(0, 0, -0.1));
  root.add(lens, halo);
  return { pivot, lamp, halo };
}

/**
 * A typical LMS box: brick locking room below, a glazed operating floor
 * above, hipped slate roof, and a name board facing the line.
 */
export function createSignalBoxBuilding(name: string, x: number, z: number, facingDeg = 0): THREE.Group {
  const g = new THREE.Group();
  const width = 7;
  const depth = 4;
  const brick = new THREE.MeshStandardMaterial({ color: 0x7a4530, roughness: 1 });
  const timber = new THREE.MeshStandardMaterial({ color: 0xd9cfb4, roughness: 0.8 });
  // The signalman works by an oil lamp: the windows glow at night.
  const glass = glowAtNight(new THREE.MeshStandardMaterial({ color: 0x252a2e, roughness: 0.2, metalness: 0.3 }), OIL, 0.55);
  const slate = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.9 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(width, 3, depth), brick);
  base.position.y = 1.5;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(width, 2.6, depth), timber);
  cabin.position.y = 4.3;
  // A band of windows on the three sides that see the line.
  const windows = new THREE.Mesh(new THREE.BoxGeometry(width - 0.4, 1.4, depth + 0.04), glass);
  windows.position.y = 4.5;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(width, depth) / 2 + 0.4, 1.6, 4, 1), slate);
  roof.position.y = 6.4;
  roof.rotation.y = Math.atan2(depth, width) + Math.PI / 4;
  roof.scale.set(1, 1, depth / width);
  g.add(base, cabin, windows, roof);

  // Name board on the side facing the line (+z).
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1d1d1d';
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = '#efe8d6';
  ctx.font = 'bold 38px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 256, 34);
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 0.7),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) }),
  );
  board.position.set(0, 3.35, depth / 2 + 0.03);
  g.add(board);
  // A lamp over the steps, and the light from the windows on the ground.
  g.add(createLamps([{ x: 0, y: 3.1, z: -depth / 2 - 0.3, ground: 0.05, colour: OIL, halo: 1.2, pool: 3.5 }]));

  g.position.set(x, 0, z);
  g.rotation.y = THREE.MathUtils.degToRad(facingDeg);
  return g;
}
