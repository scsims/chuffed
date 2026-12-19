import * as THREE from 'three/webgpu';
import { CRANE, type DockWork, type Docks, type QuayCrane, type Sling } from '../world';
import { haloSprite } from './lighting';
import { Kit, M, type V3 } from './kit';

/**
 * The quays' electric cranes, as they move: portals that travel along the
 * quay over the rails, each with its house and cab turning on it, its
 * lattice jib luffing from the foot, and the hook on its rope with whatever's
 * slung under it. Every part's drawn once for all the cranes, instanced.
 */

const TOP = 9;
/** Half the portal's length along the quay. */
const G = 2.6;
const APEX: V3 = [0, TOP + 8.5, -0.6];
/** Beyond this from the docks they're left as they were, m. */
const SEEN = 1200;

const paint = (color: number, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });
const L = {
  bale: paint(0x9a8560),
  baleBand: paint(0x54452c),
  crate: paint(0x8a6a42),
  timber: paint(0xb08a55),
  steel: new THREE.MeshStandardMaterial({ color: 0x5a4238, roughness: 0.7, metalness: 0.35 }),
  coal: paint(0x151414, 0.95),
  skip: new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.75, metalness: 0.3 }),
  container: paint(0x5e2320, 0.7),
};

/** The portal, straddling rails `half` either side of its middle. */
function portal(kit: Kit, half: number): void {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      kit.box(M.crane, [sx * G, TOP / 2 + 0.3, sz * half], [0.55, TOP - 0.6, 0.55]);
      // The bogie, its wheels and the rail guards.
      kit.box(M.crane, [sx * G, 0.62, sz * half], [1.9, 0.5, 0.6]);
      for (const w of [-0.55, 0.55]) kit.add(M.iron, new THREE.CylinderGeometry(0.28, 0.28, 0.2, 14).rotateX(Math.PI / 2).translate(sx * G + w, 0.38, sz * half));
      kit.bar(M.crane, [sx * G, TOP - 3, sz * half], [sx * G, TOP - 0.5, sz * (half - 1.8)], 0.22);
    }
    kit.box(M.crane, [sx * G, TOP - 0.3, 0], [0.6, 1.0, 2 * half + 0.6]);
  }
  for (const sz of [-1, 1]) {
    kit.box(M.crane, [0, TOP - 0.3, sz * half], [2 * G + 0.6, 1.0, 0.6]);
    kit.bar(M.crane, [-G, 1.2, sz * half], [0, 3.4, sz * half], 0.16);
    kit.bar(M.crane, [G, 1.2, sz * half], [0, 3.4, sz * half], 0.16);
    kit.box(M.crane, [0, 3.4, sz * half], [2 * G, 0.22, 0.22]);
    // A handrail about the top.
    for (const y of [0.55, 1.05]) kit.bar(M.iron, [-G - 0.3, TOP + 0.2 + y, sz * (half + 0.25)], [G + 0.3, TOP + 0.2 + y, sz * (half + 0.25)], 0.05);
    for (let x = -G - 0.3; x <= G + 0.31; x += (2 * G + 0.6) / 4) kit.bar(M.iron, [x, TOP + 0.2, sz * (half + 0.25)], [x, TOP + 1.25, sz * (half + 0.25)], 0.05);
  }
  // The ladder up one leg.
  for (const x of [-0.2, 0.2]) kit.bar(M.iron, [G + x, 0.9, half + 0.42], [G + x, TOP + 1, half + 0.42], 0.05);
  for (let y = 1.2; y < TOP + 0.9; y += 0.35) kit.bar(M.iron, [G - 0.2, y, half + 0.42], [G + 0.2, y, half + 0.42], 0.035);
}

/** What turns on the portal, facing +z. */
function house(kit: Kit): void {
  kit.post(M.crane, [0, TOP + 0.2, 0], 1.9, 0.6, 20);
  kit.box(M.craneHouse, [0, TOP + 2.6, -1], [4.2, 3.6, 5]);
  kit.box(M.crane, [0, TOP + 4.5, -1], [4.5, 0.2, 5.3]);
  // Louvres down its sides, and a door.
  for (const sx of [-1, 1]) for (let y = 0; y < 5; y++) kit.box(M.crane, [sx * 2.11, TOP + 2.1 + y * 0.24, -1.8], [0.04, 0.12, 1.6]);
  kit.box(M.crane, [0.9, TOP + 1.9, -3.51], [0.9, 2, 0.04]);
  kit.box(M.crane, [0, TOP + 1.9, -4.2], [3.6, 2.2, 1.4]);
  // The driver's cab, glazed on three sides.
  kit.box(M.craneHouse, [1.35, TOP + 1.2, 2.1], [1.6, 0.8, 1.5]);
  kit.box(M.glass, [1.35, TOP + 2.0, 2.1], [1.5, 0.85, 1.42]);
  kit.box(M.craneHouse, [1.35, TOP + 2.55, 2.1], [1.75, 0.25, 1.65]);
  for (const [x, z] of [[0.58, 2.82], [1.35, 2.82], [2.12, 2.82], [2.12, 2.1]] as const) kit.box(M.craneHouse, [x, TOP + 2, z], [0.08, 0.9, 0.08]);
  for (const sx of [-1, 1]) {
    kit.bar(M.crane, [sx * 1.7, TOP + 4.5, -3], APEX, 0.22);
    kit.bar(M.crane, [sx * 1.7, TOP + 4.5, 1.2], APEX, 0.22);
    kit.bar(M.crane, [sx * 1.05, TOP + 6.1, -2], [sx * 1.05, TOP + 6.1, 0.5], 0.14);
  }
  kit.bar(M.crane, [-0.9, TOP + 6.5, 0.4], [0.9, TOP + 6.5, 0.4], 0.14);
}

/** The jib, level along +z from its foot at the origin. */
function jib(kit: Kit): void {
  const len = CRANE.jib;
  const corner = (s: number, sx: number, sy: number): V3 => {
    // Deepest a third of the way out, and drawn in at either end.
    const width = s < len * 0.3 ? 0.7 + (0.55 * s) / (len * 0.3) : 1.25 - (0.75 * (s - len * 0.3)) / (len * 0.7);
    return [(sx * width) / 2, (sy * width) / 2, s];
  };
  const step = len / 12;
  for (let k = 0; k < 12; k++) {
    const [a, b] = [k * step, (k + 1) * step];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) kit.bar(M.crane, corner(a, sx, sy), corner(b, sx, sy), 0.15);
      kit.bar(M.crane, corner(a, sx, k % 2 ? 1 : -1), corner(b, sx, k % 2 ? -1 : 1), 0.08);
    }
    for (const sy of [-1, 1]) {
      kit.bar(M.crane, corner(a, k % 2 ? 1 : -1, sy), corner(b, k % 2 ? -1 : 1, sy), 0.07);
      kit.bar(M.crane, corner(a, -1, sy), corner(a, 1, sy), 0.07);
    }
  }
  kit.add(M.iron, new THREE.CylinderGeometry(0.48, 0.48, 0.3, 16).rotateZ(Math.PI / 2).translate(0, 0, len));
}

/** A load, hung below the hook (the origin) by its slings. */
function load(kit: Kit, sling: Sling): void {
  const ropes = (x: number, z: number, y: number) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.bar(M.black, [0, -0.1, 0], [sx * x, y, sz * z], 0.03);
  };
  switch (sling) {
    case 'bales':
      ropes(0.8, 0.5, -0.6);
      for (const x of [-0.65, 0, 0.65]) for (const z of [-0.4, 0.4]) {
        kit.box(L.bale, [x, -1, z], [0.6, 0.8, 0.74]);
        for (const y of [-0.2, 0.2]) kit.box(L.baleBand, [x, -1 + y, z], [0.62, 0.05, 0.76]);
      }
      return;
    case 'crates':
      ropes(0.9, 0.6, -0.5);
      kit.box(L.timber, [0, -1.36, 0], [2.1, 0.08, 1.4]);
      kit.box(L.crate, [-0.5, -0.9, 0], [0.95, 0.84, 1.2]);
      kit.box(L.crate, [0.5, -0.98, 0.1], [0.85, 0.68, 1]);
      for (const x of [-0.95, -0.05]) kit.box(L.timber, [x, -0.9, 0], [0.1, 0.88, 1.24]);
      return;
    case 'timber':
      ropes(1.5, 0.35, -0.7);
      for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) kit.box(L.timber, [(j % 2) * 0.12 + k * 0.05, -1.3 + k * 0.2, -0.45 + j * 0.3], [5, 0.17, 0.27]);
      return;
    case 'steel':
      ropes(1.6, 0.3, -0.9);
      for (const z of [-0.3, 0, 0.3]) {
        for (const y of [-1.36, -1.04]) kit.box(L.steel, [0, y, z], [6, 0.04, 0.2]);
        kit.box(L.steel, [0, -1.2, z], [6, 0.32, 0.03]);
      }
      return;
    case 'coal':
      ropes(0.8, 0.7, -0.5);
      kit.add(L.skip, new THREE.CylinderGeometry(1.05, 0.75, 0.9, 4, 1).rotateY(Math.PI / 4).translate(0, -0.95, 0));
      kit.add(L.coal, new THREE.SphereGeometry(0.75, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1).translate(0, -0.52, 0));
      return;
    case 'container':
      ropes(1.1, 0.9, -0.3);
      kit.box(L.container, [0, -0.95, 0], [2.6, 1.3, 2]);
      kit.box(M.craneHouse, [0, -0.28, 0], [2.7, 0.08, 2.1]);
      return;
  }
}

/** A crane's parts, drawn for all of them at once. */
class Part {
  readonly meshes: THREE.InstancedMesh[];
  constructor(group: THREE.Group, build: (kit: Kit) => void, count: number) {
    const kit = new Kit();
    build(kit);
    const g = new THREE.Group();
    kit.build(g);
    this.meshes = g.children.map((c) => {
      const mesh = c as THREE.Mesh;
      const all = new THREE.InstancedMesh(mesh.geometry, mesh.material, count);
      all.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // (The cranes move about: their bounds aren't worked out again.)
      all.frustumCulled = false;
      all.castShadow = all.receiveShadow = true;
      group.add(all);
      return all;
    });
  }
  set(i: number, m: THREE.Matrix4): void {
    for (const mesh of this.meshes) mesh.setMatrixAt(i, m);
  }
  done(): void {
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }
}

const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const SLINGS: Sling[] = ['bales', 'crates', 'timber', 'steel', 'coal', 'container'];
const Z = new THREE.Vector3(0, 0, 1);

export class CraneViews {
  readonly group = new THREE.Group();
  private readonly portals: Array<{ cranes: QuayCrane[]; part: Part }>;
  private readonly house: Part;
  private readonly jib: Part;
  private readonly rope: Part;
  private readonly tie: Part;
  private readonly hook: Part;
  private readonly loads: Map<Sling, Part>;
  private readonly lights: THREE.Sprite[];

  constructor(
    docks: Docks,
    private readonly work: DockWork,
  ) {
    const { group } = this;
    group.name = 'dock cranes';
    group.position.set(docks.origin.x, 0, docks.origin.z);
    group.rotation.y = -docks.origin.heading;
    const n = work.cranes.length;
    const roads = [...new Set(work.cranes.map((c) => c.road))];
    this.portals = roads.map((road) => {
      const cranes = work.cranes.filter((c) => c.road === road);
      return { cranes, part: new Part(group, (kit) => portal(kit, road.half), cranes.length) };
    });
    this.house = new Part(group, house, n);
    this.jib = new Part(group, jib, n);
    // A bar a metre long, drawn out to what's wanted.
    const unit = (thick: number, m: THREE.Material) => (kit: Kit) => kit.box(m, [0, 0, 0.5], [thick, thick, 1]);
    this.rope = new Part(group, unit(0.05, M.black), n);
    this.tie = new Part(group, unit(0.11, M.crane), n);
    this.hook = new Part(group, (kit) => {
      kit.box(M.iron, [0, 0.45, 0], [0.34, 0.6, 0.28]);
      kit.add(M.iron, new THREE.TorusGeometry(0.16, 0.05, 6, 12, 4.6).rotateZ(-2.6).translate(0, 0, 0));
    }, n);
    this.loads = new Map(SLINGS.map((s) => [s, new Part(group, (kit) => load(kit, s), n)]));
    // A lamp at each jib's head, over the work.
    this.lights = work.cranes.map(() => {
      const s = haloSprite(0xffe2b0, 2.6);
      group.add(s);
      return s;
    });
    this.place();
  }

  update(camera: { x: number; z: number }): void {
    const near = Math.hypot(camera.x - this.group.position.x, camera.z - this.group.position.z) < SEEN;
    this.group.visible = near;
    if (near) this.place();
  }

  private place(): void {
    for (const { cranes, part } of this.portals) {
      cranes.forEach((c, i) => part.set(i, new THREE.Matrix4().makeTranslation(c.x.at, 0, c.z)));
      part.done();
    }
    const bar = (a: THREE.Vector3, b: THREE.Vector3) => {
      const d = b.clone().sub(a);
      const len = d.length();
      return new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(Z, d.divideScalar(len)), new THREE.Vector3(1, 1, len));
    };
    this.work.cranes.forEach((c, i) => {
      const turned = new THREE.Matrix4().makeTranslation(c.x.at, 0, c.z).multiply(new THREE.Matrix4().makeRotationY(c.slew.at));
      this.house.set(i, turned);
      const foot = new THREE.Matrix4().makeTranslation(0, CRANE.foot.y, CRANE.foot.out).multiply(new THREE.Matrix4().makeRotationX(-c.luff));
      const jib = turned.clone().multiply(foot);
      this.jib.set(i, jib);
      const head = new THREE.Vector3(0, 0, CRANE.jib).applyMatrix4(jib);
      this.tie.set(i, bar(new THREE.Vector3(...APEX).applyMatrix4(turned), head));
      const hook = new THREE.Vector3(head.x + c.sway.x, c.hook.at, head.z + c.sway.z);
      this.rope.set(i, bar(new THREE.Vector3(hook.x, hook.y + 0.7, hook.z), head));
      // What's slung hangs the way the jib points.
      const hung = new THREE.Matrix4().makeTranslation(hook.x, hook.y, hook.z).multiply(new THREE.Matrix4().makeRotationY(Math.round(c.slew.at / Math.PI) * Math.PI * (1 - SWING) + c.slew.at * SWING));
      this.hook.set(i, hung);
      for (const [s, part] of this.loads) part.set(i, c.load === s ? hung : NONE);
      this.lights[i]!.position.set(head.x, head.y - 0.7, head.z);
    });
    for (const p of [this.house, this.jib, this.rope, this.tie, this.hook, ...this.loads.values()]) p.done();
  }
}
/** How far what's on the hook turns with the jib: the men on the guy ropes keep it fairly square with the quay. */
const SWING = 0.25;
