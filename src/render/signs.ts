import * as THREE from 'three/webgpu';
import { SIGN_VARIANTS, type SignKind } from '../world';

/**
 * Painted ground-floor fronts, all in one atlas: shops with their fascias
 * and windows, pubs in glazed tiles under the brewer's name, picture
 * houses, theatres, working men's clubs, village halls, and the public baths. A second atlas, the
 * same layout, marks the glass that's lit after dark.
 */

const SHOPS = [
  ['CO-OPERATIVE SOCIETY', 'GROCERY'],
  ['J. HOLT', 'FAMILY BUTCHER'],
  ['NEWSAGENT', 'TOBACCONIST'],
  ['A. GREENHALGH', 'TRIPE DEALER'],
  ['BOOTS', 'CHEMIST'],
  ['FISH & CHIPS', 'SUPPERS'],
  ['PAWNBROKER', 'LOANS'],
  ['E. CROMPTON', 'DRAPER'],
  ['IRONMONGER', 'HOUSEHOLD'],
  ['BAKER', 'CONFECTIONER'],
  ['GREENGROCER', 'FRUITERER'],
  ['HAIRDRESSER', 'BARBER'],
] as const;
const PUBS = ['THE RAILWAY', 'THE CROWN', "THE BULL'S HEAD", 'THE GRAPES', 'THE PACKET', 'THE WHEATSHEAF', 'THE ROYAL OAK', 'THE ENGINE'] as const;
const BREWERS = ['WILSONS ALES', 'GROVES & WHITNALL', 'HYDES ANVIL ALES', "TETLEY'S"] as const;
const CINEMAS = ['PICTURE HOUSE', 'PALACE', 'EMPIRE', 'ELECTRIC THEATRE'] as const;
const CLUBS = ["WORKING MEN'S CLUB", 'CONSERVATIVE CLUB', 'LABOUR CLUB', 'BRITISH LEGION'] as const;
const BATHS = ['PUBLIC BATHS', 'BATHS & WASH HOUSE', 'SLIPPER BATHS', 'MUNICIPAL BATHS'] as const;

const THEATRES = ['THEATRE ROYAL', 'HIPPODROME', 'GRAND THEATRE', 'PALACE OF VARIETIES'] as const;
const HALLS = ['VILLAGE HALL', 'PARISH HALL', 'INSTITUTE', 'READING ROOM'] as const;

const ORDER: SignKind[] = ['shop', 'pub', 'cinema', 'club', 'baths', 'theatre', 'hall'];
const COLUMNS = 4;
const CELL = { w: 512, h: 256 };

/** Where a sign's cell is in the atlas: [u0, v0, u1, v1]. */
export function signUV(kind: SignKind, variant: number): [number, number, number, number] {
  let index = 0;
  for (const k of ORDER) {
    if (k === kind) break;
    index += SIGN_VARIANTS[k];
  }
  index += variant % SIGN_VARIANTS[kind];
  const rows = Math.ceil(total() / COLUMNS);
  const col = index % COLUMNS;
  const row = Math.floor(index / COLUMNS);
  return [col / COLUMNS, 1 - (row + 1) / rows, (col + 1) / COLUMNS, 1 - row / rows];
}

const total = () => ORDER.reduce((n, k) => n + SIGN_VARIANTS[k], 0);

function text(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, width: number, fill: string, font = 'Georgia, serif'): void {
  ctx.save();
  ctx.font = `bold ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(t).width;
  ctx.translate(x, y);
  ctx.scale(Math.min(1, width / w), 1);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillText(t, 2, 2);
  ctx.fillStyle = fill;
  ctx.fillText(t, 0, 0);
  ctx.restore();
}

/** A window of small panes with something on display behind. */
function window(ctx: CanvasRenderingContext2D, lit: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, goods: boolean, frosted = false): void {
  ctx.fillStyle = frosted ? '#5a5f5c' : '#1c2124';
  ctx.fillRect(x, y, w, h);
  lit.fillStyle = frosted ? 'rgb(200,190,170)' : 'rgb(255,240,210)';
  lit.fillRect(x, y, w, h);
  if (goods) {
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `hsl(${Math.random() * 360},25%,${25 + Math.random() * 25}%)`;
      ctx.fillRect(x + 4 + Math.random() * (w - 16), y + h * (0.35 + Math.random() * 0.55), 6 + Math.random() * 10, 6 + Math.random() * 12);
    }
  }
  ctx.strokeStyle = '#d8d0bc';
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 1; i < 3; i++) {
    ctx.moveTo(x + (w * i) / 3, y);
    ctx.lineTo(x + (w * i) / 3, y + h * 0.3);
  }
  ctx.moveTo(x, y + h * 0.3);
  ctx.lineTo(x + w, y + h * 0.3);
  ctx.stroke();
}

function door(ctx: CanvasRenderingContext2D, lit: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colour: string): void {
  ctx.fillStyle = colour;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#1c2124';
  ctx.fillRect(x + w * 0.15, y + h * 0.08, w * 0.7, h * 0.4);
  lit.fillStyle = 'rgb(200,180,140)';
  lit.fillRect(x + w * 0.15, y + h * 0.08, w * 0.7, h * 0.4);
}

let atlas: { map: THREE.CanvasTexture; lit: THREE.CanvasTexture } | null = null;

export function signAtlas(): { map: THREE.CanvasTexture; lit: THREE.CanvasTexture } {
  if (atlas) return atlas;
  const rows = Math.ceil(total() / COLUMNS);
  const make = () => {
    const c = document.createElement('canvas');
    c.width = COLUMNS * CELL.w;
    c.height = rows * CELL.h;
    return c;
  };
  const colourCanvas = make();
  const litCanvas = make();
  const ctx = colourCanvas.getContext('2d')!;
  const lit = litCanvas.getContext('2d')!;
  lit.fillStyle = 'black';
  lit.fillRect(0, 0, litCanvas.width, litCanvas.height);
  const paints = ['#1f3a2a', '#4a1a18', '#1c2a44', '#3a2a1c', '#141414', '#5a4a1c'];
  let index = 0;
  const cell = (draw: (w: number, h: number) => void) => {
    const col = index % COLUMNS;
    const row = Math.floor(index / COLUMNS);
    for (const c of [ctx, lit]) {
      c.save();
      c.translate(col * CELL.w, row * CELL.h);
      c.beginPath();
      c.rect(0, 0, CELL.w, CELL.h);
      c.clip();
    }
    draw(CELL.w, CELL.h);
    ctx.restore();
    lit.restore();
    index++;
  };
  SHOPS.forEach(([name, trade], i) => {
    cell((w, h) => {
      const paint = paints[i % paints.length]!;
      ctx.fillStyle = paint;
      ctx.fillRect(0, 0, w, h);
      // The fascia, with the shopkeeper's name in gilt.
      ctx.fillStyle = '#121212';
      ctx.fillRect(8, 6, w - 16, h * 0.22);
      text(ctx, name, w / 2, 6 + h * 0.11, h * 0.14, w - 40, '#e2c178');
      window(ctx, lit, 14, h * 0.32, w * 0.62, h * 0.52, true);
      door(ctx, lit, w * 0.72, h * 0.32, w * 0.2, h * 0.68, paint);
      // The stallriser below the window, and the trade on a board above the door.
      ctx.fillStyle = '#2a2420';
      ctx.fillRect(14, h * 0.84, w * 0.62, h * 0.16);
      text(ctx, trade, w * 0.82, h * 0.27, h * 0.05, w * 0.22, '#e8e0cc', 'Arial, sans-serif');
    });
  });
  PUBS.forEach((name, i) => {
    cell((w, h) => {
      // Glazed tiles, brown or green, over the ground floor.
      ctx.fillStyle = i % 2 ? '#2e3a2a' : '#4a2e1e';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 14) for (let x = (y / 14) % 2 ? 0 : 10; x < w; x += 20) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, y, 18, 12);
      }
      ctx.fillStyle = '#101010';
      ctx.fillRect(6, 6, w - 12, h * 0.24);
      text(ctx, name, w / 2, 6 + h * 0.08, h * 0.1, w - 40, '#efe6d0');
      text(ctx, BREWERS[i % BREWERS.length]!, w / 2, 6 + h * 0.18, h * 0.06, w - 80, '#e2c178', 'Arial, sans-serif');
      window(ctx, lit, 18, h * 0.36, w * 0.3, h * 0.44, false, true);
      window(ctx, lit, w * 0.62, h * 0.36, w * 0.3, h * 0.44, false, true);
      door(ctx, lit, w * 0.42, h * 0.36, w * 0.16, h * 0.64, '#3a2414');
    });
  });
  CINEMAS.forEach((name) => {
    cell((w, h) => {
      ctx.fillStyle = '#c8bca0';
      ctx.fillRect(0, 0, w, h);
      // The canopy band with the name in lights.
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(0, h * 0.06, w, h * 0.2);
      lit.fillStyle = 'rgb(255,230,180)';
      lit.fillRect(0, h * 0.06, w, h * 0.2);
      text(ctx, name, w / 2, h * 0.16, h * 0.13, w - 30, '#ffe7a8', 'Arial Black, Arial, sans-serif');
      for (const x of [0.06, 0.78]) {
        ctx.fillStyle = '#2a2a2a';
        ctx.fillRect(w * x, h * 0.36, w * 0.16, h * 0.42);
        ctx.fillStyle = `hsl(${Math.random() * 360},40%,45%)`;
        ctx.fillRect(w * x + 6, h * 0.36 + 6, w * 0.16 - 12, h * 0.42 - 12);
        lit.fillStyle = 'rgb(180,160,120)';
        lit.fillRect(w * x, h * 0.36, w * 0.16, h * 0.42);
      }
      for (let k = 0; k < 3; k++) door(ctx, lit, w * (0.29 + k * 0.15), h * 0.34, w * 0.12, h * 0.66, '#4a3a20');
    });
  });
  const boarded = (names: readonly string[], ground: string, lettering: string) =>
    names.forEach((name) => {
      cell((w, h) => {
        ctx.fillStyle = ground;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let y = 0; y < h; y += 18) ctx.fillRect(0, y, w, 1);
        ctx.fillStyle = '#121212';
        ctx.fillRect(w * 0.12, h * 0.08, w * 0.76, h * 0.18);
        text(ctx, name, w / 2, h * 0.17, h * 0.1, w * 0.7, lettering);
        window(ctx, lit, w * 0.08, h * 0.38, w * 0.22, h * 0.4, false, true);
        window(ctx, lit, w * 0.7, h * 0.38, w * 0.22, h * 0.4, false, true);
        door(ctx, lit, w * 0.4, h * 0.32, w * 0.2, h * 0.68, '#2a1e14');
      });
    });
  boarded(CLUBS, '#7a3a2a', '#e2c178');
  boarded(BATHS, '#b8ac90', '#efe6d0');
  THEATRES.forEach((name, i) => {
    cell((w, h) => {
      ctx.fillStyle = '#b9a988';
      ctx.fillRect(0, 0, w, h);
      // The iron and glass canopy over the pavement, lit underneath, its name along the front.
      ctx.fillStyle = i % 2 ? '#4a1418' : '#16301f';
      ctx.fillRect(0, h * 0.05, w, h * 0.17);
      text(ctx, name, w / 2, h * 0.135, h * 0.12, w - 40, '#f0d68c');
      lit.fillStyle = 'rgb(210,180,120)';
      lit.fillRect(0, h * 0.05, w, h * 0.17);
      for (let x = 10; x < w; x += 18) {
        ctx.fillStyle = '#ffe9b8';
        ctx.fillRect(x, h * 0.235, 7, 7);
        lit.fillStyle = 'rgb(255,235,190)';
        lit.fillRect(x, h * 0.235, 7, 7);
      }
      // Columns, five pairs of doors between them, and the bills either side.
      for (let k = 0; k < 5; k++) door(ctx, lit, w * (0.2 + k * 0.124), h * 0.34, w * 0.1, h * 0.66, '#4a2418');
      for (const x of [0.03, 0.85]) {
        ctx.fillStyle = '#e4dbc0';
        ctx.fillRect(w * x, h * 0.36, w * 0.12, h * 0.46);
        text(ctx, 'TWICE', w * (x + 0.06), h * 0.42, h * 0.05, w * 0.1, '#8c1f1a', 'Arial, sans-serif');
        text(ctx, 'NIGHTLY', w * (x + 0.06), h * 0.49, h * 0.05, w * 0.1, '#8c1f1a', 'Arial, sans-serif');
        ctx.fillStyle = '#4a4234';
        for (let y = 0.56; y < 0.79; y += 0.045) ctx.fillRect(w * (x + 0.02), h * y, w * 0.08, 3);
      }
      ctx.fillStyle = '#cfc2a2';
      for (let k = 0; k <= 5; k++) ctx.fillRect(w * (0.18 + k * 0.124), h * 0.28, w * 0.018, h * 0.72);
    });
  });
  boarded(HALLS, '#6a3a2c', '#efe6d0');

  const finish = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  atlas = { map: finish(colourCanvas, true), lit: finish(litCanvas, true) };
  return atlas;
}
