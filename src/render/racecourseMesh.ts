import * as THREE from 'three/webgpu';
import { FIELD_LIFT, onCourse, RACE_GROUND, type Racecourse, type Terrain } from '../world';
import { mix, positionWorld, color } from 'three/tsl';
import { Kit, paint, type V3 } from './kit';
import { smoothNoise } from './noise';

/**
 * The racecourse: a mown oval between white rails, brush fences across it,
 * and on the far side from the railway the grandstand, a smaller ring's
 * stand, the weighing room, the totalisator and the number board, with the
 * judge's box by the winning post.
 */

/** Grass, darker and lighter in patches, large and small. */
const grass = (dark: number, light: number) => {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
  const patch = smoothNoise(positionWorld.xz, 23).mul(0.5).add(smoothNoise(positionWorld.xz, 3.1, 1).mul(0.35)).add(smoothNoise(positionWorld.xz, 0.6, 1).mul(0.3)).add(0.5).clamp(0, 1);
  m.colorNode = mix(color(dark), color(light), patch);
  return m;
};
const TURF = grass(0x3a4826, 0x56653a);
const MOWN = grass(0x4c5d2e, 0x6a7a45);
const WHITE = paint(0xe6e3d8, 0.7);
const BRUSH = paint(0x2c3419, 1);
const TIMBER = paint(0x4a3b2c, 0.9);
const BRICK = paint(0x6e3a2a, 0.9);
const ROOF = paint(0x34373c, 0.85, 0, THREE.DoubleSide);
const GREEN = paint(0x2f4a3a, 0.7);
const RED = paint(0x9c2a20, 0.6);
const PATH = paint(0x5e584d, 0.95);
/** What snow and frost lie on. */
export const RACECOURSE_GROUND: THREE.Material[] = [TURF, MOWN, PATH, ROOF, BRUSH];

const CELL = 15;

export function createRacecourse(r: Racecourse, terrain: Terrain): THREE.Group {
  const kit = new Kit();
  const ground = (u: number, v: number) => {
    const p = onCourse(r, u, v);
    return Math.max(terrain.heightAt(p.x, p.z), FIELD_LIFT) + 0.12;
  };
  const at = (u: number, v: number, up = 0): V3 => {
    const p = onCourse(r, u, v);
    return [p.x, ground(u, v) + up, p.z];
  };
  const quads = (material: THREE.Material, list: Array<[V3, V3, V3, V3]>) => {
    const g = new THREE.BufferGeometry();
    // Facing up, whichever way round they were given.
    const pos = list.flatMap(([a, b, c, d]) => {
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
      return up ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c];
    });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    kit.add(material, g);
  };
  const [hu, hv] = [r.length / 2, r.depth / 2];

  // The turf, over the lie of the land, its edges let in to the fields round it.
  const [nu, nv] = [Math.ceil(r.length / CELL), Math.ceil(r.depth / CELL)];
  const corner = (i: number, j: number) => at(-hu + (i * r.length) / nu, -hv + (j * r.depth) / nv, i === 0 || j === 0 || i === nu || j === nv ? -0.5 : 0);
  const turf: Array<[V3, V3, V3, V3]> = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) turf.push([corner(i, j), corner(i, j + 1), corner(i + 1, j + 1), corner(i + 1, j)]);
  quads(TURF, turf);

  // The course: two straights and two bends, its outer rail so far from its middle line's ends.
  const radius = (r.depth - RACE_GROUND.stands - RACE_GROUND.margin) / 2;
  const straight = hu - RACE_GROUND.margin - radius;
  const middle = -r.stands * (hv - RACE_GROUND.margin - radius);
  const round = 2 * (2 * straight + Math.PI * radius);
  /** A point round it, `s` m along its outer rail, `inside` that. */
  const oval = (s: number, inside: number): [number, number] => {
    const k = ((s % round) + round) % round;
    const bend = Math.PI * radius;
    const ring = radius - inside;
    if (k < 2 * straight) return [-straight + k, middle + ring];
    if (k < 2 * straight + bend) {
      const a = Math.PI / 2 - (k - 2 * straight) / radius;
      return [straight + Math.cos(a) * ring, middle + Math.sin(a) * ring];
    }
    if (k < 4 * straight + bend) return [straight - (k - 2 * straight - bend), middle - ring];
    const a = -Math.PI / 2 - (k - 4 * straight - bend) / radius;
    return [-straight + Math.cos(a) * ring, middle + Math.sin(a) * ring];
  };
  const steps = Math.round(round / 8);
  const mown: Array<[V3, V3, V3, V3]> = [];
  const strips = 3;
  for (let i = 0; i < steps; i++) {
    const [s0, s1] = [(i * round) / steps, ((i + 1) * round) / steps];
    for (let k = 0; k < strips; k++) {
      const [in0, in1] = [0.4 + ((RACE_GROUND.track - 0.8) * k) / strips, 0.4 + ((RACE_GROUND.track - 0.8) * (k + 1)) / strips];
      mown.push([at(...oval(s0, in0), 0.09), at(...oval(s0, in1), 0.09), at(...oval(s1, in1), 0.09), at(...oval(s1, in0), 0.09)]);
    }
    for (const inside of [0, RACE_GROUND.track]) {
      const [a, b] = [at(...oval(s0, inside), 1.15), at(...oval(s1, inside), 1.15)];
      kit.bar(WHITE, a, b, 0.11);
      kit.box(WHITE, [a[0], a[1] - 0.6, a[2]], [0.1, 1.25, 0.1]);
    }
  }
  quads(MOWN, mown);

  // The stands' side: its straight is the finish.
  const side = r.stands;
  const finish = side > 0 ? straight : straight + straight * 2 + Math.PI * radius;
  // Fences across the course, none on the run in.
  for (let k = 0; k < 6; k++) {
    const s = finish + round * (0.2 + 0.11 * k);
    const [a, b] = [at(...oval(s, 0.5), 0.6), at(...oval(s, RACE_GROUND.track - 0.5), 0.6)];
    kit.bar(BRUSH, a, b, 1.3);
  }

  const frame = (u: number, v: number) => new THREE.Matrix4().makeRotationY(-r.angle).setPosition(...at(u, v));
  const back = middle + side * radius;
  /** A stand facing the course: steps up away from it, `side` on, under a roof. */
  const stand = (u: number, length: number, rows: number, brick: boolean) => {
    const m = frame(u, back + side * 9);
    const [tread, rise] = [0.95, 0.48];
    for (let i = 0; i < rows; i++) kit.box(i % 2 ? TIMBER : PATH, [0, (i + 1) * rise * 0.5, side * (i + 0.5) * tread], [length, (i + 1) * rise, tread], m);
    const deep = rows * tread;
    const high = rows * rise + 3.6;
    kit.box(brick ? BRICK : TIMBER, [0, high / 2, side * (deep + 0.2)], [length, high, 0.4], m);
    for (const e of [-1, 1]) kit.box(brick ? BRICK : TIMBER, [(e * length) / 2, high / 2, side * deep * 0.65], [0.3, high, deep * 0.7], m);
    kit.bar(ROOF, [-length / 2 - 1, high + 1, side * (deep / 2 - 0.4)], [length / 2 + 1, high + 1, side * (deep / 2 - 0.4)], 0.01, m);
    const roof = new THREE.BoxGeometry(length + 2, 0.2, deep + 2.6).rotateX(side * 0.09).translate(0, high + 0.55, side * (deep / 2 - 0.5));
    kit.add(ROOF, roof, m);
    kit.box(GREEN, [0, high + 0.85, -side * 1.75], [length + 2, 0.8, 0.12], m);
    for (let x = -length / 2 + 2; x < length / 2; x += 5.5) kit.box(WHITE, [x, (high + 0.7) / 2, side * 0.3], [0.18, high + 0.7, 0.18], m);
  };
  const run = Math.min(straight, 200);
  const post = run * 0.55;
  stand(post - 32, 58, 14, true);
  stand(post - 92, 36, 9, false);
  // The rail in front of the stands is the course's own. The winning post, red and white, and the judge's box over against it.
  const mark = frame(post, back + side * 0.9);
  kit.box(WHITE, [0, 2.2, 0], [0.16, 4.4, 0.16], mark);
  kit.add(RED, new THREE.CylinderGeometry(0.75, 0.75, 0.12, 20).rotateZ(Math.PI / 2).translate(0, 4.7, 0), mark);
  const judge = frame(post, back + side * 5);
  kit.box(WHITE, [0, 2.4, 0], [2.6, 4.8, 2.6], judge);
  kit.box(ROOF, [0, 4.95, 0], [3.2, 0.2, 3.2], judge);
  // The number board, on its frame, in the middle of the course where the stands can all see it.
  const board = frame(post - 25, back - side * (RACE_GROUND.track + 9));
  for (const x of [-4.5, 4.5]) kit.box(TIMBER, [x, 2.6, 0], [0.25, 5.2, 0.25], board);
  kit.box(ROOF, [0, 3.7, 0], [9, 2.6, 0.2], board);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) kit.box(WHITE, [-3.3 + i * 2.2, 3.1 + k * 1.2, side * 0.12], [1.3, 0.8, 0.05], board);
  // Behind: the weighing room, the totalisator's long shed, and the paddock.
  const house = (u: number, v: number, l: number, d: number, h: number, m: THREE.Material) => {
    const at = frame(u, back + side * v);
    kit.box(m, [0, h / 2, 0], [l, h, d], at);
    const [x, z, up] = [l / 2 + 0.4, d / 2 + 0.4, d * 0.32];
    const gable = new THREE.Shape([new THREE.Vector2(-z, 0), new THREE.Vector2(z, 0), new THREE.Vector2(0, up)]);
    kit.add(ROOF, new THREE.ExtrudeGeometry(gable, { depth: 2 * x, bevelEnabled: false }).translate(0, h, -x).rotateY(Math.PI / 2), at);
  };
  house(post + 28, 16, 20, 9, 4.6, BRICK);
  house(post - 32, 36, 40, 6, 3.2, TIMBER);
  house(post - 92, 32, 16, 7, 3.4, TIMBER);
  const [pu, pv] = [post + 28, back + side * 38];
  const ring = 30;
  const path: Array<[V3, V3, V3, V3]> = [];
  for (let i = 0; i < ring; i++) {
    const p = (k: number, rad: number, up: number) => at(pu + Math.cos((k / ring) * 2 * Math.PI) * rad * 1.35, pv + Math.sin((k / ring) * 2 * Math.PI) * rad, up);
    path.push([p(i, 7, 0.07), p(i, 9.5, 0.07), p(i + 1, 9.5, 0.07), p(i + 1, 7, 0.07)]);
    const [a, b] = [p(i, 10, 1.1), p(i + 1, 10, 1.1)];
    kit.bar(WHITE, a, b, 0.09);
    kit.box(WHITE, [a[0], a[1] - 0.55, a[2]], [0.09, 1.15, 0.09]);
  }
  quads(PATH, path);
  const group = new THREE.Group();
  group.name = 'racecourse';
  kit.build(group);
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.receiveShadow = true;
    o.castShadow = ![TURF, MOWN, PATH].includes(o.material as typeof TURF);
  });
  return group;
}
