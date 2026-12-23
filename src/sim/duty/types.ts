import type { VehicleSpec } from '../rolling/Vehicle';
import type { SegmentId, TrackPosition } from '../track/Track';
import type { GameTime, TimetabledTrain } from '../timetable/types';

/**
 * A turn of duty for the player: the engine they take, the train they work
 * (if any) with its calls and times, and the jobs to do. Jobs are checked by
 * where things end up, not how they got there: no shunting rules are
 * enforced.
 */

export type TaskCheck =
  /** These vehicles all stand on these segments; `detached`: and not coupled to the engine; `empty`: with nothing in them; `on`: and coupled to this one. */
  | { type: 'stand'; labels: string[]; segments: SegmentId[]; detached: boolean; empty?: boolean; on?: string }
  /** This one stands with its front within so far of a place, m, along the line or short of it. */
  | { type: 'at'; label: string; at: TrackPosition; within: number }
  /** The engine stands on one of these segments. */
  | { type: 'engine'; segments: SegmentId[] }
  /** These vehicles all coupled on behind the engine. */
  | { type: 'coupled'; labels: string[] }
  /** The engine's run round: coupled next to `next`, the vehicle that was at the far end, with all of these on. */
  | { type: 'run-round'; labels: string[]; next: string }
  /** Boiler pressure at least this, Pa gauge. */
  | { type: 'steam'; pressure: number }
  /** A fire of at least this many kg on the grate. */
  | { type: 'fire'; mass: number }
  /** Water in the gauge glass at least this high (0 bottom nut, 1 top). */
  | { type: 'glass'; level: number }
  /** Tanks or tender at least this full. */
  | { type: 'tanks'; fraction: number };

export interface DutyTask {
  text: string;
  check: TaskCheck;
  /** Preparation of the engine, done before the train leaves. */
  preparation?: boolean;
  /** Work at a call (the place's id): the train isn't away from there until it's done. */
  call?: string;
  /** When it's wanted by. */
  by?: GameTime;
  /** Only counts once every other job's done. */
  last?: boolean;
}

/** An engine a turn can be taken with. */
export interface EngineChoice {
  id: string;
  name: string;
  spec: VehicleSpec;
  label: string;
}

export interface Duty {
  id: string;
  title: string;
  /** A line or two for the start screen. */
  summary: string;
  bookOn: GameTime;
  /** Worked in the dark: listed with the night turns. */
  night?: boolean;
  /** The engine's label, and for a pilot turn its class. */
  engine: string;
  /** A pilot's: the engines there are to choose from, the usual one first; once chosen, just that one. */
  engines?: EngineChoice[];
  /** The train worked, with its calls; none for a yard pilot. */
  train?: TimetabledTrain;
  /**
   * Its train isn't made up yet: how it stands about, for the engine to
   * collect. So many vehicles of its formation, from the rear, stand from
   * each place on; the engine's the last of them.
   */
  stands?: Array<{ rearOf: TrackPosition; count: number }>;
  /** Other trains of the day this turn takes the place of, by id. */
  replaces?: string[];
  tasks: DutyTask[];
  /** Where vehicles are to go, by label, shown on their labels: 'Stoneburn Sidings, Road 2'. */
  destinations: Record<string, string>;
  /**
   * Where the train leaves a call with another rear vehicle than it started
   * with (a mineral trip, away from the works with the wagons waiting there,
   * or a train whose engine's run round it):
   * that vehicle's label, by the call's place.
   */
  rearFrom?: Record<string, string>;
  /**
   * A marshalling yard pilot's turn: the yard (its place's name), and the
   * through goods (by id) whose train's waiting there on a reception road
   * (by segment) to be sorted.
   */
  sorting?: { yard: string; train: string; road: SegmentId };
  /** A turn on the engine of a large works's own railway: the works, and which of its lines (from 0). */
  works?: { name: string; line: number };
  /** Out to a train that's failed on the road: where its rear stands, and what it's made up of. */
  failed?: { rear: TrackPosition; train: TimetabledTrain };
  /** A shift at the docks, on the dock company's own engine. */
  docks?: boolean;
  /** A ship that's booked to sail while it's on, waiting for the first job: her berth, by its place in `Docks.ships`, and when. */
  sailing?: { berth: number; at: GameTime };
}
