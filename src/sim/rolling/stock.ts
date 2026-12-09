import { FOOT, GALLON, INCH, LONG_TON, PSI } from '../units';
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
