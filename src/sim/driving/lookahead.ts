import type { Aspect, SignalBox, SignalSpec } from '../signalling/SignalBox';
import type { SegmentId, Track, TrackPosition } from '../track/Track';

/**
 * What a driver sees of the signals ahead: every signal that applies to a
 * train running from `from`, in that direction, within `max` metres.
 */

export interface SignalAhead {
  box: SignalBox;
  sig: SignalSpec;
  /** Metres ahead along the line. */
  distance: number;
  aspect: Aspect;
}

/** Signals by the segment they stand on, for looking up quickly. */
export type SignalIndex = Map<SegmentId, Array<{ box: SignalBox; sig: SignalSpec }>>;

export function indexSignals(boxes: SignalBox[]): SignalIndex {
  const index: SignalIndex = new Map();
  for (const box of boxes) {
    for (const sig of box.signals) {
      const list = index.get(sig.at.seg) ?? [];
      list.push({ box, sig });
      index.set(sig.at.seg, list);
    }
  }
  return index;
}

export function signalsAhead(track: Track, index: SignalIndex, from: TrackPosition, max: number): SignalAhead[] {
  const out: SignalAhead[] = [];
  track.walk(from.seg, from.s, from.dir, max, (span) => {
    for (const { box, sig } of index.get(span.seg) ?? []) {
      if (sig.at.dir !== span.travel || !box.applies(sig)) continue;
      const s = sig.at.s;
      const ahead = span.travel === 1 ? s > span.from && s <= span.to : s < span.from && s >= span.to;
      if (!ahead) continue;
      out.push({ box, sig, distance: span.startDistance + Math.abs(s - span.from), aspect: box.aspect(sig) });
    }
  });
  return out;
}
