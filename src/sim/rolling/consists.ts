import { BLACK_FIVE, BOGIE_BOLSTER, BOGIE_VAN, BRAKE_VAN_20T, CATTLE_WAGON, CONFLAT, COVERED_VAN, CRAB, FISH_VAN, FOWLER_4F, FOWLER_4P_TANK, JUBILEE, LMS_BRAKE_THIRD, LMS_THIRD, OPEN_WAGON_12T, ROYAL_SCOT, SIX_WHEEL_VAN } from './stock';
import { ORE_HOPPER } from './industrial';
import type { Cargo, VehicleSpec } from './Vehicle';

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
  /** What it carries, for an open wagon (coal if not said). */
  cargo?: Cargo;
  /** The road it's for there, when not just the yard: a works's private siding. */
  siding?: string;
  /** What that works does. */
  trade?: WorksTraffic;
  /** Going right through, off the line to the rest of the railway. */
  through?: boolean;
  /** In a marshalling yard, the road (from 1) it's sorted on to, for where it's going. */
  sortTo?: number;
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
export const tenderLabel = (engineLabel: string): string => `${/^GWR\b/.test(engineLabel) ? 'GWR' : 'LMS'} tender ${/\d+/.exec(engineLabel)?.[0] ?? ''}`.trim();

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
 * engine. Coaches and vans are a third full. `busy`: made up to six
 * coaches and full, for a summer Saturday.
 */
export function stoppingTrain(n: number, busy = false): ConsistItem[] {
  const engine = TURNS[n % TURNS.length]!;
  const coaches: ConsistItem[] = [
    { spec: LMS_BRAKE_THIRD, label: `LMS ${16000 + n * 4}`, load: 0.35 },
    { spec: LMS_THIRD, label: `LMS ${12500 + n * 4}`, load: 0.35 },
    { spec: LMS_THIRD, label: `LMS ${12501 + n * 4}`, load: 0.35 },
    ...(busy ? [12502, 12503].map((from) => ({ spec: LMS_THIRD, label: `LMS ${from + n * 4}`, load: 0.35 })) : []),
    { spec: LMS_BRAKE_THIRD, label: `LMS ${16001 + n * 4}`, load: 0.35 },
  ].map((c) => (busy ? { ...c, load: 0.95 } : c));
  if (busy) return [...coaches, ...engineAtFront(engine, engineLabel(engine, n))];
  const van = [BOGIE_VAN, null, FISH_VAN, null, SIX_WHEEL_VAN][n % 5];
  const tail: ConsistItem[] = van ? [{ spec: van, label: `LMS ${van === FISH_VAN ? 40000 + n : 30000 + n * 3}`, load: 0.35 }] : [];
  return [...tail, ...coaches, ...engineAtFront(engine, engineLabel(engine, n))];
}

/** Which engine works the `n`th express: the Royal Scots and the Jubilees. */
const EXPRESS_TURNS: VehicleSpec[] = [ROYAL_SCOT, JUBILEE, ROYAL_SCOT, JUBILEE, BLACK_FIVE];

/**
 * The `n`th express, rear first: six coaches, a van, and a big engine.
 * Short enough to stand at the terminus platform. `busy`: eight coaches,
 * full, on a summer Saturday, the luggage in their own vans.
 */
export function expressTrain(n: number, busy = false): ConsistItem[] {
  const engine = EXPRESS_TURNS[n % EXPRESS_TURNS.length]!;
  const coaches: ConsistItem[] = [
    { spec: LMS_BRAKE_THIRD, label: `LMS ${26100 + n * 6}`, load: 0.6 },
    ...(busy ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4]).map((i) => ({ spec: LMS_THIRD, label: `LMS ${22100 + n * 6 + i}`, load: 0.6 })),
    { spec: LMS_BRAKE_THIRD, label: `LMS ${26101 + n * 6}`, load: 0.6 },
  ].map((c) => (busy ? { ...c, load: 1 } : c));
  if (busy) return [...coaches, ...engineAtFront(engine, engineLabel(engine, n + 3))];
  return [...coaches, { spec: BOGIE_VAN, label: `LMS ${31000 + n}`, load: 0.5 }, ...engineAtFront(engine, engineLabel(engine, n + 3))];
}

/** What the shed finds for an excursion: a mixed-traffic engine, or a Jubilee if it can spare one. */
const EXCURSION_TURNS: VehicleSpec[] = [CRAB, BLACK_FIVE, JUBILEE, CRAB, BLACK_FIVE];

/**
 * An excursion, rear first: eight coaches got together for the day and full
 * to the doors, behind whatever engine the shed can find. `taken`: the
 * engines already at work that day.
 */
export function excursionTrain(n: number, taken: ReadonlySet<string>): ConsistItem[] {
  const engine = EXCURSION_TURNS[n % EXCURSION_TURNS.length]!;
  let k = n;
  while (k < n + 40 && taken.has(engineLabel(engine, k))) k++;
  return [
    { spec: LMS_BRAKE_THIRD, label: 'LMS 25610', load: 1 },
    ...[1, 2, 3, 4, 5, 6].map((i) => ({ spec: LMS_THIRD, label: `LMS ${11840 + i}`, load: 1 })),
    { spec: LMS_BRAKE_THIRD, label: 'LMS 25611', load: 1 },
    ...engineAtFront(engine, engineLabel(engine, k)),
  ];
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

/**
 * The fish train, rear first: a passenger brake van, then the fish vans,
 * iced and loaded at the harbour (or going back empty), behind a
 * mixed-traffic engine. It runs fast, vacuum braked throughout. `n` tells
 * one harbour's vans from another's.
 */
export function fishTrain(loaded: boolean, vans = 8, n = 0): ConsistItem[] {
  return [
    { spec: SIX_WHEEL_VAN, label: `LMS ${32990 + n}`, load: loaded ? 0.4 : 0.1 },
    ...Array.from({ length: vans }, (_, i) => ({ spec: FISH_VAN, label: `LMS ${40900 + 20 * n + i}`, load: loaded ? 0.85 : 0 })),
    ...engineAtFront(BLACK_FIVE, engineLabel(BLACK_FIVE, 21 + n)),
  ];
}

/** The vans a farm's or a creamery's traffic goes in. */
export type Perishable = 'broccoli' | 'flowers' | 'potatoes' | 'fruit' | 'apples' | 'milk';
const PERISHABLE_VANS: Record<Perishable, VehicleSpec[]> = {
  // Cut in the morning, and stacked in crates: it needs the air, and cattle wagons scrubbed out give it that.
  broccoli: [COVERED_VAN, CATTLE_WAGON, CATTLE_WAGON],
  flowers: [SIX_WHEEL_VAN, BOGIE_VAN],
  potatoes: [COVERED_VAN],
  fruit: [COVERED_VAN, COVERED_VAN, SIX_WHEEL_VAN],
  apples: [COVERED_VAN],
  milk: [SIX_WHEEL_VAN],
};

/** Its six-wheeled vans' numbers, but the guard's, are from here on. */
export const PERISHABLES_FROM = 33_600;

/** A train of something that won't keep, rear first: the guard's van, `vans` more, and a mixed-traffic engine. Vacuum braked throughout, to run fast. */
export function perishablesTrain(what: Perishable, n: number, vans: number): ConsistItem[] {
  const kinds = PERISHABLE_VANS[what];
  const engine = n % 2 ? CRAB : BLACK_FIVE;
  return [
    { spec: SIX_WHEEL_VAN, label: `LMS ${32800 + n}`, load: 0.2 },
    ...Array.from({ length: vans }, (_, i) => {
      const spec = kinds[i % kinds.length]!;
      const from = spec === COVERED_VAN ? 517000 : spec === CATTLE_WAGON ? 15000 : spec === BOGIE_VAN ? 31600 : PERISHABLES_FROM;
      return { spec, label: `LMS ${from + n * 20 + i}`, load: 0.6 };
    }),
    ...engineAtFront(engine, engineLabel(engine, 24 + n)),
  ];
}

/** Which engine works the `n`th goods: the 4Fs, and a Crab now and then. */
const GOODS_TURNS: VehicleSpec[] = [FOWLER_4F, FOWLER_4F, CRAB];
/**
 * What a goods carries, wagon by wagon, by how often. Out of the city's
 * goods depot to the towns: merchandise in vans and sheeted opens,
 * containers, coal for the coal merchants in the owners' wagons, timber,
 * bricks, steel on a bolster, and an empty cattle wagon going back. In to
 * the depot: merchandise again, the coal owners' empties going home,
 * roadstone, timber, bricks, scrap for the works, and cattle for market.
 */
interface WagonKind {
  spec: VehicleSpec;
  often: number;
  /** As a fraction of what it carries. */
  load: number;
  cargo?: Cargo;
  /** Owned by a coal merchant or colliery, not the company. */
  owner?: boolean;
}
const OUTWARD: WagonKind[] = [
  { spec: COVERED_VAN, often: 0.32, load: 0.6 },
  { spec: OPEN_WAGON_12T, often: 0.24, load: 0.9, cargo: 'coal', owner: true },
  { spec: OPEN_WAGON_12T, often: 0.15, load: 0.5, cargo: 'merchandise' },
  { spec: OPEN_WAGON_12T, often: 0.05, load: 0.7, cargo: 'timber' },
  { spec: OPEN_WAGON_12T, often: 0.03, load: 0.9, cargo: 'bricks' },
  { spec: CONFLAT, often: 0.12, load: 0.6 },
  { spec: CATTLE_WAGON, often: 0.06, load: 0 },
  { spec: BOGIE_BOLSTER, often: 0.03, load: 0.7 },
];
/** Out to a coal yard: the merchants' coal, mostly, and a little else. */
const TO_COAL_YARD: WagonKind[] = [
  { spec: OPEN_WAGON_12T, often: 0.72, load: 0.9, cargo: 'coal', owner: true },
  { spec: COVERED_VAN, often: 0.14, load: 0.6 },
  { spec: OPEN_WAGON_12T, often: 0.08, load: 0.5, cargo: 'merchandise' },
  { spec: CONFLAT, often: 0.06, load: 0.6 },
];
/**
 * Out to a country yard: the shop's and the farms' goods in vans, the coal
 * merchant's coal, feed and fertiliser under sheets, empty cattle wagons for
 * the market, and a little timber.
 */
const TO_COUNTRY_YARD: WagonKind[] = [
  { spec: COVERED_VAN, often: 0.3, load: 0.5 },
  { spec: OPEN_WAGON_12T, often: 0.25, load: 0.9, cargo: 'coal', owner: true },
  { spec: OPEN_WAGON_12T, often: 0.17, load: 0.6, cargo: 'merchandise' },
  { spec: CATTLE_WAGON, often: 0.2, load: 0 },
  { spec: OPEN_WAGON_12T, often: 0.05, load: 0.7, cargo: 'timber' },
  { spec: CONFLAT, often: 0.03, load: 0.6 },
];
/** What a works on a town yard's private siding is sent. */
type WorksTraffic = 'mill' | 'foundry' | 'gasWorks' | 'brewery' | 'creamery';
const TO_WORKS: Record<WorksTraffic, WagonKind[]> = {
  // Coal for the boilers, in the mill's own wagons; cotton bales in vans.
  mill: [
    { spec: OPEN_WAGON_12T, often: 0.55, load: 0.9, cargo: 'coal', owner: true },
    { spec: COVERED_VAN, often: 0.45, load: 0.7 },
  ],
  // Pig iron and scrap to melt, coke, moulding sand.
  foundry: [
    { spec: OPEN_WAGON_12T, often: 0.4, load: 0.9, cargo: 'scrap' },
    { spec: OPEN_WAGON_12T, often: 0.35, load: 0.9, cargo: 'coal' },
    { spec: OPEN_WAGON_12T, often: 0.25, load: 0.9, cargo: 'stone' },
  ],
  // Coal, and nothing else, in its own wagons.
  gasWorks: [{ spec: OPEN_WAGON_12T, often: 1, load: 0.95, cargo: 'coal', owner: true }],
  // Malt and barley in vans; coal for the coppers.
  brewery: [
    { spec: COVERED_VAN, often: 0.65, load: 0.7 },
    { spec: OPEN_WAGON_12T, often: 0.35, load: 0.9, cargo: 'coal', owner: true },
  ],
  // Churns from the farms up the line, and boxes and salt, in vans; coal for the boiler.
  creamery: [
    { spec: COVERED_VAN, often: 0.8, load: 0.6 },
    { spec: OPEN_WAGON_12T, often: 0.2, load: 0.9, cargo: 'coal', owner: true },
  ],
};

/**
 * Down to the docks, to go away by sea: cloth and machinery in vans and
 * crates, steel on bolsters, containers, and coal for the ships' bunkers.
 */
const TO_DOCKS: WagonKind[] = [
  { spec: OPEN_WAGON_12T, often: 0.28, load: 0.95, cargo: 'coal', owner: true },
  { spec: COVERED_VAN, often: 0.27, load: 0.7 },
  { spec: OPEN_WAGON_12T, often: 0.22, load: 0.7, cargo: 'merchandise' },
  { spec: BOGIE_BOLSTER, often: 0.12, load: 0.8, cargo: 'steel' },
  { spec: CONFLAT, often: 0.11, load: 0.6 },
];

/** What a wagon emptied on the quays goes away with, off the ships, and how full: timber and bales in the opens; a coal owner's wagon goes home empty. */
export function importFor(spec: VehicleSpec, label: string, k: number): { cargo: Cargo; load: number } {
  if (spec === OPEN_WAGON_12T && !/^(LMS|GWR)\b/.test(label)) return { cargo: 'coal', load: 0 };
  if (spec === OPEN_WAGON_12T) return k % 2 ? { cargo: 'timber', load: 0.75 } : { cargo: 'merchandise', load: 0.7 };
  if (spec === BOGIE_BOLSTER) return { cargo: 'timber', load: 0.6 };
  // A steelworks's hoppers come down empty for ore, and a few for limestone.
  if (spec === ORE_HOPPER) return { cargo: k % 5 === 4 ? 'stone' : 'ore', load: 1 };
  if (spec.kind === 'brake-van') return { cargo: 'merchandise', load: 0 };
  return { cargo: 'merchandise', load: 0.65 };
}

/** What a yard takes, by its kind: a town's yard takes a bit of everything. */
export type YardTraffic = 'town' | 'coal' | 'country' | 'docks';
const OUTWARD_TO: Record<YardTraffic, WagonKind[]> = { town: OUTWARD, coal: TO_COAL_YARD, country: TO_COUNTRY_YARD, docks: TO_DOCKS };
const INWARD: WagonKind[] = [
  { spec: COVERED_VAN, often: 0.25, load: 0.6 },
  { spec: OPEN_WAGON_12T, often: 0.2, load: 0, cargo: 'coal', owner: true },
  { spec: OPEN_WAGON_12T, often: 0.12, load: 0.5, cargo: 'merchandise' },
  { spec: OPEN_WAGON_12T, often: 0.08, load: 0.95, cargo: 'stone' },
  { spec: OPEN_WAGON_12T, often: 0.07, load: 0.7, cargo: 'timber' },
  { spec: OPEN_WAGON_12T, often: 0.05, load: 0.9, cargo: 'bricks' },
  { spec: OPEN_WAGON_12T, often: 0.05, load: 0.6, cargo: 'scrap' },
  { spec: CONFLAT, often: 0.1, load: 0.6 },
  { spec: CATTLE_WAGON, often: 0.08, load: 0.3 },
];
/** Coal merchants' and collieries' own wagons. */
const COAL_OWNERS = ['Ashworth Coal Co.', 'Bradshaw & Sons', 'Moss Hall Colliery', 'Thornley Collieries', 'Hulme & Pryce', 'Kirkby Coal Co.', 'Blackrod Colliery', 'Wardle Bros.'];

/**
 * The `n`th goods train, rear first: the brake van, then the wagons for each
 * place it calls at, those for the first call next to the engine (so they
 * come off first, behind her), and the engine. `drops` are the calls in
 * order, how many wagons are for each and what traffic its yard takes;
 * `inward`, it's bound for the city's depot rather than out of it.
 */
export function goodsTrain(
  n: number,
  drops: Array<{ place: string; count: number; traffic?: YardTraffic; works?: { name: string; kind: WorksTraffic } }>,
  inward = false,
): ConsistItem[] {
  const engine = GOODS_TURNS[n % GOODS_TURNS.length]!;
  let k = 0;
  const wagon = (place: string, traffic: YardTraffic = 'town', works?: { name: string; kind: WorksTraffic }): ConsistItem => {
    const kinds = inward ? INWARD : works ? TO_WORKS[works.kind] : OUTWARD_TO[traffic];
    k++;
    // A fixed scatter of kinds, from the train and the wagon's place in it.
    const r = (((n * 97 + k * 31) * 2654435761) >>> 0) / 4294967296;
    let acc = 0;
    const kind = kinds.find((w) => (acc += w.often) > r) ?? kinds[0]!;
    const { spec } = kind;
    const number = (n * 211 + k * 7) % (spec === CATTLE_WAGON ? 900 : 9000);
    const label = kind.owner
      ? `${works ? works.name : COAL_OWNERS[(n * 7 + k * 3) % COAL_OWNERS.length]} ${10 + (number % 490)}`
      : `LMS ${(spec === OPEN_WAGON_12T ? 300000 : spec === COVERED_VAN ? 500000 : spec === CATTLE_WAGON ? 14000 : spec === BOGIE_BOLSTER ? 720000 : 35000) + number}`;
    return { spec, label, load: kind.load, for: place, ...(kind.cargo ? { cargo: kind.cargo } : {}), ...(works ? { siding: `${works.name} siding`, trade: works.kind } : {}) };
  };
  // Front first, then turned rear first.
  // Of a town yard's wagons, one or two are for the works on its private siding, the first to come off.
  const front = drops.flatMap((d) => Array.from({ length: d.count }, (_, i) => wagon(d.place, d.traffic, d.works && i < 1 + (n % 2) ? d.works : undefined)));
  return [{ spec: BRAKE_VAN_20T, label: `LMS ${730000 + n * 13}`, load: 0 }, ...front.reverse(), ...engineAtFront(engine, engineLabel(engine, n + 17))];
}
