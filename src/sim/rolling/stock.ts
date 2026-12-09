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
