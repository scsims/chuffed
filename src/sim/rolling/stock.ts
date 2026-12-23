import { FOOT, GALLON, INCH, LONG_TON, PSI } from '../units';
import type { SteamSpec } from '../steam/SteamLocomotive';
import type { VehicleSpec } from './Vehicle';

/**
 * Rolling stock for the first prototype, from published dimensions where
 * they are known. Resistances, brake forces and the placeholder power figure
 * are estimates, to be refined when the steam model arrives.
 */

const ft = (feet: number, inches = 0) => feet * FOOT + inches * INCH;

/** Three-link couplings hang loose: about 6 inches of free slack. */
const THREE_LINK_SLACK = ft(0, 6);
/** A screw coupling is tightened up until the buffers touch. */
const SCREW_SLACK = ft(0, 1);

/**
 * LMS Fowler 3F 0-6-0T, the "Jinty": 4 ft 7 in coupled wheels, 8 ft + 8 ft 6 in
 * coupled wheelbase, 49 tons 10 cwt in working order, 20,835 lbf tractive
 * effort at 85% boiler pressure.
 */
export const JINTY: VehicleSpec = {
  kind: 'tank-engine',
  name: 'LMS 3F 0-6-0T',
  lengthOverBuffers: ft(31, 4.5),
  // Centre of the body is slightly behind the middle axle.
  axleOffsets: [ft(8) + 0.1, 0.1, -ft(8, 6) + 0.1],
  wheelDiameter: ft(4, 7),
  tareMass: 49.5 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.12,
  rollingResistance: 0.008, // includes the motion's internal friction
  handBrakeForce: 30_000,
  couplingSlack: SCREW_SLACK,
  traction: {
    // The Midland's shrill brass bell.
    whistle: { note: 790, kind: 'bell' },
    ratedTractiveEffort: 20_835,
    brakeForce: 0.12 * 49.5 * LONG_TON * 9.81,
    // Gravity sanders ahead of the leading and trailing coupled wheels.
    sandCapacity: 200,
    // Saturated boiler at 160 psi, 16 sq ft grate, two inside 18 × 26 in
    // cylinders; 1,200 gallons of water in the side tanks, 2¼ tons of coal.
    steam: {
      workingPressure: 160 * PSI,
      grateArea: 16 * FOOT * FOOT,
      cylinders: 2,
      bore: ft(0, 18),
      stroke: ft(0, 26),
      clearance: 0.08,
      maxCutoff: 0.75,
      regulatorArea: 0.0025,
      steamChestVolume: 0.12,
      mechanicalEfficiency: 0.88,
      boiler: { crownVolume: 3.2, waterSurfaceArea: 3.5, glassBottom: 0.08, glassTop: 0.38 },
      tankCapacity: 1200 * GALLON,
      bunkerCapacity: 2.25 * LONG_TON,
      injectorDelivery: 1.5,
      adhesiveMass: 49.5 * LONG_TON,
    },
  },
};

/**
 * LMS Fowler 4P 2-6-4T of 1927, the suburban passenger tank: 5 ft 9 in
 * coupled wheels, 38 ft 6 in total wheelbase, 86 tons 5 cwt in working
 * order, 200 psi, two outside 19 × 26 in cylinders, 23,125 lbf tractive
 * effort. Modelled as saturated, like the Jinty (the real engines were
 * superheated).
 */
export const FOWLER_4P_TANK: VehicleSpec = {
  kind: 'tank-engine',
  name: 'LMS 4P 2-6-4T',
  lengthOverBuffers: ft(47, 2.5),
  // Pony truck, three coupled axles, trailing bogie.
  axleOffsets: [ft(17, 3), ft(9, 9), ft(1, 9), -ft(6, 6), -ft(14, 6), -ft(21)],
  wheelDiameter: ft(5, 9),
  wheelDiameters: [ft(3, 3.5), ft(5, 9), ft(5, 9), ft(5, 9), ft(3, 3.5), ft(3, 3.5)],
  tareMass: 86.25 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.1,
  rollingResistance: 0.007,
  handBrakeForce: 40_000,
  couplingSlack: SCREW_SLACK,
  traction: {
    whistle: { note: 640, kind: 'bell' },
    ratedTractiveEffort: 23_125,
    brakeForce: 0.12 * 86.25 * LONG_TON * 9.81,
    sandCapacity: 250,
    // 25 sq ft grate; 2,000 gallons in the tanks, 3½ tons of coal.
    steam: {
      workingPressure: 200 * PSI,
      grateArea: 25 * FOOT * FOOT,
      cylinders: 2,
      bore: ft(0, 19),
      stroke: ft(0, 26),
      clearance: 0.09,
      maxCutoff: 0.75,
      regulatorArea: 0.004,
      steamChestVolume: 0.18,
      mechanicalEfficiency: 0.9,
      boiler: { crownVolume: 5.0, waterSurfaceArea: 5.2, glassBottom: 0.08, glassTop: 0.38 },
      tankCapacity: 2000 * GALLON,
      bunkerCapacity: 3.5 * LONG_TON,
      injectorDelivery: 2.2,
      adhesiveMass: 55.5 * LONG_TON,
    },
  },
};

/** Vacuum brake force for a fitted coach: blocks at about 70% of the tare weight, friction 0.15. */
const vacuumBrakeFor = (tare: number) => 0.105 * tare * 9.81;

/**
 * LMS 57 ft non-corridor third, the suburban compartment coach of the 1930s:
 * nine compartments, a door to each, 57 ft body on two 9 ft bogies at 40 ft
 * centres, 3 ft 6 in wheels, about 27 tons. Vacuum braked, screw couplings.
 */
export const LMS_THIRD: VehicleSpec = {
  kind: 'coach',
  name: 'LMS 57 ft non-corridor third',
  lengthOverBuffers: ft(60, 6),
  axleOffsets: [ft(24, 6), ft(15, 6), -ft(15, 6), -ft(24, 6)],
  wheelDiameter: ft(3, 6),
  tareMass: 27 * LONG_TON,
  capacity: 8 * LONG_TON, // 108 seated and some standing
  rotationalMassFactor: 0.04,
  rollingResistance: 0.0025,
  handBrakeForce: 0,
  couplingSlack: SCREW_SLACK,
  vacuumBrakeForce: vacuumBrakeFor(27 * LONG_TON),
};

/**
 * LMS 57 ft non-corridor brake third: six compartments and the guard's
 * van, with his hand brake and vacuum valve. A suburban set has one at
 * each end.
 */
export const LMS_BRAKE_THIRD: VehicleSpec = {
  ...LMS_THIRD,
  kind: 'brake-coach',
  name: 'LMS 57 ft non-corridor brake third',
  tareMass: 28 * LONG_TON,
  capacity: 5.5 * LONG_TON,
  handBrakeForce: 30_000,
  vacuumBrakeForce: vacuumBrakeFor(28 * LONG_TON),
};

/**
 * RCH 1923 standard 12-ton 7-plank open wagon, the common private-owner and
 * railway coal wagon: 17 ft 6 in over headstocks, 9 ft wheelbase, 3 ft 1 in
 * wheels, about 6½ tons tare. Grease axleboxes, unfitted, hand brake one side.
 */
export const OPEN_WAGON_12T: VehicleSpec = {
  kind: 'open-wagon',
  name: '12T 7-plank open',
  lengthOverBuffers: ft(17, 6) + 2 * ft(1, 6), // headstocks plus 18 in buffers each end
  axleOffsets: [ft(4, 6), -ft(4, 6)],
  wheelDiameter: ft(3, 1),
  tareMass: 6.5 * LONG_TON,
  capacity: 12 * LONG_TON,
  rotationalMassFactor: 0.05,
  rollingResistance: 0.004,
  handBrakeForce: 0.1 * 6.5 * LONG_TON * 9.81 * 1.5, // roughly a quarter of a loaded wagon's weight × friction
  couplingSlack: THREE_LINK_SLACK,
};

/**
 * LMS 20-ton goods brake van: heavy, short, with the guard's powerful screw
 * hand brake acting on all four wheels.
 */
export const BRAKE_VAN_20T: VehicleSpec = {
  kind: 'brake-van',
  name: 'LMS 20T brake van',
  lengthOverBuffers: ft(16) + 2 * ft(1, 6) + 2 * ft(3), // body plus open verandas and buffers
  axleOffsets: [ft(5, 3), -ft(5, 3)],
  wheelDiameter: ft(3, 1),
  tareMass: 20 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.05,
  rollingResistance: 0.004,
  handBrakeForce: 0.15 * 20 * LONG_TON * 9.81,
  couplingSlack: THREE_LINK_SLACK,
};

// ---- Tender engines ------------------------------------------------------------
//
// Each engine is drawn up to its drawbar, and its tender from there: the
// two are coupled close (no buffers between them, just the fall plate).
// Lengths are split between them so the pair comes to the published length
// over buffers. Like the tank engines, they're modelled as saturated: the
// real ones were superheated, which saved a fifth of their coal and water.

/** An engine and tender are coupled by a drawbar, with the barest play. */
const DRAWBAR_SLACK = ft(0, 0.5);

/**
 * A tender: three axles, the water in a tank round the coal space, a hand
 * brake for the fireman and the vacuum brake on all six wheels. `water` in
 * gallons and `coal` in tons, as the diagrams give them; `full` is its
 * weight full, in tons.
 */
export function tender(name: string, length: number, wheelbase: number, full: number, water: number, coal: number): VehicleSpec {
  const capacity = water * GALLON + coal * LONG_TON;
  const tare = full * LONG_TON - capacity;
  return {
    kind: 'tender',
    name,
    lengthOverBuffers: length,
    axleOffsets: [wheelbase / 2, 0, -wheelbase / 2],
    wheelDiameter: ft(4, 3),
    tareMass: tare,
    capacity,
    rotationalMassFactor: 0.04,
    rollingResistance: 0.004,
    handBrakeForce: 0.12 * full * LONG_TON * 9.81,
    couplingSlack: DRAWBAR_SLACK,
    vacuumBrakeForce: 0.1 * full * LONG_TON * 9.81,
  };
}

/** Fowler's standard 3,500-gallon tender with 4 tons of coal and coal rails round the top: 41 tons 4 cwt full. */
export const FOWLER_TENDER: VehicleSpec = tender('LMS Fowler 3,500 gal tender', ft(23, 6), ft(15), 41.2, 3500, 4);

/** The Royal Scots' Fowler tender: 3,500 gallons, 5½ tons of coal behind high flush sides, 42 tons 14 cwt full. */
export const ROYAL_SCOT_TENDER: VehicleSpec = tender('LMS Fowler 3,500 gal high-sided tender', ft(23, 6), ft(15), 42.7, 3500, 5.5);

/** Stanier's 4,000-gallon tender, 9 tons of coal, its sides curving in at the top: 53 tons 13 cwt full. */
export const STANIER_TENDER: VehicleSpec = tender('LMS Stanier 4,000 gal tender', ft(23, 3), ft(15), 53.65, 4000, 9);

export interface Boiler {
  /** Working pressure, psi. */
  psi: number;
  /** Grate area, sq ft. */
  grate: number;
  cylinders: number;
  /** Cylinder bore and stroke, inches. */
  bore: number;
  stroke: number;
  /** Water in the boiler at the crown, m³, and the area of its surface, m². */
  crown: number;
  surface: number;
  regulator: number;
  /** Tons on the coupled wheels. */
  adhesive: number;
}

/** A tender engine's steam spec: its tender's water and coal are what it carries. */
export function steamFor(b: Boiler, t: VehicleSpec, coal: number): SteamSpec {
  const swept = (Math.PI / 4) * ft(0, b.bore) ** 2 * ft(0, b.stroke) * b.cylinders;
  return {
    workingPressure: b.psi * PSI,
    grateArea: b.grate * FOOT * FOOT,
    cylinders: b.cylinders,
    bore: ft(0, b.bore),
    stroke: ft(0, b.stroke),
    clearance: 0.09,
    maxCutoff: 0.75,
    regulatorArea: b.regulator,
    // Steam pipes and chests, about one and a half times the cylinders' swept volume.
    steamChestVolume: swept * 1.5,
    mechanicalEfficiency: 0.9,
    boiler: { crownVolume: b.crown, waterSurfaceArea: b.surface, glassBottom: 0.08, glassTop: 0.38 },
    tankCapacity: t.capacity - coal * LONG_TON,
    bunkerCapacity: coal * LONG_TON,
    injectorDelivery: 2.0 + (b.grate - 20) * 0.06,
    adhesiveMass: b.adhesive * LONG_TON,
  };
}

/**
 * LMS Fowler 4F 0-6-0, the Midland's standard goods engine built on by
 * the LMS in hundreds: the commonest goods engine on the line. 5 ft 3 in
 * wheels, 8 ft + 8 ft 6 in wheelbase, two inside 20 × 26 in cylinders, 175
 * psi, 21.1 sq ft grate, 48 tons 15 cwt, 24,555 lbf. Fowler tender.
 */
export const FOWLER_4F: VehicleSpec = {
  kind: 'tender-engine',
  name: 'LMS 4F 0-6-0',
  lengthOverBuffers: ft(30),
  axleOffsets: [ft(7, 3), -ft(0, 9), -ft(9, 3)],
  wheelDiameter: ft(5, 3),
  tareMass: 48.75 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.11,
  rollingResistance: 0.008,
  handBrakeForce: 0,
  couplingSlack: SCREW_SLACK,
  tender: FOWLER_TENDER,
  traction: {
    whistle: { note: 720, kind: 'bell' },
    ratedTractiveEffort: 24_555,
    brakeForce: 0.12 * 48.75 * LONG_TON * 9.81,
    sandCapacity: 250,
    steam: steamFor({ psi: 175, grate: 21.1, cylinders: 2, bore: 20, stroke: 26, crown: 4.2, surface: 4.5, regulator: 0.0032, adhesive: 48.75 }, FOWLER_TENDER, 4),
  },
};

/**
 * LMS Hughes/Fowler 5MT 2-6-0 of 1926, the "Crab": a mixed-traffic engine
 * with big outside cylinders steeply inclined, under a running plate
 * stepped up high over them. 5 ft 6 in wheels, 3 ft 6½ in pony wheels,
 * two 21 × 26 in cylinders, 180 psi, 27.5 sq ft grate, 66 tons,
 * 26,580 lbf. Fowler tender.
 */
export const CRAB: VehicleSpec = {
  kind: 'tender-engine',
  name: 'LMS 5MT 2-6-0 "Crab"',
  lengthOverBuffers: ft(36, 3),
  axleOffsets: [ft(12, 10.5), ft(4, 4.5), -ft(3, 7.5), -ft(12, 1.5)],
  wheelDiameter: ft(5, 6),
  wheelDiameters: [ft(3, 6.5), ft(5, 6), ft(5, 6), ft(5, 6)],
  tareMass: 66 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.1,
  rollingResistance: 0.007,
  handBrakeForce: 0,
  couplingSlack: SCREW_SLACK,
  tender: FOWLER_TENDER,
  traction: {
    whistle: { note: 680, kind: 'bell' },
    ratedTractiveEffort: 26_580,
    brakeForce: 0.12 * 66 * LONG_TON * 9.81,
    sandCapacity: 300,
    steam: steamFor({ psi: 180, grate: 27.5, cylinders: 2, bore: 21, stroke: 26, crown: 5.4, surface: 5.6, regulator: 0.0045, adhesive: 56.5 }, FOWLER_TENDER, 4),
  },
};

/**
 * LMS Fowler 6P Royal Scot 4-6-0 of 1927, the West Coast expresses'
 * engine: a long parallel boiler with a Belpaire firebox and no dome,
 * three 18 × 26 in cylinders, 6 ft 9 in wheels with big splashers
 * carrying the nameplates, 250 psi, 31.2 sq ft grate, 84 tons 18 cwt,
 * 33,150 lbf. Fowler high-sided tender.
 */
export const ROYAL_SCOT: VehicleSpec = {
  kind: 'tender-engine',
  name: 'LMS 6P Royal Scot 4-6-0',
  lengthOverBuffers: ft(41),
  axleOffsets: [ft(14), ft(7, 6), ft(1), -ft(6), -ft(13, 6)],
  wheelDiameter: ft(6, 9),
  wheelDiameters: [ft(3, 3), ft(3, 3), ft(6, 9), ft(6, 9), ft(6, 9)],
  tareMass: 84.9 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.1,
  rollingResistance: 0.007,
  handBrakeForce: 0,
  couplingSlack: SCREW_SLACK,
  tender: ROYAL_SCOT_TENDER,
  traction: {
    whistle: { note: 600, kind: 'bell' },
    ratedTractiveEffort: 33_150,
    brakeForce: 0.12 * 84.9 * LONG_TON * 9.81,
    sandCapacity: 350,
    steam: steamFor({ psi: 250, grate: 31.2, cylinders: 3, bore: 18, stroke: 26, crown: 6.4, surface: 6.4, regulator: 0.0055, adhesive: 62.5 }, ROYAL_SCOT_TENDER, 5.5),
  },
};

/**
 * LMS Stanier 5MT 4-6-0 of 1934, the "Black Five": the do-anything
 * engine, with a taper boiler and a top feed, two outside 18½ × 28 in
 * cylinders, 6 ft wheels under a high running plate, 225 psi, 27.8 sq ft
 * grate, 72 tons 2 cwt, 25,455 lbf. Stanier tender.
 */
export const BLACK_FIVE: VehicleSpec = {
  kind: 'tender-engine',
  name: 'LMS 5MT 4-6-0 "Black Five"',
  lengthOverBuffers: ft(40, 5),
  axleOffsets: [ft(13, 8.5), ft(7, 5.5), ft(1, 6.5), -ft(5, 5.5), -ft(13, 5.5)],
  wheelDiameter: ft(6),
  wheelDiameters: [ft(3, 3.5), ft(3, 3.5), ft(6), ft(6), ft(6)],
  tareMass: 72.1 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.1,
  rollingResistance: 0.007,
  handBrakeForce: 0,
  couplingSlack: SCREW_SLACK,
  tender: STANIER_TENDER,
  traction: {
    // Stanier brought the Caledonian hooter south.
    whistle: { note: 420, kind: 'hooter' },
    ratedTractiveEffort: 25_455,
    brakeForce: 0.12 * 72.1 * LONG_TON * 9.81,
    sandCapacity: 300,
    steam: steamFor({ psi: 225, grate: 27.8, cylinders: 2, bore: 18.5, stroke: 28, crown: 5.6, surface: 5.8, regulator: 0.0048, adhesive: 54 }, STANIER_TENDER, 9),
  },
};

/**
 * LMS Stanier 5XP Jubilee 4-6-0 of 1934: the Black Five's taper boiler on
 * the Royal Scot's wheels, three 17 × 26 in cylinders, 6 ft 9 in wheels,
 * 225 psi, 29.5 sq ft grate, 79 tons 11 cwt, 26,610 lbf. Named after the
 * Empire's dominions and colonies; crimson lake. Stanier tender.
 */
export const JUBILEE: VehicleSpec = {
  kind: 'tender-engine',
  name: 'LMS 5XP Jubilee 4-6-0',
  lengthOverBuffers: ft(41, 3),
  axleOffsets: [ft(14, 1.5), ft(7, 10.5), ft(1, 4.5), -ft(5, 7.5), -ft(13, 7.5)],
  wheelDiameter: ft(6, 9),
  wheelDiameters: [ft(3, 3.5), ft(3, 3.5), ft(6, 9), ft(6, 9), ft(6, 9)],
  tareMass: 79.55 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.1,
  rollingResistance: 0.007,
  handBrakeForce: 0,
  couplingSlack: SCREW_SLACK,
  tender: STANIER_TENDER,
  traction: {
    whistle: { note: 395, kind: 'hooter' },
    ratedTractiveEffort: 26_610,
    brakeForce: 0.12 * 79.55 * LONG_TON * 9.81,
    sandCapacity: 300,
    steam: steamFor({ psi: 225, grate: 29.5, cylinders: 3, bore: 17, stroke: 26, crown: 5.9, surface: 6.0, regulator: 0.005, adhesive: 60 }, STANIER_TENDER, 9),
  },
};

/** Every engine class, tank and tender. */
export const ENGINES: readonly VehicleSpec[] = [JINTY, FOWLER_4P_TANK, FOWLER_4F, CRAB, ROYAL_SCOT, BLACK_FIVE, JUBILEE];

// ---- Goods and parcels stock ----------------------------------------------------

/** A four-wheeled wagon on 3 ft 1 in wheels: `body` over headstocks, 18 in buffers each end. */
function fourWheeler(kind: VehicleSpec['kind'], name: string, body: number, wheelbase: number, tare: number, capacity: number, fitted: boolean): VehicleSpec {
  return {
    kind,
    name,
    lengthOverBuffers: body + 2 * ft(1, 6),
    axleOffsets: [wheelbase / 2, -wheelbase / 2],
    wheelDiameter: ft(3, 1),
    tareMass: tare * LONG_TON,
    capacity: capacity * LONG_TON,
    rotationalMassFactor: 0.05,
    rollingResistance: 0.004,
    handBrakeForce: 0.1 * tare * LONG_TON * 9.81 * 1.5,
    // A fitted wagon's instanter coupling is turned to its short link.
    couplingSlack: fitted ? ft(0, 3) : THREE_LINK_SLACK,
    ...(fitted ? { vacuumBrakeForce: vacuumBrakeFor(tare * LONG_TON) } : {}),
  };
}

/**
 * LMS 12-ton covered goods van, the standard ventilated van for
 * merchandise: 17 ft 6 in body, 10 ft wheelbase, planked sides with
 * hinged double doors and a curved roof; vacuum fitted, so it can run in
 * a fast goods. 7 tons 5 cwt.
 */
export const COVERED_VAN: VehicleSpec = fourWheeler('covered-van', 'LMS 12T covered goods van', ft(17, 6), ft(10), 7.25, 12, true);

/**
 * LMS cattle wagon: 18 ft body of open-slatted upper sides over planked
 * lower ones, limewashed against disease, a partition to make it two pens,
 * and doors dropping to make a ramp. Vacuum fitted. 8 tons.
 */
export const CATTLE_WAGON: VehicleSpec = fourWheeler('cattle-wagon', 'LMS 12T cattle wagon', ft(18), ft(10, 6), 8, 10, true);

/**
 * LMS Conflat: a short flat truck for the railway's door-to-door
 * containers, chained down at the corners. Vacuum fitted. 6 tons 10 cwt.
 */
export const CONFLAT: VehicleSpec = fourWheeler('flat-wagon', 'LMS Conflat', ft(18), ft(9), 6.5, 12, true);

/**
 * LMS 30-ton bogie bolster: a long flat on two diamond-frame bogies, with
 * pivoting bolsters and stanchions to hold rails, girders and long
 * timber. 40 ft over headstocks, bogies of 5 ft 6 in wheelbase at 30 ft
 * centres. Unfitted. 18 tons.
 */
export const BOGIE_BOLSTER: VehicleSpec = {
  kind: 'flat-wagon',
  name: 'LMS 30T bogie bolster',
  lengthOverBuffers: ft(40) + 2 * ft(1, 6),
  axleOffsets: [ft(17, 9), ft(12, 3), -ft(12, 3), -ft(17, 9)],
  wheelDiameter: ft(3, 1),
  tareMass: 18 * LONG_TON,
  capacity: 30 * LONG_TON,
  rotationalMassFactor: 0.05,
  rollingResistance: 0.0035,
  handBrakeForce: 0.08 * 18 * LONG_TON * 9.81 * 1.5,
  couplingSlack: THREE_LINK_SLACK,
};

/** A goods brake van: the guard's screw brake on all four wheels, `body` long between the verandas. */
function brakeVanSpec(name: string, body: number, verandas: number, wheelbase: number): VehicleSpec {
  return {
    kind: 'brake-van',
    name,
    lengthOverBuffers: body + verandas * ft(3) + 2 * ft(1, 6),
    axleOffsets: [wheelbase / 2, -wheelbase / 2],
    wheelDiameter: ft(3, 1),
    tareMass: 20 * LONG_TON,
    capacity: 0,
    rotationalMassFactor: 0.05,
    rollingResistance: 0.004,
    handBrakeForce: 0.15 * 20 * LONG_TON * 9.81,
    couplingSlack: THREE_LINK_SLACK,
  };
}

/**
 * Midland Railway 20-ton brake van, still common in the LMS's goods
 * trains: a long body with one veranda, at the end the guard looks back
 * from, and a lookout ducket each side.
 */
export const MIDLAND_BRAKE_VAN: VehicleSpec = brakeVanSpec('ex-MR 20T brake van', ft(19), 1, ft(10, 6));

/**
 * London and North Western 20-ton brake van: shorter, boarded close, with
 * a single veranda and roof lamps, run on into LMS days.
 */
export const LNWR_BRAKE_VAN: VehicleSpec = brakeVanSpec('ex-LNWR 20T brake van', ft(17), 1, ft(10));

/**
 * LMS 10-ton fish van: passenger-rated, to run in fast trains from the
 * ports, ventilated with louvres at each end; 21 ft body, 12 ft wheelbase,
 * vacuum fitted, screw couplings and 3 ft 7 in wheels. 9 tons.
 */
export const FISH_VAN: VehicleSpec = {
  ...fourWheeler('passenger-van', 'LMS 10T fish van', ft(21), ft(12), 9, 10, true),
  wheelDiameter: ft(3, 7),
  couplingSlack: SCREW_SLACK,
  rollingResistance: 0.003,
};

/**
 * LMS 31 ft six-wheeled passenger brake van, for parcels, luggage and
 * newspapers: a guard's compartment with duckets, double doors to the
 * van; 3 ft 7 in wheels, the middle pair with side play. 16 tons.
 */
export const SIX_WHEEL_VAN: VehicleSpec = {
  kind: 'passenger-van',
  name: 'LMS 31 ft six-wheel passenger brake van',
  lengthOverBuffers: ft(31) + 2 * ft(1, 9),
  axleOffsets: [ft(10, 6), 0, -ft(10, 6)],
  wheelDiameter: ft(3, 7),
  tareMass: 16 * LONG_TON,
  capacity: 8 * LONG_TON,
  rotationalMassFactor: 0.04,
  rollingResistance: 0.003,
  handBrakeForce: 25_000,
  couplingSlack: SCREW_SLACK,
  vacuumBrakeForce: vacuumBrakeFor(16 * LONG_TON),
};

/**
 * LMS 50 ft bogie full brake: a parcels and luggage van that runs at the
 * end of a passenger train, with the guard's compartment in the middle.
 * 9 ft bogies at 35 ft centres, 3 ft 6 in wheels. 27 tons.
 */
export const BOGIE_VAN: VehicleSpec = {
  kind: 'passenger-van',
  name: 'LMS 50 ft bogie full brake',
  lengthOverBuffers: ft(53, 6),
  axleOffsets: [ft(22), ft(13), -ft(13), -ft(22)],
  wheelDiameter: ft(3, 6),
  tareMass: 27 * LONG_TON,
  capacity: 10 * LONG_TON,
  rotationalMassFactor: 0.04,
  rollingResistance: 0.0025,
  handBrakeForce: 30_000,
  couplingSlack: SCREW_SLACK,
  vacuumBrakeForce: vacuumBrakeFor(27 * LONG_TON),
};
