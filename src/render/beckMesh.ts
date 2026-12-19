import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BECK_DEPTH, BECK_HALF, hash, type Terrain } from '../world';
import { FACADES, facadeTexture } from './cityMesh';
import { dalesRows } from './terrainMesh';
import { reflectSky } from './vehicleMesh';
import { ripples, type WaterView } from './waterMesh';

/**
 * The water in the hills' becks and the side valleys' streams: brown with
 * peat, broken white where it falls fast, running down its bed to a stone
 * culvert where it's led away under the fields.
 */

const PEAT = new THREE.Color(0x17150f);
const FOAM = new THREE.Color(0xb4b9b2);
/** A tile of broken water, m: across and along. */
const FLOW_TILE = { across: 4, along: 9 };
/** How fast it runs, m/s. */
const FLOW = 1.1;

/** A spot on the water's middle: where it is, and its height. */
interface Spot {
  x: number;
  y: number;
  z: number;
}

/** A ribbon of water along its course, listed downstream, its texture running with it in metres. */
function ribbon(spots: Spot[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  let run = 0;
  const across = [-1, -0.4, 0.4, 1];
  spots.forEach((p, i) => {
    const a = spots[Math.max(0, i - 1)]!;
    const b = spots[Math.min(spots.length - 1, i + 1)]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (i > 0) run += Math.hypot(p.x - a.x, p.z - a.z);
    const fall = (a.y - b.y) / len;
    for (const [k, s] of across.entries()) {
      pos.push(p.x - ((b.z - a.z) / len) * s * BECK_HALF, p.y, p.z + ((b.x - a.x) / len) * s * BECK_HALF);
      uv.push((s * BECK_HALF) / FLOW_TILE.across, run / FLOW_TILE.along);
      // Broken water, here and there, the more the steeper.
      const broken = Math.min(1, 0.25 + Math.max(0, fall - 0.004) * 22) * (0.5 + 0.5 * Math.abs(Math.sin(i * 1.4 + k * 1.7)));
      col.push(1, 1, 1, broken);
    }
    if (i === 0) return;
    const n = across.length;
    for (let k = 0; k < n - 1; k++) {
      const [p0, p1, q0, q1] = [(i - 1) * n + k, (i - 1) * n + k + 1, i * n + k, i * n + k + 1];
      index.push(p0, p1, q0, q0, p1, q1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Broken water: pale streaks and curls drawn out along the stream, clear between. */
function broken(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.lineCap = 'round';
  for (let i = 0; i < 170; i++) {
    const r = (k: number) => hash(i, k, 77);
    const [x, y] = [r(1) * 256, r(2) * 512];
    const long = 14 + r(3) * 60;
    ctx.strokeStyle = `rgba(255,255,255,${0.15 + r(4) * 0.6})`;
    ctx.lineWidth = 1 + r(5) * 5;
    // Over the tile's edges and round again.
    for (const dx of [-256, 0, 256]) for (const dy of [-512, 0, 512]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.quadraticCurveTo(x + dx + (r(6) - 0.5) * 34, y + dy + long / 2, x + dx + (r(7) - 0.5) * 18, y + dy + long);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Boulders in the bed and along the banks, half sunk. */
function boulders(spots: Spot[], seed: number): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  for (let i = 1; i < spots.length; i++) {
    const [a, b] = [spots[i - 1]!, spots[i]!];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    for (let k = 0; k < Math.ceil(len / 1.6); k++) {
      const r = (n: number) => hash(i, k, n, seed);
      if (r(1) > 0.62) continue;
      const u = r(2);
      const side = (r(3) < 0.5 ? -1 : 1) * (0.5 + 1.9 * Math.sqrt(r(4)));
      const size = 0.16 + 0.55 * r(5) ** 3;
      const at = new THREE.Vector3(a.x + (b.x - a.x) * u - ((b.z - a.z) / len) * side, a.y + (b.y - a.y) * u - BECK_DEPTH * 0.6 + Math.max(0, Math.abs(side) - 1.5) * 0.8, a.z + (b.z - a.z) * u + ((b.x - a.x) / len) * side);
      out.push(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(new THREE.Euler(r(6) * 6, r(7) * 6, 0)), new THREE.Vector3(size * (0.8 + r(8) * 0.7), size * 0.8, size)));
    }
  }
  return out;
}

export function createBecks(terrain: Terrain): WaterView {
  const group = new THREE.Group();
  group.name = 'becks';
  const normals = ripples();
  normals.repeat.set(1, 1);
  const water = reflectSky(
    new THREE.MeshStandardMaterial({ color: PEAT, roughness: 0.12, metalness: 0.05, normalMap: normals, normalScale: new THREE.Vector2(0.7, 0.7), side: THREE.DoubleSide }),
  );
  const streaks = broken();
  const white = new THREE.MeshStandardMaterial({ color: FOAM, map: streaks, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const rock = new THREE.MeshStandardMaterial({ color: 0x67645a, roughness: 0.95, flatShading: true });
  const lump = new THREE.IcosahedronGeometry(1, 0);
  const masonry = facadeTexture(FACADES.stone, false);
  masonry.repeat.set(1 / FACADES.stone.bay, 1 / FACADES.stone.storey);
  const stone = new THREE.MeshStandardMaterial({ map: masonry, color: 0xe2d9c8, roughness: 0.95 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x080807 });
  for (const { dale } of terrain.dales) {
    const { beck } = dale.plan;
    const spot = (c: number, t: number, bed: number): Spot => {
      const p = dale.line.at(c);
      return { x: p.x + Math.sin(p.heading) * t, y: bed + BECK_DEPTH, z: p.z - Math.cos(p.heading) * t };
    };
    const ribbons: THREE.BufferGeometry[] = [];
    const stones: THREE.Matrix4[] = [];
    for (const b of dale.becks) {
      const rows = dalesRows(dale, Math.min(b.from, b.to), Math.max(b.from, b.to));
      if (b.to < b.from) rows.reverse();
      const spots = rows.map((c) => spot(c, beck * dale.beckOff(c), dale.beckBed(c)));
      ribbons.push(ribbon(spots));
      stones.push(...boulders(spots, dale.plan.seed + b.from));
      // The culvert: a headwall across the bed, an arch in it, and the water going in.
      const [p, q] = spots.slice(-2) as [Spot, Spot];
      const angle = Math.atan2(q.x - p.x, q.z - p.z);
      const wall = new THREE.Shape();
      wall.moveTo(-5, -1.2);
      wall.lineTo(-1.1, -1.2);
      wall.lineTo(-1.1, 0.2);
      wall.absarc(0, 0.2, 1.1, Math.PI, 0, true);
      wall.lineTo(1.1, -1.2);
      wall.lineTo(5, -1.2);
      wall.lineTo(5, 1.7);
      wall.lineTo(-5, 1.7);
      wall.closePath();
      const head = new THREE.Group();
      head.position.set(q.x, q.y, q.z);
      head.rotation.y = angle;
      const face = new THREE.Mesh(new THREE.ExtrudeGeometry(wall, { depth: 0.7, bevelEnabled: false }), stone);
      face.position.z = -0.5;
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.8).rotateY(Math.PI).translate(0, 0.1, 0.1), dark);
      const coping = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.25, 1), stone);
      coping.position.set(0, 1.8, -0.15);
      head.add(face, hole, coping);
      head.name = 'culvert';
      group.add(head);
    }
    const spots: Spot[] = [];
    for (let r = dale.streamHead; r > -dale.beckOff(dale.plan.viaduct.mid); r -= 4) spots.push(spot(dale.streamAt(r), -beck * r, dale.streamBed(r)));
    ribbons.push(ribbon(spots));
    stones.push(...boulders(spots, dale.plan.seed));
    const merged = mergeGeometries(ribbons, false);
    for (const g of ribbons) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, water);
    mesh.name = 'beck water';
    mesh.receiveShadow = true;
    const top = new THREE.Mesh(merged, white);
    top.name = 'beck foam';
    top.renderOrder = 1;
    group.add(mesh, top);
    // In lots along the becks, so that what's out of sight is skipped.
    for (let i = 0; i < stones.length; i += 250) {
      const lot = stones.slice(i, i + 250);
      const m = new THREE.InstancedMesh(lump, rock, lot.length);
      lot.forEach((x, k) => m.setMatrixAt(k, x));
      m.computeBoundingSphere();
      m.name = 'beck boulders';
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    }
  }
  return {
    group,
    update(dt) {
      for (const t of [normals, streaks]) t.offset.y = (t.offset.y - (dt * FLOW) / FLOW_TILE.along) % 1;
    },
  };
}
