import * as THREE from 'three/webgpu';
import { QUALITY } from './quality';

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
 * - coaches with "LMS" and the coach's number along the lower panels;
 * - tender engines with "LMS" on the tender and the number on the cab
 *   side, the named ones with cast nameplates; Royal Scots and Jubilees
 *   in crimson lake lined yellow and black, Black Fives lined red;
 * - covered vans and cattle wagons in goods grey, the cattle wagons'
 *   lower planks limewashed; containers and passenger-rated vans in
 *   crimson lake, the vans panelled and lined like the coaches.
 *
 * Owners and numbers come from the vehicle's label: "Ashworth Coal Co. 112"
 * is owner "Ashworth Coal Co.", number "112".
 */

export interface Label {
  owner: string;
  number: string;
  /** Owned by the railway itself. */
  railway: boolean;
  /** An engine's name, if it carries one. */
  name?: string;
}

export function parseLabel(label: string): Label {
  // A label made up for stock nobody named ("LMS 20T brake van #12"): the railway's, numbered at random.
  if (label.includes('#')) return { owner: label.startsWith('GWR') ? 'GWR' : 'LMS', number: String((hash(label) % 90000) + 200000), railway: true };
  // A named engine: "LMS 5552 Silver Jubilee".
  const named = /^(LMS|GWR) (\d+) (.*[^\d\s].*)$/.exec(label);
  if (named) return { owner: named[1]!, number: named[2]!, railway: true, name: named[3]!.trim() };
  const m = /^(.*?)\s*(\d+)\s*$/.exec(label);
  const owner = (m ? m[1]! : label).trim();
  const number = m ? m[2]! : String(hash(label) % 90000 + 10000);
  const railway = /^(LMS|GWR)\b/.test(owner) || owner === '';
  return { owner: railway ? (owner.startsWith('GWR') ? 'GWR' : 'LMS') : owner, number, railway };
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
/** The Great Western's: darker, and bluer. */
const GWR_GREY = '#4b4f50';
/** A railway's goods stock is in its own grey. */
const greyOf = (owner: string) => (owner === 'GWR' ? GWR_GREY : LMS_GREY);
/** What it's lettered with: small, or the Great Western's two big letters apart on the side. */
function goodsInitials(ctx: CanvasRenderingContext2D, owner: string, w: number, y: number, size: number, sx: number, ink: string): void {
  if (owner === 'GWR') {
    // (Across, by as much as the panel's drawn out in the canvas.)
    letter(ctx, 'G', w * 0.2, y, size * 1.7, w * 0.25, 1 / sx, ink, null, 'Arial, sans-serif');
    letter(ctx, 'W', w * 0.8, y, size * 1.7, w * 0.25, 1 / sx, ink, null, 'Arial, sans-serif');
  } else letter(ctx, 'L M S', w * 0.2, y, size, w * 0.25, sx, ink, null, 'Arial, sans-serif');
}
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
  // Painted in the same terms whatever its size.
  const k = QUALITY.lettering;
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  return [c, ctx];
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
    ctx.fillStyle = greyOf(owner);
    ctx.fillRect(0, 0, w, h);
    weather(ctx, w, h, hash(label));
    goodsInitials(ctx, owner, w, plank * (owner === 'GWR' ? 2.6 : 4.5), plank * (owner === 'GWR' ? 1.3 : 0.85), sx, '#efeae0');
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
  return new THREE.Color(railway ? greyOf(owner) : PO_STYLES[hash(owner) % PO_STYLES.length]!.body).getHex();
}

/** Lettering for a brake van's side, transparent between the letters. */
export function vanLettering(label: string, length: number, height: number, tons: number): THREE.CanvasTexture {
  const { number, owner } = parseLabel(label);
  const w = 1024;
  const h = 512;
  const [canvas, ctx] = canvasOf(w, h);
  const sx = h / height / (w / length);
  if (owner === 'GWR') goodsInitials(ctx, owner, w, h * 0.42, h * 0.13, sx, '#efeae0');
  else letter(ctx, 'L M S', w * 0.22, h * 0.78, h * 0.09, w * 0.3, sx, '#efeae0', null, 'Arial, sans-serif');
  letter(ctx, number, w * 0.78, h * 0.78, h * 0.08, w * 0.3, sx, '#efeae0', null, 'Arial, sans-serif');
  letter(ctx, `${tons} T`, w * 0.78, h * 0.88, h * 0.06, w * 0.2, sx, '#efeae0', null, 'Arial, sans-serif');
  return texture(canvas);
}

/**
 * Lettering for an engine's side panel (a tank side or a bunker side),
 * `length` by `height` metres: `text` in gold shaded red, letters `size`
 * metres high; lined out in red, inset `lining` metres, if asked.
 */
export function engineLettering(text: string, length: number, height: number, size: number, lining: number | null, liningStyle: EngineLining = 'red'): THREE.CanvasTexture {
  const ppm = 256;
  const w = Math.round(length * ppm);
  const h = Math.round(height * ppm);
  const [canvas, ctx] = canvasOf(w, h);
  if (lining !== null) {
    const i = lining * ppm;
    const r = 0.12 * ppm;
    const line = (colour: string, width: number, inset: number) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * ppm;
      ctx.beginPath();
      ctx.roundRect(i + inset * ppm, i + inset * ppm, w - 2 * (i + inset * ppm), h - 2 * (i + inset * ppm), Math.max(4, r - inset * ppm));
      ctx.stroke();
    };
    if (liningStyle === 'red') line('#a3271c', 0.025, 0);
    else if (liningStyle === 'green') {
      // The Great Western's: a black band edged in orange.
      line('#c8702a', 0.012, -0.022);
      line('#0d0f0c', 0.03, 0);
      line('#c8702a', 0.012, 0.022);
    }
    else {
      // Crimson lake's lining: a black band edged in yellow.
      line('#d8b45a', 0.012, -0.02);
      line('#111', 0.025, 0);
      line('#d8b45a', 0.012, 0.02);
    }
  }
  // Spaced out, as the LMS painted them.
  const spaced = /^[A-Z]+$/.test(text) ? text.split('').join(' ') : text;
  letter(ctx, spaced, w / 2, h / 2, size * ppm, w * 0.9, 1, GOLD, GOLD_SHADE, text === 'GREAT WESTERN' ? 'Rockwell, Georgia, serif' : 'Arial, sans-serif');
  return texture(canvas);
}

/** A Great Western engine's number, cast in brass on the cab side: raised figures and rim on black. */
export function cabNumberPlate(number: string): THREE.CanvasTexture {
  const [canvas, ctx] = canvasOf(256, 104);
  ctx.fillStyle = '#c39a43';
  ctx.fillRect(0, 0, 256, 104);
  ctx.fillStyle = '#12110f';
  ctx.fillRect(9, 9, 238, 86);
  letter(ctx, number, 128, 56, 78, 220, 1, '#e0c068', '#4a3a18', 'Rockwell, Georgia, serif');
  return texture(canvas);
}

/** How an engine is lined out: in red on black, yellow and black on crimson lake, or orange and black on green. */
export type EngineLining = 'red' | 'crimson' | 'green';

/**
 * A cast nameplate, `length` by `height` metres: raised brass letters and
 * rim on a black (or, on a crimson engine, red) ground.
 */
export function namePlate(name: string, length: number, height: number, ground = '#151312'): THREE.CanvasTexture {
  const ppm = 320;
  const w = Math.round(length * ppm);
  const h = Math.round(height * ppm);
  const [canvas, ctx] = canvasOf(w, h);
  ctx.fillStyle = '#b8943f';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ground;
  ctx.fillRect(h * 0.1, h * 0.1, w - h * 0.2, h * 0.8);
  letter(ctx, name.toUpperCase(), w / 2, h * 0.54, h * 0.62, w - h * 0.4, 1, '#e0c068', '#4a3a18', 'Georgia, serif');
  return texture(canvas);
}

/**
 * A covered van's or a cattle wagon's side, `length` by `height` metres,
 * laid out as the open wagon's relief map (planks, the doors in the
 * middle fifth, strapping): goods grey, lettered small. A cattle wagon's
 * side is its lower, close-boarded part, limewashed against disease.
 */
export function goodsVanSide(label: string, length: number, height: number, tons: number, cattle = false): THREE.CanvasTexture {
  const { number, owner } = parseLabel(label);
  const w = 1024;
  const h = 256;
  const [canvas, ctx] = canvasOf(w, h);
  const sx = h / height / (w / length);
  ctx.fillStyle = greyOf(owner);
  ctx.fillRect(0, 0, w, h);
  weather(ctx, w, h, hash(label));
  if (cattle) {
    // Limewash slopped over the boards: a wash thickest low down, with
    // a few uneven runs and splashes above it, softened as by rain.
    let r = hash(label) || 1;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    ctx.save();
    ctx.filter = 'blur(3px)';
    const wash = ctx.createLinearGradient(0, h * 0.35, 0, h);
    wash.addColorStop(0, 'rgba(226,222,208,0)');
    wash.addColorStop(0.5, 'rgba(226,222,208,0.35)');
    wash.addColorStop(1, 'rgba(230,226,212,0.7)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = `rgba(226,222,208,${0.12 + rnd() * 0.25})`;
      const x = rnd() * w;
      const top = h * (0.2 + rnd() * rnd() * 0.6);
      const width = 3 + rnd() * rnd() * 40;
      ctx.beginPath();
      ctx.ellipse(x, (top + h) / 2, width / 2, (h - top) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  const ink = cattle ? '#1d1b19' : '#efeae0';
  goodsInitials(ctx, owner, w, h * 0.3, h * 0.2, sx, ink);
  // The name it was telegraphed by.
  if (owner === 'GWR') letter(ctx, cattle ? 'MEX' : 'MINK', w * 0.82, h * 0.58, h * 0.1, w * 0.2, sx, ink, null, 'Arial, sans-serif');
  letter(ctx, number, w * 0.2, h * 0.75, h * 0.14, w * 0.25, sx, ink, null, 'Arial, sans-serif');
  letter(ctx, `${tons} T`, w * 0.82, h * 0.75, h * 0.14, w * 0.2, sx, ink, null, 'Arial, sans-serif');
  return texture(canvas);
}

/** What a passenger-rated van is, for its side's layout. */
export type ParcelsVan = 'fish' | 'siphon' | 'six-wheel' | 'bogie';

/**
 * A passenger-rated van's side, `length` by `height` metres, from its
 * front end at the left: crimson lake panelled and lined like the
 * coaches, "LMS" and the number in gold. A fish van has louvres at each
 * end and its doors in the middle; a brake van has pairs of double doors
 * and the guard's door and windows, in the middle of a bogie van and at
 * one end of a six-wheeler. A Great Western brake is chocolate and cream; its
 * fish van and its Siphon, slatted from end to end, brown all over. Lit, it shows only the guard's lamp.
 */
export function passengerVanSide(kind: ParcelsVan, label: string, length: number, height: number, lit = false): THREE.CanvasTexture {
  const { number, owner } = parseLabel(label);
  const swindon = owner === 'GWR';
  const brown = swindon && (kind === 'fish' || kind === 'siphon');
  const w = 1024;
  const h = Math.round((w * height) / length);
  const [canvas, ctx] = canvasOf(w, Math.max(64, h));
  const H = canvas.height;
  const ppm = w / length;
  const paint = (c: string) => (lit ? '#000' : c);
  ctx.fillStyle = paint(swindon ? '#4a2a1a' : '#6b1c1a');
  ctx.fillRect(0, 0, w, H);
  if (swindon && !brown) {
    ctx.fillStyle = paint('#d9c79a');
    ctx.fillRect(0, H * 0.09, w, H * 0.39);
  }
  if (!lit) weather(ctx, w, H, hash(label));
  const panel = (x0: number, x1: number, y0: number, y1: number) => {
    if (lit) return;
    ctx.strokeStyle = '#2a0b09';
    ctx.lineWidth = 3;
    ctx.strokeRect(x0 * ppm, y0 * H, (x1 - x0) * ppm, (y1 - y0) * H);
    ctx.strokeStyle = 'rgba(255,190,150,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 * ppm + 2, y0 * H + 2, (x1 - x0) * ppm - 4, (y1 - y0) * H - 4);
  };
  const door = (x: number, width: number) => panel(x, x + width, 0.06, 0.95);
  const window = (x: number, width: number, glow = '#ffd79a') => {
    ctx.fillStyle = lit ? glow : '#24282b';
    ctx.fillRect(x * ppm, H * 0.16, width * ppm, H * 0.28);
  };
  if (kind === 'siphon') {
    // Slats all along, with gaps to let the air through, between the posts; two pairs of doors.
    const doors = [length * 0.25, length * 0.75];
    for (let y = 0.1; y < 0.9; y += 0.075) {
      ctx.fillStyle = paint('#160d08');
      ctx.fillRect(0.15 * ppm, y * H, w - 0.3 * ppm, H * 0.03);
    }
    ctx.fillStyle = paint('#4a2a1a');
    for (let x = 0; x <= length; x += length / 10) ctx.fillRect(x * ppm - 5, 0, 10, H);
    for (const x of doors) {
      door(x - 0.72, 0.7);
      door(x + 0.02, 0.7);
    }
    // A plain board to letter.
    ctx.fillRect(w * 0.32, H * 0.58, w * 0.36, H * 0.24);
  } else if (kind === 'fish') {
    // Louvres at each end, the doors in the middle.
    for (const x0 of [0.25, length - 2.25]) {
      for (let y = 0.1; y < 0.88; y += 0.06) {
        ctx.fillStyle = paint(swindon ? '#22120a' : '#3a0f0d');
        ctx.fillRect(x0 * ppm, y * H, 2 * ppm, H * 0.025);
      }
    }
    door(length / 2 - 1.2, 1.15);
    door(length / 2 + 0.05, 1.15);
    for (let x = 2.5; x < length - 2.5; x += 1.2) if (Math.abs(x - length / 2) > 1.4) panel(x, x + 1.1, 0.1, 0.9);
  } else {
    const guard = kind === 'bogie' ? length / 2 - 1 : length - 2.6;
    // The guard's door, his windows each side of it, and the van's double doors along the rest.
    door(guard + 0.6, 0.7);
    window(guard + 0.1, 0.4, '#a77a44');
    window(guard + 1.4, 0.4, '#a77a44');
    const doubles = kind === 'bogie' ? [2.4, 6.4, length - 7.6, length - 3.6] : [2.0, 5.2];
    for (const x of doubles) {
      door(x, 0.65);
      door(x + 0.7, 0.65);
    }
    for (let x = 0.3; x < length - 0.6; x += 0.9) {
      const clear = [guard, ...doubles].every((d) => x + 0.85 < d - 0.05 || x > d + (d === guard ? 2.0 : 1.45));
      if (clear) panel(x, x + 0.8, 0.5, 0.92);
    }
  }
  if (!lit) {
    // The waist and cantrail lines, gold edged black.
    if (!brown) for (const y of [0.09, 0.48]) {
      ctx.fillStyle = '#111';
      ctx.fillRect(0, y * H - 2, w, 5);
      ctx.fillStyle = GOLD;
      ctx.fillRect(0, y * H, w, 2);
    }
    const sx = 1;
    const size = H * 0.13;
    letter(ctx, swindon ? 'G W R' : 'L M S', w * (kind === 'fish' ? 0.32 : kind === 'siphon' ? 0.42 : 0.5), H * 0.7, size, w * 0.12, sx, GOLD, GOLD_SHADE, 'Georgia, serif');
    letter(ctx, number, w * (kind === 'fish' ? 0.68 : kind === 'siphon' ? 0.58 : 0.12), H * 0.7, size * 0.8, w * 0.1, sx, GOLD, null, 'Georgia, serif');
    if (kind === 'fish') letter(ctx, 'FISH', w * 0.5, H * 0.3, size * 0.7, w * 0.1, sx, GOLD, null, 'Georgia, serif');
  }
  return texture(canvas);
}

/**
 * A door-to-door container's side, `length` by `height` metres: crimson
 * lake, planked and ribbed, "LMS" and the slogan, the number and the
 * container's type in the corner.
 */
export function containerSide(label: string, length: number, height: number): THREE.CanvasTexture {
  const { number } = parseLabel(label);
  const w = 512;
  const h = Math.round((w * height) / length);
  const [canvas, ctx] = canvasOf(w, h);
  ctx.fillStyle = '#6b1c1a';
  ctx.fillRect(0, 0, w, h);
  weather(ctx, w, h, hash(label));
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 0; x < w; x += w / 6) ctx.fillRect(x, 0, 4, h);
  ctx.fillRect(0, 0, w, 5);
  ctx.fillRect(0, h - 5, w, 5);
  letter(ctx, 'L M S', w / 2, h * 0.33, h * 0.24, w * 0.5, 1, '#efeae0', null, 'Arial, sans-serif');
  letter(ctx, 'DOOR TO DOOR', w / 2, h * 0.62, h * 0.12, w * 0.6, 1, '#efeae0', null, 'Arial, sans-serif');
  letter(ctx, `BD ${number}`, w * 0.82, h * 0.86, h * 0.08, w * 0.25, 1, '#efeae0', null, 'Arial, sans-serif');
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
  const { number, owner } = parseLabel(label);
  const w = 1024;
  const h = 160;
  const [canvas, ctx] = canvasOf(w, h);
  const sx = h / height / (w / length);
  if (owner === 'GWR') letter(ctx, 'GREAT WESTERN', w / 2, h * 0.84, h * 0.11, w * 0.2, sx, GOLD, null, 'Rockwell, Georgia, serif');
  else letter(ctx, 'L M S', w / 2, h * 0.84, h * 0.12, w * 0.12, sx, GOLD, GOLD_SHADE, 'Georgia, serif');
  const painted = owner === 'GWR' ? number.slice(-4).replace(/^0+/, '') : number;
  for (const x of [w * 0.09, w * 0.91]) letter(ctx, painted, x, h * 0.86, h * 0.09, w * 0.1, sx, GOLD, null, 'Georgia, serif');
  // The class on every passenger door, in the lower panel.
  for (const u of doors) letter(ctx, '3', u * w, h * 0.66, h * 0.1, w * 0.03, sx, GOLD, GOLD_SHADE, 'Georgia, serif');
  return texture(canvas);
}

/** The kinds of works that keep an engine (as `IndustrialOwner` in the simulation). */
export type WorksKindName = 'colliery' | 'powerStation' | 'brickworks' | 'quarry' | 'steelworks' | 'docks';

/**
 * A works engine's paint: the body colour (for the materials), the lining
 * round the tank's panel and the colours of the letters and their shading.
 */
export interface WorksLivery {
  body: number;
  lining: string;
  letters: string;
  shade: string;
}

/**
 * The colours each kind of works chose from: the collieries in deep greens,
 * maroon or lined black, the corporation power stations in a brighter green
 * or blue, the brickworks in a red to hide their own dust, the quarries in
 * green or grey, the dock companies in blue, red or green. Each works keeps to one, the same every time.
 */
const WORKS_LIVERIES: Record<WorksKindName, WorksLivery[]> = {
  colliery: [
    { body: 0x1e3a24, lining: '#a3271c', letters: '#d8b45a', shade: '#2a1410' },
    { body: 0x4a1b17, lining: '#d8b45a', letters: '#e6d6a0', shade: '#1d0d0b' },
    { body: 0x161514, lining: '#a3271c', letters: '#d9c38a', shade: '#5a1a12' },
  ],
  powerStation: [
    { body: 0x2f5a30, lining: '#141414', letters: '#ece4cc', shade: '#141414' },
    { body: 0x22364e, lining: '#d9d2c0', letters: '#e8e0c8', shade: '#0e1622' },
  ],
  brickworks: [
    { body: 0x6c2a1b, lining: '#141414', letters: '#e3cf8a', shade: '#1a0c08' },
    { body: 0x26402a, lining: '#c8b070', letters: '#e3cf8a', shade: '#10180f' },
  ],
  steelworks: [
    { body: 0x1b2a44, lining: '#b8402c', letters: '#e3cf8a', shade: '#0a101c' },
    { body: 0x3c1a18, lining: '#d8b45a', letters: '#ece4cc', shade: '#140808' },
  ],
  quarry: [
    { body: 0x35502f, lining: '#d8b45a', letters: '#e3cf8a', shade: '#141a10' },
    { body: 0x3a4652, lining: '#a3271c', letters: '#ece4cc', shade: '#141a20' },
  ],
  docks: [
    { body: 0x1f3550, lining: '#ece4cc', letters: '#ece4cc', shade: '#0c1520' },
    { body: 0x5a1f1a, lining: '#141414', letters: '#e3cf8a', shade: '#1d0d0b' },
    { body: 0x23402f, lining: '#a3271c', letters: '#d8b45a', shade: '#0f1a12' },
  ],
};

/** The livery of the works named `works`, of kind `kind`. */
export function worksLivery(kind: WorksKindName, works: string): WorksLivery {
  const list = WORKS_LIVERIES[kind];
  return list[hash(works) % list.length]!;
}

/**
 * A works engine's saddle tank side, `length` by `height` metres: a lined
 * panel with the works's name across it in shaded serif letters and the
 * engine's number beneath, "HOLLINWOOD COLLIERY" over "No. 2".
 */
export function worksTankSide(works: string, number: number, length: number, height: number, l: WorksLivery): THREE.CanvasTexture {
  const ppm = 256;
  const w = Math.round(length * ppm);
  const h = Math.round(height * ppm);
  const [canvas, ctx] = canvasOf(w, h);
  const inset = 0.05 * ppm;
  ctx.strokeStyle = l.lining;
  ctx.lineWidth = 0.025 * ppm;
  ctx.beginPath();
  ctx.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, 0.1 * ppm);
  ctx.stroke();
  letter(ctx, works.toUpperCase(), w / 2, h * 0.36, h * 0.27, w * 0.86, 1, l.letters, l.shade, 'Georgia, serif');
  letter(ctx, `No. ${number}`, w / 2, h * 0.72, h * 0.24, w * 0.4, 1, l.letters, l.shade, 'Georgia, serif');
  return texture(canvas);
}
