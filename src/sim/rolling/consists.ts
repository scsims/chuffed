import { BLACK_FIVE, BOGIE_VAN, BRAKE_VAN_20T, CATTLE_WAGON, CONFLAT, COVERED_VAN, CRAB, FISH_VAN, FOWLER_4F, FOWLER_4P_TANK, JUBILEE, LMS_BRAKE_THIRD, LMS_THIRD, OPEN_WAGON_12T, ROYAL_SCOT, SIX_WHEEL_VAN } from './stock';
import type { VehicleSpec } from './Vehicle';

/**
 * Trains made up of the stock: which engine works which turn, the
 * numbers and names they carry, and how the vans are marshalled.
 */

/** One vehicle of a train to be placed: its spec, its label, and its load as a fraction of what it can carry. */
export interface ConsistItem {
  spec: VehicleSpec;
  label: string;
  load: number;
  /** The place (by id) it's to be detached at, as on a wagon label. */
  for?: string;
}

/** Names of the Royal Scots, as carried in the late 1930s. */
const ROYAL_SCOTS: Array<[number, string]> = [
  [6100, 'Royal Scot'],
  [6101, 'Royal Scots Grey'],
  [6102, 'Black Watch'],
  [6103, 'Royal Scots Fusilier'],
  [6104, 'Scottish Borderer'],
  [6105, 'Cameron Highlander'],
  [6106, 'Gordon Highlander'],
  [6107, 'Argyll and Sutherland Highlander'],
  [6108, 'Seaforth Highlander'],
  [6109, 'Royal Engineer'],
  [6110, 'Grenadier Guardsman'],
  [6111, 'Royal Fusilier'],
  [6115, 'Scots Guardsman'],
  [6125, '3rd Carabinier'],
  [6168, 'The Girl Guide'],
  [6169, 'The Boy Scout'],
];

/** Names of the Jubilees: the Empire's dominions, provinces and colonies, then admirals and ships. */
const JUBILEES: Array<[number, string]> = [
  [5552, 'Silver Jubilee'],
  [5553, 'Canada'],
  [5554, 'Ontario'],
  [5556, 'Nova Scotia'],
  [5557, 'New Brunswick'],
  [5562, 'Alberta'],
  [5573, 'Newfoundland'],
  [5580, 'Burma'],
  [5600, 'Bermuda'],
  [5610, 'Gold Coast'],
  [5617, 'Mauritius'],
  [5630, 'Swaziland'],
  [5640, 'Frobisher'],
  [5660, 'Rooke'],
  [5672, 'Anson'],
  [5690, 'Leander'],
  [5699, 'Galatea'],
  [5702, 'Colossus'],
];

/**
 * The label an engine of class `spec` carries as the `n`th of its kind
 * seen: "LMS 2734", or with its name, "LMS 5552 Silver Jubilee".
 */
export function engineLabel(spec: VehicleSpec, n: number): string {
  const pick = (list: Array<[number, string]>) => {
    const [number, name] = list[(n * 7) % list.length]!;
    return `LMS ${number} ${name}`;
  };
  if (spec === ROYAL_SCOT) return pick(ROYAL_SCOTS);
  if (spec === JUBILEE) return pick(JUBILEES);
  if (spec === BLACK_FIVE) return `LMS ${5000 + ((n * 53) % 225)}`;
  if (spec === CRAB) return `LMS ${2700 + ((n * 29) % 245)}`;
  if (spec === FOWLER_4P_TANK) return `LMS ${2300 + ((n * 37) % 125)}`;
  return `LMS ${4027 + ((n * 41) % 580)}`;
}

/** The tender's label, from its engine's: "LMS tender 5552". */
export const tenderLabel = (engineLabel: string): string => `LMS tender ${/\d+/.exec(engineLabel)?.[0] ?? ''}`.trim();

/**
 * An engine, and its tender behind it if it has one, as the front of a
 * train listed rear first (as `Railway.placeRake` takes them): the tender,
 * then the engine. The tender is three-quarters full.
 */
export function engineAtFront(spec: VehicleSpec, label: string): ConsistItem[] {
  const engine = { spec, label, load: 0 };
  return spec.tender ? [{ spec: spec.tender, label: tenderLabel(label), load: 0.75 }, engine] : [engine];
}

/** Which engine works the `n`th stopping train: mostly the 2-6-4 tanks, with the shed's tender engines filling turns. */
const TURNS: VehicleSpec[] = [FOWLER_4P_TANK, BLACK_FIVE, FOWLER_4P_TANK, JUBILEE, CRAB, FOWLER_4P_TANK, ROYAL_SCOT, BLACK_FIVE];

/**
 * The `n`th stopping passenger train, rear first: a four-coach suburban
 * set, with now and then a van for parcels or fish behind it, and its
 * engine. Coaches and vans are a third full.
 */
export function stoppingTrain(n: number): ConsistItem[] {
  const engine = TURNS[n % TURNS.length]!;
  const coaches: ConsistItem[] = [
    { spec: LMS_BRAKE_THIRD, label: `LMS ${16000 + n * 4}`, load: 0.35 },
    { spec: LMS_THIRD, label: `LMS ${12500 + n * 4}`, load: 0.35 },
    { spec: LMS_THIRD, label: `LMS ${12501 + n * 4}`, load: 0.35 },
    { spec: LMS_BRAKE_THIRD, label: `LMS ${16001 + n * 4}`, load: 0.35 },
  ];
  const van = [BOGIE_VAN, null, FISH_VAN, null, SIX_WHEEL_VAN][n % 5];
  const tail: ConsistItem[] = van ? [{ spec: van, label: `LMS ${van === FISH_VAN ? 40000 + n : 30000 + n * 3}`, load: 0.35 }] : [];
  return [...tail, ...coaches, ...engineAtFront(engine, engineLabel(engine, n))];
}

/** Which engine works the `n`th express: the Royal Scots and the Jubilees. */
const EXPRESS_TURNS: VehicleSpec[] = [ROYAL_SCOT, JUBILEE, ROYAL_SCOT, JUBILEE, BLACK_FIVE];

/**
 * The `n`th express, rear first: six coaches, a van, and a big engine.
 * Short enough to stand at the terminus platform.
 */
export function expressTrain(n: number): ConsistItem[] {
  const engine = EXPRESS_TURNS[n % EXPRESS_TURNS.length]!;
  const coaches: ConsistItem[] = [
    { spec: LMS_BRAKE_THIRD, label: `LMS ${26100 + n * 6}`, load: 0.6 },
    ...[1, 2, 3, 4].map((i) => ({ spec: LMS_THIRD, label: `LMS ${22100 + n * 6 + i}`, load: 0.6 })),
    { spec: LMS_BRAKE_THIRD, label: `LMS ${26101 + n * 6}`, load: 0.6 },
  ];
  return [...coaches, { spec: BOGIE_VAN, label: `LMS ${31000 + n}`, load: 0.5 }, ...engineAtFront(engine, engineLabel(engine, n + 3))];
}

/** The `n`th parcels train, rear first: vans of every kind, behind a mixed-traffic engine. */
export function parcelsTrain(n: number): ConsistItem[] {
  const engine = n % 2 === 0 ? BLACK_FIVE : CRAB;
  const vans = [SIX_WHEEL_VAN, BOGIE_VAN, FISH_VAN, FISH_VAN, BOGIE_VAN].map((spec, i) => ({
    spec,
    label: `LMS ${spec === FISH_VAN ? 40500 + n * 5 + i : 32000 + n * 5 + i}`,
    load: 0.7,
  }));
  return [...vans, ...engineAtFront(engine, engineLabel(engine, n + 11))];
}

/** Which engine works the `n`th goods: the 4Fs, and a Crab now and then. */
const GOODS_TURNS: VehicleSpec[] = [FOWLER_4F, FOWLER_4F, CRAB];
/** What a pick-up goods carries, by how often: coal and minerals in opens, merchandise in vans, a cattle wagon, a container on a flat. */
const GOODS_WAGONS: Array<[VehicleSpec, number]> = [
  [OPEN_WAGON_12T, 0.6],
  [COVERED_VAN, 0.25],
  [CATTLE_WAGON, 0.07],
  [CONFLAT, 0.08],
];

/**
 * The `n`th goods train, rear first: the brake van, then the wagons for each
 * place it calls at, those for the first call next to the engine (so they
 * come off first, behind her), and the engine. `drops` are the calls in
 * order and how many wagons are for each.
 */
export function goodsTrain(n: number, drops: Array<{ place: string; count: number }>): ConsistItem[] {
  const engine = GOODS_TURNS[n % GOODS_TURNS.length]!;
  let k = 0;
  const wagon = (place: string): ConsistItem => {
    k++;
    // A fixed scatter of kinds, from the train and the wagon's place in it.
    const r = (((n * 97 + k * 31) * 2654435761) >>> 0) / 4294967296;
    let acc = 0;
    const spec = GOODS_WAGONS.find(([, w]) => (acc += w) > r)?.[0] ?? OPEN_WAGON_12T;
    const base = spec === OPEN_WAGON_12T ? 300000 : spec === COVERED_VAN ? 500000 : spec === CATTLE_WAGON ? 14000 : 35000;
    return { spec, label: `LMS ${base + ((n * 211 + k * 7) % (spec === CATTLE_WAGON ? 900 : 9000))}`, load: spec === CATTLE_WAGON ? 0.3 : 0.75, for: place };
  };
  // Front first, then turned rear first.
  const front = drops.flatMap((d) => Array.from({ length: d.count }, () => wagon(d.place)));
  return [{ spec: BRAKE_VAN_20T, label: `LMS ${730000 + n * 13}`, load: 0 }, ...front.reverse(), ...engineAtFront(engine, engineLabel(engine, n + 17))];
}
