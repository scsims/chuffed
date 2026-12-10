import * as THREE from 'three/webgpu';

/**
 * Surface relief for the rolling stock, as normal maps: rivets and plate
 * seams on engines, bands round the boiler, planking on wagons and vans,
 * and the panelling of a coach side. Each is painted as a height map on a
 * canvas (white high, black low) and turned into a tangent-space normal
 * map, so flat boxes catch the light as if riveted, planked or moulded.
 *
 * The parts' UVs are rescaled to suit (see `scaleBoxUVs`), so a rivet stays
 * round whatever the size of the plate it's on.
 */

type PaintHeight = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** A normal map from a height map; `strength` is the slope per unit of height per pixel. */
export function normalMap(w: number, h: number, strength: number, paint: PaintHeight, wrap = true): THREE.CanvasTexture {
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.fillStyle = 'rgb(128,128,128)';
  sctx.fillRect(0, 0, w, h);
  paint(sctx, w, h);
  const height = sctx.getImageData(0, 0, w, h).data;
  const at = (x: number, y: number) => {
    const xx = wrap ? (x + w) % w : Math.min(w - 1, Math.max(0, x));
    const yy = wrap ? (y + h) % h : Math.min(h - 1, Math.max(0, y));
    return height[(yy * w + xx) * 4]! / 255;
  };
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Texture v runs up the canvas (the canvas is flipped on upload).
      const du = (at(x + 1, y) - at(x - 1, y)) / 2;
      const dv = (at(x, y - 1) - at(x, y + 1)) / 2;
      let nx = -du * strength;
      let ny = -dv * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * w + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.colorSpace = THREE.NoColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;

/** A domed rivet head at (x, y). */
function rivet(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, grey(255));
  g.addColorStop(0.6, grey(205));
  g.addColorStop(1, grey(128, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Soft dents and waves, as on any plate that's been knocked about. */
function dents(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, size: number, seed: number): void {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = size * (0.5 + rnd());
    const v = rnd() < 0.5 ? 110 : 146;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, grey(v, 0.5));
    g.addColorStop(1, grey(v, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

const cache = new Map<string, THREE.CanvasTexture>();
const cached = (key: string, make: () => THREE.CanvasTexture) => {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
};

/** About this size, m: a tile of engine plating, and a tile of boiler between bands. */
export const PLATE_TILE: [number, number] = [2.2, 1.8];
export const BOILER_TILE = 1.5;

/**
 * Riveted plating: one plate per tile, a lapped seam with a row of rivets
 * along its left and bottom edges (wrapping, so every edge of a face gets one).
 */
export const plateNormal = () =>
  cached('plate', () =>
    normalMap(512, 512, 5, (ctx, w, h) => {
      dents(ctx, w, h, 14, 70, 7);
      const pitch = 16;
      const inset = 9;
      // The lap: the plate edge stands proud along the seams.
      ctx.fillStyle = grey(150);
      ctx.fillRect(0, 0, 3, h);
      ctx.fillRect(w - 3, 0, 3, h);
      ctx.fillRect(0, h - 3, w, 3);
      ctx.fillRect(0, 0, w, 3);
      ctx.fillStyle = grey(90);
      ctx.fillRect(3, 0, 1.5, h);
      ctx.fillRect(0, 3, w, 1.5);
      for (let y = pitch / 2; y < h; y += pitch) {
        rivet(ctx, inset, y, 4.2);
        rivet(ctx, w - inset, y, 4.2);
      }
      for (let x = pitch / 2; x < w; x += pitch) {
        rivet(ctx, x, inset, 4.2);
        rivet(ctx, x, h - inset, 4.2);
      }
    }),
  );

/** Boiler clothing: a raised band round the boiler once per tile (u runs round, v along). */
export const boilerNormal = () =>
  cached('boiler', () =>
    normalMap(64, 256, 6, (ctx, w, h) => {
      dents(ctx, w, h, 6, 30, 3);
      ctx.fillStyle = grey(200);
      ctx.fillRect(0, h / 2 - 7, w, 14);
      ctx.fillStyle = grey(235);
      ctx.fillRect(0, h / 2 - 4, w, 8);
    }),
  );

/** Planking a metre square: boards across (horizontal) or up (vertical), grooved between. */
export const planksNormal = (boards: 'horizontal' | 'vertical') =>
  cached(`planks:${boards}`, () =>
    normalMap(256, 256, 5, (ctx, w, h) => {
      const n = boards === 'horizontal' ? 6 : 7;
      // Grain within each board.
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = grey(110 + Math.random() * 40, 0.35);
        if (boards === 'horizontal') ctx.fillRect(Math.random() * w, Math.random() * h, 20 + Math.random() * 60, 1);
        else ctx.fillRect(Math.random() * w, Math.random() * h, 1, 20 + Math.random() * 60);
      }
      for (let i = 0; i < n; i++) {
        const at = (i * (boards === 'horizontal' ? h : w)) / n;
        // Each board slightly rounded at its edges, a dark groove between.
        const g = boards === 'horizontal' ? ctx.createLinearGradient(0, at, 0, at + h / n) : ctx.createLinearGradient(at, 0, at + w / n, 0);
        g.addColorStop(0, grey(70));
        g.addColorStop(0.08, grey(140));
        g.addColorStop(0.92, grey(140));
        g.addColorStop(1, grey(70));
        ctx.fillStyle = g;
        ctx.globalAlpha = 0.85;
        if (boards === 'horizontal') ctx.fillRect(0, at, w, h / n);
        else ctx.fillRect(at, 0, w / n, h);
        ctx.globalAlpha = 1;
      }
    }),
  );

/**
 * An open wagon's side, the whole face: planks along, a pair of side doors
 * in the middle, vertical and diagonal strapping and corner plates standing
 * proud, with bolt heads.
 */
export const wagonSideNormal = () =>
  cached('wagonSide', () =>
    normalMap(1024, 256, 5, (ctx, w, h) => {
      const boards = 6;
      for (let i = 0; i < boards; i++) {
        const y = (i * h) / boards;
        const g = ctx.createLinearGradient(0, y, 0, y + h / boards);
        g.addColorStop(0, grey(60));
        g.addColorStop(0.1, grey(135));
        g.addColorStop(0.9, grey(135));
        g.addColorStop(1, grey(60));
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, h / boards);
      }
      const strap = (x0: number, y0: number, x1: number, y1: number, width: number) => {
        ctx.strokeStyle = grey(215);
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        const len = Math.hypot(x1 - x0, y1 - y0);
        for (let d = 10; d < len; d += 34) rivet(ctx, x0 + ((x1 - x0) * d) / len, y0 + ((y1 - y0) * d) / len, 4);
      };
      // Corner plates and end stanchions.
      for (const x of [10, w - 10]) strap(x, 0, x, h, 20);
      // The doors: outlined by a deep groove, with their own strapping and hinges.
      const d0 = w * 0.4;
      const d1 = w * 0.6;
      ctx.strokeStyle = grey(30);
      ctx.lineWidth = 4;
      ctx.strokeRect(d0, 4, d1 - d0, h - 8);
      strap(d0 + 14, 6, d0 + 14, h - 6, 12);
      strap(d1 - 14, 6, d1 - 14, h - 6, 12);
      for (const y of [h * 0.25, h * 0.75]) strap(d0 + 10, y, d1 - 10, y, 10);
      // Diagonal braces each side of the door, and a stanchion between.
      for (const [a, b] of [
        [60, d0 - 30],
        [w - 60, d1 + 30],
      ] as const) {
        strap(a, h - 10, b, 10, 12);
        strap((a + b) / 2, 0, (a + b) / 2, h, 12);
      }
    }),
  );

/**
 * Rescale a box's UVs so each face spans a whole number of tiles of about
 * the given size (at least one), or exactly its size in tiles if `snap` is off.
 * BoxGeometry lays its faces +x, −x, +y, −y, +z, −z, four corners each.
 */
export function scaleBoxUVs(g: THREE.BoxGeometry, tile: [number, number], snap = true): THREE.BoxGeometry {
  const { width: l, height: h, depth: w } = g.parameters;
  const faces: Array<[number, number]> = [[w, h], [w, h], [l, w], [l, w], [l, h], [l, h]];
  const n = (size: number, t: number) => (snap ? Math.max(1, Math.round(size / t)) : size / t);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const [fu, fv] = faces[Math.floor(i / 4)]!;
    uv.setXY(i, uv.getX(i) * n(fu, tile[0]), uv.getY(i) * n(fv, tile[1]));
  }
  return g;
}

/**
 * Rescale a shape or extrusion's UVs (which are its shape coordinates, in
 * metres) to whole tiles over its extent, so seams fall on its edges.
 */
export function scaleShapeUVs(g: THREE.BufferGeometry, tile: [number, number]): THREE.BufferGeometry {
  const uv = g.getAttribute('uv');
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    u0 = Math.min(u0, uv.getX(i));
    u1 = Math.max(u1, uv.getX(i));
    v0 = Math.min(v0, uv.getY(i));
    v1 = Math.max(v1, uv.getY(i));
  }
  const nu = Math.max(1, Math.round((u1 - u0) / tile[0]));
  const nv = Math.max(1, Math.round((v1 - v0) / tile[1]));
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, ((uv.getX(i) - u0) / Math.max(1e-6, u1 - u0)) * nu, ((uv.getY(i) - v0) / Math.max(1e-6, v1 - v0)) * nv);
  }
  return g;
}

/** Cylinder UVs: once round, and a whole number of tiles along its length (v). */
export function scaleCylinderUVs(g: THREE.CylinderGeometry, tile: number): THREE.CylinderGeometry {
  const n = Math.max(1, Math.round(g.parameters.height / tile));
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * n);
  return g;
}
