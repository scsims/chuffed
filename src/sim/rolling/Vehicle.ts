import type { TrackPosition } from '../track/Track';
import { SteamLocomotive, type SteamSpec } from '../steam/SteamLocomotive';
import type { AutoCocks } from '../steam/AutoCocks';
import type { AutoFireman } from '../steam/AutoFireman';

export type VehicleKind =
  | 'tank-engine'
  /** An engine that carries its water and coal in a tender behind it. */
  | 'tender-engine'
  /** A tender: coupled close behind its engine by a drawbar. */
  | 'tender'
  | 'open-wagon'
  /** A covered goods van. */
  | 'covered-van'
  | 'cattle-wagon'
  /** A flat truck: a container flat or a bolster wagon. */
  | 'flat-wagon'
  /** An iron hopper, emptied by a grab or through its bottom doors: ore. */
  | 'hopper-wagon'
  /** A great iron pot on wheels, for molten iron or slag. */
  | 'ladle-wagon'
  /** A low truck with a row of ingot moulds stood on it. */
  | 'ingot-car'
  | 'brake-van'
  /** A van that runs in passenger trains: parcels, luggage, fish. */
  | 'passenger-van'
  | 'coach'
  | 'brake-coach';
/** The front of a vehicle is the end its track position faces. */
export type VehicleEnd = 'front' | 'rear';

/**
 * What an open wagon carries, as it's seen: coal; merchandise under a
 * sheet; timber, bricks, stone or scrap; iron ore, and finished steel. And in a steelworks's own wagons,
 * molten iron or slag, or ingots still red.
 */
export type Cargo = 'coal' | 'merchandise' | 'timber' | 'bricks' | 'stone' | 'scrap' | 'dirt' | 'ash' | 'iron' | 'slag' | 'ingots' | 'ore' | 'steel';

/**
 * An engine's whistle. Fowler's engines kept the Midland's shrill brass
 * bell; Stanier's carried the Caledonian hooter, deep and hollow.
 */
export interface WhistleSpec {
  /** The note, Hz. */
  note: number;
  kind: 'bell' | 'hooter';
}

export interface TractionSpec {
  whistle: WhistleSpec;
  /** Tractive effort at 85% of boiler pressure, lbf, as the books give it. */
  ratedTractiveEffort: number;
  /** Maximum retarding force of the engine's own steam brake, N. */
  brakeForce: number;
  /** Sand carried in the sandboxes, kg. */
  sandCapacity: number;
  steam: SteamSpec;
}

export interface VehicleSpec {
  kind: VehicleKind;
  /** Class or diagram name, e.g. "LMS 3F 0-6-0T". */
  name: string;
  lengthOverBuffers: number; // m
  /** Axle positions from the vehicle's centre, metres, positive towards the front. */
  axleOffsets: number[];
  wheelDiameter: number; // m
  /** Diameter of each axle's wheels where they differ (carrying wheels on an engine), m. */
  wheelDiameters?: number[];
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
  /**
   * Retarding force of the automatic vacuum brake fully applied, N, for a
   * fitted vehicle (absent if unfitted). Every engine has an ejector and
   * carries the train pipe through, so its driver's brake works the train.
   */
  vacuumBrakeForce?: number;
  traction?: TractionSpec;
  /** The tender a tender engine runs with, coupled behind it. */
  tender?: VehicleSpec;
}

export interface LocoControls {
  /** 0 (shut) to 1 (fully open). */
  regulator: number;
  /** -1 full backward gear, 0 mid-gear, 1 full forward gear. */
  reverser: number;
  /** Driver's brake: steam brake on the engine, and the vacuum brake on a fitted train. 0 to 1. */
  brake: number;
  /** Whistle cord pulled. */
  whistle: boolean;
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
  /** What the load is, for an open wagon. */
  cargo: Cargo = 'coal';
  handBrakeOn = false;
  /** How far it's rolled over in a wagon tippler, or a ladle wagon's pot is tipped, to its left, rad: 0 upright. */
  tilt = 0;
  /** Total distance moved along the track, m (signed). */
  odometer = 0;
  /** How many times it's been put straight somewhere else (`Railway.teleport`), not run there. */
  teleports = 0;
  /**
   * Distance turned by the (driving) wheels' treads, m (signed). Equal to
   * the odometer unless the wheels have slipped or skidded.
   */
  wheelTravel = 0;
  /** Surface speed of the driving wheels, m/s; differs from velocity while slipping. */
  wheelSpeed = 0;
  /** Driving wheels spinning faster than the engine is moving. */
  slipping = false;
  /** Wheels locked by the brakes and sliding along the rail. */
  skidding = false;
  /** Sanders on (engines only). */
  sanding = false;
  /** Sand left in the sandboxes, kg. */
  sand: number;
  /** How hard the vacuum brake is applied on this vehicle, 0–1: follows the driver's brake along the train pipe. */
  trainBrake = 0;
  /** How hard the train control's putting the brakes on, over the driver's head, 0–1 (engines only). */
  warningBrake = 0;
  readonly controls: LocoControls | null;
  /** The brake as it's applied on an engine: by the driver, or harder, for them. */
  get engineBrake(): number {
    return Math.max(this.controls?.brake ?? 0, this.warningBrake);
  }
  /** The engine's fire, boiler and cylinders, if it is a locomotive. */
  readonly engine: SteamLocomotive | null;
  /** When set, the fire and water are looked after automatically. */
  autoFireman: AutoFireman | null = null;
  /** When set, the cylinder cocks are worked by the driver who has her (not the player). */
  autoCocks: AutoCocks | null = null;
  /** A label for display, e.g. a wagon number. */
  label: string;

  constructor(
    readonly spec: VehicleSpec,
    position: TrackPosition,
    label?: string,
  ) {
    this.id = nextId++;
    this.position = { ...position };
    this.controls = spec.traction ? { regulator: 0, reverser: 0, brake: 0, whistle: false } : null;
    this.engine = spec.traction ? new SteamLocomotive(spec.traction.steam, spec.wheelDiameter) : null;
    this.sand = spec.traction?.sandCapacity ?? 0;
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
