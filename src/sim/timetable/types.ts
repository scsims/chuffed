import type { ConsistItem } from '../rolling/consists';
import type { PointsId, SegmentId, TrackPosition } from '../track/Track';
import type { StationThroat } from '../driving/StationThroat';

/**
 * The working timetable: every train of the day, with its times at each
 * place it calls at or passes. Places are named here and already resolved
 * to track positions, so the simulation needn't know about the network
 * that made them.
 */

/** Seconds since midnight. */
export type GameTime = number;

export type TrainKind = 'express' | 'stopping' | 'parcels' | 'goods' | 'mineral' | 'light-engine' | 'ecs';

/** What happens at a call, beyond stopping. */
export type Work =
  | { type: 'passengers' }
  | { type: 'parcels'; minutes: number }
  | {
      type: 'detach';
      vehicles: 'rear' | 'front';
      count: number;
      road: string;
      /**
       * At a yard off a Down main, for a computer goods to put them off itself:
       * the main-to-yard disc, the yard exit signal, the headshunt and its hand
       * points, and the yard connection's points.
       */
      yard?: { disc: TrackPosition; exit: TrackPosition; headshunt: SegmentId; points: string; junction: string };
    }
  | { type: 'attach'; road: string; at: 'rear' | 'front' }
  /**
   * At a yard off a Down main, the engine goes in alone for the wagons the
   * yard's done with, which its pilot has ready in the headshunt, and brings
   * them out on to the front of the train: which is no longer than `length`
   * with them, m.
   */
  | { type: 'collect'; length: number; yard: { disc: TrackPosition; exit: TrackPosition; headshunt: SegmentId; points: string; junction: string } }
  | { type: 'water' }
  /**
   * At a terminus, the engine runs round its coaches to take them back
   * (`RunRound`): off by the release crossover at the buffers' end, and back
   * on at the throat's. Each is named by its points on the arrival road and
   * on the departure road. If it goes on from there by another way than it
   * came, `route` is its description for the signalmen from then on.
   */
  | { type: 'run-round'; crossovers: Record<'throat' | 'release', { arrival: PointsId; departure: PointsId }>; route?: string }
  /**
   * At the seaside for the day: the coaches put away in the carriage roads,
   * the engine on shed and turned, and brought round to their other end to
   * push them into the platform for home (`CarriageWork`).
   */
  | { type: 'carriages'; throat: StationThroat }
  /**
   * At a mineral works's exchange sidings, a trip swaps its wagons: stood on
   * the loop's Road 1, the engine comes off, runs forward on to the works
   * line over the loop's far points (`east`), back along Road 2 and out over
   * the near points (`west`) on to the single line, and forward over the
   * loop's points to Road 3 (`road3`) on to the wagons waiting there. It
   * takes them away the way it came, engine first, running backwards.
   */
  | { type: 'exchange'; points: { west: string; road3: string; east: string } }
  /**
   * At the docks, off an Up main: set back by the disc (`disc`) down to the
   * empty one of the quays' `roads`, leave the wagons there, and take the
   * ones off the other (`QuayWork`). Each road's hand points are set from
   * `fan`, the first of them; `stand` is how far in a train's rear goes,
   * facing the buffers. Nothing's set back in while another engine is
   * anywhere on `area`: everything in there but the headshunt.
   */
  | { type: 'quays'; disc: TrackPosition; fan: PointsId; area: SegmentId[]; roads: Array<{ name: string; stand: TrackPosition; points: Array<[PointsId, 'normal' | 'reverse']> }> }
  /**
   * Into a yard off the main, out of the way of faster trains: whistle at
   * the disc (`disc`) for the road in, set back into the headshunt (over
   * hand points `points`, segment `headshunt`) until the engine is past the
   * exit signal (`exit`), and at the departure time whistle there to come
   * out.
   *
   * An Up goods (`over`) first sets back over the crossover on to the Down
   * main by the Up disc (`over.disc`), then runs forward into the yard by
   * the disc, engine first; and at its time sets back out on to the Down
   * main beyond the crossover's disc (`over.back`), and over on to the Up.
   *
   * At the train's first call, with `start`, it's made up there: it comes
   * on standing inside, engine at the exit signal, and only comes out. At
   * its last call (no departure), it goes inside and its run ends there.
   */
  | {
      type: 'refuge';
      disc: TrackPosition;
      exit: TrackPosition;
      headshunt: SegmentId;
      points: string;
      over?: { disc: TrackPosition; back: TrackPosition };
      start?: true;
      /**
       * In to a marshalling yard at the end of its run (`Reception`): on to a
       * reception road, the engine off to the engine siding, and the train
       * left for the yard's pilot to sort.
       */
      receive?: true;
      /**
       * Made up (`start`) in a marshalling yard by its pilot from the roads of
       * its fan (`Departure`), each road (from 0) with the place its wagons
       * are for; a van off the vans' road, first or last; left on the neck,
       * or on a reception road (`stow`) to be drawn out; at most `length` m.
       * Its engine comes off shed into the engine siding to take it.
       */
      makeUp?: { roads: Array<{ road: number; place?: string }>; vans: number; van: 'first' | 'last'; stow?: number; length: number };
    };

export interface Call {
  /** The place's id and name. */
  place: string;
  name: string;
  /** Where the front of the train stands, facing the way it runs (where it passes, the platform it runs by). */
  at?: TrackPosition;
  arrive?: GameTime;
  depart?: GameTime;
  /** A timing point it runs through. */
  pass?: GameTime;
  work: Work[];
}

export interface TimetabledTrain {
  /** Unique in the day: 'D1320', 'UX1415'. */
  id: string;
  /** For the player: '13.20 Polfield Central to Bradley'. */
  name: string;
  kind: TrainKind;
  /** Where the rear of the train comes on to the railway, facing the way it runs, and when. */
  enters: { at: TrackPosition; time: GameTime; /** The place it starts from, if it starts at a call rather than off the edge of the world. */ place?: string };
  /** A special's: who or what's on it, for its driver. */
  about?: string;
  /** Running late: it comes on this long after it's booked, s. */
  late?: number;
  /** Rear first, as `Railway.placeRake` takes them. */
  formation: ConsistItem[];
  /** In order, including where it starts and ends. */
  calls: Call[];
  /** m/s. */
  lineSpeed: number;
  /** Who works it. Only 'ai' trains are run by the timetable runner for now. */
  crew: 'ai' | 'player' | 'either';
  /** Its description for the signalmen, where routes part: 'branch' for a train to or from a branch; none for the main. */
  route?: string;
  /** Track it's to go slowly on, a siding down to a quay, say; and how fast, m/s. */
  slow?: { segments: SegmentId[]; speed: number };
}

/** Where a train stops: its calls with a stand position, and arrival or departure times. */
export const stoppingCalls = (t: TimetabledTrain): Call[] => t.calls.filter((c) => c.at && (c.arrive !== undefined || c.depart !== undefined));
