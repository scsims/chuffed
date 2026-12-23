import { FOOT, GALLON, INCH, LONG_TON, PSI } from '../units';
import { engineLabel, PERISHABLES_FROM, tenderLabel, type ConsistItem } from './consists';
import { BLACK_FIVE, BOGIE_VAN, BRAKE_VAN_20T, CATTLE_WAGON, COVERED_VAN, CRAB, FISH_VAN, FOWLER_4F, FOWLER_4P_TANK, JINTY, JUBILEE, LMS_BRAKE_THIRD, LMS_THIRD, LNWR_BRAKE_VAN, MIDLAND_BRAKE_VAN, OPEN_WAGON_12T, ROYAL_SCOT, SIX_WHEEL_VAN, steamFor, tender } from './stock';
import type { VehicleSpec } from './Vehicle';

/**
 * The Great Western's stock, from published dimensions, and the working of
 * a day's trains by it. Swindon's engines were all of a family: taper
 * boilers with no dome, long-stroke cylinders, and copper-capped chimneys.
 */

const ft = (feet: number, inches = 0) => feet * FOOT + inches * INCH;
/** Screw couplings, as the LMS's. */
const { couplingSlack } = JINTY;

/** A tank engine's traction: its steam as a tender engine's is reckoned, but for its own tanks and bunker. */
function tankTraction(effort: number, tons: number, sand: number, boiler: Parameters<typeof steamFor>[0], gallons: number, coal: number): NonNullable<VehicleSpec['traction']> {
  const carried = { capacity: gallons * GALLON + coal * LONG_TON } as VehicleSpec;
  return {
    whistle: { note: 860, kind: 'bell' },
    ratedTractiveEffort: effort,
    brakeForce: 0.12 * tons * LONG_TON * 9.81,
    sandCapacity: sand,
    steam: { ...steamFor(boiler, carried, coal), injectorDelivery: gallons > 1500 ? 2.2 : 1.5 },
  };
}

/**
 * Collett 5700 class 0-6-0PT of 1929, the pannier tank: hundreds of them,
 * on every shunt and branch. 4 ft 7½ in wheels, 15 ft 6 in wheelbase, two
 * inside 17½ × 24 in cylinders, 200 psi, 15.3 sq ft grate, 47 tons 10 cwt,
 * 22,515 lbf; 1,200 gallons in panniers slung clear of the frames.
 */
export const PANNIER: VehicleSpec = {
  kind: 'tank-engine',
  name: 'GWR 5700 0-6-0PT',
  lengthOverBuffers: ft(31, 1),
  axleOffsets: [ft(7, 6), ft(0, 3), -ft(8)],
  wheelDiameter: ft(4, 7.5),
  tareMass: 47.5 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.12,
  rollingResistance: 0.008,
  handBrakeForce: 30_000,
  couplingSlack,
  traction: tankTraction(22_515, 47.5, 200, { psi: 200, grate: 15.3, cylinders: 2, bore: 17.5, stroke: 24, crown: 3.1, surface: 3.4, regulator: 0.0027, adhesive: 47.5 }, 1200, 3.25),
};

/**
 * Collett 5101 class 2-6-2T of 1929, the Large Prairie: the suburban and
 * branch passenger tank. 5 ft 8 in wheels, 31 ft 9 in wheelbase, two
 * outside 18 × 30 in cylinders, 200 psi, 20.35 sq ft grate, 78 tons 9 cwt,
 * 24,300 lbf; 2,000 gallons.
 */
export const LARGE_PRAIRIE: VehicleSpec = {
  kind: 'tank-engine',
  name: 'GWR 5101 2-6-2T',
  lengthOverBuffers: ft(41),
  axleOffsets: [ft(15, 6), ft(6, 9), -ft(0, 3), -ft(8), -ft(16, 3)],
  wheelDiameter: ft(5, 8),
  wheelDiameters: [ft(3, 2), ft(5, 8), ft(5, 8), ft(5, 8), ft(3, 8)],
  tareMass: 78.45 * LONG_TON,
  capacity: 0,
  rotationalMassFactor: 0.1,
  rollingResistance: 0.007,
  handBrakeForce: 40_000,
  couplingSlack,
  traction: tankTraction(24_300, 78.45, 250, { psi: 200, grate: 20.35, cylinders: 2, bore: 18, stroke: 30, crown: 4.6, surface: 4.8, regulator: 0.0038, adhesive: 52.9 }, 2000, 4),
};

/** Churchward's 3,500-gallon tender, low-sided, with 6 tons of coal: 40 tons full. */
export const CHURCHWARD_TENDER: VehicleSpec = tender('GWR Churchward 3,500 gal tender', ft(22), ft(15), 40, 3500, 6);

/** Collett's 4,000-gallon tender, high flush sides, with 6 tons of coal: 46 tons 14 cwt full. */
export const COLLETT_TENDER: VehicleSpec = tender('GWR Collett 4,000 gal tender', ft(22, 8), ft(15), 46.7, 4000, 6);

/** What the tender engines have in common. */
function tenderEngine(e: { name: string; length: number; axles: number[]; carrying: number; wheel: number; carryingWheel: number; tons: number; effort: number; note: number; tender: VehicleSpec; boiler: Parameters<typeof steamFor>[0] }): VehicleSpec {
  return {
    kind: 'tender-engine',
    name: e.name,
    lengthOverBuffers: e.length,
    axleOffsets: e.axles,
    wheelDiameter: e.wheel,
    wheelDiameters: e.axles.map((_, i) => (i < e.carrying ? e.carryingWheel : e.wheel)),
    tareMass: e.tons * LONG_TON,
    capacity: 0,
    rotationalMassFactor: 0.1,
    rollingResistance: 0.007,
    handBrakeForce: 0,
    couplingSlack,
    tender: e.tender,
    traction: {
      whistle: { note: e.note, kind: 'bell' },
      ratedTractiveEffort: e.effort,
      brakeForce: 0.12 * e.tons * LONG_TON * 9.81,
      sandCapacity: 300,
      steam: steamFor(e.boiler, e.tender, 6),
    },
  };
}

/**
 * Churchward 4300 class 2-6-0, the Mogul: the maid of all work, on goods
 * and passenger alike. 5 ft 8 in wheels, 23 ft 6 in wheelbase, two outside
 * 18½ × 30 in cylinders, 200 psi, 20.56 sq ft grate, 62 tons, 25,670 lbf.
 */
export const MOGUL: VehicleSpec = tenderEngine({
  name: 'GWR 4300 2-6-0',
  length: ft(35),
  axles: [ft(12), ft(3, 3), -ft(3, 9), -ft(11, 6)],
  carrying: 1,
  wheel: ft(5, 8),
  carryingWheel: ft(3, 2),
  tons: 62,
  effort: 25_670,
  note: 850,
  tender: CHURCHWARD_TENDER,
  boiler: { psi: 200, grate: 20.56, cylinders: 2, bore: 18.5, stroke: 30, crown: 4.7, surface: 4.9, regulator: 0.004, adhesive: 52.6 },
});

/**
 * Collett 4900 class 4-6-0 of 1928, the Hall: the first of the mixed-traffic
 * 4-6-0s, that the others followed. 6 ft wheels, 27 ft 1 in wheelbase, two
 * outside 18½ × 30 in cylinders, 225 psi, 27.07 sq ft grate, 75 tons,
 * 27,275 lbf.
 */
export const HALL: VehicleSpec = tenderEngine({
  name: 'GWR 4900 Hall 4-6-0',
  length: ft(40, 4),
  axles: [ft(13, 8), ft(6, 8), ft(1, 4), -ft(5, 8), -ft(13, 5)],
  carrying: 2,
  wheel: ft(6),
  carryingWheel: ft(3),
  tons: 75,
  effort: 27_275,
  note: 840,
  tender: COLLETT_TENDER,
  boiler: { psi: 225, grate: 27.07, cylinders: 2, bore: 18.5, stroke: 30, crown: 5.6, surface: 5.8, regulator: 0.0048, adhesive: 57 },
});

/**
 * Collett 4073 class 4-6-0 of 1923, the Castle: the expresses' engine, four
 * 16 × 26 in cylinders, two of them inside. 6 ft 8½ in wheels, 27 ft 3 in
 * wheelbase, 225 psi, 29.36 sq ft grate, 79 tons 17 cwt, 31,625 lbf.
 */
export const CASTLE: VehicleSpec = tenderEngine({
  name: 'GWR 4073 Castle 4-6-0',
  length: ft(42, 6),
  axles: [ft(14, 3), ft(7, 3), ft(1, 9), -ft(5, 3), -ft(13)],
  carrying: 2,
  wheel: ft(6, 8.5),
  carryingWheel: ft(3, 2),
  tons: 79.85,
  effort: 31_625,
  note: 830,
  tender: COLLETT_TENDER,
  boiler: { psi: 225, grate: 29.36, cylinders: 4, bore: 16, stroke: 26, crown: 6, surface: 6.1, regulator: 0.0055, adhesive: 58.8 },
});

/** Every Great Western engine class. */
export const GWR_ENGINES: readonly VehicleSpec[] = [PANNIER, LARGE_PRAIRIE, MOGUL, HALL, CASTLE];

/** Collett 57 ft non-corridor third: the LMS's equal in size and weight, in chocolate and cream. */
export const GWR_THIRD: VehicleSpec = { ...LMS_THIRD, name: 'GWR 57 ft non-corridor third' };
/** And the brake third. */
export const GWR_BRAKE_THIRD: VehicleSpec = { ...LMS_BRAKE_THIRD, name: 'GWR 57 ft non-corridor brake third' };

// ---- Vans and wagons, by the names Swindon telegraphed them under ---------------

/**
 * The Toad, the Great Western's goods brake van: 24 ft over the headstocks
 * on a 16 ft wheelbase, a cabin at one end and at the other a long open
 * veranda under the same roof, where the guard's brake wheel is. 20 tons.
 */
export const TOAD: VehicleSpec = { ...BRAKE_VAN_20T, name: 'GWR 20T Toad brake van', lengthOverBuffers: ft(24) + 2 * ft(1, 6), axleOffsets: [ft(8), -ft(8)] };
/** The Mink: the 12-ton covered goods van, 17 ft 6 in long like the other companies', ventilated at the ends and vacuum fitted. */
export const MINK: VehicleSpec = { ...COVERED_VAN, name: 'GWR 12T Mink covered van', tareMass: 7.4 * LONG_TON };
/** The Mex: the cattle wagon, as long as anyone's. */
export const MEX: VehicleSpec = { ...CATTLE_WAGON, name: 'GWR 10T Mex cattle wagon' };
/** A fish van, brown as everything was that ran with passenger trains but carried none; as long as the LMS's, to stand at the same quays. */
export const GWR_FISH_VAN: VehicleSpec = { ...FISH_VAN, name: 'GWR 10T fish van' };
/** A six-wheeled Siphon: a brown van slatted all along its sides, for milk in churns, and whatever else wants the air. */
export const SIPHON: VehicleSpec = { ...SIX_WHEEL_VAN, name: 'GWR six-wheel Siphon' };
/** The passengers' luggage and parcels, with a guard: in the coaches' chocolate and cream. */
export const GWR_SIX_WHEEL_VAN: VehicleSpec = { ...SIX_WHEEL_VAN, name: 'GWR 31 ft six-wheel passenger brake van' };
export const GWR_BOGIE_VAN: VehicleSpec = { ...BOGIE_VAN, name: 'GWR 50 ft bogie passenger brake van' };

const BRAKE_VANS: readonly VehicleSpec[] = [BRAKE_VAN_20T, MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN];

/** Whether it's a van for fish, whichever company's. */
export const isFishVan = (spec: VehicleSpec): boolean => spec === FISH_VAN || spec === GWR_FISH_VAN;

/**
 * A wagon or van made up for the LMS, as it is on a company's line: always
 * the same for the same one, so that wherever it's named it's the same
 * wagon, and no two get one number. The guards' vans and those of the
 * passenger trains are the company's own. The ordinary wagons the companies
 * shared, any one's going anywhere, so one in three is still the LMS's; as
 * are the flats. Private owners' are theirs.
 */
export function wagonOf<W extends { spec: VehicleSpec; label: string }>(company: Company, w: W): W {
  if (company === 'lms') return w;
  const n = /^LMS (?:brake van )?(\d+)$/.exec(w.label)?.[1];
  if (n === undefined) return w;
  const no = Number(n);
  const as = (spec: VehicleSpec, number: number): W => ({ ...w, spec, label: `GWR ${number}` });
  if (BRAKE_VANS.includes(w.spec)) return as(TOAD, no >= 700_000 ? no - 674_000 : no >= 300_000 ? no - 340_000 : no - 270_000);
  if (w.spec === FISH_VAN) return as(GWR_FISH_VAN, no - 14_000);
  // (Those numbered from here are what a farm's or a creamery's goods go in: `perishablesTrain`. The rest have a guard.)
  if (w.spec === SIX_WHEEL_VAN) return as(no >= PERISHABLES_FROM ? SIPHON : GWR_SIX_WHEEL_VAN, no - 20_000);
  if (w.spec === BOGIE_VAN) return as(GWR_BOGIE_VAN, no - 20_000);
  if (((no * 2654435761) >>> 0) % 3 === 0) return w;
  if (w.spec === COVERED_VAN) return as(MINK, no - 390_000);
  if (w.spec === CATTLE_WAGON) return as(MEX, no + 24_000);
  if (w.spec === OPEN_WAGON_12T) return as(OPEN_WAGON_12T, no - 225_000);
  return w;
}

const named = (first: number, kind: string, names: string): Array<[number, string]> => names.split(', ').map((n, i) => [first + i, `${n} ${kind}`]);
const CASTLES = [
  ...named(4073, 'Castle', 'Caerphilly, Caldicot, Cardiff, Carmarthen, Chepstow, Pembroke, Pendennis, Powderham, Warwick, Windsor, Abbotsbury, Aberystwyth, Berkeley, Builth, Cardigan, Dartmouth, Donnington, Dorchester, Dudley, Dunraven, Dunster, Dynevor, Harlech, Highclere, Kenilworth, Kidwelly, Kilgerran'),
  ...named(5000, 'Castle', 'Launceston, Llandovery, Ludlow, Lulworth, Llanstephan, Manorbier, Tregenna, Rougemont, Raglan, Shrewsbury, Restormel, Tintagel, Berry Pomeroy'),
];
const HALLS = named(4901, 'Hall', 'Adderley, Aldenham, Astley, Binnegar, Barton, Bradfield, Broughton, Broome, Blakesley, Blaisdon, Bowden, Berrington, Baglan, Cranmore, Condover, Crumlin, Crosswood, Dartington, Donnington, Dumbleton, Eaton, Enville, Evenley, Eydon, Eynsham, Fairleigh, Farnborough, Gatacre, Goytrey, Hagley, Hanbury, Hatherton, Himley, Hindlip, Ketley, Kinlet');

/** The label the `n`th of a Great Western class carries: "GWR 5747", or "GWR 5011 Tintagel Castle". No two alike, however many are asked for. */
export function gwrLabel(spec: VehicleSpec, n: number): string {
  const names = spec === CASTLE ? CASTLES : spec === HALL ? HALLS : null;
  if (names) {
    if (n >= names.length) return `GWR ${(spec === CASTLE ? 5000 : 5900) + n}`;
    const [number, name] = names[(n * 7) % names.length]!;
    return `GWR ${number} ${name}`;
  }
  const lot = Math.floor(n / 100);
  if (spec === PANNIER) return `GWR ${[5700, 7700, 8700][lot % 3]! + ((n * 53) % 100)}`;
  if (spec === MOGUL) return `GWR ${[6300, 5300, 7300][lot % 3]! + ((n * 29) % 100)}`;
  return `GWR ${5101 + ((n * 11) % 89)}`;
}

// ---- Which company works the line ----------------------------------------------

/** The railway companies whose engines and coaches there are. */
export type Company = 'lms' | 'gwr';
export const COMPANIES: Record<Company, { name: string; initials: string }> = {
  lms: { name: 'London Midland & Scottish', initials: 'LMS' },
  gwr: { name: 'Great Western', initials: 'GWR' },
};

/** What the Great Western has for each LMS class's work. */
const EQUAL = new Map<VehicleSpec, VehicleSpec>([
  [JINTY, PANNIER],
  [FOWLER_4P_TANK, LARGE_PRAIRIE],
  [FOWLER_4F, MOGUL],
  [CRAB, MOGUL],
  [BLACK_FIVE, HALL],
  [JUBILEE, CASTLE],
  [ROYAL_SCOT, CASTLE],
  [LMS_THIRD, GWR_THIRD],
  [LMS_BRAKE_THIRD, GWR_BRAKE_THIRD],
]);

/** Coaches are numbered on from here, over what they'd be on the LMS: only the last four figures are painted on. */
const COACHES = 140_000;

/** What a company has for the work an LMS class does; the class itself, on the LMS or where there's nothing for it. */
export const equalOf = (company: Company, spec: VehicleSpec): VehicleSpec => (company === 'gwr' ? (EQUAL.get(spec) ?? spec) : spec);

/** The label the `n`th of a class carries, whichever company's it is. */
export const labelOf = (spec: VehicleSpec, n: number): string => (GWR_ENGINES.includes(spec) ? gwrLabel(spec, n) : engineLabel(spec, n));

/**
 * Trains made up for the LMS, as another company would work them: an engine
 * and tender of its own in place of each, the same one wherever the same one
 * was, its own coaches and vans, and most of its wagons (`wagonOf`).
 */
export class WorkedBy {
  /** Each engine's label here, by the LMS one it stands in for; and those in use. */
  private readonly engines = new Map<string, string>();
  private readonly used = new Set<string>();

  constructor(private readonly company: Company) {}

  engine(spec: VehicleSpec, label: string): string {
    const own = equalOf(this.company, spec);
    if (own === spec) return label;
    let mine = this.engines.get(label);
    if (!mine) {
      let n = 0;
      while (this.used.has((mine = gwrLabel(own, n)))) n++;
      this.used.add(mine);
      this.engines.set(label, mine);
    }
    return mine;
  }

  train(items: ConsistItem[]): ConsistItem[] {
    if (this.company === 'lms') return items;
    const engine = items.find((c) => c.spec.traction);
    return items.map((c) => {
      if (c.spec.traction) return { ...c, spec: equalOf(this.company, c.spec), label: this.engine(c.spec, c.label) };
      if (c.spec.kind === 'tender' && engine) {
        const own = equalOf(this.company, engine.spec).tender;
        return own ? { ...c, spec: own, label: tenderLabel(this.engine(engine.spec, engine.label)) } : c;
      }
      const spec = equalOf(this.company, c.spec);
      if (spec === c.spec) return wagonOf(this.company, c);
      // (Clear of every wagon's number and, above all, every engine's: one that seems to be out already can't come on.)
      return { ...c, spec, label: `GWR ${COACHES + Number(/\d+$/.exec(c.label)?.[0] ?? 0)}` };
    });
  }
}
