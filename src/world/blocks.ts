import type { Railway, SignalBox, SignalKind, SignalSpec, Vehicle } from '../sim';
import { TRACK_SPACING } from './network';
import type { LineFrame } from './terrain';

/**
 * The running lines as the signalmen see them: the main-line signals in
 * order along each line, the block sections between them, and which are
 * occupied. Worked from positions on the ground, by chainage along the
 * line and offset from its centre: the Down line runs east on the north
 * side, the Up line west on the south.
 */

export type RunningLine = 'down' | 'up';

export interface LineSignal {
  box: SignalBox;
  spec: SignalSpec;
  kind: SignalKind;
  line: RunningLine;
  chainage: number;
}

export interface BlockSection {
  line: RunningLine;
  /** Chainage, from < to. */
  from: number;
  to: number;
  /** The stop signal a train enters by, if any (none at the line's start). */
  entry: LineSignal | null;
}

/** Where something is: on a running line, or in a siding, yard or dock off it (`t`: offset north, m). */
export interface Placed {
  line: RunningLine | 'siding';
  chainage: number;
  t: number;
}

const HALF = TRACK_SPACING / 2;
/** On a running line if this near its centre, m. */
const ON_LINE = 0.9;

export function locate(frame: LineFrame, x: number, z: number): Placed | null {
  const f = frame.locate(x, z);
  if (!f) return null;
  const line = Math.abs(f.t - HALF) < ON_LINE ? 'down' : Math.abs(f.t + HALF) < ON_LINE ? 'up' : 'siding';
  return { line, chainage: f.c, t: f.t };
}

/** The stop and distant signals on the running lines, each line's in its direction of travel. */
export function lineSignals(frame: LineFrame, railway: Railway, boxes: SignalBox[]): LineSignal[] {
  const out: LineSignal[] = [];
  for (const box of boxes) {
    for (const spec of box.signals) {
      // A junction's branch arm stands beside its main arm: the main's block begins at the main arm.
      if (spec.kind === 'shunt' || spec.bracket === 'branch') continue;
      // Where it reads, on the track, facing the way it governs.
      const pose = railway.track.poseAt(spec.at);
      const f = frame.locate(pose.x, pose.z);
      if (!f) continue;
      const east = Math.cos(pose.heading - frame.at(f.c).heading) > 0;
      const line: RunningLine = east ? 'down' : 'up';
      // Only the running lines' own signals, read the right way: not a siding's.
      if (Math.abs(f.t - (line === 'down' ? HALF : -HALF)) > ON_LINE) continue;
      out.push({ box, spec, kind: spec.kind, line, chainage: f.c });
    }
  }
  return out.sort((a, b) => a.chainage - b.chainage);
}

/** Each line's block sections: from stop signal to stop signal, in the direction of travel. */
export function blockSections(signals: LineSignal[], length: number): BlockSection[] {
  const out: BlockSection[] = [];
  for (const line of ['down', 'up'] as const) {
    const stops = signals.filter((s) => s.line === line && s.kind === 'stop');
    if (line === 'down') {
      let from = 0;
      let entry: LineSignal | null = null;
      for (const s of stops) {
        out.push({ line, from, to: s.chainage, entry });
        from = s.chainage;
        entry = s;
      }
      out.push({ line, from, to: length, entry });
    } else {
      let to = length;
      let entry: LineSignal | null = null;
      for (const s of [...stops].reverse()) {
        out.push({ line, from: s.chainage, to, entry });
        to = s.chainage;
        entry = s;
      }
      out.push({ line, from: 0, to, entry });
    }
  }
  return out;
}

/** Each vehicle's extent along the line, and whether it's on a running line. */
export function placeVehicle(frame: LineFrame, railway: Railway, v: Vehicle): (Placed & { from: number; to: number }) | null {
  const pose = railway.bodyPose(v);
  const p = locate(frame, pose.x, pose.z);
  if (!p) return null;
  return { ...p, from: p.chainage - v.halfLength, to: p.chainage + v.halfLength };
}

/** Whether a section has any vehicle in it. */
export function occupied(section: BlockSection, vehicles: Array<Placed & { from: number; to: number }>): boolean {
  return vehicles.some((v) => v.line === section.line && v.to > section.from && v.from < section.to);
}
