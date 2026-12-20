import * as THREE from 'three/webgpu';
import { abs, clamp, exp, float, floor, fract, max, min, mix, positionLocal, smoothstep, vec2, vec3 } from 'three/tsl';
import { smoothNoise } from './noise';
import type { CabSpec } from './vehicleMesh';

/**
 * The inside of a cab as a crew knew it. The LMS painted cab interiors a
 * light stone colour above the waist (black below), so the crew could see
 * in a dark cab, and a few weeks' work turned it grubby:
 *
 * - soot from the firehole, blowing back and rising, heaviest high up and
 *   over the firebox, the roof's underside nearly black with it;
 * - streaks where condensation from the roof ran down through the soot;
 * - grease where hands go, round the openings and the handrails;
 * - scuffs and rust at boot height;
 * - a boarded floor dusted with coal, thickest by the shovelling plate and
 *   the firehole, the boards worn paler between them;
 * - and the dirt and the shade both deeper in the corners and round the
 *   fittings: ambient occlusion worked out from the cab's shape, which the
 *   screen's own occlusion pass then adds its contact shadows to.
 *
 * Colours are linear. Patterns are in the engine's frame (x forward, y up
 * from the rail, z to the right), so they ride with her.
 */

/** Linear colours. */
const STONE = vec3(0.46, 0.38, 0.23);
/** Stone paint gone brown with smoke and handling. */
const TOBACCO = vec3(0.16, 0.11, 0.055);
const BLACK = vec3(0.02, 0.019, 0.017);
const SOOT = vec3(0.012, 0.01, 0.008);
const GREASE = vec3(0.007, 0.006, 0.005);
const RUST = vec3(0.09, 0.045, 0.022);
const BOARDS = vec3(0.075, 0.05, 0.03);
const COAL_DUST = vec3(0.011, 0.01, 0.009);

type N = THREE.Node<'float'>;

/**
 * How much of the sky's light reaches into a cab: it's roofed and walled
 * all round but for the openings and the lookouts. The sky's (ambient)
 * light is cut to this; the sun through the openings and the lamps aren't,
 * so a patch of sunlight on the floor stands out as it should.
 */
const ENCLOSED = 0.4;
type V = THREE.Node<'vec3'>;

/** 0 to 1 noise: a flat pattern laid aslant through the cab, so it varies across its sides, its floor and the backhead alike. */
const noise = (p: V): N => smoothNoise(vec2(p.x.add(p.z.mul(0.73)), p.y.add(p.z.mul(0.41))), 1, 0).mul(0.5).add(0.5);

/**
 * Shade from a surface `d` metres away, fading out over `r`: none on the
 * surface itself (d under a centimetre or two), so a wall isn't shaded by
 * the plane it lies in.
 */
const near = (d: N, r: number, k: number): N => float(1).sub(float(k).mul(float(1).sub(smoothstep(0, r, d))).mul(smoothstep(0.004, 0.03, d)));

/** Where the backhead stands, in the engine's frame. */
export interface BackheadBox {
  /** Its face, its top, and its half width. */
  x: number;
  top: number;
  halfWidth: number;
}

/** The ambient occlusion of the cab's shape at `p`: its sheets, floor, roof and the backhead. */
function cabShade(c: CabSpec, b: BackheadBox): N {
  const p = positionLocal;
  const inner = c.halfWidth - 0.05;
  let ao = near(float(inner).sub(abs(p.z)), 0.5, 0.6)
    .mul(near(p.y.sub(c.floor + 0.04), 0.55, 0.6))
    .mul(near(float(c.eaves).sub(p.y), 0.4, 0.5))
    .mul(near(float(c.front - 0.03).sub(p.x), 0.5, 0.6));
  if (!c.openBack) ao = ao.mul(near(p.x.sub(c.back + 0.03), 0.5, 0.55));
  // The backhead: a big black block standing into the cab.
  const dx = max(float(b.x).sub(p.x), 0);
  const dy = max(p.y.sub(b.top), 0);
  const dz = max(abs(p.z).sub(b.halfWidth), 0);
  ao = ao.mul(near(vec3(dx, dy, dz).length(), 0.5, 0.55));
  return ao;
}

/** The painted sheets inside: stone above the waist, black below, sooted, streaked and greasy. */
export function cabPaint(c: CabSpec, b: BackheadBox): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, metalness: 0.05 });
  const p = positionLocal;
  const waist = c.opening.y0;
  // Stone, gone brown in broad clouds where the smoke has hung.
  const browned = smoothstep(0.2, 0.75, noise(vec3(p.x.mul(0.7), p.y.mul(0.5), p.z.mul(0.7))));
  const paint = mix(BLACK, mix(STONE, TOBACCO, browned.mul(0.55).add(0.15)), smoothstep(waist - 0.012, waist + 0.012, p.y));
  const along = p.x.add(p.z);
  const high = smoothstep(waist - 0.4, c.eaves, p.y);
  // Blown back out of the firehole and up the spectacle plate, over the firebox.
  const overFire = float(1).sub(smoothstep(0, 0.9, float(c.front).sub(p.x))).mul(float(1).sub(smoothstep(0.25, 1.0, abs(p.z))));
  const patches = smoothstep(0.3, 0.8, noise(vec3(p.x.mul(1.3), p.y.mul(0.9), p.z.mul(1.3))));
  const fine = noise(p.mul(5));
  let soot = float(0.08).add(high.mul(0.42)).add(overFire.mul(0.5)).add(patches.mul(0.32)).add(fine.mul(0.16));
  // Runs down from the roof, through the soot.
  const runs = smoothstep(0.58, 0.88, noise(vec3(along.mul(11), p.y.mul(0.45), 0.3))).mul(smoothstep(waist - 0.5, c.eaves, p.y));
  soot = clamp(soot.add(runs.mul(0.5)), 0, 0.95);
  // Grease where hands go: the edges of the side openings, between the waist and the top of the opening.
  const x0 = c.back + c.opening.x0;
  const x1 = c.back + c.opening.x1;
  const edge = min(abs(p.x.sub(x0)), abs(p.x.sub(x1)));
  const onSide = smoothstep(c.halfWidth - 0.35, c.halfWidth - 0.12, abs(p.z));
  const hands = float(1)
    .sub(smoothstep(0.03, 0.22, edge))
    .mul(smoothstep(c.opening.y0 - 0.6, c.opening.y0, p.y))
    .mul(float(1).sub(smoothstep(c.opening.y1, c.opening.y1 + 0.2, p.y)))
    .mul(onSide)
    .mul(smoothstep(0.3, 0.7, noise(p.mul(9))).mul(0.5).add(0.5));
  // Kicked and scuffed at boot height.
  const scuffs = float(1).sub(smoothstep(c.floor + 0.1, c.floor + 0.45, p.y)).mul(smoothstep(0.55, 0.8, noise(vec3(p.x.mul(7), p.y.mul(12), p.z.mul(7)))));
  const ao = cabShade(c, b);
  let colour = mix(paint, SOOT, soot.mul(0.88));
  colour = mix(colour, GREASE, hands.mul(0.65));
  colour = mix(colour, RUST, scuffs.mul(0.5));
  // Dirt gathers where the shade is.
  m.colorNode = colour.mul(mix(float(1), ao, 0.75));
  m.roughnessNode = mix(mix(float(0.55), float(0.92), soot), float(0.3), hands);
  m.aoNode = ao.mul(ENCLOSED);
  return m;
}

/** The roof's underside: soot over stone, nearly black. */
export function cabRoof(c: CabSpec, b: BackheadBox): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, metalness: 0 });
  const p = positionLocal;
  const soot = clamp(float(0.72).add(noise(vec3(p.x.mul(1.6), 0, p.z.mul(1.6))).mul(0.18)).add(float(1).sub(smoothstep(0, 1.2, float(c.front).sub(p.x))).mul(0.12)), 0, 0.97);
  const ao = cabShade(c, b);
  m.colorNode = mix(STONE, SOOT, soot).mul(mix(float(1), ao, 0.5));
  m.roughnessNode = float(0.95);
  m.aoNode = ao.mul(ENCLOSED);
  return m;
}

/** The floorboards, fore and aft, with coal dust on them and a paler path worn between the coal and the fire. */
export function cabFloor(c: CabSpec, b: BackheadBox, coalAt: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const p = positionLocal;
  const WIDTH = 0.14;
  const board = floor(p.z.div(WIDTH));
  const across = fract(p.z.div(WIDTH));
  const seam = float(1).sub(smoothstep(0, 0.06, min(across, float(1).sub(across))));
  const tone = noise(vec3(board.mul(3.7), p.x.mul(0.25), 0.5)).mul(0.5).add(0.75);
  const grain = noise(vec3(p.x.mul(3), board, p.z.mul(40))).mul(0.25).add(0.85);
  const wood = BOARDS.mul(tone).mul(grain);
  // Coal dust: everywhere in drifts, heaped by the shovelling plate and swept towards the firehole.
  const drifts = smoothstep(0.35, 0.85, noise(vec3(p.x.mul(2.2), 0, p.z.mul(2.2))));
  const byCoal = float(1).sub(smoothstep(0, 0.7, abs(p.x.sub(coalAt))));
  const byFire = float(1).sub(smoothstep(0, 0.6, float(b.x).sub(p.x)));
  const path = float(1).sub(smoothstep(0.15, 0.55, abs(p.z.sub(0.15))));
  const dust = clamp(drifts.mul(0.5).add(byCoal.mul(0.6)).add(byFire.mul(0.4)).add(0.3).sub(path.mul(0.2)), 0, 0.92);
  const ao = cabShade(c, b);
  const colour = mix(wood, COAL_DUST, dust).mul(float(1).sub(seam.mul(0.7)));
  m.colorNode = colour.mul(mix(float(1), ao, 0.6));
  m.roughnessNode = mix(float(0.9), float(0.62), path.mul(float(1).sub(dust)));
  m.aoNode = ao.mul(ENCLOSED);
  return m;
}

/** A plain material for inside the cab (a dial, the coal), its sky light cut as the cab's is. */
export function enclosed(params: THREE.MeshStandardNodeMaterialParameters): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial(params);
  m.aoNode = float(ENCLOSED);
  return m;
}

/** How a fitting has worn: tarnish or grime over its base, in patches, and how much the handling has polished it. */
interface Wear {
  colour: [number, number, number];
  roughness: number;
  metalness: number;
  /** What it dulls towards, and how much. */
  dull: [number, number, number];
  amount: number;
  /** Fine noise scale, per metre. */
  scale?: number;
}

/** A fitting's material: its metal or paint, worn in patches, and (if given) shaded by the fittings round it. */
export function worn(w: Wear, shade?: N): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: w.metalness, roughness: w.roughness });
  const p = positionLocal.mul(w.scale ?? 22);
  const patch = smoothstep(0.35, 0.85, noise(p)).mul(w.amount);
  const base = vec3(...w.colour);
  let colour = mix(base, vec3(...w.dull), patch);
  if (shade) colour = colour.mul(mix(float(1), shade, 0.6));
  m.colorNode = colour;
  m.roughnessNode = mix(float(w.roughness), float(Math.min(0.95, w.roughness + 0.35)), patch);
  m.aoNode = shade ? shade.mul(ENCLOSED) : float(ENCLOSED);
  return m;
}

/**
 * The plate at a tender's front, behind the crew: black whatever the
 * engine's livery, dull with coal dust, run with streaks where the tank
 * has slopped over, rusting and scraped bare towards the footplate. In the
 * tender's frame, `deck` the height of the plate's foot. `normals` are its
 * rivets and seams.
 */
export function tenderPlate(deck: number, normals: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.1, normalMap: normals, normalScale: new THREE.Vector2(0.8, 0.8) });
  const p = positionLocal;
  const low = float(1).sub(smoothstep(deck + 0.2, deck + 1.3, p.y));
  const dust = smoothstep(0.3, 0.8, noise(vec3(p.x, p.y.mul(2.2), p.z.mul(2.2)))).mul(0.5).add(low.mul(0.35));
  const runs = smoothstep(0.6, 0.85, noise(vec3(p.x, p.y.mul(0.7), p.z.mul(11)))).mul(0.35);
  const rust = smoothstep(0.62, 0.82, noise(p.mul(9))).mul(low.mul(0.5).add(0.12));
  m.colorNode = mix(mix(mix(BLACK, COAL_DUST, dust), STONE, runs.mul(0.2)), RUST, rust);
  m.roughnessNode = mix(float(0.55), float(0.92), dust);
  // Under the cab roof's edge, and shut in by the cab ahead.
  m.aoNode = float(0.55);
  return m;
}

/**
 * Shade round the fittings on a surface: each a dark halo of radius r
 * about a point, in the surface mesh's own frame. For the backhead, whose
 * fittings stand close on its face.
 */
export function fittingShade(points: Array<{ at: [number, number, number]; r: number }>, k = 0.45): N {
  const p = positionLocal;
  let ao = float(1) as N;
  for (const f of points) {
    const d2 = p.sub(vec3(...f.at)).dot(p.sub(vec3(...f.at)));
    ao = ao.mul(float(1).sub(float(k).mul(exp(d2.div(-(f.r * f.r))))));
  }
  return ao;
}

/**
 * The backhead: black, gone dull and patchy with heat, with grey-white
 * boiler scale streaked down below the fittings that weep, and shaded
 * round them.
 */
export function backheadFinish(shade: N, height: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.35 });
  const p = positionLocal;
  const dull = smoothstep(0.3, 0.8, noise(p.mul(4)));
  const scale = smoothstep(0.68, 0.92, noise(vec3(p.z.mul(14), p.y.mul(0.8), 1.7)))
    .mul(float(1).sub(smoothstep(-height / 2, height / 2 - 0.2, p.y)).mul(0.6).add(0.2));
  const colour = mix(mix(vec3(0.018, 0.017, 0.016), vec3(0.035, 0.03, 0.026), dull), vec3(0.2, 0.19, 0.17), scale.mul(0.55));
  m.colorNode = colour.mul(mix(float(1), shade, 0.6));
  m.roughnessNode = mix(float(0.38), float(0.85), max(dull, scale));
  m.aoNode = shade.mul(ENCLOSED);
  return m;
}
