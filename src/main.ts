import * as THREE from 'three/webgpu';
import { bookOn, offerOf, regionFor } from './ui/booking';
import { inPieces } from './world/pieces';
import { breathe, ready, stage } from './ui/splash';
import { callStatus, renderDuty, renderTicket } from './ui/duty';
import {
  SMALL_YARD,
  yardGround,
  AutoFireman,
  BLACK_FIVE,
  BOGIE_BOLSTER,
  BOGIE_VAN,
  BRAKE_VAN_20T,
  buildJunctionBox,
  SwingBridge,
  buildDockBox,
  buildYardBox,
  CATTLE_WAGON,
  describeRunning,
  Guard,
  CONFLAT,
  COVERED_VAN,
  CRAB,
  engineAtFront,
  engineLabel,
  FISH_VAN,
  FOWLER_4F,
  JUBILEE,
  LNWR_BRAKE_VAN,
  MIDLAND_BRAKE_VAN,
  ROYAL_SCOT,
  SIX_WHEEL_VAN,
  type VehicleSpec,
  leverFor,
  workPoints,
  serviceEngine,
  StationMan,
  workSignal,
  DETONATORS_APART,
  FogWorking,
  JINTY,
  standingAtHome,
  LMS_BRAKE_THIRD,
  LMS_THIRD,
  LONG_TON,
  MPH,
  OPEN_WAGON_12T,
  radToDeg,
  Railway,
  RAIL_CONDITION_NAMES,
  MineralSidings,
  InternalPilot,
  PrivateSiding,
  WagonStock,
  YardGoods,
  internalPoints,
  InternalShift,
  WorksPilot,
  worksEngine,
  Timetable,
  type RailwayEvent,
  type Vehicle,
  type VehicleEnd,
  columnInReach,
  COLUMN_RATE,
  GameClock,
  Lookout,
  RoadScout,
  DutyRun,
  PSI,
  railwayTime,
  yardPilots,
  CrossoverHands,
} from './sim';
import { createWorld } from './render/scene';
import { trackInPieces } from './render/trackMesh';
import { DockShipViews, ShipViews } from './render/shipMesh';
import { CraneViews } from './render/craneMesh';
import { CouplingViews, createVehicleView, engineFittings, disposeVehicleView, setStockEnvironment, setStockReflection, updateVehicleView, type VehicleView } from './render/vehicleMesh';
import { clockText, wrapHours } from './render/daylight';
import { describeSteamEvent, renderFootplate, urgentOn } from './ui/footplate';
import { ParticleSystem } from './render/particles';
import { ExhaustBeats } from './render/exhaustBeats';
import { LocoEffects } from './render/locoEffects';
import { Soundscape, type AmbientPlace } from './audio/Soundscape';
import { RailJoints } from './audio/RailJoints';
import { CabSounds } from './audio/CabSounds';
import { CouplingSounds } from './audio/CouplingSounds';
import { Rain } from './render/rain';
import { Snow } from './render/snow';
import { createMantle, lying as mantled, type Roofed } from './render/mantle';
import { setSeason, shedding } from './render/season';
import { FallingLeaves } from './render/fallingLeaves';
import { wind } from './render/wind';
import { CityStreamer, createStreetLamps } from './render/cityMesh';
import { CountryStreamer } from './render/countryMesh';
import { branchGroundInPieces } from './render/branchGround';
import { FogCull } from './render/fogCull';
import { TOUCH } from './render/quality';
import { Overlay, put } from './ui/overlay';
import { Levers } from './ui/levers';
import { fullscreenButton } from './ui/fullscreen';
import { Markers, type Marker } from './ui/markers';
import { updateNearLamps } from './render/lighting';
import { CitySmoke } from './render/citySmoke';
import { isCoast, specialOn, lyingOn, DayWeather, DAY_KINDS, exposure, LeafFall, leavesDown, ORDINARY, railOf, SKIES, tellWeather, windVector, Air, allYards, dateFrom, dateText, serviceOn, tellDate, bookedPast, CANAL, canalCuts, Shipping, CrossingKeepers, Countryside, dockToWorld, dockVehicles, dockEngine, dockPoints, dockWaiting, hasDocks, regionNamed, SEA_LEVEL, groundExtent, standWarehouse, stockPlaces, DockShipping, DockWork, industryPlaces, ironBridges, townsInPieces, internalEngine, internalRailwaySpecs, LineFrame, mulberry32, mineralSidingsSpec, worksPilotSpec, trainsFrom, asItTurnsOut, pilotShift, standYardWagons, withEngine, withPreparation, parkInStreets, hutCorners, worksGroundInPieces, planBoundaries, planPlatelayersHuts, vegetationInPieces, pavedGround, sampleTrack, yardDressing, yardVehicles } from './world';
import { createVegetation } from './render/vegetationMesh';
import { createBridges } from './render/bridgeMesh';
import { createIndustry } from './render/industryMesh';
import { TipplerCage } from './render/tipplerMesh';
import { beckGroundInPieces, terrainInPieces, FIELD_GROUND } from './render/terrainMesh';
import { litMaterials, tunnelShade } from './render/tunnelShade';
import { createOcclusion } from './render/postprocess';
import { freeze, moved } from './render/freeze';
import { createRoadVehicles } from './render/roadVehicleMesh';
import { SignalViews } from './render/signalMesh';
import { Fogmen } from './render/fogmen';
import { pointsHitBoxes, WorldPicker } from './render/worldPick';
import { createRailwayMesh } from './render/railwayMesh';
import { createBoundaries } from './render/boundaryMesh';
import { createLitter } from './render/litterMesh';
import { createWorksGround } from './render/ground';
import { createCrossingGates, createGoodsShedMesh, createLevelCrossing, createPlatelayersHuts, createSignalBoxBuilding, createStabling, createTerminusMesh, createWaterTower, createYardDressingMesh, GOODS_SHED, createYardLamps, hutVent } from './render/railwayBuildings';
import { createWaterColumns } from './render/waterColumnMesh';
import { RAIL_TOP } from './render/trackMesh';
import { createDocksMesh } from './render/dockMesh';
import { shoreInPieces } from './render/shoreMesh';
import { seasideInPieces } from './render/seasideMesh';
import { createCircus } from './render/circusMesh';
import { createRacecourse, RACECOURSE_GROUND } from './render/racecourseMesh';
import { Sailing } from './render/craftMesh';
import { createWater } from './render/waterMesh';
import { createBecks } from './render/beckMesh';
import { createHillWorks } from './render/viaductMesh';
import { createHarbourMesh } from './render/harbourMesh';
import { createRiverBridge } from './render/riverBridgeMesh';
import { createGreatBridge, turnSpan } from './render/greatBridgeMesh';
import { createCanalFeatures } from './render/canalMesh';
import { Cab } from './render/cab';
import { CabCamera, CabInput, type ViewMode } from './render/cabView';
import type { CabWindow } from './render/cabWindows';

const VIEW_ORDER: ViewMode[] = ['outside', 'driver', 'fireman'];
import { describeSignallingEvent, renderSignalBox } from './ui/signalbox';
import { NetworkMap } from './ui/networkMap';

/**
 * Prototype 4: a Jinty in steam in a goods yard on a main line across a
 * procedurally built city. Drive and fire the engine, play shunter, whistle
 * up the signalman for the road, and take a trip along the main to the next
 * yard.
 */

// The same seed always builds the same railway and city (?seed=N for another).
// It and the turn are chosen on the start screen (or ?seed=N&duty=pilot|DS1320|...&prepare=1 to skip it).
const params = new URLSearchParams(location.search);
fullscreenButton(TOUCH);
await stage(0.12, 'Laying the permanent way…');
const asked = Number(params.get('seed') ?? 1930);
// A link from before there were regions has none in it: it's the mill towns'.
// With nothing asked for, the seed decides.
const country = regionNamed(params.get('region')) ?? (params.get('region') === 'any' || !params.has('seed') ? 'any' : 'mill');
const askedDate = dateFrom(params.get('date'));
const askedKind = DAY_KINDS.find((k) => k === params.get('sky'));
if (askedDate && askedKind) askedDate.sky = askedKind;
const choice = params.has('duty') ? { ...offerOf(asked, regionFor(country, asked), askedDate), id: params.get('duty')!, engine: params.get('engine'), prepare: params.get('prepare') === '1', picked: country, pickedDate: askedDate } : await bookOn(asked, country, askedDate);
const { seed, network, day, offered, date } = choice;
setSeason(date);
// So that loading the page again comes back to the same country.
if (!params.has('duty')) history.replaceState(null, '', `?${new URLSearchParams([...[...params].filter(([k]) => k !== 'seed' && k !== 'region' && k !== 'date' && k !== 'sky'), ['region', choice.picked], ['seed', String(seed)], ...(choice.pickedDate ? [['date', dateText(choice.pickedDate)]] : []), ...(choice.pickedDate?.sky ? [['sky', choice.pickedDate.sky]] : [])])}`);
const { track } = network;
const railway = new Railway(track);
/** Each yard with its signal box and signalman, west to east; the branch's last. */
const yards = allYards(network).map((y) => ({ name: y.name, kind: y.kind, layout: y.layout, ...buildYardBox(railway, y.layout, `${y.name} Sidings`, { describe: (v) => describeTrain(v) }) }));
/**
 * Each junction with its box. Its signalman routes each train by its
 * description: the timetable's, or for the player's own, the duty's.
 */
const junctions = network.junctions.map((j) => ({ name: j.name, layout: j.layout, ...buildJunctionBox(railway, j.layout, j.name, { describe: (v) => describeTrain(v) }) }));
/** Each mineral branch's junction and its box: only a train described for its works goes in. */
const mineralJunctions = network.minerals.map((m) => ({
  name: m.junction,
  layout: m.layout,
  ...buildJunctionBox(railway, m.layout, m.junction, { describe: (v) => describeTrain(v), branch: m.description, staff: `the ${m.name} branch` }),
}));
/** The railway as one with docks, if it has them. */
const withDocks = hasDocks(network) ? network : null;
/** The docks' connection with the main, and the box that works it. */
const dockJunction = withDocks && { at: withDocks.docks.junction.box, ...buildDockBox(railway, withDocks.docks.junction, withDocks.docks.name, { describe: (v) => describeTrain(v) }) };
/** The swing bridge over an estuary, if there is one, and its bridgeman. */
const great = network.river?.great;
const swingBridge = great ? new SwingBridge(railway, great.signals, 'Swing Bridge', { describe: (v) => describeTrain(v) }) : null;
/** The terminus's own man, where coaches are put away for the day by the sea. */
const stationMan = network.terminus.throat ? new StationMan(railway, network.terminus.throat, network.terminus.name) : null;
/** Every box on the line, its signalman, and where it stands. */
const signalling = [
  ...yards.map((y) => ({ box: y.box, signalman: y.signalman, at: y.layout.box })),
  ...junctions.map((j) => ({ box: j.box, signalman: j.signalman, at: j.layout.box })),
  ...mineralJunctions.map((j) => ({ box: j.box, signalman: j.signalman, at: j.layout.box })),
  ...(dockJunction ? [dockJunction] : []),
  ...(stationMan ? [{ box: stationMan.box, signalman: stationMan.signalman, at: network.terminus.throat!.box }] : []),
  ...(swingBridge ? [{ box: swingBridge.box, signalman: swingBridge.signalman, at: great!.signals.box }] : []),
];
/** Every box on the line, for working points by their levers. */
const boxes = signalling.map((s) => s.box);
const home = yards[0]!;
type Yard = (typeof yards)[number];

// ---- The turn of duty ----------------------------------------------------------

let duty = withEngine(offered.find((d) => d.id === choice.id) ?? offered[0]!, choice.engine);

// ---- Stock ------------------------------------------------------------------

const road = (yard: Yard, n: number) => yard.layout.roadSegments[n - 1]!;
/** The works's own railway the turn's on, if it's on one. */
const worksLine = (() => {
  const mineral = network.minerals.find((m) => m.name === duty.works?.name);
  return mineral ? { mineral, spec: internalRailwaySpecs(mineral)[duty.works!.line]! } : null;
})();
/** A yard pilot, the engine chosen for the turn, with its rear (or its tender's) here and facing the yard. */
function pilotEngine(rear: { seg: number; s: number; dir: 1 | -1 }): Vehicle {
  const { spec, label } = duty.engines![0]!;
  const items = engineAtFront(spec, label);
  const placed = railway.placeRake(rear, items.map((c) => [c.spec, c.label]));
  placed.forEach((v, i) => (v.load = v.spec.capacity * items[i]!.load));
  return placed.at(-1)!;
}
/** The player's engine: the yard pilot on the headshunt, a works's engine on her own road, or at the head of the train of the turn. */
const loco = (() => {
  const t = duty.train;
  // The marshalling yard's pilot, at the buffer end of its neck facing the fan.
  const sorting = duty.sorting && yards.find((y) => `${y.name} Sidings` === duty.sorting!.yard);
  if (sorting) return pilotEngine({ seg: sorting.layout.headshunt, s: 2, dir: 1 });
  // A large works's own engine, brought out of her shed and stood by the water column, ready to go.
  if (worksLine) {
    const { spec } = internalEngine(network, worksLine.mineral, duty.works!.line);
    const { stand } = worksLine.spec.roads.find((r) => r.name === worksLine.spec.engineRoad)!;
    const { internal, steelworks } = worksLine.mineral;
    const ready = (internal ?? [steelworks?.iron, steelworks?.steel][duty.works!.line])!.stabling!.ready;
    return railway.addVehicle(spec, track.move({ ...stand, dir: (-stand.dir) as 1 | -1 }, ready).position, duty.engine);
  }
  // The docks' own engine, in their headshunt.
  if (duty.docks && withDocks) return railway.addVehicle(dockEngine(withDocks).spec, dockEngine(withDocks).at, duty.engine);
  if (!t) return pilotEngine({ seg: home.layout.headshunt, s: 20, dir: 1 });
  // Made up in the depot's headshunt: its hand points set for the way out, under the train.
  const made = t.calls[0]?.work.find((w) => w.type === 'refuge' && w.start);
  if (made?.type === 'refuge') railway.track.setPoints(made.points, 'reverse');
  const placed = railway.placeRake(t.enters.at, t.formation.map((c) => [c.spec, c.label]));
  placed.forEach((v, i) => {
    v.load = v.spec.capacity * t.formation[i]!.load;
    v.cargo = t.formation[i]!.cargo ?? v.cargo;
  });
  return placed.find((v) => v.engine)!;
})();
const engine = loco.engine!;
if (stationMan) stationMan.user = loco;
// The assist starts on so the work can be got on with straight away; Y hands the shovel over.
// Preparing the engine yourself, she's found cold, and the shovel's yours.
const autoFireman = new AutoFireman();
// (Not when there's a train failed on the road: whatever's in steam goes.)
const preparing = choice.prepare && !duty.failed;
loco.autoFireman = preparing ? null : autoFireman;
if (preparing) {
  duty = withPreparation(duty, { workingPressure: engine.spec.workingPressure, grateScale: engine.grateScale });
  engine.standCold(40 * PSI, 30 * engine.grateScale, 0.35, 0.4);
} else if (!duty.train || duty.train.enters.place) {
  // Not just come in off the line: she's been standing, cooling, her cocks open.
  engine.standIdle();
}
const dutyRun = new DutyRun(railway, duty, loco);
// A goods turn's or a mineral trip's guard, in the van at the back once the train's on the railway; or the guard of
// coaches an engine's to run round.
let guard: Guard | null = null;
/** The branch whose train staff the player's engine carries, if any. */
let staffFor: string | null = null;

const loaded = (v: Vehicle) => ((v.load = 12 * LONG_TON), v);
// The home yard's wagons, as the seed has them: for the night's turn, the night's. Up towards the buffers, clear of the ladder.
pilotShift(network, duty.id === 'pilot-night' ? 'night' : 'day').roads.forEach((wagons, i) => {
  standYardWagons(railway, road(home, i + 1), wagons);
});

/** The train that's failed, if the turn's out to one: its engine dead and its brakes on, till there's help coupled on behind. */
const failedTrain = duty.failed ? railway.placeRake(duty.failed.rear, duty.failed.train.formation.map((c) => [c.spec, c.label])) : [];
failedTrain.forEach((v, i) => {
  v.load = v.spec.capacity * duty.failed!.train.formation[i]!.load;
  v.handBrakeOn = true;
  v.engine?.standCold(20 * PSI, 5 * v.engine.grateScale, 0.2, 0.6);
});
if (failedTrain.length) for (const { signalman } of signalling) signalman.assist = { engine: loco, failed: new Set(failedTrain) };
/** Its brakes off once she's on; and once it's been left in the platform with nobody by, a fresh engine's taken it on. */
function mindFailed() {
  if (!failedTrain.length) return;
  const ours = railway.coupledSet(loco).includes(failedTrain[0]!);
  if (ours && failedTrain[0]!.handBrakeOn) {
    for (const v of failedTrain) v.handBrakeOn = false;
    note("The guard's taken the brakes off: gently now, push her on into the platform");
  }
  if (!ours && dutyRun.finished && failedTrain.every((v) => Math.hypot(centreOf(v).x - world.camera.position.x, centreOf(v).z - world.camera.position.z) > Math.max(500, fog.far + 30))) {
    railway.removeVehicles(failedTrain);
    for (const v of failedTrain) {
      serviceVehicles.delete(v);
      const view = views.get(v);
      if (view) disposeVehicleView(view);
      views.delete(v);
    }
    failedTrain.length = 0;
    if (!railway.vehicles.includes(selected)) selected = loco;
  }
}

/**
 * Engines standing in steam, the fireman looking after them: a goods
 * ready to leave the next yard, and engines on shed at the terminus.
 * They aren't the player's: their news isn't reported.
 */
const standing: Vehicle[] = [];
let engineCount = 0;
/** An engine (and tender) standing with its front towards the way `rearOf` faces, behind `train` (rear first). */
function standEngine(rearOf: { seg: number; s: number; dir: 1 | -1 }, spec: VehicleSpec, train: Array<[VehicleSpec, string]> = []): Vehicle[] {
  const items = engineAtFront(spec, engineLabel(spec, 11 + engineCount++ * 3));
  const placed = railway.placeRake(rearOf, [...train, ...items.map((c) => [c.spec, c.label] as [VehicleSpec, string])]);
  placed.forEach((v, i) => {
    const item = items[i - train.length];
    if (item) v.load = v.spec.capacity * item.load;
    if (v.spec.kind === 'tender' || v.spec.kind === 'brake-van') v.handBrakeOn = true;
    if (v.engine) {
      v.autoFireman = new AutoFireman();
      v.controls!.brake = 1;
      standing.push(v);
    }
  });
  return placed;
}

/**
 * A marshalling yard at the start of the day: the reception roads (1 and 2)
 * clear for what's coming in, and on the sorting roads, cuts put together
 * for where they're going, some roads nearly made up, others just begun:
 * coal in the merchants' and collieries' wagons, vans of merchandise, and
 * the odd flat or cattle wagon. The last road's the brake vans', waiting
 * to go out on the back of a train.
 */
function marshallingStock(yard: Yard): void {
  const rng = mulberry32(seed ^ 0x3a77);
  const kinds: Array<[VehicleSpec, () => string, number]> = [
    [OPEN_WAGON_12T, () => `LMS ${300000 + Math.floor(rng() * 9000)}`, 0.4],
    [OPEN_WAGON_12T, () => `${['Wardle Bros.', 'Ashworth Coal Co.', 'Hulme & Pryce', 'Kirkby Coal Co.'][Math.floor(rng() * 4)]} ${1 + Math.floor(rng() * 400)}`, 0.25],
    [COVERED_VAN, () => `LMS ${508000 + Math.floor(rng() * 6000)}`, 0.25],
    [CONFLAT, () => `LMS ${300500 + Math.floor(rng() * 400)}`, 0.05],
    [CATTLE_WAGON, () => `LMS ${14000 + Math.floor(rng() * 900)}`, 0.05],
  ];
  const pick = () => {
    let r = rng();
    for (const k of kinds) if ((r -= k[2]) <= 0) return k;
    return kinds[0]!;
  };
  const vans = yard.layout.roadSegments.length;
  const van = (): [VehicleSpec, string] => [[MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN, BRAKE_VAN_20T][Math.floor(rng() * 3)]!, `LMS brake van ${357000 + Math.floor(rng() * 900)}`];
  railway.placeRake({ seg: road(yard, vans), s: track.segment(road(yard, vans)).length - 70, dir: 1 }, Array.from({ length: 4 + Math.floor(rng() * 6) }, van)).forEach((v) => (v.handBrakeOn = true));
  for (let n = 3; n < vans; n++) {
    const length = Math.floor(6 + rng() * 34);
    const rake: Array<[VehicleSpec, string]> = [];
    // Each road's cut is mostly of a kind: the merchants' coal for one place, vans for another.
    const main = pick();
    for (let i = 0; i < length; i++) {
      const k = rng() < 0.7 ? main : pick();
      rake.push([k[0], k[1]()]);
    }
    const seg = road(yard, n);
    const laid = rake.reduce((m, [spec]) => m + spec.lengthOverBuffers + spec.couplingSlack, 0);
    railway.placeRake({ seg, s: Math.max(5, track.segment(seg).length - 4 - laid), dir: 1 }, rake).forEach((v) => {
      if (v.spec.kind !== 'brake-van' && rng() < 0.6) loaded(v);
    });
  }
}

// Empties waiting to be fetched from the next yard along the line; there, a
// 4F stands with a goods ready to go; flats with a container and a load of
// rails; and on Road 4, as the yard's kind has it, vans at the goods shed,
// merchants' coal at the staithes, or a cattle wagon at the dock.
for (const other of yards.slice(1)) {
  if (other.kind === 'marshalling') {
    marshallingStock(other);
    // On the pilot's turn, the through goods he's to sort, left on a reception road as it was put there: the van at
    // the buffer end, its brake down.
    const through = duty.sorting && day.find((t) => t.id === duty.sorting!.train);
    if (through && duty.sorting!.yard === `${other.name} Sidings`) {
      const seg = duty.sorting!.road;
      const items = through.formation.filter((c) => c.sortTo !== undefined);
      railway.placeRake({ seg, s: track.segment(seg).length - 3, dir: -1 }, items.map((c) => [c.spec, c.label])).forEach((v, i) => {
        v.load = v.spec.capacity * items[i]!.load;
        v.cargo = items[i]!.cargo ?? v.cargo;
        if (i === 0) v.handBrakeOn = true;
      });
    }
    continue;
  }
  railway.placeRake({ seg: road(other, 1), s: 80, dir: 1 }, [
    [OPEN_WAGON_12T, `${other.name} Colliery 18`],
    [OPEN_WAGON_12T, `${other.name} Colliery 23`],
    [OPEN_WAGON_12T, 'LMS 288140'],
  ]);
  const goods = standEngine({ seg: road(other, 2), s: track.segment(road(other, 2)).length - 2, dir: -1 }, FOWLER_4F, [
    [MIDLAND_BRAKE_VAN, 'LMS brake van 357210'],
    [CATTLE_WAGON, 'LMS 14630'],
    [COVERED_VAN, 'LMS 510733'],
    [COVERED_VAN, 'LMS 512918'],
    [OPEN_WAGON_12T, `${other.name} Colliery 31`],
    [OPEN_WAGON_12T, 'LMS 301145'],
  ]);
  goods.slice(4, 6).forEach(loaded);
  railway
    .placeRake({ seg: road(other, 3), s: 40, dir: 1 }, [
      [CONFLAT, 'LMS 300644'],
      [CONFLAT, 'LMS 300702'],
      [BOGIE_BOLSTER, 'LMS 720155'],
      [LNWR_BRAKE_VAN, 'LMS brake van 290418'],
    ])
    .slice(0, 3)
    .forEach((v) => (v.load = v.spec.capacity * 0.6));
  // At the works along a town yard's private siding: what it's sent, waiting to be unloaded, and its empties.
  const works = network.yards.find((y) => y.name === other.name)?.works;
  if (works && other.layout.works) {
    const seg = other.layout.works.siding;
    const rakes: Record<string, Array<[VehicleSpec, string, number]>> = {
      mill: [[OPEN_WAGON_12T, `${works.name} 4`, 1], [OPEN_WAGON_12T, `${works.name} 9`, 0.4], [COVERED_VAN, 'LMS 508812', 0.7], [COVERED_VAN, 'LMS 511340', 0]],
      foundry: [[OPEN_WAGON_12T, 'LMS 302217', 0.9], [OPEN_WAGON_12T, 'LMS 305561', 0.6], [CONFLAT, 'LMS 300511', 0.6], [OPEN_WAGON_12T, 'LMS 301874', 0]],
      gasWorks: [[OPEN_WAGON_12T, `${works.name} 21`, 1], [OPEN_WAGON_12T, `${works.name} 34`, 1], [OPEN_WAGON_12T, `${works.name} 8`, 0.6], [OPEN_WAGON_12T, `${works.name} 15`, 0], [OPEN_WAGON_12T, `${works.name} 40`, 0]],
      creamery: [[COVERED_VAN, 'LMS 509233', 0.6], [COVERED_VAN, 'LMS 513377', 0], [OPEN_WAGON_12T, `${works.name} 2`, 0.7]],
      brewery: [[COVERED_VAN, 'LMS 507114', 0.8], [COVERED_VAN, 'LMS 512065', 0.5], [OPEN_WAGON_12T, `${works.name} 3`, 1]],
    };
    const rake = rakes[works.kind]!;
    railway
      .placeRake({ seg, s: track.segment(seg).length - 2 - rake.reduce((s, [spec]) => s + spec.lengthOverBuffers, 0), dir: 1 }, rake.map(([spec, label]) => [spec, label]))
      .forEach((v, i) => {
        v.load = v.spec.capacity * rake[i]![2];
        if (works.kind === 'foundry' && v.spec === OPEN_WAGON_12T) v.cargo = i === 0 ? 'scrap' : 'stone';
        if (works.kind !== 'foundry' && v.spec === OPEN_WAGON_12T) v.cargo = 'coal';
      });
  }
  if (other.kind === 'coal') {
    railway.placeRake({ seg: road(other, 4), s: 30, dir: 1 }, [
      [OPEN_WAGON_12T, 'Wardle Bros. 214'],
      [OPEN_WAGON_12T, 'Ashworth Coal Co. 87'],
      [OPEN_WAGON_12T, 'Wardle Bros. 330'],
      [OPEN_WAGON_12T, 'Hulme & Pryce 45'],
      [OPEN_WAGON_12T, 'Kirkby Coal Co. 162'],
    ]).forEach((v, i) => (v.load = i === 2 ? 0 : 12 * LONG_TON * (0.5 + 0.1 * i)));
  } else if (other.kind === 'country') {
    railway.placeRake({ seg: road(other, 4), s: 40, dir: 1 }, [
      [COVERED_VAN, 'LMS 509420'],
      [OPEN_WAGON_12T, 'Kirkby Coal Co. 58'],
      [CATTLE_WAGON, 'LMS 14211'],
    ]).forEach((v, i) => i === 1 && loaded(v));
  } else {
    railway.placeRake({ seg: road(other, 4), s: 40, dir: 1 }, [
      [COVERED_VAN, 'LMS 509420'],
      [COVERED_VAN, 'LMS 511986'],
      [COVERED_VAN, 'LMS 513577'],
    ]);
  }
}

// On shed at the terminus: the express engines and the mixed-traffic ones,
// two to a road, facing out, a 4F at the end of the coaling road.
const shedRoads = track.segments.filter((s) => /^Shed road \d$/.test(s.name ?? '') && track.isEndOfLine({ seg: s.id, end: 'B' }));
const shedRoad = (n: number) => shedRoads.find((s) => s.name === `Shed road ${n}`);
for (const [n, specs] of [
  [1, [FOWLER_4F]],
  [2, [ROYAL_SCOT, JUBILEE]],
  [3, [BLACK_FIVE, CRAB]],
] as Array<[number, VehicleSpec[]]>) {
  const seg = shedRoad(n);
  if (!seg) continue;
  let s = seg.length - 3;
  for (const spec of specs) {
    standEngine({ seg: seg.id, s, dir: -1 }, spec);
    s -= spec.lengthOverBuffers + (spec.tender?.lengthOverBuffers ?? 0) + 3;
  }
}

// Coaches standing in the terminus: a set in the bay, spares on the carriage siding.
const crowded = isCoast(network.region) && date !== null && serviceOn(date) === 'summerSaturday';
for (const [seg, s, specs] of [
  [network.terminus.bay, crowded ? 14 : 40, crowded ? [LMS_BRAKE_THIRD, ...Array.from({ length: 6 }, () => LMS_THIRD), LMS_BRAKE_THIRD] : [LMS_BRAKE_THIRD, LMS_THIRD, LMS_THIRD, LMS_BRAKE_THIRD]],
  // (On a summer Saturday by the sea it's full of them, from the trains that have brought the visitors.)
  [network.terminus.siding, crowded ? 12 : 35, crowded ? [LMS_BRAKE_THIRD, ...Array.from({ length: Math.min(8, Math.floor((track.segment(network.terminus.siding).length - 20) / 18.6) - 2) }, () => LMS_THIRD), LMS_BRAKE_THIRD] : [LMS_THIRD, LMS_THIRD, LMS_BRAKE_THIRD]],
] as const) {
  railway.placeRake({ seg, s, dir: 1 }, [...specs]).forEach((v) => (v.handBrakeOn = true));
}
// Vans for the parcels and the fish traffic, beyond the coaches.
if (!crowded) railway.placeRake({ seg: network.terminus.siding, s: 95, dir: 1 }, [
  [BOGIE_VAN, 'LMS 31215'],
  [SIX_WHEEL_VAN, 'LMS 33870'],
]);
if (!crowded) railway.placeRake({ seg: network.terminus.bay, s: 120, dir: 1 }, [
  [FISH_VAN, 'LMS 40312'],
  [FISH_VAN, 'LMS 40377'],
]);

// On the siding behind the warehouses: coal for the ships' bunkers, and fish vans for the catch landed on the north quay.
// (What's on the quays themselves comes and goes by train, worked by the cranes.)
if (withDocks) standWarehouse(railway, withDocks.docks);
// Their own engine in the headshunt, in steam, if she isn't the player's.
if (withDocks && !duty.docks) {
  const { spec, label, at } = dockEngine(withDocks);
  const hers = railway.addVehicle(spec, at, label);
  hers.engine!.standIdle();
  hers.autoFireman = new AutoFireman();
  hers.handBrakeOn = true;
  standing.push(hers);
}

// ---- Scene ------------------------------------------------------------------

await stage(0.2, 'Polishing the brasswork…');
const world = await createWorld(document.getElementById('app')!, network.shore !== undefined);
const fog = world.scene.fog as THREE.Fog;
/** Dark inside the tunnels: for the lining, the track, the trains and the smoke. */
const shadeTunnels = tunnelShade(network.terrain, fog);
/** How far can be seen: less in the towns' smoke than out of it. */
const air = new Air(network);
/** Where the player's looking from, and how far can be seen from there: what comes and goes does it beyond that. */
const observer = () => ({ x: world.camera.position.x, z: world.camera.position.z, sight: fog.far + 30 });
/** The picture, with ambient occlusion laid over it. */
const occlusion = createOcclusion(world.renderer, world.scene, world.camera);
const STOCK_REFLECTION = 0.45;
setStockEnvironment(world.environment, STOCK_REFLECTION);
await stage(0.3, 'Ballasting the line…');
await breathe();
const trackMesh = await inPieces(trackInPieces(
  track,
  allYards(network).map((y) => y.layout.frame),
  great ? { ...great.signals.box, half: (great.swing.c1 - great.swing.c0) / 2 } : null,
), breathe);
await breathe();
world.scene.add(freeze(trackMesh.group));
/** The town and the line beyond the fog, not drawn. */
const fogCull = new FogCull();
fogCull.add(trackMesh.group);
await breathe();
world.scene.add(fogCull.add(freeze(createRailwayMesh(network))));
await breathe();
world.scene.add(fogCull.add(freeze(createTerminusMesh(network.terminus))));
const waterColumns = createWaterColumns(network.waterColumns);
await breathe();
world.scene.add(waterColumns.group, fogCull.add(freeze(createWaterTower(network.waterTower))));
for (const y of allYards(network)) {
  // What stands in the yard follows from its kind: a goods shed, staithes, a crane, a cattle dock.
  const dressing = yardDressing(y.kind);
  if (dressing.goodsShed === 'large') world.scene.add(fogCull.add(freeze(createGoodsShedMesh(y.layout.frame))));
  // A marshalling yard has only its lamps: no cart road, nothing for the public.
  if (y.kind !== 'marshalling') world.scene.add(fogCull.add(freeze(createYardDressingMesh(y.layout.frame, dressing))));
  world.scene.add(freeze(createYardLamps(y.layout.frame, dressing)));
}
// The river and the docks, let down into the ground.
// And the sea off the fishing harbour, with its piers and boats.
const waters = [...(network.docks ? [network.docks] : []), ...(network.harbour ? [network.harbour] : [])];
await breathe();
const water = createWater(waters);
await breathe();
const docksMesh = network.docks ? createDocksMesh(network.docks, seed) : null;
await breathe();
world.scene.add(freeze(water.group), ...(docksMesh ? [fogCull.add(freeze(docksMesh.group)), fogCull.add(freeze(docksMesh.span))] : []));
if (network.harbour) world.scene.add(fogCull.add(freeze(createHarbourMesh(network.harbour, seed))));
if (network.river && !great) world.scene.add(fogCull.add(freeze(createRiverBridge(network.river, network.centreline))));
await breathe();
/** The great bridge, its span turned for the ships, the track on it turning too. */
const greatBridge = great ? createGreatBridge(network.river!, network.centreline) : null;
const spanParts = greatBridge ? [greatBridge.span, trackMesh.span].map((group) => ({ group, from: group.rotation.y })) : [];
if (greatBridge) world.scene.add(freeze(greatBridge.group), greatBridge.span, trackMesh.span);
const views = new Map<Vehicle, VehicleView>();
function addView(v: Vehicle) {
  // A brake coach's van goes at the end away from the rest of its set.
  const next = railway.couplingAt(v, 'front');
  const nextVehicle = next ? (next.a === v ? next.b : next.a) : null;
  const vanEnd = nextVehicle && nextVehicle.spec.kind.endsWith('coach') ? 'rear' : 'front';
  // A tender wears its engine's paint.
  const engine = v.spec.kind === 'tender' && nextVehicle?.engine ? nextVehicle.spec : undefined;
  const view = createVehicleView(v, { vanEnd, engine });
  world.scene.add(view.root);
  views.set(v, view);
  shadeTunnels(litMaterials(view.root));
}
await breathe();
for (const v of railway.vehicles) {
  addView(v);
  await breathe();
}

// ---- The footplate ----------------------------------------------------------

const locoRoot = views.get(loco)!.root;
const tenderVehicle = (() => {
  const c = railway.couplingAt(loco, 'rear');
  const v = c && (c.a === loco ? c.b : c.a);
  return v?.spec.kind === 'tender' ? v : undefined;
})();
// The cab's worked in: always kept up to date.
for (const v of [loco, tenderVehicle]) if (v) views.get(v)!.live = true;
await breathe();
const cab = new Cab(loco, locoRoot.children[0]!, (text) => note(text), tenderVehicle && { vehicle: tenderVehicle, body: views.get(tenderVehicle)!.root.children[0]! });
shadeTunnels(litMaterials(cab.group));
shadeTunnels(litMaterials(cab.tenderGroup));
/**
 * The footplate's fittings are a hundred-odd small parts, too small to make
 * out from any distance: they're only drawn when you're near or aboard.
 * (Its lights stay: switching a light on or off would rebuild every material.)
 */
const CAB_DETAIL_RANGE = 30;
const cabDetail = new THREE.Group();
cabDetail.add(
  ...cab.group.children.filter((o) => {
    let light = false;
    o.traverse((x) => (light ||= x instanceof THREE.Light));
    return !light;
  }),
);
cab.group.add(cabDetail);
const cabCamera = new CabCamera();
const cabInput = new CabInput(world.renderer.domElement, world.camera, cab, cabCamera, document.getElementById('cabtip')!, locoRoot, tapInCab);
/** Where the orbiting camera sat relative to its target before climbing aboard. */
const orbitOffset = new THREE.Vector3();
/**
 * Aboard, your own engine's drawn before anything else: it fills most of the
 * view, and what's behind it then needn't be shaded at all.
 */
function engineFirst(first: boolean) {
  for (const v of [loco, tenderVehicle]) {
    if (v) views.get(v)!.root.traverse((o) => {
      if (o instanceof THREE.Mesh && ![o.material].flat().some((m: THREE.Material) => m.transparent)) o.renderOrder = first ? -20 : 0;
    });
  }
}
function setView(mode: ViewMode) {
  if (mode === cabCamera.mode) return;
  if (cabCamera.mode === 'outside') orbitOffset.subVectors(world.camera.position, world.controls.target);
  cabCamera.setMode(mode, world.camera);
  occlusion.close(mode !== 'outside');
  engineFirst(mode !== 'outside');
  document.getElementById('cabtip')!.style.display = 'none';
  world.controls.enabled = mode === 'outside';
  if (mode === 'outside') {
    world.camera.position.copy(world.controls.target).add(orbitOffset);
    world.camera.lookAt(world.controls.target);
  } else {
    // On the footplate you're on your own engine.
    selected = loco;
    if (!windowsTold) note(`${TOUCH ? 'Tap' : 'Click'} a window to go to it, and again to step back`);
    windowsTold = true;
  }
  drawViewButtons();
}
/** A tap in the cab on none of its controls: to a window, across to the other side, or back from where you'd gone. */
function tapInCab(e: PointerEvent, seen: CabWindow | null) {
  if (cabCamera.leaning || cabCamera.glass) {
    if (worldPicker.over(e)) return;
    cabCamera.setLeaning(false);
  } else if (seen && seen.side !== cabCamera.side) setView(seen.side < 0 ? 'driver' : 'fireman');
  else if (seen?.at === 'lookout') cabCamera.setGlass(true);
  else if (seen) cabCamera.setLeaning(true);
  drawViewButtons();
}
let windowsTold = false;
function toggleLean() {
  if (!cabCamera.inCab) return;
  cabCamera.setLeaning(!cabCamera.leaning);
  drawViewButtons();
}
const viewBar = document.getElementById('views')!;
function drawViewButtons() {
  const b = (label: string, on: boolean, action: string, disabled = false) =>
    `<button class="${on ? 'on' : ''}" data-action="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  if (TOUCH) {
    // The windows do the rest.
    const away = cabCamera.leaning || cabCamera.glass;
    viewBar.innerHTML = cabCamera.inCab
      ? b('Outside', false, 'outside') + (away ? b('Step back', false, 'back') : b('Cross over', false, 'cross'))
      : b('On the footplate', false, 'driver');
    return;
  }
  viewBar.innerHTML = [
    b('Outside', cabCamera.mode === 'outside', 'outside'),
    b("Driver's side", cabCamera.mode === 'driver', 'driver'),
    b("Fireman's side", cabCamera.mode === 'fireman', 'fireman'),
    b('Lean out', cabCamera.leaning, 'lean', !cabCamera.inCab),
  ].join('');
}
viewBar.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest('button')?.dataset.action;
  if (action === 'lean') toggleLean();
  else if (action === 'cross') setView(cabCamera.side < 0 ? 'fireman' : 'driver');
  else if (action === 'back') {
    cabCamera.setLeaning(false);
    drawViewButtons();
  } else if (action) setView(action as ViewMode);
});
drawViewButtons();
const couplingViews = new CouplingViews();
await breathe();
world.scene.add(couplingViews.group);
// The towns along the line, each round its own stretch of it.
await stage(0.42, 'Raising the towns…');
const city = await inPieces(townsInPieces(network, seed, [...sampleTrack(track), ...network.reserved]), breathe);
network.terrain.setCanals(city.canals.map((c) => c.path));
await breathe();
// The canals, down in their cuttings, let into the ground with the river, docks and sea.
const canalWater = createWater(canalCuts(city.canals).map((water) => ({ water, waterLevel: CANAL.level })));
const cuts = [...waters.map((w) => w.water), ...(network.shore ? [network.shore.outline] : []), ...canalCuts(city.canals)];
await breathe();
world.cutGround(cuts, groundExtent(network, cuts));
await breathe();
world.scene.add(freeze(canalWater.group), fogCull.add(freeze(createCanalFeatures(city.canals))));
const groundAt = (x: number, z: number) => network.terrain.heightAt(x, z);
await breathe();
const countryside = new Countryside(network.terrain, seed ^ 0xf1e1d);
await breathe();
const terrainMesh = await inPieces(terrainInPieces(network.terrain, countryside), breathe);
await breathe();
world.scene.add(fogCull.add(freeze(terrainMesh.group)));
await breathe();
world.scene.add(fogCull.add(freeze(await inPieces(branchGroundInPieces(network), breathe))), fogCull.add(freeze(await inPieces(beckGroundInPieces(network.terrain, countryside), breathe))));
await breathe();
// The becks in the hills, the viaduct over the side valley, and the boards along the line.
const becks = createBecks(network.terrain);
await breathe();
world.scene.add(freeze(becks.group), fogCull.add(freeze(createHillWorks(network.terrain, network.branches))));
// Dark inside the tunnels: the lining and the track through them.
shadeTunnels([terrainMesh.lining, ...trackMesh.materials]);
city.buildings.push(...network.buildings);
city.parks.push(...network.pitches);
// The mineral branches' works, drawn with the town's own industry.
city.structures.push(...network.industry.structures);
city.chimneys.push(...network.industry.chimneys);
city.vents.push(...network.industry.vents);
city.powerLines.push(...network.industry.powerLines);
await stage(0.6, 'Building the mills…');
// The town is drawn round the camera, a tile at a time as it moves; only
// the tiles round the engine are built before the first frame.
/** Under a roof, where no snow lies: the terminus's train shed and engine shed, and the goods sheds. */
const roofs: Roofed[] = [];
{
  const roofed = (o: THREE.Object3D | undefined, b: { x0: number; x1: number; z0: number; z1: number }) => {
    if (!o) return;
    o.updateWorldMatrix(true, false);
    const box = new THREE.Box3(new THREE.Vector3(b.x0, 0, b.z0), new THREE.Vector3(b.x1, 6, b.z1)).applyMatrix4(o.matrixWorld);
    roofs.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, y: box.max.y });
  };
  const { shed, engineShed } = network.terminus;
  const station = world.scene.getObjectByName('terminus');
  roofed(station, shed);
  roofed(station, { x0: engineShed.x0, x1: engineShed.x1, z0: Math.min(...engineShed.roads) - 3, z1: Math.max(...engineShed.roads) + 3 });
  world.scene.traverse((o) => {
    if (o.name === 'goods shed') roofed(o, { x0: GOODS_SHED.x0, x1: GOODS_SHED.x1, z0: -GOODS_SHED.z1, z1: -GOODS_SHED.z0 });
  });
}
/** Snow and frost, on whatever's given it. */
const mantle = createMantle(network.terrain, roofs);
if (network.racecourse) {
  mantle(RACECOURSE_GROUND);
  world.scene.add(fogCull.add(freeze(createRacecourse(network.racecourse, network.terrain))));
}
/** The big top, if the circus comes today: up some hours after its train's in. */
const circus = network.racecourse && date && specialOn(date, seed, isCoast(network.region))?.to === 'circus' ? fogCull.add(freeze(createCircus(network.racecourse, network.terrain))) : null;
if (circus) world.scene.add(circus);
const circusUp = (() => {
  const calls = day.find((t) => t.id.startsWith('DZ'))?.calls;
  const arrive = calls?.find((c) => c.place === network.racecourse?.station)?.arrive;
  return arrive === undefined ? 0 : arrive / 3600 + 3;
})();
await breathe();
const cityMesh = new CityStreamer(city, (m) => mantle([m]));
await breathe();
world.scene.add(cityMesh.group);
await breathe();
// The fields, walls, hedges, woods and farms between the towns, likewise.
const countryMesh = new CountryStreamer(countryside);
await breathe();
world.scene.add(countryMesh.group);
{
  const p = track.poseAt(loco.position);
  await cityMesh.prime(p.x, p.z, breathe);
  await countryMesh.prime(p.x, p.z, breathe);
}
await breathe();
const streetLamps = createStreetLamps(city);
await breathe();
world.scene.add(freeze(streetLamps.group));
await breathe();
const roadBridges = createBridges([...network.bridges, ...city.bridges]);
await breathe();
world.scene.add(fogCull.add(freeze(roadBridges.group)), ...roadBridges.spans.map(({ span }) => fogCull.add(freeze(span))));
await breathe();
// The level crossings short of the yards, and their keepers, who shut the gates against the road for the trains.
const crossingGates = network.levelCrossings.map((c) => {
  world.scene.add(fogCull.add(freeze(createLevelCrossing(c, groundAt, city.canals))));
  const gates = createCrossingGates(c, groundAt);
  world.scene.add(gates.group);
  return gates;
});
const crossingKeepers = new CrossingKeepers(network.levelCrossings, network.terrain.line, new Map(network.branches.map((b) => [b.name, new LineFrame(b.centreline)])));
await breathe();
world.scene.add(fogCull.add(freeze(createIndustry(city, groundAt))));
await breathe();
world.scene.add(fogCull.add(freeze(createStabling(network.industry.structures))));
// Weeds and scrub; carts, lorries and the like at the kerbs, in the yards' cart roads and along the dock road.
// Each is split into chunks, shown only near the camera.
await stage(0.74, 'Sowing the lineside…');
const closeRail = sampleTrack(track, 3);
await breathe();
// The platelayers' huts, and the trodden, littered ground about the works out in the country.
const huts = planPlatelayersHuts(network, city, closeRail);
await breathe();
const worksGrounds = await inPieces(worksGroundInPieces(network, closeRail), breathe);
await breathe();
world.scene.add(fogCull.add(freeze(createWorksGround(worksGrounds))));
await breathe();
const greenery = await inPieces(vegetationInPieces({ city, rail: closeRail, reserved: [...network.reserved, ...huts.flatMap(hutCorners), ...(network.shore?.fronts ?? []).flatMap(pavedGround)], yards: yards.map((y) => y.layout.frame), rng: mulberry32(seed ^ 0x9ee7), ground: groundAt, fromWater: (x, z) => network.terrain.fromWater(x, z) }), breathe);
for (const g of worksGrounds) {
  for (const p of g.grass) greenery.grass.push(p);
  for (const p of g.bushes) greenery.bushes.push(p);
}
await breathe();
const scattered = [...createVegetation(greenery)];
await breathe();
scattered.push(
  createLitter(worksGrounds.flatMap((g) => g.litter)),
  createPlatelayersHuts(huts),
);
await breathe();
scattered.push(
  (() => {
    const rng = mulberry32(seed ^ 0x5ca1e);
    return createRoadVehicles([...parkInStreets(city, rng), ...allYards(network).filter((y) => y.kind !== 'marshalling').flatMap((y) => yardVehicles(y.layout.frame, yardDressing(y.kind), rng)), ...(network.docks ? dockVehicles(network.docks, rng) : [])]);
  })(),
  // The railway's boundary: fences and walls keeping the public off the line.
);
await breathe();
scattered.push(
  createBoundaries(planBoundaries(network, city, seed, huts)),
);
await breathe();
for (const c of scattered) world.scene.add(freeze(c.group));
await breathe();
const signalViews = signalling.map((y) => {
  const views = new SignalViews(y.box, track);
  world.scene.add(views.group);
  // A yard's box stands across the main from its yard, a junction's across from the branch: looking over the points it works.
  const at = y.at;
  // The bridgeman's cabin is drawn with his bridge.
  if (y.box !== swingBridge?.box) world.scene.add(fogCull.add(freeze(createSignalBoxBuilding(y.box.name, at.x, at.z, radToDeg(Math.PI - at.heading), y.box.levers.length))));
  return views;
});

await breathe();
// Points and signals can be worked by clicking them where they stand.
const worldPicker = new WorldPicker(
  world.renderer.domElement,
  world.camera,
  [
    ...pointsHitBoxes(track).map(({ id, object }) => ({
      object,
      describe: () => {
        const by = leverFor(boxes, id);
        const how = by ? `${by.box.name} lever ${by.lever.number}` : 'hand points';
        return `${id} (${how}): lying ${track.points(id).setting}. Click to move over`;
      },
      act: () => note(worked(id).text),
    })),
    ...signalling.flatMap((y, i) =>
      signalViews[i]!.hits.map(({ spec, object }) => ({
        object,
        describe: () => `${y.box.name}: ${spec.lever} ${spec.name}, ${y.box.isOff(spec) ? 'off' : 'on'}. Click to ${y.box.isOff(spec) ? 'put it back' : 'clear it'}`,
        act: () => note(workSignal(y.box, spec).text),
      })),
    ),
  ],
  document.getElementById('cabtip')!,
  // (In the cab, a tap on a window goes to it before anything beyond is worked.)
  (e) => cabInput.over(e) || (cabCamera.inCab && !cabCamera.leaning && !cabCamera.glass && cabInput.window(e) !== null),
);

const marker = new THREE.Mesh(
  new THREE.ConeGeometry(0.4, 0.9, 12),
  new THREE.MeshStandardMaterial({ color: 0xf2c35b, emissive: 0x7a5a10 }),
);
marker.rotation.x = Math.PI;
await breathe();
world.scene.add(marker);

const particles = new ParticleSystem();
await breathe();
/** The shore along the line, and the sea on it. */
const shoreView = network.shore ? await inPieces(shoreInPieces(network.shore, network.terrain, seed, particles), breathe) : null;
if (shoreView) world.scene.add(fogCull.add(freeze(shoreView.group)), shoreView.birds);
await breathe();
if (network.shore) world.scene.add(fogCull.add(freeze(await inPieces(seasideInPieces(network.shore.fronts, seed), breathe))));
/** Those out under sail, off the harbours and the resorts. */
const sailing = new Sailing();
for (const c of network.harbour?.sailing ?? []) sailing.add(c, network.harbour!.waterLevel);
for (const f of network.shore?.fronts ?? []) for (const c of f.sailing) sailing.add(c, SEA_LEVEL);
await breathe();
world.scene.add(sailing.group);
shadeTunnels([particles.mesh.material as THREE.Material]);
await breathe();
world.scene.add(particles.mesh);
const locoEffects = new LocoEffects(particles, railway, loco);
const exhaustBeats = new ExhaustBeats();
await breathe();
const citySmoke = new CitySmoke(particles, city.chimneys, [...city.vents, ...huts.map(hutVent)]);
const shipViews = great ? new ShipViews(seed, network.river!.waterLevel, citySmoke) : null;
if (shipViews) world.scene.add(shipViews.group);

// ---- The timetabled trains ----------------------------------------------------

/**
 * Game time: it runs at the real rate unless the player runs it faster
 * ([ and ]), and T and Shift+T move it on or back an hour.
 */
const gameClock = new GameClock(duty.bookOn);
/** The coasters through the swing bridge, between the trains. */
const shipping = swingBridge ? new Shipping(network, railway, swingBridge, bookedPast(network, day, great!.swing.pivot), mulberry32((seed ^ 0x5e1f) >>> 0), duty.bookOn) : null;

/**
 * Each yard down the line has a pilot at the end of its headshunt, to put
 * away what the goods leave there. (The first yard's is the player's, on
 * the pilot turn; the Down goods start beyond it. The branch's has none:
 * its goods's own engine does what there is to do.)
 */
const pilots = yardPilots(railway, network.yards.slice(1).map((y) => y.layout));
// On the marshalling yard pilot's turn, its pilot's the player's.
for (const y of yards) {
  if (duty.sorting?.yard !== `${y.name} Sidings`) continue;
  railway.removeVehicles([pilots.get(y.layout.headshunt)!.engine]);
  pilots.delete(y.layout.headshunt);
}
for (const p of pilots.values()) standing.push(p.engine);
// The works on the town yards' sidings: what's there already, and what the player's own train brings.
for (const y of network.yards) {
  const pilot = pilots.get(y.layout.headshunt);
  if (!pilot || !y.works || !y.layout.works) continue;
  pilot.siding = new PrivateSiding(railway, y.layout.works.siding, y.works.kind);
  const brought = new Set(duty.train?.formation.filter((c) => c.siding === `${y.works!.name} siding`).map((c) => c.label));
  pilot.siding.out = (v) => pilot.goods?.done(v);
  pilot.siding.send([...pilot.siding.standing(), ...railway.vehicles.filter((v) => brought.has(v.label))]);
}

// What stands on the small yards' roads is unloaded, and loaded again, for the goods that collect.
for (const y of network.yards) {
  const pilot = pilots.get(y.layout.headshunt);
  if (pilot && y.kind !== 'marshalling') pilot.goods = new YardGoods(railway, y.layout.roadSegments, (v) => pilot.siding?.wants(v) ?? false);
}

/** Each works's exchange sidings, with the wagons waiting for the day's first trip. */
const sidings = network.minerals.map((m) => new MineralSidings(railway, mineralSidingsSpec(network, m, day, gameClock.time - 5 * 60)));
/** And each works's own engine, at the end of its works siding 2, to turn them round between trips. */
const worksEngines = network.minerals.map((m, i) => {
  const { spec, label } = worksEngine(m.kind, m.name, 1 + ((network.seed + i) % 3));
  return new WorksPilot(railway, worksPilotSpec(network, m), sidings[i]!, spec, label);
});
/** The cages of the power stations' wagon tipplers, turned by their engines' men. */
const tipplers = network.minerals.flatMap((m, i) => {
  if (!m.tippler) return [];
  const cage = new TipplerCage(railway.track.poseAt(m.tippler));
  world.scene.add(cage.group);
  return [{ cage, pilot: worksEngines[i]! }];
});
/** A large works's own railways, each with an engine and wagons of its own; or the player's engine. */
const internalPilots = network.minerals.flatMap((m, i) => {
  const pilots = internalRailwaySpecs(m).map((own, k) => {
    if (worksLine?.mineral === m && duty.works!.line === k) return new InternalShift(railway, own, OPEN_WAGON_12T, loco);
    const { spec, label } = internalEngine(network, m, k);
    return new InternalPilot(railway, own, OPEN_WAGON_12T, spec, label);
  });
  if (pilots.length) worksEngines[i]!.ignore = (v) => pilots.some((p) => p.owns(v));
  return pilots;
});
for (const w of [...worksEngines, ...internalPilots]) if (w.engine !== loco) standing.push(w.engine);
// And where they've a shed with another road, a spare engine in it, her fire out.
network.minerals.forEach((m, i) => {
  const spare = m.steelworks?.steel.stabling?.spare;
  if (!spare) return;
  const { spec, label } = worksEngine(m.kind, m.name, 12 + ((network.seed + i) % 3));
  const cold = railway.addVehicle(spec, standingAtHome(track, spare, spec), label);
  cold.engine!.standCold(0, 0, 0.1, 0.1);
  cold.handBrakeOn = true;
});
/**
 * The docks at work, where there are any: the cranes, with the wagons on the
 * quays for them (fewer hands about at night), and the ships coming and
 * going. On a shift there, one waits for the coal the player's to bring.
 */
const dockside = withDocks && (() => {
  const { docks } = withDocks;
  const work = new DockWork(railway, docks, mulberry32((seed ^ 0xd0c5) >>> 0), dockWaiting(network), () => (clock > 6 && clock < 19 ? 1 : clock > 5 && clock < 22 ? 0.6 : 0.3));
  const cranes = new CraneViews(docks, work);
  const along = (p: { x: number; z: number }) => network.terrain.line.locate(p.x, p.z)!.c;
  const roadSpans = roadBridges.spans.filter(({ bridge }) => along(bridge) < along(docks.origin));
  const coalFor = duty.tasks[0]?.check;
  const shipping = new DockShipping(docks, roadSpans.map((s) => s.bridge), work, seed, duty.bookOn, duty.sailing && coalFor?.type === 'stand' ? { ...duty.sailing, ready: () => coalFor.labels.every((l) => (railway.vehicles.find((v) => v.label === l)?.load ?? 0) <= 0) } : null);
  work.moored = () => shipping.moored;
  const ships = new DockShipViews(docks, shipping, seed, citySmoke);
  world.scene.add(ships.group, cranes.group);
  const turning = [{ span: docksMesh!.span, swing: shipping.quayBridge, way: -1 }, ...roadSpans.map(({ span }, i) => ({ span, swing: shipping.riverBridges[i]!.bridge, way: 1 }))].map((x) => ({ ...x, from: x.span.rotation.y, at: 0 }));
  /** The last of the ships heard to blow, and for what. */
  return { docks, work, cranes, shipping, ships, turning, blown: '' };
})();
// The pilots and the works's wagons were put on after the stock was drawn: draw them too.
for (const v of railway.vehicles) if (!views.has(v)) addView(v);

await breathe();
/** The day's own weather; or, an address with no date, none but the ordinary. */
const dayWeather = date ? new DayWeather(date, network.region, seed) : null;
/** The day's working timetable, from the time play starts, with whatever's running late today. */
const traffic = new Timetable(railway, {
  boxes,
  pilots,
  sidings,
  ...(stationMan ? { station: stationMan } : {}),
  works: worksEngines,
  internal: internalPilots,
  stock: new WagonStock(stockPlaces(network)),
  ...(duty.train ? { player: duty.train } : {}),
  // The player's engine's other trains in its diagram are left out: she's the player's for the day.
  // Slower in fog.
  caution: () => 1 - 0.3 * weather.fog,
  trains: trainsFrom(date && dayWeather ? asItTurnsOut(day, date, seed, dayWeather) : day, gameClock.time - 5 * 60).filter((t) => t.id !== duty.train?.id && !duty.replaces?.includes(t.id) && !t.formation.some((c) => c.label === duty.engine)),
});

// ---- The map of the line ------------------------------------------------------
const networkMap = new NetworkMap(
  network,
  railway,
  boxes,
  [
    ...yards.map((y) => ({ name: y.name, frame: y.layout.frame, box: y.box })),
    ...(withDocks ? [{ name: withDocks.docks.name, frame: { ...dockToWorld(withDocks.docks, 300, 0), y: 0, heading: withDocks.docks.origin.heading }, box: dockJunction!.box, docks: true }] : []),
    ...(stationMan ? [{ name: network.terminus.name, frame: { ...network.terminus.throat!.origin, y: 0 }, box: stationMan.box, station: true, keys: stationMan.points, roads: [{ name: '1', seg: stationMan.throat.roads.one }, { name: '2', seg: stationMan.throat.roads.two }] }] : []),
  ],
  (text) => note(text),
  (v) => (selected = v),
  (id) => worked(id),
);
document.body.appendChild(networkMap.element);
let mapRedraw = 0;
/** The strip, the icons and the messages; the map's one of its panels. */
const overlay = new Overlay((open) => {
  if (networkMap.shown !== (open === 'map')) networkMap.toggle();
  mapRedraw = hudTimer = 0;
}, TOUCH);
/** Every vehicle of a passenger train: their knocks and engine news aren't the player's business. */
const serviceVehicles = new Set<Vehicle>();
const serviceEngines = new Map<Vehicle, { effects: LocoEffects; beats: ExhaustBeats }>();
for (const v of failedTrain) serviceVehicles.add(v);
// The engines standing in steam are looked after the same way.
for (const v of standing) {
  serviceEngines.set(v, { effects: new LocoEffects(particles, railway, v), beats: new ExhaustBeats() });
  for (const c of railway.couplings) if (c.a === v || c.b === v) serviceVehicles.add(c.a).add(c.b);
  serviceVehicles.add(v);
}
function trafficArrivals() {
  for (const e of traffic.drainEvents()) {
    if (e.type === 'running-late') note(`Control: the ${e.due.name} is running ${Math.round(e.by / 60)} minutes late`);
    else if (e.type === 'appeared') {
      for (const v of e.train.vehicles) {
        serviceVehicles.add(v);
        addView(v);
        if (v.engine) serviceEngines.set(v, { effects: new LocoEffects(particles, railway, v), beats: new ExhaustBeats() });
      }
    } else if (e.type === 'gone') {
      for (const v of e.train.vehicles) {
        serviceVehicles.delete(v);
        serviceEngines.delete(v);
        const view = views.get(v);
        if (view) disposeVehicleView(view);
        views.delete(v);
      }
      if (!railway.vehicles.includes(selected)) selected = loco;
    }
  }
}

// ---- Weather ----------------------------------------------------------------

const rain = new Rain();
await breathe();
world.scene.add(rain.lines);
const snow = new Snow();
await breathe();
world.scene.add(snow.mesh);
/** Which of `SKIES` the player's asked for in its place, if any. */
let askedSky: number | null = null;
let weather = ORDINARY;
/** How hard it's raining, 0–1: for the rain drawn and heard. */
let rainfall = 0;
/** How rough the sea is, 0–1. */
let rough = 0;
if (date && leavesDown(date)) {
  const leaves = new LeafFall(track, greenery.trees, groundAt, (x, z) => countryside.fieldAt(x, z)?.kind === 'wood');
  railway.leavesOn = (at) => leaves.on(at);
}
/** What's felt of the wind at a place: the whole of it out in the open, more up on a viaduct, less in a cutting and none in a tunnel. */
const windFelt = (x: number, y: number, z: number) => (network.terrain.underground(x, y, z) ? 0 : exposure(groundAt, x, y, z));
const feltWind = (x: number, y: number, z: number) => {
  const k = windFelt(x, y, z);
  const w = windVector(weather.wind);
  return { x: w.x * k, z: w.z * k };
};
particles.still = (x, y, z) => network.terrain.underground(x, y, z);
/** What the day's lying snow and frost come to. */
const lyingNow = date ? lyingOn(date, network.region, seed) : null;
const leavesFalling = shedding() ? new FallingLeaves(particles, greenery.trees, countryside) : null;
{
  // Over all that's out of doors and doesn't move: thinner on the track, and none on the rails, which the trains sweep.
  const track = trackMesh.materials;
  mantle(track.filter((m) => m.name === 'sleepers'), 0.85, true);
  mantle(track.filter((m) => m.name === 'ballast' || m.name === 'yard'), 0.7, true);
  const { trunk: _trunk, bark, twigs, ...rest } = countryMesh.kit;
  mantle([twigs], 0.45);
  mantle([FIELD_GROUND, ...Object.values(rest).filter((m): m is THREE.Material => m instanceof THREE.Material)]);
  const bare = new Set<THREE.Object3D>([trackMesh.group, trackMesh.span, cab.group, cab.tenderGroup, ...[...views.values()].map((v) => v.root)]);
  const skipped = new Set<THREE.Material>([terrainMesh.lining, bark, ...track]);
  for (const o of world.scene.children) {
    if (bare.has(o)) continue;
    for (const m of litMaterials(o) as Set<THREE.MeshStandardMaterial>) {
      // Not on water or glass, nor on what's polished.
      if (skipped.has(m) || m.roughness < 0.3 || m.metalness > 0.6) continue;
      mantle([m], m.alphaTest > 0 ? 0.5 : 1);
    }
  }
}
/** The fogmen, one to each distant signal when it's too thick to see. */
const fogWorking = new FogWorking(railway, boxes);
const fogmen = new Fogmen(fogWorking.distants.map((d) => d.signal), track, groundAt);
world.scene.add(fogmen.group);
let fogmenOut = false;
function workFog() {
  fogWorking.update(weather.fog);
  if (fogWorking.out !== fogmenOut) {
    fogmenOut = fogWorking.out;
    note(fogmenOut ? "Fog: the fogmen are out at the distant signals. Two bangs under the wheels: the distant's at caution, be ready to stop at the home" : "The fog's lifting: the fogmen are stood down");
  }
  for (const { signal, engine: over } of fogWorking.drainEvents()) {
    const at = track.poseAt(signal.at);
    sound.detonator(at);
    sound.detonator(at, DETONATORS_APART / Math.max(1, Math.abs(over.velocity)));
    if (railway.coupledSet(loco).includes(over)) note(`<b>Detonators:</b> ${signal.name} at caution`);
  }
}
/** Make everything as the weather is at this hour. */
function showWeather() {
  weather = askedSky !== null ? SKIES[askedSky]!.weather : (dayWeather?.at(clock) ?? ORDINARY);
  railway.railCondition = askedSky !== null || !dayWeather ? railOf(weather, 6) : dayWeather.rail(clock);
  railway.windAt = weather.wind.speed > 3 ? feltWind : null;
  rainfall = weather.rain;
  rough = Math.min(1, Math.max(0.7 * weather.rain, (weather.wind.speed - 3) / 13));
  rain.setIntensity(rainfall);
  snow.setIntensity(weather.snow);
  Object.assign(wind, windVector(weather.wind));
  const asked = askedSky !== null ? SKIES[askedSky]!.name : '';
  const down = asked === 'snow' ? { snow: 0.9, tops: 0.9, frost: 0 } : asked === 'frost' ? { snow: 0, tops: 0, frost: 1 } : (lyingNow?.(clock) ?? { snow: 0, tops: 0, frost: 0 });
  world.setWeather({ wet: Math.min(1, rainfall * 1.5), cloud: weather.cloud, fog: weather.fog, snow: weather.snow, white: down.snow });
  mantled.snow.value = down.snow;
  mantled.tops.value = down.tops;
  mantled.frost.value = down.frost;
}
/** The time of day, hours, as last shown. */
let clock = gameClock.hours;
function setClock(hours: number) {
  // The nearest such time to now, so that going on past midnight is the next day, and its trains run.
  const day = Math.round((gameClock.time / 3600 - wrapHours(hours)) / 24);
  gameClock.time = (wrapHours(hours) + 24 * day) * 3600;
  showTime();
}
function showTime() {
  clock = gameClock.hours;
  showWeather();
  if (circus) circus.visible = clock >= circusUp;
  const light = world.setTimeOfDay(clock);
  setStockReflection(STOCK_REFLECTION * (0.1 + 0.9 * light.daylight));
  rain.setLight(0.13 + 0.87 * light.daylight);
}
showTime();
/** Watches ahead of the engine, to drop back to normal time when something needs the driver. */
const lookout = new Lookout(railway, boxes);
const scout = new RoadScout(railway, boxes);
/** The driving controls on the screen. */
const levers = new Levers(document.getElementById('levers')!, loco.controls!, cab.state);
let hudTimer = 0;

/** Where work goes on around the railway, to be heard: worked out once the scene is built. */
let places: AmbientPlace[] | null = null;
function ambientPlaces(): AmbientPlace[] {
  const out: AmbientPlace[] = [];
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => o.localToWorld(new THREE.Vector3(x, y, z));
  const t = network.terminus;
  const station = world.scene.getObjectByName('terminus');
  if (station) {
    station.updateWorldMatrix(true, false);
    const shed = t.shed;
    out.push({ kind: 'station', at: at(station, (shed.x0 + shed.x1) / 2 - 30, 2, (shed.z0 + shed.z1) / 2), spread: { x: 45, z: 12 } });
    out.push({ kind: 'station', at: at(station, -8, 2, (shed.z0 + shed.z1) / 2), spread: { x: 6, z: 14 }, busy: 0.6 });
    const es = t.engineShed;
    const roads = es.roads;
    out.push({ kind: 'engineShed', at: at(station, (es.x0 + es.x1) / 2, 2, (roads[0]! + roads[roads.length - 1]!) / 2), spread: { x: (es.x1 - es.x0) / 2, z: 5 } });
  }
  world.scene.traverse((o) => {
    if (o.name === 'goods shed') out.push({ kind: 'goodsShed', at: at(o, 217, 2, -15), spread: { x: 25, z: 4 } });
  });
  return out;
}

/** And every works and mill, the docks and the harbour, for their machinery. */
const industries = industryPlaces(network, city);
/** The last ship heard to sound her horn. */
let blownFor: number | undefined;


// ---- Sound ------------------------------------------------------------------

const sound = new Soundscape(TOUCH ? 0.12 : 0.04);
const railJoints = new RailJoints(ironBridges(network, city));
const couplingSounds = new CouplingSounds();
const cabSounds = new CabSounds(loco, sound, tenderVehicle ?? loco);
/** Which way each set of points lies, to hear the near ones go over. */
const lying = new Map(track.allPoints.map((p) => [p.id, p.setting]));
function hearPoints(ear: { x: number; y: number; z: number }) {
  for (const p of track.allPoints) {
    if (lying.get(p.id) === p.setting) continue;
    lying.set(p.id, p.setting);
    const at = track.endPoseOutward(p.normal);
    if (Math.hypot(at.x - ear.x, at.z - ear.z) < 200) sound.points({ x: at.x, y: ear.y - 1.5, z: at.z });
  }
}
// Browsers only allow audio after a gesture: start on the first key or click.
const startSound = () => sound.start();
window.addEventListener('keydown', startSound, { once: true });
window.addEventListener('pointerdown', startSound, { once: true });
const centreOf = (v: Vehicle) => {
  const p = railway.bodyPose(v);
  return { x: p.x, y: p.y + 2, z: p.z };
};

// ---- Input ------------------------------------------------------------------

let selected: Vehicle = loco;
/** Each branch terminus's crossovers, for the player to run round by. */
const crossoverHands = network.branches.map((b) => new CrossoverHands(railway, b.crossovers, loco));
/** The yard nearest the engine: its hand points are on the number keys, its box in the panel. */
/** A train's description for the signalmen: the timetable's for its trains, the duty's for the player's. */
function describeTrain(v: Vehicle): string | undefined {
  if (traffic.routeOf(v) !== undefined) return traffic.routeOf(v);
  const set = railway.coupledSet(v);
  if (!set.includes(loco) || !duty.train) return undefined;
  // A mineral trip runs under its works's description, there and back, whatever it's coupled to.
  if (duty.train.kind === 'mineral') return duty.train.route;
  // Made up when the train's last vehicle is on behind the engine: the one it started with, or the one it's to leave somewhere with.
  const rears = [duty.train.formation[0]!.label, ...Object.values(duty.rearFrom ?? {})];
  return describeRunning(dutyRun.route, set.some((x) => rears.includes(x.label)));
}
function nearestYard(): Yard {
  const p = railway.bodyPose(loco);
  // From the yard's ground, end to end: a marshalling yard's neck is a long way from its box.
  const d = (y: Yard) => {
    const f = y.layout.frame;
    const g = yardGround(f.size ?? SMALL_YARD);
    const dx = p.x - f.x;
    const dz = p.z - f.z;
    const x = dx * Math.cos(f.heading) + dz * Math.sin(f.heading);
    const z = dx * Math.sin(f.heading) - dz * Math.cos(f.heading);
    return Math.hypot(x - Math.max(g.x0, Math.min(g.x1, x)), z - Math.max(-20, Math.min(g.z1, z)));
  };
  return yards.reduce((a, b) => (d(b) < d(a) ? b : a));
}
/** Whether the docks' points are the ones to hand: the engine's down there, or stood on the main with a train to set back in. */
function atDocks(): boolean {
  if (!network.docks) return false;
  const { working, quays } = network.docks;
  const at = dutyRun.nextCall;
  return working.area.includes(loco.position.seg) || loco.position.seg === quays.headshunt || (at?.arrived !== undefined && at.call.work.some((w) => w.type === 'quays'));
}
/**
 * The hand points on the number keys: the nearest yard's ladder (and 4, a town yard's works siding's), or at a
 * works the exchange sidings' (1 the near end's, 2 Road 3's, 3 the far end's, 0 the works line's), or at a
 * branch's terminus its crossovers (1 the throat's, 2 the release). On a works's own railway, its points from 1;
 * at the docks theirs; and at a terminus by the sea the crossover's, the carriage roads' and the shed's, from 1.
 */
function handPoints(): string[] {
  if (worksLine) return ['', ...internalPoints(worksLine.spec)];
  if (withDocks && atDocks()) return ['', ...dockPoints(withDocks)];
  if (stationMan?.inReach) return ['', ...stationMan.points];
  const crossovers = crossoverHands.find((x) => x.inReach)?.crossovers;
  if (crossovers) return ['', crossovers.throat.arrival, crossovers.release.arrival];
  const p = railway.bodyPose(loco);
  const yard = nearestYard();
  const works = network.minerals.reduce((a, b) => (Math.hypot(b.works.x - p.x, b.works.z - p.z) < Math.hypot(a.works.x - p.x, a.works.z - p.z) ? b : a));
  if (Math.hypot(works.works.x - p.x, works.works.z - p.z) > Math.hypot(yard.layout.box.x - p.x, yard.layout.box.z - p.z)) return yard.layout.works ? [...yard.layout.ladder, yard.layout.works.points] : yard.layout.ladder;
  const { west, road3, east } = works.exchange;
  const fan = west.replace(/5$/, '7');
  return [track.allPoints.some((x) => x.id === fan) ? fan : '', west, road3, east];
}
const held = new Set<string>();
const log: string[] = [];
// ---- Taking water -------------------------------------------------------------

const fittings = engineFittings(loco.spec);
/** The engine's two tank fillers, in the world. */
function fillers(): Array<{ x: number; y: number; z: number }> {
  const p = railway.bodyPose(loco);
  const f = fittings.filler;
  return [-1, 1].map((side) => ({
    x: p.x + f.x * Math.cos(p.heading) - side * f.z * Math.sin(p.heading),
    y: p.y + RAIL_TOP + f.y,
    z: p.z + f.x * Math.sin(p.heading) + side * f.z * Math.cos(p.heading),
  }));
}
const waterInReach = () => columnInReach(network.waterColumns, fillers());
let watering: { column: number; filler: number } | null = null;
function startWatering(column: number, filler: number) {
  watering = { column, filler };
  note('Bag in: taking water');
}
function stopWatering(why: string) {
  if (!watering) return;
  waterColumns.set(watering.column, null);
  watering = null;
  note(why);
}
/** Fill the tanks while the bag is in; the auto-fireman puts it in himself when the engine stands at a column. */
function updateWatering(dt: number) {
  const still = Math.abs(loco.velocity) < 0.05;
  if (!watering && loco.autoFireman && still && engine.tankWater < 0.85 * engine.spec.tankCapacity) {
    const at = waterInReach();
    if (at) startWatering(at.column, at.filler);
  }
  if (!watering) return;
  if (!still) return stopWatering('The engine moved: bag out');
  engine.takeWater(COLUMN_RATE, dt);
  waterColumns.set(watering.column, fillers()[watering.filler]!);
  if (engine.tanksFull) stopWatering('Tanks full: bag out');
}

const note = (text: string) => {
  overlay.tell(text);
  if (log[0] === text) return;
  log.unshift(text);
  log.length = Math.min(log.length, 6);
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** The next setting in a list, wrapping round. */
const cycle = (value: number, steps: number[]) => steps[(steps.findIndex((s) => s >= value - 1e-6) + 1) % steps.length]!;

function toggleCoupling(end: VehicleEnd) {
  if (railway.couplingAt(selected, end)) {
    railway.uncouple(selected, end);
    sound.chain(centreOf(selected), 0.3, 'loose');
    note(`Uncoupled ${selected.label} (${end})`);
  } else {
    const r = railway.coupleEitherEnd(selected, end);
    if (r.ok) sound.chain(centreOf(selected), 0.3, 'loose');
    note(r.ok ? `Coupled ${r.coupling.a.label} (${r.end}) to ${r.coupling.b.label}` : `Can't couple: ${r.reason}`);
  }
}

/** Throw some points: by the men who see to them at a terminus, by their box, or by hand. */
function worked(id: string): { ok: boolean; text: string } {
  if (stationMan?.has(id)) return stationMan.inReach ? stationMan.work(id) : stationMan.notHere();
  const hands = crossoverHands.find((x) => x.inReach && [x.crossovers.throat, x.crossovers.release].some((c) => c.arrival === id || c.departure === id));
  return hands ? hands.work(id) : workPoints(railway, boxes, id);
}
const throwByHand = (id: string) => note(worked(id).text);

// ---- Icons on what can be worked from outside ---------------------------------
const markers = new Markers(document.getElementById('markers')!);
/** The points with no box to work them, and where their blades are. */
const byHand = track.allPoints.filter((p) => !leverFor(boxes, p.id)).map((p) => ({ id: p.id, at: track.endPoseOutward(p.normal) }));
/** Round what you're looking at, m: couplings, and points; and as many as this of each. */
const NEAR = { couplings: 60, points: 130, most: 8 };
/** The couplings to make or part, once they're standing, and the hand points. */
function workable(): Marker[] {
  if (cabCamera.inCab || !overlay.settings.icons) return [];
  const here = railway.bodyPose(selected);
  const from = (p: { x: number; z: number }) => Math.hypot(p.x - here.x, p.z - here.z);
  const nearest = (list: Array<Marker & { far: number }>) => list.sort((a, b) => a.far - b.far).slice(0, NEAR.most);
  const joints: Array<Marker & { far: number }> = [];
  for (const l of railway.links) {
    const { a, b } = l;
    // Not another train's, nor an engine and her tender.
    if (!b || Math.abs(a.velocity) > 0.3 || (!l.coupling && l.gap > 1.2) || serviceVehicles.has(a) || serviceVehicles.has(b) || [a, b].some((v) => v.spec.kind === 'tender')) continue;
    const p = railway.bodyPose(a);
    const out = (a.halfLength + l.gap / 2) * (l.aEnd === 'front' ? 1 : -1);
    const at = { x: p.x + Math.cos(p.heading) * out, y: p.y + 1.6, z: p.z + Math.sin(p.heading) * out };
    const far = from(at);
    if (far > NEAR.couplings) continue;
    const ends = [`${a.id}${l.aEnd}`, `${b.id}${l.bEnd}`].sort().join('-');
    joints.push({
      key: `joint:${ends}`,
      ...at,
      far,
      kind: l.coupling ? 'coupled' : 'apart',
      title: `${l.coupling ? 'Uncouple' : 'Couple'} ${a.label} and ${b.label}`,
      act: () => {
        if (railway.couplingAt(a, l.aEnd)) {
          railway.uncouple(a, l.aEnd);
          note(`Uncoupled ${a.label} from ${b.label}`);
        } else {
          const r = railway.couple(a, l.aEnd);
          if (!r.ok) return note(`Can't couple: ${r.reason}`);
          note(`Coupled ${a.label} to ${b.label}`);
        }
        sound.chain(centreOf(a), 0.3, 'loose');
        hudTimer = 0;
      },
    });
  }
  const points = byHand
    .map((p) => ({ ...p, far: from(p.at) }))
    .filter((p) => p.far < NEAR.points)
    .map(({ id, at, far }) => {
      const { setting } = track.points(id);
      return { key: `points:${id}`, x: at.x, y: at.y + 0.6, z: at.z, far, kind: setting, title: `${id}, lying ${setting}: move them over`, act: () => {
        throwByHand(id);
        hudTimer = 0;
      } };
    });
  return [...nearest(joints), ...nearest(points)];
}

window.addEventListener('keydown', (e) => {
  held.add(e.code);
  const c = loco.controls!;
  switch (e.code) {
    case 'KeyW':
      c.regulator = clamp(Math.round((c.regulator + 0.1) * 10) / 10, 0, 1);
      break;
    case 'KeyS':
      c.regulator = clamp(Math.round((c.regulator - 0.1) * 10) / 10, 0, 1);
      break;
    case 'KeyD':
      c.reverser = clamp(c.reverser + 0.25, -1, 1);
      break;
    case 'KeyA':
      c.reverser = clamp(c.reverser - 0.25, -1, 1);
      break;
    case 'Tab': {
      e.preventDefault();
      // Round the engines, wherever they are; from anything else, back to your own.
      const engines = railway.vehicles.filter((v) => v.engine);
      const n = engines.length;
      selected = selected.engine ? engines[(engines.indexOf(selected) + (e.shiftKey ? n - 1 : 1)) % n]! : loco;
      break;
    }
    case 'ArrowUp':
    case 'ArrowDown': {
      // Along the track, vehicle by vehicle, the way your engine faces or the other.
      e.preventDefault();
      const ahead = e.code === 'ArrowUp';
      const next = railway.nextAlong(selected, loco, ahead);
      if (next) selected = next;
      else note(`Nothing more ${ahead ? 'ahead' : 'behind'} on this road`);
      break;
    }
    case 'KeyC':
      if (!e.repeat) toggleCoupling('front');
      break;
    case 'KeyX':
      if (!e.repeat) toggleCoupling('rear');
      break;
    case 'KeyH':
      if (!e.repeat && selected.spec.handBrakeForce > 0) {
        selected.handBrakeOn = !selected.handBrakeOn;
        // (The engine's own is heard with the rest of her cab.)
        if (selected !== (tenderVehicle ?? loco)) {
          sound.ratchet(centreOf(selected), 5, 0.5);
          sound.lever(centreOf(selected), 0.8, 0.5);
        }
        note(`${selected.label}: hand brake ${selected.handBrakeOn ? 'on' : 'off'}`);
      }
      break;
    case 'KeyL':
      if (!e.repeat && selected.spec.capacity > 0) {
        selected.load = selected.load > 0 ? 0 : selected.spec.capacity;
        note(`${selected.label} ${selected.load > 0 ? 'loaded' : 'emptied'}`);
      }
      break;
    // ---- The fireman's side ----
    case 'KeyF':
      if (!engine.fire()) {
        if (!engine.fireman.fireholeDoor) note('Open the firehole door first (E)');
        else if (engine.bunkerCoal <= 0) note('The bunker is empty');
      }
      break;
    case 'KeyE':
      if (!e.repeat) engine.fireman.fireholeDoor = !engine.fireman.fireholeDoor;
      break;
    case 'KeyR':
      if (!e.repeat) engine.fireman.damper = cycle(engine.fireman.damper, [0, 0.25, 0.5, 0.75, 1]);
      break;
    case 'KeyB':
      if (!e.repeat) engine.fireman.blower = cycle(engine.fireman.blower, [0, 0.25, 0.5, 1]);
      break;
    case 'KeyI':
    case 'KeyO':
      if (!e.repeat) {
        const i = e.code === 'KeyI' ? 0 : 1;
        engine.fireman.injectors[i] = !engine.fireman.injectors[i];
      }
      break;
    case 'KeyK':
      if (!e.repeat) {
        askedSky = askedSky === null ? 0 : askedSky + 1 < SKIES.length ? askedSky + 1 : null;
        showWeather();
        note(`Weather: ${askedSky === null ? "the day's own" : SKIES[askedSky]!.name} (${tellWeather(weather)}; ${RAIL_CONDITION_NAMES[railway.railUnder(loco)]})`);
      }
      break;
    case 'BracketRight':
    case 'BracketLeft':
      if (!e.repeat) {
        const was = gameClock.rate;
        const rate = e.code === 'BracketRight' ? gameClock.faster() : gameClock.slower();
        if (rate !== was) note(rate === 1 ? 'Time at its normal rate' : `Time running ×${rate}`);
      }
      break;
    case 'KeyT':
      setClock(clock + (e.shiftKey ? -1 : 1));
      note(`Time: ${clockText(clock)}`);
      break;
    case 'KeyG':
      if (!e.repeat) loco.sanding = !loco.sanding;
      break;
    case 'Period':
      if (!e.repeat) engine.cylinderCocks = !engine.cylinderCocks;
      break;
    case 'KeyM':
      if (!e.repeat) {
        sound.setMuted(!sound.muted);
        note(sound.muted ? 'Sound off' : 'Sound on');
      }
      break;
    case 'KeyV':
      if (!e.repeat) setView(VIEW_ORDER[(VIEW_ORDER.indexOf(cabCamera.mode) + 1) % VIEW_ORDER.length]!);
      break;
    case 'KeyZ':
      if (!e.repeat) toggleLean();
      break;
    case 'KeyJ':
      // Ambient occlusion off, for a slow machine, or on.
      if (!e.repeat) {
        occlusion.enabled = !occlusion.enabled;
        note(`Ambient occlusion ${occlusion.enabled ? 'on' : 'off'}`);
      }
      break;
    case 'KeyU':
      if (!e.repeat) {
        if (e.shiftKey) overlay.clear();
        else overlay.flip();
      }
      break;
    case 'KeyN':
      if (!e.repeat) {
        if (watering) {
          stopWatering('Bag out');
        } else {
          const at = waterInReach();
          if (!at) note('No water column in reach: stop with a tank filler by one');
          else if (Math.abs(loco.velocity) > 0.05) note('Stop first, then put the bag in');
          else if (engine.tanksFull) note('The tanks are full');
          else startWatering(at.column, at.filler);
        }
      }
      break;
    case 'KeyP':
      if (!e.repeat) overlay.toggle('map');
      break;
    case 'KeyY':
      if (!e.repeat) {
        loco.autoFireman = loco.autoFireman ? null : autoFireman;
        note(loco.autoFireman ? 'Auto-fireman on' : 'Auto-fireman off: you have the shovel');
      }
      break;
    default: {
      const id = e.code.startsWith('Digit') ? handPoints()[Number(e.code.slice(5))] : undefined;
      if (id && !e.repeat) throwByHand(id);
    }
  }
});
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => held.clear());

/** Sounds for things that happen in the simulation. */
function hear(e: RailwayEvent) {
  switch (e.type) {
    case 'buffer-impact':
      sound.clank(centreOf(e.a), e.speed);
      break;
    case 'coupling-broken':
      sound.chain(centreOf(e.a), 2, 'tight');
      break;
    case 'engine':
      if (e.event.type === 'fired') sound.shovel(centreOf(e.vehicle));
      if (e.event.type === 'water-in-cylinders') sound.clank(centreOf(e.vehicle), 1);
      break;
  }
}

function describe(e: RailwayEvent): string | null {
  const mph = (v: number) => `${(v / MPH).toFixed(1)} mph`;
  switch (e.type) {
    case 'buffer-impact':
      return e.b ? `Buffered up: ${e.a.label} / ${e.b.label} at ${mph(e.speed)}` : `${e.a.label} hit the stops at ${mph(e.speed)}`;
    case 'coupling-snatch':
      return `Snatch: ${e.a.label} / ${e.b.label} at ${mph(e.speed)}`;
    case 'coupling-broken':
      return `<span class="warn">Coupling broken between ${e.a.label} and ${e.b.label}!</span>`;
    case 'points-run-through':
      return `<span class="warn">${e.vehicle.label} ran through ${e.points}!</span>`;
    case 'engine':
      return describeSteamEvent(e.event);
    case 'wheelslip':
      return e.slipping ? `<span class="warn">${e.vehicle.label} is slipping!</span>` : `${e.vehicle.label} has her feet again`;
    case 'skid':
      return e.skidding && Math.abs(e.vehicle.velocity) > 0.5 ? `<span class="warn">${e.vehicle.label}: wheels locked, sliding</span>` : null;
  }
}

// ---- HUD --------------------------------------------------------------------

const hud = document.getElementById('hud')!;
function endState(v: Vehicle, end: VehicleEnd): string {
  const c = railway.couplingAt(v, end);
  if (c) return `coupled to ${(c.a === v ? c.b : c.a).label}`;
  const n = railway.neighbourAt(v, end);
  if (!n || n.gap > 20) return 'free';
  return `${n.b ? n.b.label : 'buffer stop'} ${n.gap.toFixed(2)} m away`;
}

/** The strip along the top, and whichever panel's open. */
function drawHud() {
  const { open, settings } = overlay;
  // The road ahead, for the signals, the gradients and the distance to the next call.
  const next = dutyRun.nextCall;
  const due = callStatus(dutyRun, gameClock.time);
  const road = scout.look(loco, settings.early ? Infinity : Math.min(SIGHTING, fog.far), next?.call.at);
  overlay.drawStrip({
    clock: clockText(clock),
    rate: gameClock.rate,
    speed: loco.velocity,
    road,
    stop: next && due ? { name: due.what === 'Arrive' ? next.call.name : `${due.what} ${next.call.name}`, status: due.status } : null,
    warnings: urgentOn(loco),
  });
  if (open === 'footplate') put(footplate, renderFootplate(loco, railway.railUnder(loco), loco.autoFireman !== null));
  if (open === 'duty') put(dutyPanel, renderDuty(dutyRun, gameClock.time, road.line, settings.units));
  if (open === 'hud') drawTrain();
  if (open !== 'signalbox') return;
  const here = railway.bodyPose(loco);
  const nearestBox = signalling.reduce((a, b) => (Math.hypot(b.at.x - here.x, b.at.z - here.z) < Math.hypot(a.at.x - here.x, a.at.z - here.z) ? b : a));
  put(signalboxPanel, renderSignalBox(nearestBox.box, nearestBox.signalman));
}
/** How far off a driver can tell how a signal stands, m. */
const SIGHTING = 400;
function drawTrain() {
  const points = handPoints()
    .map((id, i) => {
      if (!id) return '';
      const setting = track.points(id).setting;
      const locked = railway.pointsOccupied(id) ? ' 🔒' : '';
      return `<span>[${i}]</span><span>${id}</span><span class="${setting}">${setting}${locked}</span>`;
    })
    .join('');
  const s = selected;
  put(hud, `
    <h1>${duty.title}</h1>${date ? `
    <div>${tellDate(date)}</div>` : ''}
    <div>Weather: ${tellWeather(weather)}</div>
    <div><b>${loco.label}</b>${staffFor ? ` · carrying the staff for ${staffFor}` : ''}</div>
    <div>Next trains: ${traffic.upcoming(2).map((t) => `${t.name}${t.late ? ` (${Math.round(t.late / 60)} min late)` : ''}`).join(' · ') || 'none till morning'}</div>
    <div class="points">${points}</div>
    <div><b>${s.label}</b>${duty.destinations[s.label] ? ` · for ${duty.destinations[s.label]}` : ''}${s.load > 0 ? ' (loaded)' : ''}${s.handBrakeOn ? ' · <span class="reverse">hand brake on</span>' : ''}</div>
    <div>front: ${endState(s, 'front')}</div>
    <div>rear: ${endState(s, 'rear')}</div>
    <div class="log">${log.join('<br>')}</div>`);
}
const dutyPanel = document.getElementById('duty')!;
const ticketPanel = document.getElementById('ticket')!;
let ticketShown = false;
/** The driver's ticket at the end of the turn; the railway carries on behind it. */
function showTicket() {
  ticketShown = true;
  gameClock.setRate(1);
  ticketPanel.innerHTML = renderTicket(dutyRun);
  ticketPanel.hidden = false;
  document.getElementById('ticket-close')!.addEventListener('click', () => (ticketPanel.hidden = true), { once: true });
}
const footplate = document.getElementById('footplate')!;
const signalboxPanel = document.getElementById('signalbox')!;

// Handle for poking at the simulation from the browser console during development.
if (import.meta.env.DEV)
  Object.assign(window, {
    chuffed: {
      railway,
      track,
      gameClock,
      lookout,
      dutyRun,
      loco,
      engine,
      sound,
      particles,
      yards,
      network,
      world,
      signalViews,
      city,
      cityMesh,
      countryMesh,
      countryside,
      traffic,
      cab,
      cabCamera,
      worldPicker,
      occlusion,
      crossingKeepers,
      swingBridge,
      shipping,
      dockShipping: dockside?.shipping,
      dockWork: dockside?.work,
      /** Draw a vehicle put on the railway from the console. */
      addView,
      /** Follow a vehicle with the camera, as Tab does. */
      select: (v: Vehicle) => (selected = v),
      /** Set the time of day, hours. */
      setClock,
    },
  });

// ---- Loop -------------------------------------------------------------------

// Compile the shaders now, behind the splash, rather than stalling the first frames.
await stage(0.86, 'Raising steam…');
try {
  await world.renderer.compileAsync(world.scene, world.camera);
} catch (e) {
  console.warn('Shaders not compiled ahead', e);
}
// Among a works's buildings, or the warehouses, she's seen first from over the track ahead of her, which is clear.
if (worksLine || duty.docks) {
  const { x, z, heading } = railway.bodyPose(loco);
  const [ahead, up, side] = [24, 9, 3];
  world.controls.target.set(x, 0, z);
  world.camera.position.set(x + Math.cos(heading) * ahead - Math.sin(heading) * side, up, z + Math.sin(heading) * ahead + Math.cos(heading) * side);
}
// The clock stands still until the player gives the right away.
let started = false;
void ready().then(() => {
  started = true;
  // What there is to do, before anything else.
  overlay.show('duty');
});

/**
 * The player's gone to something else: everything stops, the sound with it,
 * till they're back. On a phone they say when, having had to find their
 * place again; at a desk it goes straight on.
 */
let paused = false;
const pausedCard = document.getElementById('paused') as HTMLButtonElement;
function carryOn() {
  paused = false;
  pausedCard.hidden = true;
  sound.resume();
}
pausedCard.addEventListener('click', carryOn);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    held.clear();
    paused = true;
    sound.pause();
  } else if (TOUCH && started) pausedCard.hidden = false;
  else carryOn();
});

/**
 * A day by the sea: with the coaches put away and the engine on shed, the
 * hours can be let go by till she's wanted for home, the shed's men having
 * seen to her and turned her.
 */
const sea = duty.train?.calls.find((x) => x.work.some((w) => w.type === 'carriages'));
/** Called this long before the train's time, s. */
const CALLED = 45 * 60;
const restCard = document.getElementById('rest') as HTMLButtonElement;
const hoursCard = document.getElementById('hours')!;
let resting = false;
/** When she'd be called, if the player may rest now. */
function restTill(): number | null {
  if (!sea || resting || !dutyRun.nextCall || dutyRun.nextCall.call !== sea) return null;
  const till = sea.depart! - CALLED;
  const away = duty.tasks.every((t, i) => dutyRun.done[i] || (t.check.type !== 'engine' && (t.check.type !== 'stand' || !t.check.detached)));
  const onShed = duty.tasks.some((t) => t.check.type === 'engine' && t.check.segments.includes(loco.position.seg));
  return away && onShed && Math.abs(loco.velocity) < 0.05 && gameClock.time < till - 5 * 60 ? till : null;
}
function offerRest() {
  const till = restTill();
  // (Not over the map.)
  restCard.hidden = till === null || overlay.open === 'map';
  if (till !== null) put(restCard, `<b>Rest till ${railwayTime(till)}</b><span>The shed's men will coal, water and turn her</span>`);
}
restCard.addEventListener('click', () => {
  const till = restTill();
  if (till === null) return;
  resting = true;
  restCard.hidden = true;
  gameClock.setRate(1);
  hoursCard.innerHTML = `The fire's cleaned, the tender's filled, and she's turned for home.<br>You take your dinner down to the sands with everybody else.`;
  hoursCard.hidden = false;
  requestAnimationFrame(() => hoursCard.classList.add('dark'));
  setTimeout(() => {
    traffic.pass(till);
    trafficArrivals();
    serviceEngine(railway, tenderVehicle ? [loco, tenderVehicle] : [loco], true);
    gameClock.time = till;
    showTime();
    // Not all at once: long enough to be read.
    setTimeout(() => {
      hoursCard.classList.remove('dark');
      setTimeout(() => (hoursCard.hidden = true), 700);
      resting = false;
      last = performance.now();
      note(`${railwayTime(till)}: she's ready for you, turned for home. Away at ${railwayTime(sea!.depart!)}`);
    }, 2600);
  }, 800);
});

let last = performance.now();
world.renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = started && !paused ? Math.min((now - last) / 1000, 0.1) : 0;
  last = now;

  const c = loco.controls!;
  // Space works the brake like a held handle that springs back; once it's
  // been set by hand on the footplate it stays where it was put.
  if (held.has('Space')) {
    c.brake = clamp(c.brake + dt, 0, 1);
    cab.state.brakeByHand = false;
  } else if (!cab.state.brakeByHand) c.brake = clamp(c.brake - dt, 0, 1);
  c.whistle = held.has('KeyQ') || cab.state.whistle;
  levers.update();

  // The railway, in small steps: more of them when time runs faster.
  const steps = started && !paused && !resting ? gameClock.advance(dt) : [];
  const gameDt = steps.reduce((a, b) => a + b, 0);
  mapRedraw -= dt;
  if (networkMap.shown && mapRedraw <= 0) {
    mapRedraw = 0.25;
    networkMap.draw(loco, traffic.trains.map((t) => ({ vehicles: t.vehicles, name: t.name })), selected, dutyRun.wagonJob);
  }
  let stepTime = gameClock.time - gameDt;
  for (const h of steps) {
    // Timetabled trains come and go out of sight of the camera.
    stepTime += h;
    traffic.update(h, stepTime, observer());
    trafficArrivals();

    railway.step(h);
    workFog();
    updateWatering(h);
    for (const e of railway.drainEvents()) {
      if (e.type === 'buffer-impact') dutyRun.impact(e.a, e.b, e.speed);
      if ('vehicle' in e ? serviceVehicles.has(e.vehicle) : serviceVehicles.has(e.a)) {
        // Another train's: only its buffers, if it's close by.
        if (e.type === 'buffer-impact' && Math.hypot(centreOf(e.a).x - world.camera.position.x, centreOf(e.a).z - world.camera.position.z) < 120) hear(e);
        continue;
      }
      hear(e);
      const text = describe(e);
      if (text) note(text);
    }
    dockside?.work.update(h);
    dockside?.shipping.update(h, stepTime, observer());
    swingBridge?.update(h);
    shipping?.update(h, stepTime, observer());
    for (const text of stationMan?.drainNews() ?? []) note(text);
    for (const y of signalling) {
      y.signalman.update(h);
      for (const e of y.signalman.drainEvents()) {
        if (e.type === 'spad') dutyRun.spad(e.vehicle);
        if (e.type === 'staff' && e.engine === loco) {
          staffFor = e.given ? e.line : null;
          note(`<span class="signalman">${y.box.name}: ${e.given ? `the signalman hands you the staff for ${e.line}` : `you give the signalman back the staff for ${e.line}`}.</span>`);
        }
        const text = describeSignallingEvent(e);
        if (text) note(text);
      }
    }
  }
  // The turn: jobs done, calls made, and at the end the ticket.
  for (const text of dutyRun.update(gameClock.time)) note(text);
  if (!guard && (duty.train?.kind === 'goods' || duty.train?.kind === 'mineral' || duty.train?.calls.some((c) => c.work.some((w) => w.type === 'run-round' || w.type === 'carriages')))) {
    const van = railway.vehicles.find((v) => v.label === duty.train!.formation[0]!.label);
    if (van) guard = new Guard(railway, van);
  }
  // Coupled on to another train's van (a trip's, at the works): the guard walks along to it and takes his brake off.
  const otherVan = guard && railway.coupledSet(loco).find((v) => v.spec.kind === 'brake-van' && v !== guard!.van);
  if (otherVan) {
    otherVan.handBrakeOn = false;
    guard = new Guard(railway, otherVan);
  }
  guard?.update();
  mindFailed();
  offerRest();
  for (const x of crossoverHands) x.update();
  if (dutyRun.finished && !ticketShown) showTicket();
  // Back to normal time when something comes into view that needs the driver: the next call among them.
  const due = dutyRun.nextCall;
  const marks = due?.call.at && due.call.pass === undefined ? [{ id: due.call.place, text: `${due.call.name} coming up`, at: due.call.at }] : [];
  const sighted = lookout.watch(loco, traffic.trains, marks);
  if (sighted.length > 0 && gameClock.rate > 1) {
    gameClock.setRate(1);
    note(`Normal time: ${sighted.map((x) => x.text).join('; ')}`);
  }
  fogmen.update(fogWorking.out, world.camera.position, fog.far);
  for (const v of signalViews) v.update(gameDt, world.camera.position, fog.far);
  crossingKeepers.update(gameDt, railway.vehicles.map((v) => ({ key: v, ...railway.bodyPose(v) })));
  crossingGates.forEach((g, i) => g.swing(crossingKeepers.open[i]!));
  dockside?.cranes.update(world.camera.position);
  if (swingBridge) turnSpan(spanParts, swingBridge.turn);
  if (dockside) {
    const { docks, shipping, ships, turning } = dockside;
    for (const x of turning) {
      if (x.swing.turn === x.at) continue;
      x.at = x.swing.turn;
      turnSpan([{ group: x.span, from: x.from }], x.at, x.way);
      moved(x.span);
    }
    ships.update(world.camera.position, fog.far);
    const byDocks = duty.docks || Math.hypot(world.camera.position.x - docks.fairway[0]!.x, world.camera.position.z - docks.fairway[0]!.z) < 900;
    for (const text of shipping.drainNews()) if (byDocks) note(text);
  }
  if (shipping) shipViews!.update(shipping.ship, shipping.ship && shipping.pose(shipping.ship));

  for (const view of views.values()) updateVehicleView(view, railway, world.camera.position, fog.far);
  for (const t of tipplers) t.cage.update(t.pilot.tipplerAngle);
  couplingViews.update(railway, world.camera.position);
  cab.update(dt);

  // Smoke, steam and sound.
  const beats = exhaustBeats.update(loco, gameDt);
  locoEffects.update(gameDt, beats);
  for (const [engineVehicle, fx] of serviceEngines) {
    const theirs = fx.beats.update(engineVehicle, gameDt);
    fx.effects.update(gameDt, theirs);
    const at = centreOf(engineVehicle);
    for (const { steam, ago } of theirs) sound.chuff(at, Math.min(1.5, Math.sqrt(steam / 0.4)), engineVehicle.velocity, ago * dt);
    const e = engineVehicle.engine!;
    if (e.telemetry.cocks > 0.02) {
      for (const { ago } of theirs) sound.drain(at, fx.effects.cocksBlowing, Math.min(1.2, 1.5 / Math.max(1, Math.abs(engineVehicle.velocity))), ago * dt);
    }
    const voice = engineVehicle.spec.traction!.whistle;
    sound.whistle(engineVehicle.label, at, e.whistleSounding, e.pressureGauge / e.spec.workingPressure, voice.note, voice.kind);
  }
  citySmoke.update(dt, world.camera.position);
  world.setAir(air.at(world.camera.position));
  const fogFar = fog.far;
  for (const c of scattered) c.update(world.camera.position, fogFar);
  streetLamps.update(world.camera.position);
  trackMesh.update(world.camera.position);
  fogCull.update(world.camera.position, fogFar);
  sailing.update(gameClock.time, wind, rough, world.camera.position, fogFar);
  cityMesh.update(world.camera.position, fogFar);
  countryMesh.update(world.camera.position, fogFar, 3);
  updateNearLamps(world.camera.position);
  leavesFalling?.update(dt, world.camera.position, weather.wind.speed);
  particles.update(dt);
  const right = new THREE.Vector3().setFromMatrixColumn(world.camera.matrixWorld, 0);
  sound.setListener(world.camera.position, right.x, right.z);
  const engineAt = centreOf(loco);
  for (const { steam, ago } of beats) sound.chuff(engineAt, Math.min(1.5, Math.sqrt(steam / 0.4)), loco.velocity, ago * dt);
  sound.hearJoints(cabCamera.inCab && !cabCamera.leaning);
  railJoints.update(railway, sound, world.camera.position);
  couplingSounds.update(gameDt, railway, sound, world.camera.position);
  hearPoints(world.camera.position);
  const cabAt = (cab.footplate.front + cab.footplate.back) / 2;
  const { heading } = railway.bodyPose(loco);
  cabSounds.update(dt, { x: engineAt.x + cabAt * Math.cos(heading), y: engineAt.y, z: engineAt.z + cabAt * Math.sin(heading) });
  sound.update(engineAt, {
    safety: engine.safetyValvesLifted,
    blower: engine.fireman.blower,
    cocks: locoEffects.cocksBlowing,
    injectors: engine.fireman.injectors.filter(Boolean).length,
    speed: loco.velocity,
    whistle: engine.whistleSounding,
    whistleNote: loco.spec.traction!.whistle.note,
    pressure: engine.pressureGauge / engine.spec.workingPressure,
    slip: loco.slipping ? loco.wheelSpeed - loco.velocity : 0,
    skid: railway.vehicles.reduce((m, v) => (v.skidding ? Math.max(m, Math.abs(v.velocity)) : m), 0),
  });
  const ear = world.camera.position;
  const shelter = network.terrain.underground(ear.x, ear.y, ear.z) ? 'tunnel' : cabCamera.inCab ? 'cab' : 'open';
  rain.update(dt, ear, shelter);
  snow.update(dt, ear, shelter);
  sound.rain(dt, rainfall, shelter);
  const bySea = shoreView ? 1 + 0.25 * Math.max(0, 1 - shoreView.edge(ear.x, ear.z).d / 60) : 1;
  sound.wind(dt, weather.wind.speed * windFelt(ear.x, ear.y, ear.z) * bySea, shelter === 'cab');
  places ??= ambientPlaces();
  // Busy by day; a few hands about at night.
  const working = clock > 6 && clock < 20 ? 1 : clock > 5 && clock < 22 ? 0.6 : 0.25;
  sound.ambience(dt, places, working * (rainfall > 0.5 ? 0.7 : 1));
  if (shoreView) {
    const deep = network.terrain.underground(ear.x, ear.y, ear.z);
    sound.surf(dt, shoreView.edge(ear.x, ear.z), rough, deep ? 0.08 : cabCamera.inCab ? 0.75 : 1, clock > 5 && clock < 21 && !deep ? 1 : 0);
  }
  sound.industry(dt, industries, working, clock);
  if (dockside) sound.cranes(
    dockside.work.cranes.map((c) => {
      const p = dockToWorld(dockside.docks, c.x.at, c.z);
      return { at: { x: p.x, y: 10, z: p.z }, motor: c.moving ? 1 : 0, lifts: c.lifts, loaded: c.load !== null };
    }),
  );
  // A ship for the bridge blows for it.
  if (shipping && shipping.ship?.number !== blownFor) {
    blownFor = shipping.ship?.number;
    const p = shipping.ship && shipping.pose(shipping.ship);
    if (p) sound.shipsHorn({ x: p.x, y: 12, z: p.z });
  }
  // One at the docks blows as she casts off, or comes up to them.
  if (dockside) {
    const { movement: sailing, moved: count } = dockside.shipping;
    const blows = sailing && (sailing.way === 'in' ? sailing.s > sailing.change - 700 : sailing.stage !== 'cranes') ? `${count}` : '';
    if (blows !== dockside.blown) {
      dockside.blown = blows;
      if (sailing && blows) sound.shipsHorn({ x: sailing.ship.pose.x, y: 14, z: sailing.ship.pose.z }, sailing.ship.spec.aft);
    }
  }
  water.update(dt);
  shoreView?.update(dt, world.camera.position, rough, clock > 5.5 && clock < 20.5 ? 1 : 0);
  becks.update(dt);
  canalWater.update(dt);

  const near = cabCamera.inCab || world.camera.position.distanceTo(locoRoot.position) < CAB_DETAIL_RANGE;
  cabDetail.visible = cab.tenderGroup.visible = near;

  const pose = railway.bodyPose(selected);
  marker.position.set(pose.x, pose.y + 5.2, pose.z);
  marker.visible = !cabCamera.inCab;

  // Keep the camera on the selected vehicle, preserving the user's orbit
  // (and the target following along while you're on the footplate).
  const dx = pose.x - world.controls.target.x;
  const dz = pose.z - world.controls.target.z;
  world.controls.target.x += dx;
  world.controls.target.z += dz;
  if (cabCamera.inCab) {
    cabCamera.update(dt, world.camera, locoRoot, loco.velocity);
    cabInput.refresh();
  } else {
    world.camera.position.x += dx;
    world.camera.position.z += dz;
    world.controls.update();
  }

  hudTimer -= dt;
  if (hudTimer <= 0) {
    showTime();
    drawHud();
    markers.set(workable());
    hudTimer = 0.1;
  }
  markers.place(world.camera, world.renderer.domElement.clientWidth, world.renderer.domElement.clientHeight);
  occlusion.render();
});
