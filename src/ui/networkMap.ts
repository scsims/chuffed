import type { Aspect, Railway, SignalBox, Vehicle } from '../sim';
import { blockSections, lineSignals, occupied, placeVehicle, type BlockSection, type LineSignal, type Network } from '../world';

/**
 * The line drawn as a signal box diagram: the Down line above the Up,
 * straightened out by chainage from the terminus at the west end. Each
 * block section lit red while a train is in it; the signals in their
 * places with their lamps showing the aspect; stations, yards, docks and
 * tunnels marked; and every train where it is, yours picked out.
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
};
const LAMP: Record<Aspect, string> = { danger: '#e0473a', caution: '#f2b33d', clear: '#5fd07a' };

export interface MapTrain {
  vehicles: Vehicle[];
  name: string;
}

export class NetworkMap {
  readonly element: HTMLCanvasElement;
  private readonly signals: LineSignal[];
  private readonly sections: BlockSection[];
  private visible = false;

  constructor(
    private readonly network: Network,
    private readonly railway: Railway,
    boxes: SignalBox[],
  ) {
    this.element = document.createElement('canvas');
    this.element.id = 'map';
    this.element.style.display = 'none';
    this.signals = lineSignals(network.terrain.line, railway, boxes);
    this.sections = blockSections(this.signals, network.length);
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
    const X = (c: number) => left + ((right - left) * c) / network.length;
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
    ctx.fillText('P: close   Red: section occupied', w - 12, 16);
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
      ctx.moveTo(X(c - 120), Y.north);
      ctx.lineTo(X(c + 160), Y.north);
      ctx.lineTo(X(c + 260), Y.down);
      ctx.stroke();
      label(`${y.name} yard`, X(c + 20), Y.north - 12);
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
  }
}
