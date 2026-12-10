import * as THREE from 'three/webgpu';

/**
 * Liveries and lettering, painted on canvases:
 *
 * - private-owner wagons in their owners' colours, the name in big shaded
 *   letters across the top planks, the home town beneath, the number and
 *   the load ("12 T") low down either side of the door;
 * - LMS wagons and brake vans in goods grey, lettered small;
 * - engines with "LMS" in gold, shaded red, on the tank sides, the number
 *   on the bunker, and a cast number plate on the smokebox door; the
 *   passenger engine lined out in red;
 * - coaches with "LMS" and the coach's number along the lower panels.
 *
 * Owners and numbers come from the vehicle's label: "Ashworth Coal Co. 112"
 * is owner "Ashworth Coal Co.", number "112".
 */

export interface Label {
  owner: string;
  number: string;
  /** Owned by the railway itself. */
  railway: boolean;
}

export function parseLabel(label: string): Label {
  // A label made up for stock nobody named ("LMS 20T brake van #12"): the railway's, numbered at random.
  if (label.includes('#')) return { owner: 'LMS', number: String((hash(label) % 90000) + 200000), railway: true };
  const m = /^(.*?)\s*(\d+)\s*$/.exec(label);
  const owner = (m ? m[1]! : label).trim();
  const number = m ? m[2]! : String(hash(label) % 90000 + 10000);
  const railway = /^LMS\b/.test(owner) || owner === '';
  return { owner: railway ? 'LMS' : owner, number, railway };
}

/** A stable small hash of a string. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Towns for owners' home addresses: invented, in the manner of the north. */
const TOWNS = [
  'WHINFOLD',
  'CLAYBECK',
  'CRAGSWORTH',
  'HOLLINSEDGE',
  'BRACKENSHAW',
  'KIRKHAUGH',
  'ASHCLOUGH',
  'BLACKMOSS',
  'STONEBURN',
  'THORNHOLME',
  'MOSSBRIDGE',
  'COLDSTANLEY',
  'BRADFELL',
  'RUSHCLOUGH',
];

/** The owner's home town, the same every time for the same owner. */
export function townOf(owner: string): string {
  return TOWNS[hash(owner) % TOWNS.length]!;
}

/** Private owners' colours: body, lettering, shading. */
const PO_STYLES: Array<{ body: string; letters: string; shade: string }> = [
  { body: '#6e2a1c', letters: '#f1ece0', shade: '#111' }, // red oxide, white shaded black
  { body: '#1c1b1a', letters: '#f1ece0', shade: '#8b2a1e' }, // black, white shaded red
  { body: '#3c4f6b', letters: '#f1ece0', shade: '#111' }, // blue
  { body: '#7c6a4a', letters: '#151515', shade: '#e8e0c8' }, // brown, black shaded cream
  { body: '#2f4a33', letters: '#f0d27a', shade: '#111' }, // green, yellow
  { body: '#8a2420', letters: '#f0d27a', shade: '#111' }, // bright red, yellow
  { body: '#5a5550', letters: '#f1ece0', shade: '#111' }, // grey
];
const LMS_GREY = '#6f6b64';
const GOLD = '#d8b45a';
const GOLD_SHADE = '#7a1e16';

/** Painted text, squeezed to fit `width` and stretched by `sx` to undo the canvas's aspect. */
function letter(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, width: number, sx: number, fill: string, shade: string | null, font = 'Arial Black, Arial, sans-serif'): void {
  ctx.save();
  ctx.font = `bold ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const natural = ctx.measureText(text).width * sx;
  const squeeze = Math.min(1, width / natural);
  ctx.translate(x, y);
  ctx.scale(sx * squeeze, 1);
  if (shade) {
    ctx.fillStyle = shade;
    ctx.fillText(text, size * 0.06, size * 0.06);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** Weather the paint: soot and rust and the marks of loading. */
function weather(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  let s = seed || 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = rnd() < 0.7 ? `rgba(20,18,16,${0.05 + rnd() * 0.12})` : `rgba(110,60,30,${0.05 + rnd() * 0.1})`;
    const x = rnd() * w;
    const y = rnd() * h;
    ctx.fillRect(x, y, 4 + rnd() * 40, 2 + rnd() * 12);
  }
  // Grime gathers along the bottom.
  const g = ctx.createLinearGradient(0, h * 0.7, 0, h);
  g.addColorStop(0, 'rgba(25,22,18,0)');
  g.addColorStop(1, 'rgba(25,22,18,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h * 0.7, w, h * 0.3);
}

function texture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/**
 * An open wagon's side, `length` by `height` metres, as laid out by the
 * side's relief map (six planks, the door in the middle fifth).
 */
export function wagonSide(label: string, length: number, height: number, tons: number): THREE.CanvasTexture {
  const { owner, number, railway } = parseLabel(label);
  const w = 1024;
  const h = 256;
  const [canvas, ctx] = canvasOf(w, h);
  // Undo the stretch of a 4:1 canvas over the side's own proportions.
  const sx = h / height / (w / length);
  const plank = h / 6;
  if (railway) {
    ctx.fillStyle = LMS_GREY;
    ctx.fillRect(0, 0, w, h);
    weather(ctx, w, h, hash(label));
    letter(ctx, 'L M S', w * 0.2, plank * 4.5, plank * 0.85, w * 0.25, sx, '#efeae0', null, 'Arial, sans-serif');
    letter(ctx, number, w * 0.2, plank * 5.4, plank * 0.6, w * 0.25, sx, '#efeae0', null, 'Arial, sans-serif');
    letter(ctx, `${tons} T`, w * 0.82, plank * 5.4, plank * 0.6, w * 0.2, sx, '#efeae0', null, 'Arial, sans-serif');
  } else {
    const style = PO_STYLES[hash(owner) % PO_STYLES.length]!;
    ctx.fillStyle = style.body;
    ctx.fillRect(0, 0, w, h);
    weather(ctx, w, h, hash(label));
    letter(ctx, owner.toUpperCase(), w / 2, plank * 1.15, plank * 1.55, w * 0.9, sx, style.letters, style.shade);
    letter(ctx, townOf(owner), w / 2, plank * 3.0, plank * 0.95, w * 0.45, sx, style.letters, style.shade);
    letter(ctx, `No. ${number}`, w * 0.2, plank * 4.6, plank * 0.8, w * 0.28, sx, style.letters, style.shade);
    letter(ctx, `${tons} TONS`, w * 0.8, plank * 4.6, plank * 0.8, w * 0.28, sx, style.letters, style.shade);
  }
  return texture(canvas);
}

/** The body colour behind a wagon's lettering, for its ends and floor. */
export function wagonColour(label: string): number {
  const { owner, railway } = parseLabel(label);
  return new THREE.Color(railway ? LMS_GREY : PO_STYLES[hash(owner) % PO_STYLES.length]!.body).getHex();
}

/** Lettering for a brake van's side, transparent between the letters. */
export function vanLettering(label: string, length: number, height: number, tons: number): THREE.CanvasTexture {
  const { number } = parseLabel(label);
  const w = 1024;
  const h = 512;
  const [canvas, ctx] = canvasOf(w, h);
  const sx = h / height / (w / length);
  letter(ctx, 'L M S', w * 0.22, h * 0.78, h * 0.09, w * 0.3, sx, '#efeae0', null, 'Arial, sans-serif');
  letter(ctx, number, w * 0.78, h * 0.78, h * 0.08, w * 0.3, sx, '#efeae0', null, 'Arial, sans-serif');
  letter(ctx, `${tons} T`, w * 0.78, h * 0.88, h * 0.06, w * 0.2, sx, '#efeae0', null, 'Arial, sans-serif');
  return texture(canvas);
}

/**
 * Lettering for an engine's side panel (a tank side or a bunker side),
 * `length` by `height` metres: `text` in gold shaded red, letters `size`
 * metres high; lined out in red, inset `lining` metres, if asked.
 */
export function engineLettering(text: string, length: number, height: number, size: number, lining: number | null): THREE.CanvasTexture {
  const ppm = 256;
  const w = Math.round(length * ppm);
  const h = Math.round(height * ppm);
  const [canvas, ctx] = canvasOf(w, h);
  if (lining !== null) {
    const i = lining * ppm;
    const r = 0.12 * ppm;
    ctx.strokeStyle = '#a3271c';
    ctx.lineWidth = 0.025 * ppm;
    ctx.beginPath();
    ctx.roundRect(i, i, w - 2 * i, h - 2 * i, r);
    ctx.stroke();
  }
  // Spaced out, as the LMS painted them.
  const spaced = /^[A-Z]+$/.test(text) ? text.split('').join(' ') : text;
  letter(ctx, spaced, w / 2, h / 2, size * ppm, w * 0.9, 1, GOLD, GOLD_SHADE, 'Arial, sans-serif');
  return texture(canvas);
}

/** The cast plate on the smokebox door: raised white figures and rim on black. */
export function smokeboxPlate(number: string): THREE.CanvasTexture {
  const [canvas, ctx] = canvasOf(256, 96);
  ctx.fillStyle = '#121212';
  ctx.beginPath();
  ctx.roundRect(2, 2, 252, 92, 10);
  ctx.fill();
  ctx.strokeStyle = '#d9d4c8';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 80, 8);
  ctx.stroke();
  letter(ctx, number, 128, 50, 62, 220, 1, '#e6e1d4', null, 'Arial, sans-serif');
  return texture(canvas);
}

/**
 * A coach side's lettering, over the painted side: "LMS" in gold in the
 * middle of the lower panels, the coach's number towards each end, and the
 * class on each door (`doors`: their centres, as fractions from the left).
 */
export function coachLettering(label: string, length: number, height: number, doors: number[]): THREE.CanvasTexture {
  const { number } = parseLabel(label);
  const w = 1024;
  const h = 160;
  const [canvas, ctx] = canvasOf(w, h);
  const sx = h / height / (w / length);
  letter(ctx, 'L M S', w / 2, h * 0.84, h * 0.12, w * 0.12, sx, GOLD, GOLD_SHADE, 'Georgia, serif');
  for (const x of [w * 0.09, w * 0.91]) letter(ctx, number, x, h * 0.86, h * 0.09, w * 0.1, sx, GOLD, null, 'Georgia, serif');
  // The class on every passenger door, in the lower panel.
  for (const u of doors) letter(ctx, '3', u * w, h * 0.66, h * 0.1, w * 0.03, sx, GOLD, GOLD_SHADE, 'Georgia, serif');
  return texture(canvas);
}
