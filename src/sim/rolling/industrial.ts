import { FOOT, GALLON, INCH, LONG_TON, PSI } from '../units';
import type { VehicleSpec } from './Vehicle';

/**
 * The works's own engine: a small industrial saddle tank, as the
 * collieries, power stations, brickworks, quarries and steelworks bought by the dozen
 * to shunt their sidings and work wagons to and from the railway's
 * exchange sidings. Each works painted its engines in its own colours and
 * lettered its name on the tank.
 */

const ft = (feet: number, inches = 0) => feet * FOOT + inches * INCH;

/** The kinds of works with a mineral branch (as `WorksKind` in src/world), and a dock company. */
export type IndustrialOwner = 'colliery' | 'powerStation' | 'brickworks' | 'quarry' | 'steelworks' | 'docks';

/** How a works of each kind is named: "Hollinwood Colliery". */
const SUFFIX: Record<IndustrialOwner, string> = { colliery: 'Colliery', powerStation: 'Power Station', brickworks: 'Brickworks', quarry: 'Quarry', steelworks: 'Steelworks', docks: 'Dock Co.' };

/**
 * Andrew Barclay 14 in 0-4-0ST, Kilmarnock's standard industrial shunter:
 * 3 ft 5 in wheels on a 5 ft 6 in wheelbase, two outside 14 × 22 in
 * cylinders, 160 psi, a 9 sq ft grate, 800 gallons in the saddle tank and
 * 15 cwt of coal in a small bunker behind the cab; about 26½ tons in
 * working order, all of it on the coupled wheels. 14,300 lbf at 85%: as
 * strong at a walk as a much bigger engine, but short of breath.
 */
export const BARCLAY_0_4_0ST: VehicleSpec = {
  kind: 'tank-engine',
  name: 'Barclay 14 in 0-4-0ST',
  lengthOverBuffers: ft(23, 1),
  axleOffsets: [ft(2, 9) + 0.05, -ft(2, 9) + 0.05],
  wheelDiameter: ft(3, 5),
  tareMass: 26.5 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.12,
  rollingResistance: 0.009,
  handBrakeForce: 22_000,
  // Three-link couplings: she works with wagons, never a train of coaches.
  couplingSlack: ft(0, 6),
  traction: {
    // A small brass bell whistle, shrill: heard all over the works.
    whistle: { note: 1040, kind: 'bell' },
    ratedTractiveEffort: 14_300,
    // A steam brake on the four wheels, and no vacuum ejector.
    brakeForce: 0.13 * 26.5 * LONG_TON * 9.81,
    sandCapacity: 100,
    steam: {
      workingPressure: 160 * PSI,
      grateArea: 9 * FOOT * FOOT,
      cylinders: 2,
      bore: ft(0, 14),
      stroke: ft(0, 22),
      clearance: 0.09,
      maxCutoff: 0.8,
      regulatorArea: 0.0013,
      steamChestVolume: 0.05,
      mechanicalEfficiency: 0.86,
      boiler: { crownVolume: 1.4, waterSurfaceArea: 1.7, glassBottom: 0.08, glassTop: 0.38 },
      tankCapacity: 800 * GALLON,
      bunkerCapacity: 0.75 * LONG_TON,
      injectorDelivery: 0.8,
      adhesiveMass: 26.5 * LONG_TON,
    },
  },
};

/** A steel company's 20-ton iron ore hopper: short, for so heavy a load, its sides sloped in to the doors in its bottom. */
export const ORE_HOPPER: VehicleSpec = {
  kind: 'hopper-wagon',
  name: '20T ore hopper',
  lengthOverBuffers: ft(22),
  axleOffsets: [ft(5, 3), -ft(5, 3)],
  wheelDiameter: ft(3, 1),
  tareMass: 9.5 * LONG_TON,
  capacity: 20 * LONG_TON,
  rotationalMassFactor: 0.05,
  rollingResistance: 0.004,
  handBrakeForce: 0.1 * 9.5 * LONG_TON * 9.81 * 1.5,
  couplingSlack: ft(0, 6),
};

/**
 * A steelworks's hot metal ladle: an open iron pot lined with firebrick,
 * slung by its trunnions on a heavy carriage with a bogie at each end; 25
 * tons of molten iron from the furnace to the melting shop. (The long closed
 * "torpedo" came to British works later.)
 */
export const HOT_METAL_LADLE: VehicleSpec = {
  kind: 'ladle-wagon',
  name: '25T hot metal ladle',
  lengthOverBuffers: ft(25),
  axleOffsets: [ft(9, 3), ft(5, 3), -ft(5, 3), -ft(9, 3)],
  wheelDiameter: ft(2, 9),
  tareMass: 27 * LONG_TON,
  capacity: 25 * LONG_TON,
  rotationalMassFactor: 0.04,
  rollingResistance: 0.005,
  handBrakeForce: 24_000,
  couplingSlack: ft(0, 6),
};

/** A slag ladle: a smaller pot, on four wheels, that's tipped over sideways to pour the slag down the bank. */
export const SLAG_LADLE: VehicleSpec = {
  kind: 'ladle-wagon',
  name: '12T slag ladle',
  lengthOverBuffers: ft(17),
  axleOffsets: [ft(4, 3), -ft(4, 3)],
  wheelDiameter: ft(2, 9),
  tareMass: 11 * LONG_TON,
  capacity: 12 * LONG_TON,
  rotationalMassFactor: 0.04,
  rollingResistance: 0.005,
  handBrakeForce: 18_000,
  couplingSlack: ft(0, 6),
};

/** A casting car: a low, thick-framed truck with four iron moulds stood on it, that the steel's poured into. */
export const INGOT_CAR: VehicleSpec = {
  kind: 'ingot-car',
  name: '16T casting car',
  lengthOverBuffers: ft(15),
  axleOffsets: [ft(3, 3), -ft(3, 3)],
  wheelDiameter: ft(2, 6),
  tareMass: 14 * LONG_TON,
  capacity: 16 * LONG_TON,
  rotationalMassFactor: 0.04,
  rollingResistance: 0.005,
  handBrakeForce: 18_000,
  couplingSlack: ft(0, 6),
};

/** A works's name with its kind: "Hollinwood" or "Hollinwood Colliery" → "Hollinwood Colliery". */
export function worksName(kind: IndustrialOwner, name: string): string {
  const suffix = SUFFIX[kind];
  return name.trim().endsWith(suffix) ? name.trim() : `${name.trim()} ${suffix}`;
}

/**
 * The engine a works keeps, and its label, "Hollinwood Colliery No. 2":
 * the renderer letters the name and number on the saddle tank and paints
 * her in the works's colours, chosen from the label.
 */
export function worksEngine(kind: IndustrialOwner, name: string, number: number): { spec: VehicleSpec; label: string } {
  return { spec: BARCLAY_0_4_0ST, label: `${worksName(kind, name)} No. ${number}` };
}

/** A works engine's label taken apart: the works, its kind and the engine's number; null for any other label. */
export function parseWorksEngine(label: string): { works: string; kind: IndustrialOwner; number: number } | null {
  const m = /^(.*) No\. (\d+)$/.exec(label);
  if (!m) return null;
  const works = m[1]!;
  const kind = (Object.keys(SUFFIX) as IndustrialOwner[]).find((k) => works.endsWith(SUFFIX[k]));
  return kind ? { works, kind, number: Number(m[2]) } : null;
}
