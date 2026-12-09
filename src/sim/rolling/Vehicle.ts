import type { TrackPosition } from '../track/Track';

export type VehicleKind = 'tank-engine' | 'open-wagon' | 'brake-van';
/** The front of a vehicle is the end its track position faces. */
export type VehicleEnd = 'front' | 'rear';

export interface TractionSpec {
  /** Starting tractive effort, N. */
  maxTractiveEffort: number;
  /** Power at the rail used to cap effort at speed, W. A placeholder until the steam model exists. */
  power: number;
  /** Maximum retarding force of the engine's own steam brake, N. */
  brakeForce: number;
}

export interface VehicleSpec {
  kind: VehicleKind;
  /** Class or diagram name, e.g. "LMS 3F 0-6-0T". */
  name: string;
  lengthOverBuffers: number; // m
  /** Axle positions from the vehicle's centre, metres, positive towards the front. */
  axleOffsets: number[];
  wheelDiameter: number; // m
  tareMass: number; // kg
  /** Maximum payload, kg (0 if it carries nothing). */
  capacity: number;
  /** Extra effective mass from spinning wheels and motion, as a fraction of mass. */
  rotationalMassFactor: number;
  /** Rolling resistance as a fraction of weight (resistance force = coefficient × m × g). */
  rollingResistance: number;
  /** Maximum retarding force of the hand brake when pinned down or screwed on, N (0 if none). */
  handBrakeForce: number;
  /** Free slack in the coupling when the buffers just touch, m. */
  couplingSlack: number;
  traction?: TractionSpec;
}

export interface LocoControls {
  /** 0 (shut) to 1 (fully open). */
  regulator: number;
  /** -1 full backward gear, 0 mid-gear, 1 full forward gear. */
  reverser: number;
  /** Steam brake application, 0 to 1. */
  brake: number;
}

let nextId = 1;

export class Vehicle {
  readonly id: number;
  /** Position of the vehicle's centre. */
  position: TrackPosition;
  /** Speed along the track, m/s; positive means moving towards the vehicle's front. */
  velocity = 0;
  /** Payload carried, kg. */
  load = 0;
  handBrakeOn = false;
  /** Total distance rolled, m (signed), for turning the wheels. */
  odometer = 0;
  readonly controls: LocoControls | null;
  /** A label for display, e.g. a wagon number. */
  label: string;

  constructor(
    readonly spec: VehicleSpec,
    position: TrackPosition,
    label?: string,
  ) {
    this.id = nextId++;
    this.position = { ...position };
    this.controls = spec.traction ? { regulator: 0, reverser: 0, brake: 0 } : null;
    this.label = label ?? `${spec.name} #${this.id}`;
  }

  get mass(): number {
    return this.spec.tareMass + this.load;
  }

  get effectiveMass(): number {
    return this.mass * (1 + this.spec.rotationalMassFactor);
  }

  get halfLength(): number {
    return this.spec.lengthOverBuffers / 2;
  }
}
