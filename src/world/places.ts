import type { SegmentId, Track, TrackPosition } from '../sim';

/**
 * Every place on the railway a train can be booked to: stations, the
 * terminus, the yards, the docks, the fish quays and the engine shed, each with its roads
 * and where a train stands on them. Timetables name places and roads; the
 * track positions are worked out here, once, from what was laid.
 */

export type PlaceKind = 'terminus' | 'station' | 'yard' | 'docks' | 'shed' | 'junction' | 'works' | 'quay';

export interface PlaceRoad {
  /** 'Down platform', 'Road 2', 'North quay'... */
  name: string;
  /**
   * Where the front of a train arriving on the road comes to rest, facing
   * the way it arrived: at a platform, the stopping mark; on a dead-end
   * road, a few metres short of the buffer stops.
   */
  at: TrackPosition;
}

export interface Place {
  /** Short and stable, from the name: 'stoneburn-sidings'. */
  id: string;
  name: string;
  kind: PlaceKind;
  /**
   * Chainage along the main line, m: places sort west to east by it. On a
   * branch, the junction's chainage and the distance on out along the branch.
   */
  chainage: number;
  roads: PlaceRoad[];
  /** The branch it's on, by its terminus's name; the main line's places have none. */
  branch?: string;
}

/** How far short of the buffer stops a train draws up on a dead-end road, m. */
export const SHORT_OF_BUFFERS = 8;

export function placeId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Where a train comes to rest facing the buffer stops on a dead-end road that ends on this segment. */
export function toBuffers(track: Track, seg: SegmentId, short = SHORT_OF_BUFFERS): TrackPosition {
  const s = track.segment(seg);
  if (track.isEndOfLine({ seg, end: 'B' })) return { seg, s: Math.max(0, s.length - short), dir: 1 };
  if (track.isEndOfLine({ seg, end: 'A' })) return { seg, s: Math.min(s.length, short), dir: -1 };
  throw new Error(`Segment ${seg} (${s.name ?? 'unnamed'}) has no buffer stop`);
}

/** The dead-end segment of a road laid in several named pieces. */
export function deadEnd(track: Track, name: string): SegmentId {
  const seg = track.segments.find(
    (s) => s.name === name && (track.isEndOfLine({ seg: s.id, end: 'A' }) || track.isEndOfLine({ seg: s.id, end: 'B' })),
  );
  if (!seg) throw new Error(`No dead end named ${name}`);
  return seg.id;
}

export function place(name: string, kind: PlaceKind, chainage: number, roads: PlaceRoad[], branch?: string): Place {
  return { id: placeId(name), name, kind, chainage, roads, ...(branch ? { branch } : {}) };
}

/** A place's road by name, or an error naming what there is. */
export function roadOf(p: Place, name: string): PlaceRoad {
  const r = p.roads.find((x) => x.name === name);
  if (!r) throw new Error(`${p.name} has no road ${name} (it has ${p.roads.map((x) => x.name).join(', ')})`);
  return r;
}
