import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { Aspect, SignalBox } from '../signalling/SignalBox';
import { gradeText, lineAhead, travelOf, type LineAhead } from '../duty/lineAhead';
import type { TrackPosition } from '../track/Track';
import { indexSignals, signalsAhead, type SignalIndex } from './lookahead';
import { leadingEnd } from './Lookout';

/** The next running signal, the next stop and the gradient: what the strip along the top tells the driver. */
export interface RoadAhead {
  signal: {
    name: string;
    distant: boolean;
    /** From the leading end of the train, m. */
    distance: number;
    /** Null till it's in sight: he knows where it is, not how it stands. */
    aspect: Aspect | null;
  } | null;
  /** To the place asked for, from the engine, m; null if it isn't on the road ahead. */
  toStop: number | null;
  grade: string;
  line: LineAhead;
}

/** How far it looks for a signal, m; and for the stop. */
const SIGNAL_REACH = 8000;
const STOP_REACH = 20_000;

export class RoadScout {
  private readonly signals: SignalIndex;

  constructor(
    private readonly railway: Railway,
    boxes: SignalBox[],
  ) {
    this.signals = indexSignals(boxes);
  }

  /** `sight`: how far off a signal can be made out, m. */
  look(engine: Vehicle, sight: number, stop?: TrackPosition): RoadAhead {
    const { track } = this.railway;
    const travel = travelOf(engine);
    const { front } = leadingEnd(this.railway, engine, travel === engine.position.dir);
    const next = signalsAhead(track, this.signals, front, SIGNAL_REACH).find((a) => a.sig.kind !== 'shunt');
    const line = lineAhead(track, engine.position, travel, STOP_REACH, stop);
    return {
      signal: next
        ? { name: `${next.box.name} ${next.sig.name}`, distant: next.sig.kind === 'distant', distance: next.distance, aspect: next.distance <= sight ? next.aspect : null }
        : null,
      toStop: line.distance,
      grade: gradeText(line.stretches[0]?.grade ?? 0),
      line,
    };
  }
}
