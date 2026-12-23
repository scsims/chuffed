import { workPoints, workSignal, type Aspect, type PointsId, type Railway, type SegmentId, type SignalBox, type SignalSpec, type SmallYard, type Vehicle, type WagonJob } from '../sim';
import { blockSections, lineAt, lineSignals, linesOf, occupied, placeVehicle, type BlockSection, type LineSignal, type Network, type RailwayLine } from '../world';
import { LineFrame, quayLine, quayName, type FishQuay } from '../world';

/**
 * The line you're on drawn as a signal box diagram: the main, the branch,
 * the line across the country or a mineral branch, whichever the vehicle
 * you're looking at is on. The Down line above the Up, straightened out by
 * distance from its start at the left. Each block section lit red while a
 * train is in it; the signals in their places with their lamps showing the
 * aspect; stations, yards, docks, tunnels and works marked; and every train
 * on it where it is, yours picked out. Wherever another line joins, it runs
 * off to a label with that line's name: click it to look along that one.
 *
 * Below it, the yard nearest your engine (or a works's exchange sidings)
 * drawn from its real track, the
 * sideways spacing opened out so the roads read: each set of points showing
 * the way it lies, every signal its aspect. Click points to move them over
 * and signals to clear them or put them back, by the box's levers where the
 * box works them, so the interlocking still has its say. Click a vehicle to select it.
 *
 * The wagons for the player's next job are ringed, on the line and in the
 * yard, and the road they're to go to lit up, with the job itself along the
 * bottom.
 */

const COLOURS = {
  ground: '#1d1a16',
  rail: '#cfc6b0',
  occupied: '#e0473a',
  platform: '#6f675a',
  tunnel: '#3b352d',
  text: '#efe6cf',
  dim: '#9b917c',
  you: '#f2c14e',
  train: '#7fb0d6',
  wagons: '#b79b77',
  /** The wagons for the next job. */
  job: '#ff7ad9',
  /** And the road they're to be left on. */
  to: '#3fd6d0',
  /** The leg a set of points isn't lying for. */
  unset: '#4f493f',
  hover: '#ffffff',
};
const LAMP: Record<Aspect, string> = { danger: '#e0473a', caution: '#f2b33d', clear: '#5fd07a' };

export interface MapTrain {
  vehicles: Vehicle[];
  name: string;
}

export interface MapYard {
  name: string;
  frame: SmallYard['frame'];
  box: SignalBox;
  /** The docks, drawn with the water between their roads squeezed up (`DOCK_ROWS`): the frame's on the main abreast of them. */
  docks?: boolean;
  /** A terminus with carriage roads: the frame's at its buffer stops, heading out. */
  station?: boolean;
  /** A fish quay's: straightened out along the way down to it, from the main at one end to the headshunt at the other, the stretch between drawn short. */
  quay?: FishQuay;
  /** Its points in the order the number keys throw them, from 1, where that isn't by their names. */
  keys?: PointsId[];
  /** Roads to be named on it. */
  roads?: Array<{ name: string; seg: SegmentId }>;
}

/** How much of a yard's frame the yard diagram shows, m: along the line, and across it (left of it, positive). */
interface View {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
const YARD_VIEW: View = { x0: -115, x1: 345, z0: -24, z1: 21 };
/** And of a works's: its loop and sidings, and a large one's own railway beyond. */
const WORKS_VIEW: View = { x0: -60, x1: 590, z0: -12, z1: 12 };
/** A terminus's: from its buffer stops to the end of the carriage roads' headshunt, with the shed's roads. */
const STATION_VIEW: View = { x0: -10, x1: 835, z0: -24, z1: 17 };
const LARGE_WORKS_VIEW: View = { x0: -60, x1: 1010, z0: -35, z1: 12 };
const ASH_WORKS_VIEW: View = { x0: -60, x1: 840, z0: -35, z1: 12 };
const STEELWORKS_VIEW: View = { x0: -60, x1: 1250, z0: -50, z1: 35 };
/**
 * The docks: from where a goods stands on the main to the quays' ends. How
 * far each part lies to the right of the main, m, and how far down it's
 * drawn: the basin and the warehouses are wide, and the roads by them close.
 */
const DOCK_ROWS: Array<[number, number]> = [[-6, 0], [4, 8], [30, 15], [36, 21], [40.5, 33], [74, 51], [108, 69], [114, 76]];
const DOCKS_VIEW: View = { x0: -440, x1: 480, z0: -76, z1: 0 };
/** Where the Down and Up lines are drawn, what's north and south of them, and the labels of the lines that join. */
const Y = { down: 92, up: 122, north: 66, south: 150, joins: 182 };
/** Stations' names, above the yards'. */
const STATION_NAMES = 34;
/** Names under the line, clear of its signals' lamps. */
const BELOW_SIGNALS = Y.up + 27;
/** A single line's, midway. */
const SINGLE = 107;
/** Where the yard diagram starts. */
const YARD_TOP = Y.joins + 94;
/** Metres between samples along the track for the yard diagram. */
const SAMPLE = 3;

/** A fish quay's, across the way down to it: the main's two lines, and the quay's two roads; and the stretch between, how long it's drawn. */
const QUAY_VIEW = { z0: -12, z1: 12, between: 70, clearOf: 60 };

interface YardPlan {
  /** A works's has no box. */
  yard: Omit<MapYard, 'box'> & { box?: SignalBox };
  view: View;
  /** Each segment's track in the frame, as runs of (x, z) inside the view. */
  paths: Array<{ seg: SegmentId; runs: Array<Array<[number, number]>> }>;
  toFrame: ToFrame;
  points: Array<{ id: PointsId; at: [number, number] }>;
  signals: Array<{ spec: SignalSpec; at: [number, number]; post: [number, number] }>;
}

/** World (x, z) to where it's drawn in a yard's frame. */
type ToFrame = (x: number, z: number) => [number, number];

/** Something on the map you can click. */
interface Target {
  x: number;
  y: number;
  r: number;
  tip: string;
  act: () => void;
  /** A label's, clicked anywhere on it: left, top, width and height. */
  box?: [number, number, number, number] | undefined;
}

export class NetworkMap {
  readonly element: HTMLCanvasElement;
  private readonly lines: RailwayLine[];
  /** Each line's signals and block sections, by its id (a mineral branch has none: one engine in steam). */
  private readonly signalling = new Map<string, { signals: LineSignal[]; sections: BlockSection[] }>();
  private readonly yards: YardPlan[];
  /** The line the vehicle looked at was on when last drawn; and another the player's chosen to look along instead. */
  private on = 'main';
  private chosen: string | null = null;
  private visible = false;
  private targets: Target[] = [];
  private hovered: Target | null = null;
  private last: { you: Vehicle; trains: MapTrain[]; focus: Vehicle; job: WagonJob | null } | null = null;

  constructor(
    private readonly network: Network,
    private readonly railway: Railway,
    private readonly boxes: SignalBox[],
    yards: MapYard[],
    /** Tell the player what came of a click. */
    private readonly say: (text: string) => void,
    /** A vehicle's been clicked. */
    private readonly select: (v: Vehicle) => void,
    /** Throw some points as they're thrown there; if not said, by their box or by hand. */
    private readonly throwPoints?: (id: PointsId) => { text: string },
  ) {
    this.element = document.createElement('canvas');
    this.element.id = 'map';
    this.element.style.display = 'none';
    this.lines = linesOf(network);
    for (const line of this.lines) {
      if (line.kind === 'mineral') continue;
      // Its own: not another line's that happen to be in line with its end.
      const signals = lineSignals(line.frame, railway, boxes).filter((s) => s.chainage >= 0 && s.chainage <= line.length);
      this.signalling.set(line.id, { signals, sections: blockSections(signals, line.length) });
    }
    this.yards = planYards(railway, [
      ...yards.map((yard) => (yard.quay ? planQuay(railway, yard, yard.quay, this.lines) : { yard, view: yard.docks ? DOCKS_VIEW : yard.station ? STATION_VIEW : YARD_VIEW })),
      ...network.minerals.map((m) => ({ yard: { name: m.name, frame: m.works }, view: m.steelworks ? STEELWORKS_VIEW : !m.internal ? WORKS_VIEW : m.kind === 'powerStation' ? ASH_WORKS_VIEW : LARGE_WORKS_VIEW })),
    ]);
    this.element.addEventListener('pointermove', (e) => this.hover(e));
    this.element.addEventListener('pointerleave', () => this.setHover(null));
    this.element.addEventListener('click', (e) => this.click(e));
  }

  private targetAt(e: MouseEvent): Target | null {
    const r = this.element.getBoundingClientRect();
    // (Drawn smaller, on a phone.)
    const k = this.element.clientWidth / r.width;
    const x = (e.clientX - r.left) * k;
    const y = (e.clientY - r.top) * k;
    let best: Target | null = null;
    let bestD = Infinity;
    for (const t of this.targets) {
      const over = t.box && x >= t.box[0] && x <= t.box[0] + t.box[2] && y >= t.box[1] && y <= t.box[1] + t.box[3];
      const d = over ? t.r : Math.hypot(t.x - x, t.y - y);
      if (d <= t.r && d < bestD) {
        best = t;
        bestD = d;
      }
    }
    return best;
  }

  private setHover(t: Target | null): void {
    if (t === this.hovered) return;
    this.hovered = t;
    this.element.style.cursor = t ? 'pointer' : '';
    this.element.title = t?.tip ?? '';
    this.redraw();
  }

  private hover(e: PointerEvent): void {
    this.setHover(this.targetAt(e));
  }

  private click(e: MouseEvent): void {
    const t = this.targetAt(e);
    if (!t) return;
    t.act();
    this.redraw();
  }

  private redraw(): void {
    if (this.last) this.draw(this.last.you, this.last.trains, this.last.focus, this.last.job);
  }

  private target(x: number, y: number, r: number, tip: string, act: () => void, box?: Target['box']): void {
    this.targets.push({ x, y, r, tip, act, box });
  }

  private workPoints(id: PointsId): void {
    this.say((this.throwPoints?.(id) ?? workPoints(this.railway, this.boxes, id)).text);
  }

  private workSignal(box: SignalBox, spec: SignalSpec): void {
    this.say(workSignal(box, spec).text);
  }

  get shown(): boolean {
    return this.visible;
  }

  toggle(): void {
    this.visible = !this.visible;
    this.element.style.display = this.visible ? 'block' : 'none';
  }

  /** Redraw: `you` is the player's engine, `trains` the services running, `focus` the vehicle being looked at, and `job` the wagons to shunt next. */
  draw(you: Vehicle, trains: MapTrain[], focus: Vehicle = you, job: WagonJob | null = null): void {
    if (!this.visible) return;
    this.last = { you, trains, focus, job };
    const hovered = this.hovered;
    this.targets = [];
    const canvas = this.element;
    // Where there isn't the height for it, all of it smaller.
    const fit = Math.min(1, (window.innerHeight - 20) / canvas.offsetHeight);
    canvas.style.transform = fit < 1 ? `scale(${fit})` : '';
    canvas.style.width = `calc((100% - 76px) / ${fit})`;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLOURS.ground;
    ctx.fillRect(0, 0, w, h);
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';

    // The line what's looked at is on; the one chosen instead only till that goes on to another.
    const at = this.railway.bodyPose(focus);
    const on = lineAt(this.lines, at.x, at.z, this.on)?.line.id ?? this.on;
    if (on !== this.on) this.chosen = null;
    this.on = on;
    const line = this.lines.find((l) => l.id === (this.chosen ?? on))!;

    const services = new Map<Vehicle, string>();
    for (const t of trains) for (const v of t.vehicles) services.set(v, t.name);
    this.drawTitle(ctx, line, w);
    const X = this.scale(line, w);
    this.drawJoins(ctx, line, X, w);
    if (line.kind === 'main') this.drawMain(ctx, X);
    if (line.kind === 'branch') this.drawBranch(ctx, line, X);
    if (line.kind === 'mineral') this.drawMineral(ctx, line, X);
    const names: Name[] = line.kind === 'main' ? [{ text: this.network.terminus.name, x: X(90) }] : [];
    for (const s of line.stations) {
      ctx.fillStyle = COLOURS.platform;
      const width = Math.max(6, X(s.to) - X(s.from));
      ctx.fillRect(X(s.from), Y.down - 9, width, 4);
      ctx.fillRect(X(s.from), Y.up + 5, width, 4);
      names.push({ text: s.name, x: (X(s.from) + X(s.to)) / 2 });
    }
    labelRow(ctx, names, STATION_NAMES);
    const wanted = new Set(job?.wagons);
    const to = new Set(job?.to);
    this.drawLine(ctx, line, X, you, services, wanted, to);
    this.drawYard(ctx, you, focus, wanted, to, w, h);
    if (job) drawJob(ctx, job, w, h);

    // Ring whatever the pointer is over.
    const ring = hovered && this.targets.find((t) => t.tip === hovered.tip);
    if (ring) {
      this.hovered = ring;
      ctx.strokeStyle = COLOURS.hover;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (ring.box) ctx.rect(...ring.box);
      else ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawTitle(ctx: CanvasRenderingContext2D, line: RailwayLine, w: number): void {
    const { network } = this;
    const title = line.kind === 'main' ? `${network.terminus.name.toUpperCase()} — THE MAIN LINE` : `${line.name.toUpperCase()} — ${(line.length / 1000).toFixed(1)} KM`;
    ctx.fillStyle = COLOURS.text;
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(title, 12, 16);
    let end = 12 + ctx.measureText(title).width;
    ctx.font = '11px system-ui, sans-serif';
    if (this.chosen) {
      const back = `◂ Back to the ${this.lines.find((l) => l.id === this.on)!.name}, where you are`;
      ctx.fillStyle = COLOURS.you;
      ctx.fillText(back, end + 22, 16);
      this.target(end + 14, 16, 12, 'Back to the line you\'re on', () => (this.chosen = null), [end + 14, 6, ctx.measureText(back).width + 16, 20]);
      end += 30 + ctx.measureText(back).width;
    }
    ctx.fillStyle = COLOURS.dim;
    if (line.kind === 'mineral') ctx.fillText('Single', 12, SINGLE);
    else {
      ctx.fillText('Down', 12, Y.down);
      ctx.fillText('Up', 12, Y.up);
    }
    ctx.textAlign = 'right';
    // As much as there's room for.
    const hints = ['P: close', 'Red: section occupied', 'Click points or a signal to work it, a line\'s name to look along it'];
    while (hints.length > 1 && ctx.measureText(hints.join('   ')).width > w - 24 - end) hints.pop();
    ctx.fillText(hints.join('   '), w - 12, 16);
    ctx.textAlign = 'left';
  }

  /** Where a distance along a line is drawn across the map. */
  private scale(line: RailwayLine, w: number): (c: number) => number {
    const left = 70;
    const right = w - 50;
    // The open country between the main line's towns drawn short, so the towns have the room.
    const COUNTRY_DRAWN = 1500;
    const short = line.kind === 'main' ? this.network.country : [];
    const drawn = (c: number) => short.reduce((d, [c0, c1]) => d - Math.max(0, Math.min(c, c1) - c0) * (1 - COUNTRY_DRAWN / (c1 - c0)), c);
    return (c) => left + ((right - left) * drawn(c)) / drawn(line.length);
  }

  /** Every line that joins this one, run off it to a label below with its name and the junction's. */
  private drawJoins(ctx: CanvasRenderingContext2D, line: RailwayLine, X: (c: number) => number, w: number): void {
    const from = line.kind === 'mineral' ? SINGLE : Y.up;
    /** How far along each row of labels is taken. */
    const rows = [0, 0, 0];
    const labels = line.connections.map((k) => {
      const to = this.lines.find((l) => l.id === k.to)!;
      const x = X(k.c);
      const name = `${to.name} ▸`;
      const width = Math.max(ctx.measureText(name).width, ctx.measureText(k.junction).width);
      const x0 = Math.max(12, Math.min(w - 12 - width, x - width / 2));
      let row = rows.findIndex((end) => x0 > end + 14);
      if (row < 0) row = rows.indexOf(Math.min(...rows));
      rows[row] = x0 + width;
      const y = Y.joins + row * 28;
      return { k, to, x, name, width, x0, y };
    });
    // The lines first, so that none's drawn through another's name.
    for (const { x, y } of labels) {
      ctx.strokeStyle = COLOURS.rail;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, from);
      ctx.lineTo(x, y - 10);
      ctx.stroke();
    }
    for (const { k, to, x, name, width, x0, y } of labels) {
      ctx.fillStyle = COLOURS.ground;
      ctx.fillRect(x0 - 4, y - 9, width + 8, 24);
      ctx.fillStyle = COLOURS.text;
      ctx.fillText(name, x0, y);
      ctx.fillStyle = COLOURS.dim;
      ctx.fillText(k.junction, x0, y + 12);
      this.target(x, y - 10, 6, `Look along the ${to.name}`, () => (this.chosen = to.id === this.on ? null : to.id), [x0 - 4, y - 12, width + 8, 30]);
    }
  }

  /** What's along the main besides its stations: the tunnels, the open country, the yards, the docks and the terminus. */
  private drawMain(ctx: CanvasRenderingContext2D, X: (c: number) => number): void {
    const { network } = this;
    let named = -Infinity;
    for (const t of network.terrain.tunnels) {
      ctx.fillStyle = COLOURS.tunnel;
      ctx.fillRect(X(t.c0), Y.down - 12, X(t.c1) - X(t.c0), Y.up - Y.down + 24);
      // (Those close together named once.)
      const x = (X(t.c0) + X(t.c1)) / 2;
      if (x - named > 40) label(ctx, 'tunnel', (named = x), BELOW_SIGNALS, COLOURS.dim);
    }
    // The country, and how far across it the line really runs.
    for (const [c0, c1] of network.country) label(ctx, `· ${((c1 - c0) / 1000).toFixed(1)} km ·`, (X(c0) + X(c1)) / 2, (Y.down + Y.up) / 2, COLOURS.dim);
    ctx.fillStyle = COLOURS.platform;
    ctx.fillRect(X(0), Y.down - 9, X(175) - X(0), 4);
    // Yards on the north, the docks on the south.
    const yards: Name[] = [];
    for (const y of network.yards) {
      const c = network.terrain.line.locate(y.layout.frame.x, y.layout.frame.z)?.c ?? 0;
      drawSiding(ctx, X, c, y.layout.size);
      yards.push({ text: y.kind === 'marshalling' ? `${y.name} marshalling yard` : `${y.name} yard`, x: X(c + 20) });
    }
    labelRow(ctx, yards, Y.north - 12);
    for (const { text, x } of this.drawQuays(ctx, this.lines[0]!, X)) label(ctx, text, x, Y.south + 13);
    if (!network.docks) return;
    const dock = network.terrain.line.locate(network.docks.origin.x, network.docks.origin.z)?.c ?? 0;
    ctx.strokeStyle = COLOURS.dim;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X(dock), Y.up);
    ctx.lineTo(X(dock + 80), Y.south);
    ctx.lineTo(X(dock + 600), Y.south);
    ctx.stroke();
    label(ctx, `${network.docks.name} docks`, X(dock + 340), Y.south + 13);
  }

  /** What's along a branch besides its stations: the hills, with the viaduct, the summit and the tunnel; and the goods yard at its town. */
  private drawBranch(ctx: CanvasRenderingContext2D, line: RailwayLine, X: (c: number) => number): void {
    const { network } = this;
    const i = network.branches.findIndex((b) => line.id === `branch:${b.name}`);
    const branch = network.branches[i]!;
    const dale = network.terrain.dales[i]?.dale;
    if (dale) {
      const { viaduct, summit, name } = dale.plan;
      ctx.fillStyle = COLOURS.tunnel;
      ctx.fillRect(X(dale.tunnel.c0), Y.down - 12, X(dale.tunnel.c1) - X(dale.tunnel.c0), Y.up - Y.down + 24);
      label(ctx, 'tunnel', (X(dale.tunnel.c0) + X(dale.tunnel.c1)) / 2, BELOW_SIGNALS, COLOURS.dim);
      // Its arches under the line.
      ctx.fillStyle = COLOURS.platform;
      const [v0, v1] = [X(viaduct.c0), Math.max(X(viaduct.c1), X(viaduct.c0) + 12)];
      for (let k = 0; k < 4; k++) ctx.fillRect(v0 + ((v1 - v0) * k) / 3 - 1, Y.up + 2, 2, 10);
      label(ctx, 'viaduct', X(viaduct.mid), BELOW_SIGNALS, COLOURS.dim);
      label(ctx, `${name} summit`, X(summit), Y.north - 12, COLOURS.dim);
    }
    const { frame, size } = branch.yard.layout;
    const c = line.frame.locate(frame.x, frame.z)?.c ?? 0;
    drawSiding(ctx, X, c, size);
    labelRow(ctx, [{ text: `${branch.yard.name} yard`, x: X(c + 20) }, ...this.drawQuays(ctx, line, X)], Y.north - 12);
  }

  /** The sidings to the fish quays off a line, each on its own side; and their names, to go by them. */
  private drawQuays(ctx: CanvasRenderingContext2D, line: RailwayLine, X: (c: number) => number): Name[] {
    const { track } = this.railway;
    return (this.network.fishQuays ?? []).flatMap((q) => {
      const { x, z } = track.endPoseOutward(track.points(q.points).reverse);
      if (lineAt(this.lines, x, z)?.line !== line) return [];
      const { length } = track.segment(q.roads.market);
      const [a, b] = [0, length].map((s) => track.poseAt({ seg: q.roads.market, s, dir: 1 })).map((p) => line.frame.locate(p.x, p.z)!);
      const toe = line.frame.locate(x, z)!.c;
      const [near, far] = Math.abs(a!.c - toe) < Math.abs(b!.c - toe) ? [a!, b!] : [b!, a!];
      const [from, to] = near.t > 0 ? [Y.down, Y.north] : [Y.up, Y.south];
      ctx.strokeStyle = COLOURS.dim;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X(toe), from);
      ctx.lineTo(X(near.c), to);
      ctx.lineTo(X(far.c), to);
      ctx.stroke();
      return [{ text: quayName(q.town), x: X((near.c + far.c) / 2) }];
    });
  }

  /** The works at a mineral branch's end, its sidings drawn in full below. */
  private drawMineral(ctx: CanvasRenderingContext2D, line: RailwayLine, X: (c: number) => number): void {
    const m = this.network.minerals.find((x) => line.id === `mineral:${x.name}`)!;
    ctx.fillStyle = COLOURS.tunnel;
    ctx.fillRect(X(m.length), SINGLE - 16, X(line.length) - X(m.length), 32);
    label(ctx, m.name, (X(m.length) + X(line.length)) / 2, SINGLE - 28);
  }

  /** The line itself: its block sections, its signals, and the trains on it and beside it. */
  private drawLine(ctx: CanvasRenderingContext2D, line: RailwayLine, X: (c: number) => number, you: Vehicle, names: Map<Vehicle, string>, wanted: ReadonlySet<Vehicle>, to: ReadonlySet<SegmentId>): void {
    const { railway } = this;
    // Every train whose line this is: each coupled set by its first vehicle.
    const seen = new Set<Vehicle>();
    const sets: Vehicle[][] = [];
    for (const v of railway.vehicles) {
      if (seen.has(v)) continue;
      const set = railway.coupledSet(v);
      for (const u of set) seen.add(u);
      const p = railway.bodyPose(v);
      if (lineAt(this.lines, p.x, p.z)?.line === line) sets.push(set);
    }
    const placed = sets.map((set) => ({ set, at: set.flatMap((v) => placeVehicle(line.frame, railway, v) ?? []) })).filter((s) => s.at.length);

    const signalling = this.signalling.get(line.id);
    const track = (c0: number, c1: number, y: number, busy: boolean) => {
      ctx.strokeStyle = busy ? COLOURS.occupied : COLOURS.rail;
      ctx.lineWidth = busy ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(X(c0) + 1.5, y);
      ctx.lineTo(X(c1) - 1.5, y);
      ctx.stroke();
    };
    if (!signalling) track(0, line.length, SINGLE, false);
    const onLine = placed.flatMap((p) => p.at);
    for (const s of signalling?.sections ?? []) track(s.from, s.to, Y[s.line], occupied(s, onLine));
    // Signals: a post on the line's outer side, the lamp showing the aspect.
    for (const s of signalling?.signals ?? []) {
      const x = X(s.chainage);
      const y = Y[s.line];
      const up = s.line === 'down' ? -1 : 1;
      ctx.strokeStyle = COLOURS.dim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y + up * 4);
      ctx.lineTo(x, y + up * 14);
      ctx.stroke();
      ctx.fillStyle = LAMP[s.box.aspect(s.spec)];
      ctx.beginPath();
      if (s.kind === 'distant') ctx.rect(x - 3.5, y + up * 14 - 3.5, 7, 7);
      else ctx.arc(x, y + up * 14, 4, 0, Math.PI * 2);
      ctx.fill();
      this.target(x, y + up * 14, 8, `${s.box.name}: ${s.spec.lever} ${s.spec.name}`, () => this.workSignal(s.box, s.spec));
    }

    // Where the next job's wagons are to go: a stretch beside the line, under the trains.
    const ends = [...to].flatMap((seg) => {
      const { length } = railway.track.segment(seg);
      return [0, length].flatMap((s) => {
        const p = railway.track.poseAt({ seg, s, dir: 1 });
        return lineAt(this.lines, p.x, p.z)?.line === line ? (line.frame.locate(p.x, p.z) ?? []) : [];
      });
    });
    if (ends.length) {
      const x0 = X(Math.min(...ends.map((e) => e.c)));
      const x1 = Math.max(X(Math.max(...ends.map((e) => e.c))), x0 + 8);
      const across = ends.reduce((a, e) => a + e.t, 0) / ends.length;
      ctx.fillStyle = COLOURS.to;
      ctx.fillRect(x0, (signalling ? (across > 0 ? Y.north : Y.south) : SINGLE) - 9, x1 - x0, 18);
    }

    // Trains: each a bar along its line or siding, the services and yours named.
    for (const { set, at } of placed) {
      const { line: road, t } = at[0]!;
      const mine = set.includes(you);
      const name = mine ? 'You' : set.map((v) => names.get(v)).find((n) => n);
      const above = signalling ? road === 'down' || (road === 'siding' && t > 0) : true;
      const y = signalling ? (road === 'siding' ? (t > 0 ? Y.north : Y.south) : Y[road]) : SINGLE;
      ctx.fillStyle = mine ? COLOURS.you : name ? COLOURS.train : COLOURS.wagons;
      const x0 = X(Math.min(...at.map((p) => p.from)));
      const x1 = Math.max(X(Math.max(...at.map((p) => p.to))), x0 + 4);
      ctx.fillRect(x0, y - 4, x1 - x0, 8);
      if (set.some((v) => wanted.has(v))) {
        ctx.strokeStyle = COLOURS.job;
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 - 3, y - 7, x1 - x0 + 6, 14);
      }
      // In a yard or on a quay, to its left: the place's name is over it or under it.
      if (name && signalling && (y === Y.north || y === Y.south)) label(ctx, name, x0 - 6 - ctx.measureText(name).width / 2, y, mine ? COLOURS.you : COLOURS.text);
      else if (name) label(ctx, name, (x0 + x1) / 2, above ? y - 24 : y + 26, mine ? COLOURS.you : COLOURS.text);
    }
  }

  /** The yard nearest what's looked at, from its real track. */
  private drawYard(ctx: CanvasRenderingContext2D, you: Vehicle, focus: Vehicle, wanted: ReadonlySet<Vehicle>, to: ReadonlySet<SegmentId>, w: number, h: number): void {
    if (this.yards.length === 0) return;
    const { railway } = this;
    const at = railway.bodyPose(focus);
    // (At the docks, a fish quay or a terminus it's theirs, however near another yard's box.)
    const plan = this.yards.find((p) => (p.yard.docks || p.yard.station || p.yard.quay) && inView(p.toFrame(at.x, at.z), p.view)) ?? this.yards.filter((p) => !p.yard.quay).reduce((a, b) =>
      Math.hypot(b.yard.frame.x - at.x, b.yard.frame.z - at.z) < Math.hypot(a.yard.frame.x - at.x, a.yard.frame.z - at.z) ? b : a,
    );
    const { yard, view } = plan;
    const { box } = yard;
    const top = YARD_TOP;
    const bottom = h - (wanted.size ? 30 : 14);
    const left = 70;
    const right = w - 30;
    const X = (x: number) => left + ((x - view.x0) / (view.x1 - view.x0)) * (right - left);
    // (A works's roads, and the main by the docks, reach right up to the edge of the view: below the heading.)
    const from = box && !yard.docks && !yard.station && !yard.quay ? top : top + 24;
    const Y = (z: number) => from + ((view.z1 - z) / (view.z1 - view.z0)) * (bottom - from);

    ctx.strokeStyle = '#4a4134';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(12, top - 14.5);
    ctx.lineTo(w - 12, top - 14.5);
    ctx.stroke();
    ctx.fillStyle = COLOURS.text;
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(yard.docks ? `${yard.name.toUpperCase()} DOCKS` : yard.quay ? yard.name.toUpperCase() : yard.station ? `${yard.name.toUpperCase()} — the station's roads` : box ? `${yard.name.toUpperCase()} YARD — ${box.name}` : `${yard.name.toUpperCase()} — its exchange sidings`, 12, top);
    ctx.font = '11px system-ui, sans-serif';

    // The legs points aren't lying for, dimmed.
    const unset = new Set<SegmentId>();
    for (const { id } of plan.points) {
      const p = railway.track.points(id);
      unset.add(p.setting === 'normal' ? p.reverse.seg : p.normal.seg);
    }
    // The road the wagons are to go to, lit up behind its rails.
    ctx.strokeStyle = COLOURS.to;
    ctx.lineWidth = 12;
    ctx.lineCap = 'butt';
    for (const path of plan.paths) {
      if (!to.has(path.seg)) continue;
      for (const run of path.runs) {
        ctx.beginPath();
        run.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))));
        ctx.stroke();
      }
    }
    for (const pass of [true, false]) {
      for (const path of plan.paths) {
        if (unset.has(path.seg) !== pass) continue;
        ctx.strokeStyle = pass ? COLOURS.unset : COLOURS.rail;
        ctx.lineWidth = pass ? 2 : 3;
        for (const run of path.runs) {
          ctx.beginPath();
          run.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))));
          ctx.stroke();
        }
      }
    }

    // Vehicles, each as a bar along its track.
    const { toFrame } = plan;
    /** Round each lot of wagons for the next job that stand together: left, top, right and bottom. */
    const lots = new Map<Vehicle, [number, number, number, number]>();
    for (const v of railway.vehicles) {
      const p = railway.bodyPose(v);
      const half = v.halfLength;
      const a = toFrame(p.x - Math.cos(p.heading) * half, p.z - Math.sin(p.heading) * half);
      const b = toFrame(p.x + Math.cos(p.heading) * half, p.z + Math.sin(p.heading) * half);
      if (!inView(a, view) && !inView(b, view)) continue;
      const mine = railway.coupledSet(v).includes(you);
      // Leave a gap at the buffers so each vehicle shows.
      const gap = 0.6 / (2 * half);
      const bar = () => {
        ctx.beginPath();
        ctx.moveTo(X(a[0] + (b[0] - a[0]) * gap), Y(a[1] + (b[1] - a[1]) * gap));
        ctx.lineTo(X(b[0] - (b[0] - a[0]) * gap), Y(b[1] - (b[1] - a[1]) * gap));
        ctx.stroke();
      };
      ctx.lineCap = 'butt';
      if (v === focus && v !== you) {
        ctx.strokeStyle = COLOURS.hover;
        ctx.lineWidth = 11;
        bar();
      }
      if (wanted.has(v)) {
        const lot = railway.coupledSet(v).find((u) => lots.has(u)) ?? v;
        const [x0, y0, x1, y1] = lots.get(lot) ?? [Infinity, Infinity, -Infinity, -Infinity];
        lots.set(lot, [Math.min(x0, X(a[0]), X(b[0])), Math.min(y0, Y(a[1]), Y(b[1])), Math.max(x1, X(a[0]), X(b[0])), Math.max(y1, Y(a[1]), Y(b[1]))]);
      }
      ctx.strokeStyle = mine ? COLOURS.you : v.engine ? COLOURS.train : COLOURS.wagons;
      ctx.lineWidth = 7;
      bar();
      this.target(X((a[0] + b[0]) / 2), Y((a[1] + b[1]) / 2), 7, `${v.label}${v.handBrakeOn ? ', hand brake on' : ''}. Click to select`, () => this.select(v));
    }

    // Its roads' numbers, on them.
    ctx.textAlign = 'center';
    for (const { name, seg } of yard.roads ?? []) {
      const run = plan.paths.find((p) => p.seg === seg)?.runs.reduce((a, b) => (b.length > a.length ? b : a));
      if (!run) continue;
      const [x, z] = run[Math.floor(run.length / 2)]!;
      if (yard.quay) {
        // Beside it, on the side away from the other: its vans are on it.
        const other = plan.paths.find((p) => p.seg !== seg && yard.roads!.some((r) => r.seg === p.seg))?.runs[0]?.at(-1)?.[1] ?? z - 1;
        ctx.fillStyle = COLOURS.dim;
        ctx.fillText(name, X(x), Y(z) + (z > other ? -13 : 13));
        continue;
      }
      ctx.fillStyle = COLOURS.ground;
      ctx.beginPath();
      ctx.arc(X(x), Y(z), 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOURS.text;
      ctx.fillText(name, X(x), Y(z));
    }
    ctx.textAlign = 'left';

    // Points: a knob at the toe, named, filled when lying reverse.
    for (const { id, at: [x, z] } of plan.points) {
      const p = railway.track.points(id);
      const worked = this.boxes.some((b) => b.levers.some((l) => l.points === id));
      const px = X(x);
      const py = Y(z);
      ctx.strokeStyle = worked ? '#d7d7d7' : COLOURS.you;
      ctx.fillStyle = p.setting === 'reverse' ? ctx.strokeStyle : COLOURS.ground;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLOURS.text;
      ctx.textAlign = 'center';
      const key = yard.keys?.indexOf(id) ?? -1;
      // (Two close together, their numbers apart.)
      const close = key < 0 && !yard.quay ? undefined : plan.points.find((o) => o.id !== id && (yard.quay || yard.keys!.includes(o.id)) && Math.abs(X(o.at[0]) - px) < 12 && Math.abs(Y(o.at[1]) - py) < 12);
      const nudge = close ? Math.sign(px - X(close.at[0])) * (yard.quay ? 7 : 5) : 0;
      ctx.fillText(key >= 0 ? String(key + 1) : yard.keys ? '' : id.split(' ').pop()!, px + nudge, py - 11);
      ctx.textAlign = 'left';
      const how = worked ? 'box lever' : 'hand points';
      this.target(px, py, 10, `${id} (${how}): lying ${p.setting}. Click to move over`, () => this.workPoints(id));
    }

    // Signals: the post from the line, the lamp showing its aspect, the lever number.
    for (const { spec, at: [x, z], post: [qx, qz] } of plan.signals) {
      if (!box) break;
      const lx = X(x);
      const ly = Y(z);
      ctx.strokeStyle = COLOURS.dim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(qx), Y(qz));
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.fillStyle = LAMP[box.aspect(spec)];
      ctx.beginPath();
      if (spec.kind === 'shunt') ctx.rect(lx - 3.5, ly - 3.5, 7, 7);
      else ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOURS.dim;
      ctx.fillText(String(spec.lever), lx + 7, ly);
      this.target(lx, ly, 9, `${box.name}: ${spec.lever} ${spec.name}. Click to ${box.isOff(spec) ? 'put back' : 'clear'}`, () =>
        this.workSignal(box, spec),
      );
    }
    // Over the points' names and all: what's wanted next is to be seen at a glance.
    ctx.strokeStyle = COLOURS.job;
    ctx.lineWidth = 2.5;
    for (const [x0, y0, x1, y1] of lots.values()) ctx.strokeRect(x0 - 5, y0 - 8, x1 - x0 + 10, y1 - y0 + 16);
    ctx.fillStyle = COLOURS.dim;
    ctx.textAlign = 'right';
    ctx.fillText('Points: white by lever, gold by hand, filled when lying reverse', w - 12, top);
    ctx.textAlign = 'left';
  }
}

/** The next job along the bottom, after a patch of the colour its wagons are ringed in (cut short if it won't go in), and what the lit road is. */
function drawJob(ctx: CanvasRenderingContext2D, { text, to }: WagonJob, w: number, h: number): void {
  const y = h - 11;
  ctx.strokeStyle = COLOURS.job;
  ctx.lineWidth = 2;
  ctx.strokeRect(13, y - 4, 12, 8);
  let room = w - 46;
  if (to.length) {
    const width = ctx.measureText('Leave them here').width;
    ctx.fillStyle = COLOURS.to;
    ctx.fillRect(w - 32 - width, y - 5, 14, 10);
    ctx.fillStyle = COLOURS.text;
    ctx.fillText('Leave them here', w - 12 - width, y);
    room -= width + 36;
  }
  let shown = `Next: ${text}`;
  while (ctx.measureText(shown).width > room) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  ctx.fillStyle = COLOURS.text;
  ctx.fillText(shown, 32, y);
}

/** World (x, z) to a yard's frame, as it's drawn. */
function frameOf({ frame: f, docks }: Pick<MapYard, 'frame' | 'docks'>): ToFrame {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return (x, z) => {
    const dx = x - f.x;
    const dz = z - f.z;
    const z1 = dx * s - dz * c;
    return [dx * c + dz * s, docks ? -drawnDown(-z1) : z1];
  };
}

/** A fish quay's diagram: along the way down to it, the same way round as the line it's off is drawn above. */
function planQuay({ track }: Railway, yard: MapYard, quay: FishQuay, lines: RailwayLine[]): Plan {
  const way = quayLine(track, quay);
  const [a, b] = [way.points[0]!, way.points[10]!];
  const { frame } = lineAt(lines, a.x, a.z)!.line;
  const onward = frame.locate(b.x, b.z)!.c > frame.locate(a.x, a.z)!.c;
  const along = new LineFrame(way.points);
  // The stretch between its points on the main and the quay's roads, drawn short.
  const [c0, c1] = [way.off + QUAY_VIEW.clearOf, way.quay - QUAY_VIEW.clearOf];
  const cut = Math.max(0, c1 - c0 - QUAY_VIEW.between);
  const drawn = (c: number) => (cut ? c - (Math.max(0, Math.min(c, c1) - c0) * cut) / (c1 - c0) : c);
  const view = { x0: -5, x1: drawn(way.length) + 5, z0: QUAY_VIEW.z0, z1: QUAY_VIEW.z1 };
  const toFrame: ToFrame = (x, z) => {
    const at = along.locate(x, z);
    if (!at) return [Infinity, Infinity];
    return onward ? [drawn(at.c), at.t] : [view.x1 + view.x0 - drawn(at.c), -at.t];
  };
  return { yard: { ...yard, frame: { x: a.x, y: 0, z: a.z, heading: a.heading } }, view, toFrame, reach: way.length };
}

/** How far down the docks' diagram something so far to the right of the main is drawn. */
function drawnDown(right: number): number {
  let k = 1;
  while (k < DOCK_ROWS.length - 1 && right > DOCK_ROWS[k]![0]) k++;
  const [[a, p], [b, q]] = [DOCK_ROWS[k - 1]!, DOCK_ROWS[k]!];
  return p + ((right - a) / (b - a)) * (q - p);
}

const inView = ([x, z]: [number, number], v: View) => x >= v.x0 && x <= v.x1 && z >= v.z0 && z <= v.z1;

/** A name to go over a spot along the line. */
interface Name {
  text: string;
  x: number;
}

/** Names in a row, each over its own spot or as near as leaves it clear of the others. */
function labelRow(ctx: CanvasRenderingContext2D, names: Name[], y: number): void {
  const GAP = 10;
  const row = names.map((n) => ({ ...n, w: ctx.measureText(n.text).width })).sort((a, b) => a.x - b.x);
  // Along from the left, each clear of the last; then back from the right, any pushed off the edge.
  let left = 12;
  for (const n of row) {
    n.x = Math.max(n.x, left + n.w / 2);
    left = n.x + n.w / 2 + GAP;
  }
  let right = ctx.canvas.clientWidth - 12;
  for (const n of row.reverse()) {
    n.x = Math.min(n.x, right - n.w / 2);
    right = n.x - n.w / 2 - GAP;
  }
  for (const n of row) label(ctx, n.text, n.x, y);
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour = COLOURS.text): void {
  ctx.fillStyle = colour;
  ctx.textAlign = 'center';
  // Never off the map's edge.
  const half = ctx.measureText(text).width / 2;
  ctx.fillText(text, Math.max(12 + half, Math.min(ctx.canvas.clientWidth - 12 - half, x)), y);
  ctx.textAlign = 'left';
}

/** A yard off the Down: from its headshunt's end to the buffers, and the exit down to the junction. */
function drawSiding(ctx: CanvasRenderingContext2D, X: (c: number) => number, c: number, size: SmallYard['size']): void {
  ctx.strokeStyle = COLOURS.dim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X(c - size.neck - 20), Y.north);
  ctx.lineTo(X(c + size.roadsEnd - 100), Y.north);
  ctx.lineTo(X(c + size.roadsEnd), Y.down);
  ctx.stroke();
}

/** What a yard's diagram is made from: if it isn't as its frame has it, how it's drawn, and how far off it anything on it is. */
type Plan = Pick<YardPlan, 'yard' | 'view'> & { toFrame?: ToFrame; reach?: number };

/** Each yard's track, points and signals, in its own frame. */
function planYards(railway: Railway, yards: Plan[]): YardPlan[] {
  const { track } = railway;
  // Sample the whole railway once; each yard keeps what falls in its view.
  const samples = track.segments.map((seg) => {
    const n = Math.max(1, Math.ceil(seg.length / SAMPLE));
    const pts: Array<{ x: number; z: number }> = [];
    for (let i = 0; i <= n; i++) pts.push(track.poseAt({ seg: seg.id, s: (seg.length * i) / n, dir: 1 }));
    return { seg: seg.id, pts };
  });
  return yards.map(({ yard, view, toFrame = frameOf(yard), reach: within }) => {
    // A cheap test first: the view's corners lie within this of the frame's origin.
    const reach = (within ?? Math.hypot(view.x1, view.z0)) + SAMPLE;
    const paths: YardPlan['paths'] = [];
    for (const { seg, pts } of samples) {
      const runs: Array<Array<[number, number]>> = [];
      let run: Array<[number, number]> = [];
      for (const p of pts) {
        const q = Math.hypot(p.x - yard.frame.x, p.z - yard.frame.z) <= reach ? toFrame(p.x, p.z) : null;
        if (q && inView(q, view)) run.push(q);
        else if (run.length) {
          if (run.length > 1) runs.push(run);
          run = [];
        }
      }
      if (run.length > 1) runs.push(run);
      if (runs.length) paths.push({ seg, runs });
    }
    const points: YardPlan['points'] = [];
    for (const p of track.allPoints) {
      // The legs start at the toe.
      const pose = track.endPoseOutward(p.normal);
      const at = toFrame(pose.x, pose.z);
      if (inView(at, view)) points.push({ id: p.id, at });
    }
    const signals: YardPlan['signals'] = [];
    for (const spec of yard.box?.signals ?? []) {
      const pose = track.poseAt(spec.at);
      const post = toFrame(pose.x, pose.z);
      if (!inView(post, view)) continue;
      // The lamp drawn off to the left of the way it reads, where the post stands.
      // (At a quay's box, two arms on the one post: the small one further out.)
      const side = yard.quay && signals.some((o) => o.post[0] === post[0] && o.post[1] === post[1]) ? 5.8 : 3.2;
      const at = toFrame(pose.x + Math.sin(pose.heading) * side, pose.z - Math.cos(pose.heading) * side);
      signals.push({ spec, at, post });
    }
    return { yard, view, toFrame, paths, points, signals };
  });
}
