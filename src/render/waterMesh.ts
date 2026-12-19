import * as THREE from 'three/webgpu';
import type { Docks, Vec2 } from '../world';
import { FACADES, facadeTexture } from './cityMesh';
import { normalMap } from './surfaceDetail';
import { reflectSky } from './vehicleMesh';

/**
 * The river and the dock basin: dark, still water well below the quays,
 * between walls of dressed stone. The ground has the water's outline cut
 * out of it so the walls show.
 */

/** Half the width of the ground plane, m. */
const GROUND_HALF = 10000;
/** How far the walls go below the water, so their foot is never seen. */
const WALL_FOOT = 2.5;
/** Size of one tile of ripples on the water, m. */
export const RIPPLE_TILE = 7;

/** The ground: a great square with the water (each outline of it) cut out of it. */
export function groundWithHole(waters: Vec2[][]): THREE.BufferGeometry {
  // Out a good way past the water, which runs the length of the line.
  const H = GROUND_HALF;
  const water = waters.flat();
  const x0 = Math.min(-H, ...water.map((p) => p.x - H / 2));
  const x1 = Math.max(H, ...water.map((p) => p.x + H / 2));
  const z0 = Math.min(-H, ...water.map((p) => p.z - H / 2));
  const z1 = Math.max(H, ...water.map((p) => p.z + H / 2));
  // Shape coordinates are (x, -z), so turning the shape flat puts it the right way round.
  const shape = new THREE.Shape([new THREE.Vector2(x0, -z0), new THREE.Vector2(x1, -z0), new THREE.Vector2(x1, -z1), new THREE.Vector2(x0, -z1)]);
  for (const w of waters) shape.holes.push(new THREE.Path(w.map((p) => new THREE.Vector2(p.x, -p.z))));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** A tile of wind ripples on still water. */
export function ripples(): THREE.Texture {
  const t = normalMap(256, 256, 3, (ctx, w, h) => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 220; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 6 + rnd() * 18;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const light = rnd() < 0.5;
      g.addColorStop(0, light ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      // Ripples stretched across the wind.
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(2.2, 0.6);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });
  t.repeat.set(1 / RIPPLE_TILE, 1 / RIPPLE_TILE);
  return t;
}

export interface WaterView {
  group: THREE.Group;
  /** Drift the ripples. */
  update(dt: number): void;
}

/** The water: the river and docks, and the sea off a fishing harbour if there is one. */
export function createWater(bodies: Array<Pick<Docks, 'water' | 'waterLevel'>>): WaterView {
  const group = new THREE.Group();
  group.name = 'water';
  const normals = ripples();
  for (const b of bodies) addWater(group, b.water, b.waterLevel, normals);
  let t = 0;
  return {
    group,
    update(dt) {
      t += dt;
      normals.offset.set(t * 0.004, t * 0.0015);
    },
  };
}

function addWater(group: THREE.Group, outline: Vec2[], level: number, normals: THREE.Texture): void {

  // The surface: its UVs are the shape's coordinates, so metres.
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, -p.z)));
  const surfaceGeometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  const surface = new THREE.Mesh(
    surfaceGeometry,
    reflectSky(
      new THREE.MeshStandardMaterial({
        color: 0x262b25,
        roughness: 0.08,
        metalness: 0.1,
        normalMap: normals,
        normalScale: new THREE.Vector2(0.35, 0.35),
      }),
    ),
  );
  surface.position.y = level;
  surface.name = 'water surface';
  group.add(surface);

  // The walls round it, from the quay down into the water: a stone tile a
  // bay wide and a storey high, as on the buildings.
  const stone = FACADES.stone;
  const positions: number[] = [];
  const uvs: number[] = [];
  const top = 0;
  const foot = level - WALL_FOOT;
  let run = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const u0 = run / stone.bay;
    const u1 = (run + len) / stone.bay;
    run += len;
    const v0 = 0;
    const v1 = (top - foot) / stone.storey;
    positions.push(a.x, foot, a.z, b.x, foot, b.z, b.x, top, b.z, a.x, foot, a.z, b.x, top, b.z, a.x, top, a.z);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  walls.computeVertexNormals();
  const wallMesh = new THREE.Mesh(walls, new THREE.MeshStandardMaterial({ map: facadeTexture(stone, false), roughness: 0.95, side: THREE.DoubleSide, color: 0x9a948a }));
  wallMesh.name = 'quay walls';
  group.add(wallMesh);

  // A line of weed and wet just above the water.
  const tide = wallMesh.clone();
  tide.material = new THREE.MeshStandardMaterial({
    color: 0x1f241c,
    roughness: 0.6,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  tide.geometry = walls.clone();
  const tp = tide.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) tp.setY(i, tp.getY(i) === top ? level + 0.45 : level - 0.05);
  tide.renderOrder = 1;
  tide.name = 'tide line';
  group.add(tide);
}
