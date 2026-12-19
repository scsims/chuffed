import * as THREE from 'three/webgpu';
import { bumpMap, float, mix, mx_noise_float, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { mulberry32 } from '../world';

/**
 * A ship's surfaces, close to: steel plates lapped and riveted, rust weeping
 * from their edges and down from the scuppers, scrubbed planking, and her
 * name in painted letters. Every texture's laid in metres: `TILE` of them.
 */
export const TILE = { x: 12, y: 6 } as const;

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
}
function tiled(ctx: CanvasRenderingContext2D, colour = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let plates: THREE.CanvasTexture | null = null;
/** Plating, in three channels: how light the paint is; where it's rusted; and how far the steel stands out. */
function plating(): THREE.CanvasTexture {
  if (plates) return plates;
  const [w, h] = [1024, 512];
  const g = canvas(w, h);
  const rng = mulberry32(0x9a71);
  g.fillStyle = 'rgb(205,0,110)';
  g.fillRect(0, 0, w, h);
  const strakes = 4;
  const sh = h / strakes;
  const plate = w / 2;
  for (let k = 0; k < strakes; k++) {
    const y = k * sh;
    const off = (k % 2) * (plate / 2) + 40;
    // In and out strakes, and each plate weathered a little its own way.
    for (let i = 0; i < 2; i++) {
      g.fillStyle = `rgb(${Math.round(190 + rng() * 34)},0,${k % 2 ? 150 : 100})`;
      for (const round of [0, -w]) g.fillRect(off + i * plate + round, y, plate, sh);
    }
    g.fillStyle = 'rgb(120,40,40)';
    g.fillRect(0, y, w, 2);
    for (let i = 0; i < 2; i++) g.fillRect((off + i * plate) % w, y, 2, sh);
    g.fillStyle = 'rgb(225,0,235)';
    for (let x = 4; x < w; x += 8) for (const dy of [6, 13]) g.fillRect(x, y + dy, 3, 3);
    for (let i = 0; i < 2; i++) for (let v = 4; v < sh; v += 8) for (const dx of [-7, 6]) g.fillRect((off + i * plate + dx + w) % w, y + v, 3, 3);
  }
  // Rust: weeping from the laps and butts, thin and long.
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 150; i++) {
    const x = rng() * w;
    const y = Math.floor(rng() * strakes) * sh + 2;
    const len = 14 + rng() * rng() * 110;
    const wide = 1 + rng() * 4;
    const deep = Math.round(90 + rng() * 140);
    for (const dy of [0, -h]) {
      const grad = g.createLinearGradient(0, y + dy, 0, y + dy + len);
      grad.addColorStop(0, `rgb(0,${deep},0)`);
      grad.addColorStop(1, 'rgb(0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x, y + dy, wide, len);
    }
  }
  return (plates = tiled(g));
}

export interface PlateOptions {
  roughness?: number;
  side?: THREE.Side;
  /** How rusty, 0–1. */
  rust?: number;
}

/** Painted steel plate. Its UVs are in tiles of `TILE` metres. */
export function plateMaterial(colour: number, { roughness = 0.6, side = THREE.FrontSide, rust = 0.6 }: PlateOptions = {}): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ color: colour, roughness, side });
  const c = new THREE.Color(colour);
  const t = texture(plating(), uv());
  // Broad patches, over several plates, where it's chalked or been touched up; and where the rust's taken hold.
  const broad = mx_noise_float(vec3(uv().x.mul(2.3), uv().y.mul(1.4), 0)).mul(0.5).add(0.5);
  const paint = vec3(c.r, c.g, c.b).mul(t.r.mul(1.2)).mul(broad.mul(0.4).add(0.8)).add(broad.mul(0.012));
  const rusted = smoothstep(0.1, 0.7, t.g.mul(broad.add(0.35))).mul(rust);
  m.colorNode = mix(paint, vec3(0.16, 0.062, 0.025), rusted);
  m.roughnessNode = float(roughness).add(rusted.mul(0.3));
  m.normalNode = bumpMap(t.b, float(0.6));
  return m;
}

/** Deck planking, caulked, laid fore and aft. */
export function plankMaterial(): THREE.MeshStandardMaterial {
  const [w, h] = [512, 512];
  const g = canvas(w, h);
  const rng = mulberry32(0x77d3);
  // Planks six inches wide: forty to the six-metre tile.
  const n = 40;
  for (let k = 0; k < n; k++) {
    const y = (k * h) / n;
    const butt = rng() * w;
    for (const [x, len] of [[0, butt], [butt, w - butt]] as const) {
      const v = 0.78 + rng() * 0.3;
      g.fillStyle = `rgb(${Math.round(126 * v)},${Math.round(108 * v)},${Math.round(84 * v)})`;
      g.fillRect(x, y, len, h / n);
    }
    g.fillStyle = '#2a251e';
    g.fillRect(0, y, w, 1.6);
    g.fillRect(butt, y, 2, h / n);
  }
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(30,26,22,${0.05 + rng() * 0.12})`;
    g.beginPath();
    g.ellipse(rng() * w, rng() * h, 10 + rng() * 60, 6 + rng() * 30, 0, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.MeshStandardMaterial({ map: tiled(g, true), roughness: 0.9, side: THREE.DoubleSide });
}

/** Painted lettering, line under line, on nothing: `aspect` is its width over its height. */
export function nameTexture(lines: string[], aspect: number, colour = '#e6dfcc'): THREE.CanvasTexture {
  const row = 128;
  const h = row * lines.length;
  const g = canvas(Math.round(Math.min(2048, h * aspect)), h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = colour;
  lines.forEach((line, i) => {
    g.save();
    g.font = `bold ${i === 0 ? 104 : 84}px "Arial Narrow", Arial, sans-serif`;
    const width = g.measureText(line).width;
    g.translate(g.canvas.width / 2, row * (i + 0.5));
    g.scale(Math.min(1, (g.canvas.width * 0.96) / width), 1);
    g.fillText(line, 0, 4);
    g.restore();
  });
  // Weathered: flecks of the paint gone.
  const rng = mulberry32(lines.join().length * 977);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) g.fillRect(rng() * g.canvas.width, rng() * h, 1 + rng() * 5, 1 + rng() * 3);
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
