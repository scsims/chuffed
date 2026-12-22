import type { Duty } from '../sim';
import { besideWall, turnOnMap, type Network, type RailwayLine, type Vec2 } from '../world';

/**
 * A rough map of a seed's country, as an old one-inch sheet might have it,
 * for choosing a seed and a turn before any of it is built: the hills
 * shaded, the sea, the river and the docks; the towns and villages; every
 * line, its stations and yards, the works on the mineral branches; and the
 * way the turn picked out goes. North is up.
 */

const INK = {
  paper: [239, 229, 203] as const,
  hill: [176, 150, 98] as const,
  water: '#9dbccb',
  shore: '#5d8499',
  town: 'rgba(150, 84, 62, 0.42)',
  village: 'rgba(150, 84, 62, 0.3)',
  rail: '#221a15',
  text: '#2a1d16',
  small: '#4d3b2c',
  water_text: '#2f5a70',
  halo: 'rgba(242, 233, 210, 0.85)',
  station: '#b3261e',
  works: '#5a2d82',
  turn: 'rgba(244, 180, 20, 0.9)',
  start: '#1f7a3f',
};
/** Country shown round the lines, m: more to the south, for the river. */
const MARGIN = { side: 1100, north: 1100, south: 1500 };
/** Pixels of the sheet to each sample of the ground. */
const GRAIN = 4;
/** How wide a town's drawn either side of its line, m. */
const TOWN_WIDTH = { large: 1500, small: 900 };

const FONT = "Georgia, 'Times New Roman', serif";

/** The shape of the sheet a map of this railway wants: height over width. */
export function surveyShape(lines: RailwayLine[]): number {
  const b = bounds(lines);
  return (b.z1 - b.z0) / (b.x1 - b.x0);
}

function bounds(lines: RailwayLine[]) {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const l of lines) {
    for (const p of l.centreline) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
  }
  return { x0: x0 - MARGIN.side, x1: x1 + MARGIN.side, z0: z0 - MARGIN.north, z1: z1 + MARGIN.south };
}

/** A seed's map: the sheet drawn once, and the way of whichever turn is picked over it. */
export class SurveyMap {
  private sheet: HTMLCanvasElement | null = null;
  private size = '';

  constructor(
    private readonly network: Network,
    private readonly lines: RailwayLine[],
  ) {}

  draw(canvas: HTMLCanvasElement, duty: Duty | null): void {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const b = bounds(this.lines);
    const scale = Math.min(w / (b.x1 - b.x0), h / (b.z1 - b.z0));
    // In the middle of the sheet.
    const ox = (w - (b.x1 - b.x0) * scale) / 2;
    const oy = (h - (b.z1 - b.z0) * scale) / 2;
    const at = (p: Vec2): [number, number] => [ox + (p.x - b.x0) * scale, oy + (p.z - b.z0) * scale];
    const size = `${w} ${h} ${dpr}`;
    if (!this.sheet || this.size !== size) {
      this.sheet = document.createElement('canvas');
      this.sheet.width = canvas.width;
      this.sheet.height = canvas.height;
      this.size = size;
      const s = this.sheet.getContext('2d')!;
      s.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawGround(s, w, h, (x, y) => ({ x: b.x0 + (x - ox) / scale, z: b.z0 + (y - oy) / scale }), at, scale);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.sheet, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const turn = duty && turnOnMap(this.network, this.lines, duty);
    if (turn) {
      ctx.strokeStyle = INK.turn;
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const s of turn.spans) {
        const [c0, c1] = [Math.min(s.from, s.to), Math.max(s.from, s.to)];
        trace(ctx, between(s.line, c0, c1).map(at));
        ctx.stroke();
      }
    }
    this.drawRailway(ctx, at, w, h, scale);
    if (turn) {
      for (const p of turn.stops) ring(ctx, at(p), 5, INK.rail, INK.turn);
      ring(ctx, at(turn.start), 7, '#fff', INK.start);
    }
  }

  private drawGround(ctx: CanvasRenderingContext2D, w: number, h: number, from: (x: number, y: number) => Vec2, at: (p: Vec2) => [number, number], scale: number): void {
    const { network } = this;
    // The hills, tinted by height and shaded as if lit from the north-west.
    const cols = Math.ceil(w / GRAIN) + 1;
    const rows = Math.ceil(h / GRAIN) + 1;
    const heights = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p = from(i * GRAIN, j * GRAIN);
        heights[j * cols + i] = Math.max(0, network.terrain.heightAt(p.x, p.z));
      }
    }
    const relief = document.createElement('canvas');
    relief.width = cols;
    relief.height = rows;
    const r = relief.getContext('2d')!;
    const image = r.createImageData(cols, rows);
    const run = GRAIN / scale;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const here = heights[j * cols + i]!;
        const west = heights[j * cols + Math.max(0, i - 1)]!;
        const north = heights[Math.max(0, j - 1) * cols + i]!;
        const tint = Math.min(1, here / 170) * 0.75;
        const light = Math.max(-1, Math.min(1, ((2 * here - west - north) / run) * 4)) * 26;
        for (let k = 0; k < 3; k++) image.data[(j * cols + i) * 4 + k] = INK.paper[k]! + (INK.hill[k]! - INK.paper[k]!) * tint + light;
        image.data[(j * cols + i) * 4 + 3] = 255;
      }
    }
    r.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(relief, 0, 0, cols * GRAIN, rows * GRAIN);

    // The water: the big river and the docks, the river across the country, the sea off a harbour.
    const water = [...(network.docks ? [network.docks.water] : []), ...(network.river ? [[...network.river.west, ...[...network.river.east].reverse()]] : []), ...(network.harbour ? [network.harbour.water] : []), ...(network.shore ? [network.shore.outline] : [])];
    ctx.fillStyle = INK.water;
    ctx.strokeStyle = INK.shore;
    ctx.lineWidth = 1;
    for (const outline of water) {
      trace(ctx, outline.map(at));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // The towns along their lines, and the villages.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const main = this.lines[0]!;
    const towns = [...network.towns.map((t) => ({ t, line: main })), ...network.branches.map((b) => ({ t: b.town, line: this.lines.find((l) => l.id === `branch:${b.name}`)! }))];
    for (const { t, line } of towns) {
      const width = TOWN_WIDTH[t.size];
      ctx.strokeStyle = INK.town;
      ctx.lineWidth = width * scale;
      // (The round ends make up half its width each.)
      const inset = Math.min(width / 2, (t.c1 - t.c0) / 2 - 10);
      trace(ctx, between(line, t.c0 + inset, t.c1 - inset).map(at));
      ctx.stroke();
    }
    // The racecourse, an oval of rails.
    if (network.racecourse) {
      const { angle, length, depth } = network.racecourse;
      const [x, y] = at(network.racecourse);
      const [ex, ey] = at({ x: network.racecourse.x + Math.cos(angle), z: network.racecourse.z + Math.sin(angle) });
      ctx.strokeStyle = INK.works;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(7, (length / 2) * scale), Math.max(3.5, (depth / 2) * scale), Math.atan2(ey - y, ex - x), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = INK.village;
    for (const v of [...network.branches.flatMap((b) => b.villages), ...(network.crossCountry?.villages ?? [])]) {
      const [x, y] = at(v);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(4, v.r * scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawRailway(ctx: CanvasRenderingContext2D, at: (p: Vec2) => [number, number], w: number, h: number, scale: number): void {
    const { network, lines } = this;
    const labels = new Labels(ctx, w, h);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    for (const l of [...lines].reverse()) {
      // To where it meets the line it leaves, not only where its own curve ends.
      const ends = l.kind === 'main' ? [] : l.connections.filter((k) => k.c === 0 || k.c === l.length);
      const path = l.centreline.map(at);
      for (const k of ends) {
        const p = at(lines.find((o) => o.id === k.to)!.frame.at(k.there));
        if (k.c === 0) path.unshift(p);
        else path.push(p);
      }
      ctx.strokeStyle = INK.rail;
      ctx.lineWidth = l.kind === 'main' ? 3 : l.kind === 'mineral' ? 1.4 : 2.2;
      trace(ctx, path);
      ctx.stroke();
      // Its name kept off it.
      for (let i = 0; i < path.length; i += 12) labels.keepOff(path[i]![0] - 2, path[i]![1] - 2, 4, 4);
    }
    // Tunnels: the line broken by white, as if under the ground.
    const tunnel = (l: RailwayLine, c0: number, c1: number) => {
      ctx.strokeStyle = '#f2e9d2';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      trace(ctx, between(l, c0, c1).map(at));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    for (const t of network.terrain.tunnels) tunnel(lines[0]!, t.c0, t.c1);
    network.branches.forEach((b, i) => {
      const dale = network.terrain.dales[i]?.dale;
      if (dale) tunnel(lines.find((l) => l.id === `branch:${b.name}`)!, dale.tunnel.c0, dale.tunnel.c1);
    });

    // What's marked, then its names in order of how much they matter: each where there's room by it, or not at all.
    const stations = lines.flatMap((l) => l.stations.map((s) => ({ name: s.name, p: at(l.frame.at((s.from + s.to) / 2)), end: l.kind === 'branch' && s === l.stations.at(-1) })));
    const terminus = { name: network.terminus.name, p: at(network.terminus.origin), end: true };
    for (const s of [terminus, ...stations]) {
      ring(ctx, s.p, s.end ? 4.5 : 3, INK.rail, INK.station);
      labels.keepOff(s.p[0] - 5, s.p[1] - 5, 10, 10);
    }
    const works = network.minerals.map((m) => ({ name: m.name, p: at(m.works) }));
    for (const { p: [x, y] } of works) {
      ctx.fillStyle = INK.works;
      ctx.fillRect(x - 4, y - 4, 8, 8);
      labels.keepOff(x - 5, y - 5, 10, 10);
    }
    const main = lines[0]!;
    const middle = (c0: number, c1: number) => at(main.frame.at((c0 + c1) / 2));
    for (const t of network.towns) labels.put(t.name.toUpperCase(), middle(t.c0, t.c1), `bold ${t.size === 'large' ? 15 : 13}px ${FONT}`, INK.text, 16);
    for (const b of network.branches) labels.put(b.name.toUpperCase(), at(lines.find((l) => l.id === `branch:${b.name}`)!.frame.at((b.town.c0 + b.town.c1) / 2)), `bold 13px ${FONT}`, INK.text, 14);
    if (network.harbour) labels.put('Fishing harbour', at(network.harbour.boats[0] ?? network.harbour.origin), `italic 12px ${FONT}`, INK.water_text, 10);
    for (const f of network.shore?.fronts ?? []) if (f.harbour) labels.put(`${f.town} harbour`, at(besideWall(f.harbour.origin, 0, -300)), `italic 12px ${FONT}`, INK.water_text, 10);
    for (const m of works) labels.put(m.name, m.p, `italic 12px ${FONT}`, INK.works, 8);
    if (network.docks) labels.put(`${network.docks.name} Docks`, at(network.docks.origin), `italic 12px ${FONT}`, INK.water_text, 14);
    for (const y of network.yards) if (y.kind === 'marshalling') labels.put(`${y.name} marshalling yard`, at(y.layout.frame), `12px ${FONT}`, INK.small, 8);
    for (const s of [terminus, ...stations].filter((x) => !x.end || x === terminus)) labels.put(s.name, s.p, `11px ${FONT}`, INK.small, 6);

    // Five kilometres, and which way's north.
    const km = 5000 * scale;
    const [x, y] = [14, h - 14];
    ctx.strokeStyle = INK.text;
    ctx.lineWidth = 1.5;
    trace(ctx, [[x, y - 5], [x, y], [x + km, y], [x + km, y - 5]]);
    ctx.stroke();
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = INK.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('5 km', x + 6, y - 5);
    trace(ctx, [[w - 20, 40], [w - 20, 22], [w - 24, 29], [w - 16, 29], [w - 20, 22]]);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillText('N', w - 20, 17);
  }
}

/** Names on the map, none over another. */
class Labels {
  private readonly taken: Array<[number, number, number, number]> = [];
  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly w: number,
    private readonly h: number,
  ) {
    this.taken.push([0, h - 34, 120, 34], [w - 34, 0, 34, 46]);
  }

  keepOff(x: number, y: number, w: number, h: number): void {
    this.taken.push([x, y, w, h]);
  }

  /** By a point, `off` from it: above, below, or to either side, wherever there's room first. */
  put(text: string, [x, y]: [number, number], font: string, colour: string, off: number): void {
    const { ctx } = this;
    ctx.font = font;
    const w = ctx.measureText(text).width;
    const h = 14;
    for (const k of [1, 1.8, 3]) {
      const d = off * k;
      for (const [bx, by] of [
        [x - w / 2, y - d - h],
        [x - w / 2, y + d],
        [x + d, y - h / 2],
        [x - d - w, y - h / 2],
        [x + d / 2, y - d - h],
        [x - d / 2 - w, y - d - h],
        [x + d / 2, y + d],
        [x - d / 2 - w, y + d],
      ] as const) {
        if (bx < 3 || by < 3 || bx + w > this.w - 3 || by + h > this.h - 3) continue;
        if (this.taken.some(([tx, ty, tw, th]) => bx < tx + tw && bx + w > tx && by < ty + th && by + h > ty)) continue;
        this.taken.push([bx - 2, by - 1, w + 4, h + 2]);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK.halo;
        ctx.strokeText(text, bx, by + h / 2);
        ctx.fillStyle = colour;
        ctx.fillText(text, bx, by + h / 2);
        return;
      }
    }
  }
}

/** A line's centre between two distances along it, every 100 m. */
function between(line: RailwayLine, c0: number, c1: number): Vec2[] {
  const n = Math.max(1, Math.ceil((c1 - c0) / 100));
  return Array.from({ length: n + 1 }, (_, i) => line.frame.at(c0 + ((c1 - c0) * i) / n));
}

function trace(ctx: CanvasRenderingContext2D, path: Array<[number, number]>): void {
  ctx.beginPath();
  path.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

function ring(ctx: CanvasRenderingContext2D, [x, y]: [number, number], r: number, stroke: string, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}
