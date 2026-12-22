import type { Duty } from '../sim';
import type { Vec2 } from './city';
import type { Network, Station } from './network';
import { LineFrame } from './terrain';

/**
 * The railway as a set of lines, each straightened out along its own centre
 * line: the main, the branch, the line across the country and each mineral
 * branch; where each joins another; which of them somewhere is on; and the
 * way a turn of duty goes over them. For the maps.
 */

export type LineKind = 'main' | 'branch' | 'crossCountry' | 'mineral';

/** Where a line joins another. */
export interface Connection {
  /** How far along this line, m, and how far along the other. */
  c: number;
  there: number;
  /** The other line's id. */
  to: string;
  /** The junction's name. */
  junction: string;
}

export interface RailwayLine {
  id: string;
  /** As it's labelled: 'Main line', 'Kirkmount branch'. */
  name: string;
  kind: LineKind;
  frame: LineFrame;
  centreline: Vec2[];
  length: number;
  stations: Station[];
  connections: Connection[];
}

export function linesOf(network: Network): RailwayLine[] {
  const main: RailwayLine = { id: 'main', name: 'Main line', kind: 'main', frame: network.terrain.line, centreline: network.centreline, length: network.length, stations: network.stations, connections: [] };
  const lines = [main];
  /** Each joins the other, seen from both. */
  const join = (a: RailwayLine, c: number, b: RailwayLine, there: number, junction: string) => {
    a.connections.push({ c, there, to: b.id, junction });
    b.connections.push({ c: there, there: c, to: a.id, junction });
  };
  for (const b of network.branches) {
    const line: RailwayLine = {
      id: `branch:${b.name}`,
      name: `${b.name} branch`,
      kind: 'branch',
      frame: new LineFrame(b.centreline),
      centreline: b.centreline,
      length: b.centreline.at(-1)!.chainage,
      stations: [...b.stations, b.terminus],
      connections: [],
    };
    lines.push(line);
    join(main, network.junctions.find((j) => j.name === b.junction)!.chainage, line, 0, b.junction);
  }
  const x = network.crossCountry;
  if (x) {
    const line: RailwayLine = { id: 'crossCountry', name: x.name, kind: 'crossCountry', frame: new LineFrame(x.centreline), centreline: x.centreline, length: x.length, stations: x.stations, connections: [] };
    lines.push(line);
    const off = network.junctions.find((j) => j.name === x.junctions.branch)!;
    const branch = lines.find((l) => l.id === `branch:${off.branch}`)!;
    join(branch, branch.frame.locate(off.layout.box.x, off.layout.box.z)!.c, line, 0, off.name);
    join(main, network.junctions.find((j) => j.name === x.junctions.main)!.chainage, line, x.length, x.junctions.main);
  }
  for (const m of network.minerals) {
    const line: RailwayLine = { id: `mineral:${m.name}`, name: `${m.name} branch`, kind: 'mineral', frame: new LineFrame(m.centreline), centreline: m.centreline, length: m.centreline.at(-1)!.chainage, stations: [], connections: [] };
    lines.push(line);
    join(main, m.chainage, line, 0, m.junction);
  }
  for (const l of lines) l.connections.sort((a, b) => a.c - b.c);
  return lines;
}

export interface OnLine {
  line: RailwayLine;
  /** How far along it, and how far off its centre, north (left) of it, m. */
  c: number;
  t: number;
}

/** Where two lines run close, something stays on the one it was on unless the other's nearer by this, m. */
const STAY = 5;

/**
 * Which line somewhere is on, or beside: the nearest. `was` is the line it
 * was on when last asked, so that it doesn't flicker from one to another
 * where they part.
 */
export function lineAt(lines: RailwayLine[], x: number, z: number, was?: string): OnLine | null {
  let best: OnLine | null = null;
  let bestD = Infinity;
  for (const line of lines) {
    const at = line.frame.locate(x, z);
    if (!at) continue;
    // Beyond its end, as far off as its end is.
    const p = line.frame.at(at.c);
    const d = Math.hypot(p.x - x, p.z - z) - (line.id === was ? STAY : 0);
    if (d < bestD) {
      best = { line, c: Math.max(0, Math.min(line.length, at.c)), t: at.t };
      bestD = d;
    }
  }
  return best;
}

/** Part of a line, from one distance along it to another, the way it's run over. */
export interface Span {
  line: RailwayLine;
  from: number;
  to: number;
}

/** The way from one place on the railway to another, by as few lines as may be. */
export function wayBetween(lines: RailwayLine[], a: Pick<OnLine, 'line' | 'c'>, b: Pick<OnLine, 'line' | 'c'>): Span[] {
  const queue: Array<{ line: RailwayLine; c: number; spans: Span[] }> = [{ line: a.line, c: a.c, spans: [] }];
  const seen = new Set([a.line.id]);
  for (let at = queue.shift(); at; at = queue.shift()) {
    if (at.line === b.line) return [...at.spans, { line: at.line, from: at.c, to: b.c }];
    for (const k of at.line.connections) {
      if (seen.has(k.to)) continue;
      seen.add(k.to);
      queue.push({ line: lines.find((l) => l.id === k.to)!, c: k.there, spans: [...at.spans, { line: at.line, from: at.c, to: k.c }] });
    }
  }
  return [];
}

/** A turn of duty on the map: the way it goes, where it starts, and where it stops. A yard pilot's is only its yard. */
export interface TurnOnMap {
  spans: Span[];
  start: Vec2;
  stops: Vec2[];
}

export function turnOnMap(network: Network, lines: RailwayLine[], duty: Duty): TurnOnMap {
  const t = duty.train;
  // A works engine's is only its works.
  const works = network.minerals.find((m) => m.name === duty.works?.name)?.works;
  if (works) return { spans: [], start: { x: works.x, z: works.z }, stops: [] };
  if (!t) {
    const yard = network.yards.find((y) => `${y.name} Sidings` === duty.sorting?.yard) ?? network.yards[0]!;
    const { x, z } = yard.layout.frame;
    return { spans: [], start: { x, z }, stops: [] };
  }
  const start = network.track.poseAt(t.enters.at);
  const stops: Vec2[] = [];
  const spans: Span[] = [];
  let last = lineAt(lines, start.x, start.z)!;
  for (const c of t.calls) {
    const road = network.places.find((p) => p.id === c.place)?.roads[0];
    if (!road) continue;
    const p = network.track.poseAt(c.at ?? road.at);
    const at = lineAt(lines, p.x, p.z);
    if (!at) continue;
    spans.push(...wayBetween(lines, last, at));
    last = at;
    if (c.arrive !== undefined || c.depart !== undefined) stops.push({ x: p.x, z: p.z });
  }
  return { spans, start: { x: start.x, z: start.z }, stops };
}

const TOWN = { city: 'the city', market: 'a market town', through: 'a through town', mill: 'a mill town', steel: 'a steel town', resort: 'a seaside resort', port: 'a fishing port' } as const;

/** What there is on a seed's railway, in a few phrases, for choosing between seeds. */
export function aboutNetwork(network: Network): string[] {
  const km = (m: number) => `${Math.round(m / 1000)} km`;
  const [city, ...towns] = network.towns;
  const out = [`${km(network.length)} of main line from ${city!.name}, ${TOWN[city!.kind ?? 'city']}, by ${towns.map((t) => `${t.name}, ${TOWN[t.kind ?? 'market']}`).join(', and ')}`];
  for (const b of network.branches) {
    const summit = network.terrain.dales[network.branches.indexOf(b)]?.dale.plan.name;
    out.push(`a ${km(b.centreline.at(-1)!.chainage)} branch${summit ? ` over ${summit} summit` : ''} to ${b.name}${network.harbour?.name === b.name ? ', a fishing harbour with its own fish trains' : ''}`);
  }
  if (network.crossCountry) out.push(`${km(network.crossCountry.length)} across the country from there back to the main at ${network.crossCountry.junctions.main}`);
  for (const m of network.minerals) out.push(`${m.name}${m.internal || m.steelworks ? ', a large one with its own railway' : ''}`);
  const marshalling = network.yards.find((y) => y.kind === 'marshalling');
  if (marshalling) out.push(`a marshalling yard at ${marshalling.name}`);
  if (network.docks) out.push(`${network.docks.name} docks`);
  if (network.racecourse) out.push(`a racecourse by ${network.places.find((p) => p.id === network.racecourse!.station)!.name}`);
  if (network.river) out.push(network.river.great ? 'a great swing bridge over an estuary' : 'a river bridge');
  return out;
}
