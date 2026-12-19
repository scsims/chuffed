import { workPoints, workSignal, type Aspect, type PointsId, type Railway, type SegmentId, type SignalBox, type SignalSpec, type SmallYard, type Vehicle } from '../sim';
import { blockSections, LineFrame, lineSignals, occupied, placeVehicle, type BlockSection, type LineSignal, type Network } from '../world';

/**
 * The line drawn as a signal box diagram: the Down line above the Up,
 * straightened out by chainage from the terminus at the west end. Each
 * block section lit red while a train is in it; the signals in their
 * places with their lamps showing the aspect; stations, yards, docks and
 * tunnels marked; and every train where it is, yours picked out. The
 * branch runs off its junction to a strip of its own underneath, and the
 * line across the country from near the branch's end to another below that.
 *
 * Below it, the yard nearest your engine drawn from its real track, the
 * sideways spacing opened out so the roads read: each set of points showing
 * the way it lies, every signal its aspect. Click points to move them over
 * and signals to clear them or put them back, by the box's levers where the
 * box works them, so the interlocking still has its say.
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
}

/** How much of a yard's frame the yard diagram shows, m: along the line, and across it. */
const YARD_VIEW = { x0: -115, x1: 345, z0: -24, z1: 21 };
/** Where the strip for the line across the country is drawn. */
const CROSS_COUNTRY_Y = 222;
/** Metres between samples along the track for the yard diagram. */
const SAMPLE = 3;

interface YardPlan {
  yard: MapYard;
  /** Each segment's track in the frame, as runs of (x, z) inside the view. */
  paths: Array<{ seg: SegmentId; runs: Array<Array<[number, number]>> }>;
  points: Array<{ id: PointsId; at: [number, number] }>;
  signals: Array<{ spec: SignalSpec; at: [number, number]; post: [number, number] }>;
}

/** Something on the map you can click. */
interface Target {
  x: number;
  y: number;
  r: number;
  tip: string;
  act: () => void;
}

export class NetworkMap {
  readonly element: HTMLCanvasElement;
  private readonly signals: LineSignal[];
  private readonly sections: BlockSection[];
  private readonly yards: YardPlan[];
  private readonly branchFrames: LineFrame[];
  private readonly crossFrame: LineFrame | null;
  private visible = false;
  private targets: Target[] = [];
  private hovered: Target | null = null;
  private last: { you: Vehicle; trains: MapTrain[] } | null = null;

  constructor(
    private readonly network: Network,
    private readonly railway: Railway,
    private readonly boxes: SignalBox[],
    yards: MapYard[],
    /** Tell the player what came of a click. */
    private readonly say: (text: string) => void,
  ) {
    this.element = document.createElement('canvas');
    this.element.id = 'map';
    this.element.style.display = 'none';
    this.signals = lineSignals(network.terrain.line, railway, boxes);
    this.sections = blockSections(this.signals, network.length);
    this.yards = planYards(railway, yards);
    this.branchFrames = network.branches.map((b) => new LineFrame(b.centreline));
    this.crossFrame = network.crossCountry ? new LineFrame(network.crossCountry.centreline) : null;
    this.element.addEventListener('pointermove', (e) => this.hover(e));
    this.element.addEventListener('pointerleave', () => this.setHover(null));
    this.element.addEventListener('click', (e) => this.click(e));
  }

  private targetAt(e: MouseEvent): Target | null {
    const r = this.element.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let best: Target | null = null;
    let bestD = Infinity;
    for (const t of this.targets) {
      const d = Math.hypot(t.x - x, t.y - y);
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
    if (this.last) this.draw(this.last.you, this.last.trains);
  }

  private target(x: number, y: number, r: number, tip: string, act: () => void): void {
    this.targets.push({ x, y, r, tip, act });
  }

  private workPoints(id: PointsId): void {
    this.say(workPoints(this.railway, this.boxes, id).text);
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

  /** Redraw: `you` is the player's engine, `trains` the services running. */
  draw(you: Vehicle, trains: MapTrain[]): void {
    if (!this.visible) return;
    this.last = { you, trains };
    const hovered = this.hovered;
    this.targets = [];
    const canvas = this.element;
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

    const { network, railway } = this;
    const left = 70;
    const right = w - 30;
    // The open country between towns drawn short, so the towns have the room.
    const COUNTRY_DRAWN = 1500;
    const drawn = (c: number) =>
      network.country.reduce((d, [c0, c1]) => d - Math.max(0, Math.min(c, c1) - c0) * (1 - COUNTRY_DRAWN / (c1 - c0)), c);
    const X = (c: number) => left + ((right - left) * drawn(c)) / drawn(network.length);
    const Y = { down: 78, up: 108, north: 52, south: 136 };
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';

    // Title and the ends of the line.
    ctx.fillStyle = COLOURS.text;
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(`${network.terminus.name.toUpperCase()} — THE LINE`, 12, 16);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = COLOURS.dim;
    ctx.fillText('Down', 12, Y.down);
    ctx.fillText('Up', 12, Y.up);
    ctx.textAlign = 'right';
    ctx.fillText('P: close   Red: section occupied   Click points or a signal to work it', w - 12, 16);
    ctx.textAlign = 'left';

    // Tunnels, behind the lines.
    for (const t of network.terrain.tunnels) {
      ctx.fillStyle = COLOURS.tunnel;
      ctx.fillRect(X(t.c0), Y.down - 12, X(t.c1) - X(t.c0), Y.up - Y.down + 24);
      ctx.fillStyle = COLOURS.dim;
      ctx.textAlign = 'center';
      ctx.fillText('tunnel', (X(t.c0) + X(t.c1)) / 2, Y.up + 20);
      ctx.textAlign = 'left';
    }
    // The country, and how far across it the line really runs.
    for (const [c0, c1] of network.country) {
      ctx.fillStyle = COLOURS.dim;
      ctx.textAlign = 'center';
      ctx.fillText(`· ${((c1 - c0) / 1000).toFixed(1)} km ·`, (X(c0) + X(c1)) / 2, (Y.down + Y.up) / 2);
      ctx.textAlign = 'left';
    }
    // Stations: platforms either side, the name above.
    const label = (text: string, c: number, y: number) => {
      ctx.fillStyle = COLOURS.text;
      ctx.textAlign = 'center';
      ctx.fillText(text, c, y);
      ctx.textAlign = 'left';
    };
    for (const s of network.stations) {
      ctx.fillStyle = COLOURS.platform;
      ctx.fillRect(X(s.from), Y.down - 9, X(s.to) - X(s.from), 4);
      ctx.fillRect(X(s.from), Y.up + 5, X(s.to) - X(s.from), 4);
      label(s.name, (X(s.from) + X(s.to)) / 2, 34);
    }
    label(network.terminus.name, X(90), 34);
    ctx.fillStyle = COLOURS.platform;
    ctx.fillRect(X(0), Y.down - 9, X(175) - X(0), 4);
    // Yards on the north, the docks on the south.
    for (const y of network.yards) {
      const c = network.terrain.line.locate(y.layout.frame.x, y.layout.frame.z)?.c ?? 0;
      ctx.strokeStyle = COLOURS.dim;
      ctx.lineWidth = 2;
      ctx.beginPath();
      // From the headshunt's end to the buffers, and the exit down to the junction.
      const size = y.layout.size;
      ctx.moveTo(X(c - size.neck - 20), Y.north);
      ctx.lineTo(X(c + size.roadsEnd - 100), Y.north);
      ctx.lineTo(X(c + size.roadsEnd), Y.down);
      ctx.stroke();
      label(y.kind === 'marshalling' ? `${y.name} marshalling yard` : `${y.name} yard`, X(c + 20), Y.north - 12);
    }
    const dock = network.terrain.line.locate(network.docks.origin.x, network.docks.origin.z)?.c ?? 0;
    ctx.strokeStyle = COLOURS.dim;
    ctx.beginPath();
    ctx.moveTo(X(dock), Y.up);
    ctx.lineTo(X(dock + 80), Y.south);
    ctx.lineTo(X(dock + 600), Y.south);
    ctx.stroke();
    label(`${network.docks.name} docks`, X(dock + 340), Y.south + 13);

    // Where everything is.
    const placed = railway.vehicles.map((v) => ({ v, at: placeVehicle(network.terrain.line, railway, v) }));
    const onLine = placed.flatMap((p) => (p.at ? [p.at] : []));

    // The block sections, lit when occupied.
    for (const s of this.sections) {
      const y = Y[s.line];
      const busy = occupied(s, onLine);
      ctx.strokeStyle = busy ? COLOURS.occupied : COLOURS.rail;
      ctx.lineWidth = busy ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(X(s.from) + 1.5, y);
      ctx.lineTo(X(s.to) - 1.5, y);
      ctx.stroke();
    }
    // Signals: a post on the line's outer side, the lamp showing the aspect.
    for (const s of this.signals) {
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

    // Trains: each coupled set as a bar along its line or siding, named.
    const seen = new Set<Vehicle>();
    const names = new Map<Vehicle, string>();
    for (const t of trains) for (const v of t.vehicles) names.set(v, t.name);
    for (const { v, at } of placed) {
      if (!at || seen.has(v)) continue;
      const set = railway.coupledSet(v);
      for (const u of set) seen.add(u);
      const parts = set.flatMap((u) => placed.find((p) => p.v === u)?.at ?? []);
      const from = Math.min(...parts.map((p) => p.from));
      const to = Math.max(...parts.map((p) => p.to));
      const mine = set.includes(you);
      const name = mine ? 'You' : (names.get(v) ?? (set.length > 1 ? `${set.length} vehicles` : v.label));
      const y = at.line === 'siding' ? (at.t > 0 ? Y.north : Y.south) : Y[at.line];
      ctx.fillStyle = mine ? COLOURS.you : names.has(v) ? COLOURS.train : COLOURS.wagons;
      const x0 = X(from);
      const x1 = Math.max(X(to), x0 + 4);
      ctx.fillRect(x0, y - 4, x1 - x0, 8);
      if (mine || names.has(v)) {
        ctx.fillStyle = mine ? COLOURS.you : COLOURS.text;
        ctx.textAlign = 'center';
        ctx.fillText(name, (x0 + x1) / 2, at.line === 'down' || (at.line === 'siding' && at.t > 0) ? y - 24 : y + 26);
        ctx.textAlign = 'left';
      }
    }

    this.drawBranches(ctx, you, names, X, Y.down, w);
    this.drawYard(ctx, you, w, h);

    // Ring whatever the pointer is over.
    const ring = hovered && this.targets.find((t) => t.tip === hovered.tip);
    if (ring) {
      this.hovered = ring;
      ctx.strokeStyle = COLOURS.hover;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /** Every train within reach of a line's frame, as blocks at `along` its strip, named. */
  private drawTrainsOn(ctx: CanvasRenderingContext2D, frame: LineFrame, along: (c: number) => number, y: number, you: Vehicle, names: Map<Vehicle, string>): void {
    const { railway } = this;
    const seen = new Set<Vehicle>();
    for (const v of railway.vehicles) {
      if (seen.has(v)) continue;
      const set = railway.coupledSet(v);
      for (const u of set) seen.add(u);
      const p = railway.bodyPose(v);
      const at = frame.locate(p.x, p.z);
      if (!at || Math.abs(at.t) > 4 || at.c < 1) continue;
      const mine = set.includes(you);
      ctx.fillStyle = mine ? COLOURS.you : names.has(v) ? COLOURS.train : COLOURS.wagons;
      ctx.fillRect(along(at.c) - 3, y - 4, 7, 8);
      if (mine || names.has(v)) {
        ctx.fillStyle = mine ? COLOURS.you : COLOURS.text;
        ctx.fillText(mine ? 'You' : names.get(v)!, along(at.c), y - 17);
      }
    }
  }

  /**
   * The line across the country: a strip below the branch's, from where it
   * leaves the branch at the right to where it joins the main at the left.
   */
  private drawCrossCountry(ctx: CanvasRenderingContext2D, you: Vehicle, names: Map<Vehicle, string>, from: [number, number], left: number): void {
    const x = this.network.crossCountry;
    if (!x) return;
    const y = CROSS_COUNTRY_Y;
    const right = from[0] - 24;
    const along = (c: number) => right - ((right - left) * c) / x.length;
    ctx.strokeStyle = COLOURS.rail;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(right, y);
    ctx.lineTo(left, y);
    ctx.stroke();
    for (const s of x.stations) {
      ctx.fillStyle = COLOURS.platform;
      ctx.fillRect(along(s.to), y - 9, Math.max(6, along(s.from) - along(s.to)), 4);
      ctx.fillStyle = COLOURS.text;
      ctx.fillText(s.name, along((s.from + s.to) / 2), y + 15);
    }
    ctx.fillStyle = COLOURS.dim;
    ctx.textAlign = 'left';
    ctx.fillText('To the main at', 12, y - 7);
    ctx.fillText(`${x.junctions.main}, ${(x.length / 1000).toFixed(1)} km`, 12, y + 7);
    ctx.textAlign = 'center';
    this.drawTrainsOn(ctx, this.crossFrame!, along, y, you, names);
  }

  /** Each branch, drawn off its junction to a strip of its own below the main: its stations, and the trains on it. */
  private drawBranches(ctx: CanvasRenderingContext2D, you: Vehicle, names: Map<Vehicle, string>, X: (c: number) => number, main: number, w: number): void {
    const { network } = this;
    network.branches.forEach((b, i) => {
      const junction = network.junctions.find((j) => j.name === b.junction)!;
      const y = 178;
      const x0 = X(junction.chainage);
      const left = x0 + 60;
      const right = w - 110;
      const length = b.centreline.at(-1)!.chainage;
      const along = (c: number) => left + ((right - left) * c) / length;
      ctx.strokeStyle = COLOURS.rail;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x0, main);
      ctx.lineTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.textAlign = 'center';
      // Over the hills: the viaduct, its arches under the line; the tunnel; and the summit between.
      for (const { dale } of network.terrain.dales.slice(i, i + 1)) {
        const { viaduct, summit, name } = dale.plan;
        ctx.fillStyle = COLOURS.tunnel;
        ctx.fillRect(along(dale.tunnel.c0), y - 8, along(dale.tunnel.c1) - along(dale.tunnel.c0), 16);
        ctx.fillStyle = COLOURS.platform;
        for (let k = 0; k < 4; k++) ctx.fillRect(along(viaduct.c0 + ((viaduct.c1 - viaduct.c0) * k) / 3) - 1, y + 2, 2, 6);
        ctx.strokeStyle = COLOURS.rail;
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();
        ctx.fillStyle = COLOURS.dim;
        ctx.fillText('tunnel', along((dale.tunnel.c0 + dale.tunnel.c1) / 2), y + 15);
        ctx.fillText('viaduct', along(viaduct.mid), y + 15);
        ctx.fillText(`${name} summit`, along(summit), y - 14);
      }
      for (const s of [...b.stations, b.terminus]) {
        ctx.fillStyle = COLOURS.platform;
        ctx.fillRect(along(s.from), y - 9, Math.max(6, along(s.to) - along(s.from)), 4);
        ctx.fillStyle = COLOURS.text;
        ctx.fillText(s.name, along((s.from + s.to) / 2), y + 15);
      }
      // Its goods yard, above the line as it lies off the Down.
      const at = this.branchFrames[i]!.locate(b.yard.layout.frame.x, b.yard.layout.frame.z)!.c;
      const size = b.yard.layout.size;
      ctx.strokeStyle = COLOURS.dim;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(along(at - size.neck - 20), y - 14);
      ctx.lineTo(along(at + size.roadsEnd - 100), y - 14);
      ctx.lineTo(along(at + size.roadsEnd), y);
      ctx.stroke();
      ctx.fillStyle = COLOURS.text;
      ctx.fillText(`${b.yard.name} yard`, along(at + 80), y - 24);
      const cross = network.junctions.find((j) => j.branch === b.name);
      if (cross) this.drawCrossCountry(ctx, you, names, [along(this.branchFrames[i]!.locate(cross.layout.box.x, cross.layout.box.z)!.c), y], 190);
      this.drawTrainsOn(ctx, this.branchFrames[i]!, along, y, you, names);
      ctx.textAlign = 'left';
    });
  }

  /** The yard nearest your engine, from its real track. */
  private drawYard(ctx: CanvasRenderingContext2D, you: Vehicle, w: number, h: number): void {
    if (this.yards.length === 0) return;
    const { railway } = this;
    const at = railway.bodyPose(you);
    const plan = this.yards.reduce((a, b) =>
      Math.hypot(b.yard.frame.x - at.x, b.yard.frame.z - at.z) < Math.hypot(a.yard.frame.x - at.x, a.yard.frame.z - at.z) ? b : a,
    );
    const { yard } = plan;
    const top = this.network.crossCountry ? CROSS_COUNTRY_Y + 42 : 224;
    const bottom = h - 14;
    const left = 70;
    const right = w - 30;
    const X = (x: number) => left + ((x - YARD_VIEW.x0) / (YARD_VIEW.x1 - YARD_VIEW.x0)) * (right - left);
    const Y = (z: number) => top + ((YARD_VIEW.z1 - z) / (YARD_VIEW.z1 - YARD_VIEW.z0)) * (bottom - top);

    ctx.strokeStyle = '#4a4134';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(12, top - 14.5);
    ctx.lineTo(w - 12, top - 14.5);
    ctx.stroke();
    ctx.fillStyle = COLOURS.text;
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(`${yard.name.toUpperCase()} YARD — ${yard.box.name}`, 12, top);
    ctx.font = '11px system-ui, sans-serif';

    // The legs points aren't lying for, dimmed.
    const unset = new Set<SegmentId>();
    for (const { id } of plan.points) {
      const p = railway.track.points(id);
      unset.add(p.setting === 'normal' ? p.reverse.seg : p.normal.seg);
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
    const toFrame = frameOf(yard.frame);
    for (const v of railway.vehicles) {
      const p = railway.bodyPose(v);
      const half = v.halfLength;
      const a = toFrame(p.x - Math.cos(p.heading) * half, p.z - Math.sin(p.heading) * half);
      const b = toFrame(p.x + Math.cos(p.heading) * half, p.z + Math.sin(p.heading) * half);
      if (!inView(a) && !inView(b)) continue;
      const mine = railway.coupledSet(v).includes(you);
      ctx.strokeStyle = mine ? COLOURS.you : v.engine ? COLOURS.train : COLOURS.wagons;
      ctx.lineWidth = 7;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      // Leave a gap at the buffers so each vehicle shows.
      const gap = 0.6 / (2 * half);
      ctx.moveTo(X(a[0] + (b[0] - a[0]) * gap), Y(a[1] + (b[1] - a[1]) * gap));
      ctx.lineTo(X(b[0] - (b[0] - a[0]) * gap), Y(b[1] - (b[1] - a[1]) * gap));
      ctx.stroke();
    }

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
      ctx.fillText(id.split(' ').pop()!, px, py - 11);
      ctx.textAlign = 'left';
      const how = worked ? 'box lever' : 'hand points';
      this.target(px, py, 10, `${id} (${how}): lying ${p.setting}. Click to move over`, () => this.workPoints(id));
    }

    // Signals: the post from the line, the lamp showing its aspect, the lever number.
    for (const { spec, at: [x, z], post: [qx, qz] } of plan.signals) {
      const lx = X(x);
      const ly = Y(z);
      ctx.strokeStyle = COLOURS.dim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(qx), Y(qz));
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.fillStyle = LAMP[yard.box.aspect(spec)];
      ctx.beginPath();
      if (spec.kind === 'shunt') ctx.rect(lx - 3.5, ly - 3.5, 7, 7);
      else ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOURS.dim;
      ctx.fillText(String(spec.lever), lx + 7, ly);
      this.target(lx, ly, 9, `${yard.box.name}: ${spec.lever} ${spec.name}. Click to ${yard.box.isOff(spec) ? 'put back' : 'clear'}`, () =>
        this.workSignal(yard.box, spec),
      );
    }
    ctx.fillStyle = COLOURS.dim;
    ctx.textAlign = 'right';
    ctx.fillText('Points: white by lever, gold by hand, filled when lying reverse', w - 12, top);
    ctx.textAlign = 'left';
  }
}

/** World (x, z) to a yard's frame. */
function frameOf(f: SmallYard['frame']): (x: number, z: number) => [number, number] {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return (x, z) => {
    const dx = x - f.x;
    const dz = z - f.z;
    return [dx * c + dz * s, dx * s - dz * c];
  };
}

const inView = ([x, z]: [number, number]) => x >= YARD_VIEW.x0 && x <= YARD_VIEW.x1 && z >= YARD_VIEW.z0 && z <= YARD_VIEW.z1;

/** Each yard's track, points and signals, in its own frame. */
function planYards(railway: Railway, yards: MapYard[]): YardPlan[] {
  const { track } = railway;
  // Sample the whole railway once; each yard keeps what falls in its view.
  const samples = track.segments.map((seg) => {
    const n = Math.max(1, Math.ceil(seg.length / SAMPLE));
    const pts: Array<{ x: number; z: number }> = [];
    for (let i = 0; i <= n; i++) pts.push(track.poseAt({ seg: seg.id, s: (seg.length * i) / n, dir: 1 }));
    return { seg: seg.id, pts };
  });
  return yards.map((yard) => {
    const toFrame = frameOf(yard.frame);
    // A cheap test first: the view's corners lie within this of the frame's origin.
    const reach = Math.hypot(YARD_VIEW.x1, YARD_VIEW.z0) + SAMPLE;
    const paths: YardPlan['paths'] = [];
    for (const { seg, pts } of samples) {
      const runs: Array<Array<[number, number]>> = [];
      let run: Array<[number, number]> = [];
      for (const p of pts) {
        const q = Math.hypot(p.x - yard.frame.x, p.z - yard.frame.z) <= reach ? toFrame(p.x, p.z) : null;
        if (q && inView(q)) run.push(q);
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
      if (inView(at)) points.push({ id: p.id, at });
    }
    const signals: YardPlan['signals'] = [];
    for (const spec of yard.box.signals) {
      const pose = track.poseAt(spec.at);
      const post = toFrame(pose.x, pose.z);
      if (!inView(post)) continue;
      // The lamp drawn off to the left of the way it reads, where the post stands.
      const side = 3.2;
      const at = toFrame(pose.x + Math.sin(pose.heading) * side, pose.z - Math.cos(pose.heading) * side);
      signals.push({ spec, at, post });
    }
    return { yard, paths, points, signals };
  });
}
