import type { Vec2 } from './city';

/**
 * Road bridges: hump-backed stone bridges carrying the streets over the
 * canal, and over the river, long bridges on piers standing in the water,
 * one of stone arches, one of wrought-iron girders; those on the ships' way
 * between the docks and the sea with a swing span in the middle.
 */
export type BridgeKind = 'humpback' | 'stoneArches' | 'girder';

export interface Bridge {
  kind: BridgeKind;
  /** Middle of the deck, and the way the road runs across, radians. */
  x: number;
  z: number;
  angle: number;
  /** Abutment to abutment, and the roadway's width between parapets, m. */
  length: number;
  width: number;
  /** The water below. */
  waterLevel: number;
  /** The gap to be spanned, centred: water and towpaths, or the river from bank to bank. */
  span: number;
  /** Its middle opens for ships, on `OPENING`'s lines. */
  opens?: boolean;
}

/**
 * A river bridge's opening span: swung on a round pier in midstream, m each
 * way along the road from it. Ships pass either side, between the timber
 * jetty the span lies over when it's open and the pier its end rests on.
 */
export const OPENING = { half: 28, jetty: 6.2, pier: 3.5 } as const;

/** Points along and either side of a bridge and its approaches, for keeping buildings off it. */
export function bridgeClearance(b: Bridge, approach: number, half: number): Vec2[] {
  const out: Vec2[] = [];
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  const reach = b.length / 2 + approach;
  for (let t = -reach; t <= reach; t += 4) {
    for (let w = -half; w <= half; w += 4) out.push({ x: b.x + t * c - w * s, z: b.z + t * s + w * c });
  }
  return out;
}
