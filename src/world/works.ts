import type { Building, BuildingKind, Chimney, Material, PowerLine, Roof, Structure, StructureKind, Vent } from './city';
import type { Pose } from '../sim';
import type { Cut, Knoll } from './terrain';
import { range, type Rng } from './random';

/** What a mineral branch serves. */
export type WorksKind = 'colliery' | 'powerStation' | 'brickworks' | 'quarry' | 'steelworks';

/** A works at the end of its branch: what the city draws for it, and the ground it stands on. */
export interface WorksSite {
  buildings: Building[];
  structures: Structure[];
  chimneys: Chimney[];
  vents: Vent[];
  powerLines: PowerLine[];
  /** Ground cut level or dug out: the yard, a clay pit, a quarry's floor and face. */
  cuts: Cut[];
  /** A hill raised for a quarry to be cut into. */
  knolls: Knoll[];
}

/**
 * Where a works's track lies in its own frame (x on along the branch from
 * the end of the single line, z to the right, so negative z is away from the
 * main): the run-round loop and Road 3 out to `loop`, Road 3 the farthest
 * left; the works sidings from `sidings[0]` to `sidings[1]`, siding 1 on the
 * branch's line and siding 2 to its right. `at` turns a point in that frame
 * into the world.
 */
export interface WorksFrame {
  at(x: number, z: number): Pose;
  heading: number;
  loop: number;
  sidings: [number, number];
  spacing: number;
}

/** How a works's buildings and structures are kept off its track: beyond this from a road's centre, m. */
export const WORKS_CLEAR = 3.2;
/** A structure that straddles the sidings (the colliery's screens, the quarry's loading hopper): clear underneath, m. */
export const STRADDLE_CLEARANCE = 5.4;

/** A power station's wagon tippler: how far along works siding 1 from where the sidings lie side by side. */
export const TIPPLER_ALONG = 20;

/** Things put down in a works's own frame. */
function builder(f: Pick<WorksFrame, 'at' | 'heading'>, rng: Rng) {
  const site: WorksSite = { buildings: [], structures: [], chimneys: [], vents: [], powerLines: [], cuts: [], knolls: [] };
  const h = f.heading;
  const put = (x: number, z: number, kind: BuildingKind, length: number, depth: number, height: number, roof: Roof, material: Material, storeys = 1, turn = 0) => {
    const p = f.at(x, z);
    site.buildings.push({ kind, x: p.x, z: p.z, length, depth, angle: h + turn, height, storeys, roof, material, tint: rng() });
  };
  const structure = (x: number, z: number, kind: StructureKind, height: number, radius: number, extra: Partial<Structure> = {}, angle = h) => {
    const p = f.at(x, z);
    site.structures.push({ kind, x: p.x, z: p.z, angle, height, radius, ...extra });
  };
  const chimney = (x: number, z: number, height: number, smoking = true) => {
    const p = f.at(x, z);
    site.chimneys.push({ x: p.x, z: p.z, height, baseRadius: height * 0.055, topRadius: height * 0.03, smoking });
  };
  /** Level ground over a rectangle of the works's frame. */
  const level = (x0: number, x1: number, z0: number, z1: number, floor?: number, slope?: number) => {
    for (let x = x0; x <= x1; x += 10) for (let z = z0; z <= z1; z += 10) site.cuts.push({ ...xz(f.at(x, z)), w: 10, ...(floor !== undefined ? { floor } : {}), ...(slope !== undefined ? { slope } : {}) });
  };
  return { site, put, structure, chimney, level };
}

/** The works's buildings and ground, laid out by kind about its sidings. */
export function planWorks(kind: WorksKind, f: WorksFrame, rng: Rng): WorksSite {
  const { site, put, structure, chimney, level } = builder(f, rng);
  const h = f.heading;
  const across = h + Math.PI / 2;
  const [s0, s1] = f.sidings;
  /** Midway between the two works sidings: where a structure straddling them stands. */
  const between = f.spacing / 2;
  const straddle = f.spacing / 2 + WORKS_CLEAR;

  switch (kind) {
    case 'colliery': {
      // The screens over both sidings, where coal from the pit is sorted and
      // dropped into the wagons beneath; the pit bank behind, with the two
      // headframes over the shafts, each with its winding engine house
      // back along its ropes; the boiler house and its chimney; and the tip.
      const sx = s0 + (s1 - s0) * 0.55;
      structure(sx, between, 'screens', STRADDLE_CLEARANCE + 7, straddle, { length: 30 });
      const shafts = [sx - 18, sx + 16];
      for (const x of shafts) {
        // The ropes run back from the wheels, away from the line.
        structure(x, -44, 'headframe', range(rng, 20, 25), 2.2, {}, across);
        put(x, -66, 'engineHouse', 12, 10, 10, 'pitched', 'redBrick', 2, Math.PI / 2);
      }
      // Tubs run from the pit bank to the top of the screens.
      structure(sx, -38, 'conveyor', STRADDLE_CLEARANCE + 6, 38 - straddle - 1, {}, across);
      put((shafts[0]! + shafts[1]!) / 2, -48, 'works', 20, 12, 7, 'pitched', 'sootyBrick');
      put(shafts[1]! + 26, -60, 'works', 24, 14, 8, 'pitched', 'sootyBrick');
      chimney(shafts[1]! + 44, -62, range(rng, 34, 42));
      // The lamp room and offices by the gate, and the pithead baths of the Miners' Welfare.
      put(s0 + 4, -24, 'office', 22, 8, 6, 'pitched', 'redBrick', 2);
      put(s0 - 30, -56, 'baths', 34, 14, 7, 'flat', 'redBrick');
      // The tip, out beyond the pit bank, and the older one grassing over.
      const tip = { x: shafts[1]! - 40, z: -140, r: range(rng, 42, 52) };
      structure(tip.x, tip.z, 'stockpile', tip.r * range(rng, 0.55, 0.7), tip.r, { tone: 'spoil' });
      structure(tip.x - 110, tip.z + 10, 'stockpile', tip.r * 0.35, tip.r * 0.75, { tone: 'spoil' });
      level(s0 - 60, s1 + 50, -90, 30);
      level(tip.x - 170, tip.x + 60, tip.z - 60, tip.z + 50);
      break;
    }
    case 'powerStation': {
      // Coal comes in on the sidings to the tippler, a wagon at a time, and
      // goes up a conveyor to the crusher house on the end of the boiler
      // house; what's not wanted yet lies in the stack beside the sidings,
      // with a conveyor of its own. The turbine hall beyond, the two
      // chimneys over the boiler house, the cooling towers out to one side
      // and the grid line away over the hills.
      const cx = s0 + (s1 - s0) * 0.5;
      const tx = s0 + TIPPLER_ALONG;
      structure(tx, between, 'tippler', STRADDLE_CLEARANCE + 4, straddle, { length: 13 });
      const stack = [tx + 11, s1 - 10] as const;
      structure((stack[0] + stack[1]) / 2, -22, 'stockpile', 6, 11, { length: stack[1] - stack[0], tone: 'coal' });
      const boiler = { x: cx + 6, z: -66, length: 64, depth: 26 };
      put(boiler.x, boiler.z, 'works', boiler.length, boiler.depth, 26, 'flat', 'redBrick');
      put(boiler.x, boiler.z - boiler.depth / 2 - 11, 'engineHouse', boiler.length, 22, 18, 'pitched', 'redBrick', 3);
      for (const dx of [-0.32, 0.32]) chimney(boiler.x + dx * boiler.length, boiler.z, range(rng, 72, 80));
      structure(cx - 24, -34, 'conveyor', 24, 28, {}, across + Math.PI);
      const crusher = { x: boiler.x - boiler.length / 2 - 10, z: boiler.z + 4, depth: 18 };
      put(crusher.x, crusher.z, 'works', 20, crusher.depth, 23, 'flat', 'sootyBrick');
      structure(tx, -5, 'conveyor', 19, -5 - (crusher.z + crusher.depth / 2), {}, across + Math.PI);
      const r = 14;
      const towers = [s0 - 30, s0 - 30 - 2 * r - 6];
      for (const x of towers) {
        const height = r * 3.1;
        structure(x, -86, 'coolingTower', height, r);
        const p = f.at(x, -86);
        site.vents.push({ x: p.x, z: p.z, y: height, radius: r * 0.65, plume: 'steam' });
      }
      // The grid line north, a pylon every 240 m or so.
      const pylons: PowerLine['pylons'] = [];
      for (let k = 0; k < 4; k++) pylons.push({ ...xz(f.at(boiler.x + boiler.length / 2 + 20, -150 - k * 240)), angle: h - Math.PI / 2 });
      site.powerLines.push({ pylons, height: 30 });
      put(s0 - 16, -20, 'office', 18, 8, 6, 'pitched', 'redBrick', 2);
      level(towers[1]! - r - 20, s1 + 50, -130, 30);
      break;
    }
    case 'steelworks':
      // All of it along its own lines (planSteelPlant); here, only the ground about its sidings.
      level(s0 - 60, s1 + 50, -70, 40);
      break;
    case 'brickworks': {
      // The clay is dug in the pit and burnt in the Hoffmann kiln, its
      // chimney rising from the middle of it; the green bricks dry in the
      // long sheds first; the finished bricks wait by the sidings in stacks.
      const kx = s0 + (s1 - s0) * 0.5;
      put(kx, -36, 'kiln', 66, 18, 4.5, 'pitched', 'sootyBrick');
      chimney(kx, -36, range(rng, 36, 44));
      for (let i = 0; i < 3; i++) put(kx - 8, -62 - i * 14, 'shed', 56, 9, 3.2, 'pitched', 'redBrick');
      structure(kx, -15, 'bricks', 1.4, 5, { length: s1 - s0 - 40 });
      put(s0 - 24, -26, 'works', 26, 14, 8, 'pitched', 'redBrick');
      put(s0 + 4, -16, 'office', 14, 7, 5.5, 'pitched', 'redBrick', 2);
      level(s0 - 60, s1 + 40, -110, 30);
      // The clay pit, back from the works, flooded in the bottom.
      const pit = { x: kx - 140, z: -150 };
      for (let x = -70; x <= 70; x += 10) for (let z = -30; z <= 30; z += 10) site.cuts.push({ ...xz(f.at(pit.x + x, pit.z + z)), w: 14, floor: -range(rng, 6, 9), slope: 0.9 });
      break;
    }
    case 'quarry': {
      // The face cut into a hill behind the works, the crusher house below it
      // and a conveyor up to the loading hopper over the sidings; stone heaps
      // waiting their turn.
      const qx = s0 + (s1 - s0) * 0.45;
      const hill = { x: qx - 20, z: -230 };
      const k = f.at(hill.x, hill.z);
      site.knolls.push({ x: k.x, z: k.z, radius: 210, height: range(rng, 38, 50) });
      for (let x = -110; x <= 110; x += 10) for (let z = -70; z <= -40; z += 10) site.cuts.push({ ...xz(f.at(qx + x, z - 50)), w: 18, slope: 0.3 });
      level(s0 - 60, s1 + 40, -70, 30);
      const hx = s0 + (s1 - s0) * 0.6;
      structure(hx, between, 'hopper', STRADDLE_CLEARANCE + 6, straddle, { length: 10 });
      put(hx, -40, 'works', 20, 14, 13, 'pitched', 'stone');
      // Its steam engine's boiler stack.
      chimney(hx + 15, -44, range(rng, 20, 26));
      structure(hx, -33, 'conveyor', STRADDLE_CLEARANCE + 7, 33 - straddle, {}, across);
      for (const [x, z, r] of [[hx - 46, -46, 13], [hx + 34, -48, 10], [hx - 74, -56, 9]] as const) structure(x, z, 'stockpile', r * 0.6, r, { tone: 'stone' });
      put(s0 + 4, -18, 'office', 12, 7, 5, 'pitched', 'stone');
      put(hx - 26, -74, 'shed', 30, 10, 4, 'pitched', 'stone');
      break;
    }
  }
  return site;
}

/**
 * What stands along a large colliery's own line: the washery over its two
 * roads, with the washed coal going up a conveyor to the screens over the
 * works sidings; the second pit's screens over its roads, and behind them
 * its shaft, engine house, boilers and chimney; the tip at the end of the
 * line; and the engine's shed and coal by her road.
 */
export function planSecondPit(
  f: Pick<WorksFrame, 'at' | 'heading' | 'spacing' | 'sidings'> & { line: { z: number; washery: number; washeryEnd: number; pit: number; pitEnd: number; tipEnd: number; engineEnd: number; over: number; length: number } },
  rng: Rng,
): WorksSite {
  const { site, put, structure, chimney, level } = builder(f, rng);
  const { line, spacing } = f;
  const across = f.heading + Math.PI / 2;
  const straddle = spacing / 2 + WORKS_CLEAR;
  // The washery, tall and blank over the ends of its roads, with its settling tank and the pump house beyond.
  const wx = line.washeryEnd - 20;
  const wz = line.z + line.over + spacing / 2;
  structure(wx, wz, 'washery', STRADDLE_CLEARANCE + 15, straddle, { length: 22 });
  put(wx + 4, wz + straddle + 7, 'engineHouse', 18, 9, 9, 'pitched', 'redBrick', 2);
  structure(wx - 22, wz + straddle + 8, 'thickener', 9, 7);
  // Washed coal across over the colliery's line to a transfer house, and up from there to the screens, between the line and the works sidings.
  const screens = f.sidings[0] + (f.sidings[1] - f.sidings[0]) * 0.55 + 15;
  const belt = (spacing + line.z) / 2;
  const bx = wx - 5;
  const wall = wz - straddle - 0.4;
  structure(bx, wall, 'conveyor', STRADDLE_CLEARANCE + 1.6, wall - belt, { from: STRADDLE_CLEARANCE + 5 }, across + Math.PI);
  put(bx, belt, 'works', 5, 5, STRADDLE_CLEARANCE + 4, 'pitched', 'sootyBrick');
  structure(bx, belt, 'conveyor', STRADDLE_CLEARANCE + 6, bx - screens - 1, {}, f.heading + Math.PI);
  // The second pit: its screens over its two roads, and the shaft behind.
  const px = line.pitEnd - 21;
  const pz = line.z - spacing / 2;
  structure(px, pz, 'screens', STRADDLE_CLEARANCE + 6, straddle, { length: 26 });
  const bank = -18;
  structure(px, bank - 6, 'headframe', range(rng, 24, 30), 2.4, {}, across);
  structure(px, bank, 'conveyor', STRADDLE_CLEARANCE + 5, pz - straddle - bank - 1, {}, across);
  put(px, bank - 30, 'engineHouse', 14, 11, 11, 'pitched', 'redBrick', 2, Math.PI / 2);
  put(px + 24, bank - 10, 'works', 20, 12, 7, 'pitched', 'sootyBrick');
  put(px + 34, bank - 32, 'works', 26, 13, 8, 'pitched', 'sootyBrick');
  chimney(px + 54, bank - 32, range(rng, 36, 44));
  put(px - 36, bank - 8, 'office', 20, 8, 6, 'pitched', 'redBrick', 2);
  // The tip, beyond the end of its road.
  const r = range(rng, 38, 46);
  structure(line.tipEnd + r + 3, line.z + line.over, 'stockpile', r * range(rng, 0.5, 0.62), r, { tone: 'spoil' });
  // By the engine's road, its shed, and coal for it.
  const ez = line.z + line.over + spacing;
  put(line.engineEnd - 12, ez + WORKS_CLEAR + 5, 'shed', 18, 7, 5, 'pitched', 'sootyBrick');
  structure(line.engineEnd - 34, ez + WORKS_CLEAR + 3, 'stockpile', 1.6, 2.6, { length: 10, tone: 'coal' });
  level(f.sidings[1] - 60, line.length, -60, 50);
  return site;
}

/**
 * What stands along a power station's ash line: the hoppers over its two
 * ash roads, filled by a belt from the ash house on the end of the boiler
 * house, carried over the end of the sidings; the ash tip at the end of the
 * line; and the engine's shed and coal by her road.
 */
export function planAshPlant(
  f: Pick<WorksFrame, 'at' | 'heading' | 'spacing' | 'sidings'> & { line: { z: number; hopper: number; tipEnd: number; engineEnd: number; over: number; length: number } },
  rng: Rng,
): WorksSite {
  const { site, put, structure, level } = builder(f, rng);
  const { line, spacing } = f;
  const [s0, s1] = f.sidings;
  const hz = line.z + line.over + spacing / 2;
  // Two bins in a row, each over both roads.
  for (const dx of [-6, 6]) structure(line.hopper + dx, hz, 'hopper', STRADDLE_CLEARANCE + 6, spacing / 2 + WORKS_CLEAR, { length: 10 });
  // The ash house, on the end of the boiler house.
  const house = { x: s0 + (s1 - s0) * 0.5 + 6 + 32 + 4, z: -62 };
  put(house.x, house.z, 'works', 8, 14, 15, 'flat', 'sootyBrick');
  // The belt: from its wall over to the nearer bin's top.
  const from = { x: house.x, z: house.z + 7 };
  const to = { x: line.hopper - 6, z: hz - 2 };
  const reach = Math.hypot(to.x - from.x, to.z - from.z);
  const down = (z: number) => ((z - from.z) / (to.z - from.z)) * reach;
  structure(from.x, from.z, 'conveyor', STRADDLE_CLEARANCE + 7, reach, { from: 11, legs: [down(-40), down(-22), down(-6), down(9)] }, f.heading + Math.atan2(to.z - from.z, to.x - from.x));
  // The tip, beyond the end of its road.
  const r = range(rng, 30, 38);
  structure(line.tipEnd + r * 1.1 + 4, line.z + line.over, 'stockpile', r * range(rng, 0.3, 0.4), r, { tone: 'ash' });
  const ez = line.z + line.over + spacing;
  put(line.engineEnd - 12, ez + WORKS_CLEAR + 5, 'shed', 18, 7, 5, 'pitched', 'sootyBrick');
  structure(line.engineEnd - 34, ez + WORKS_CLEAR + 3, 'stockpile', 1.6, 2.6, { length: 10, tone: 'coal' });
  level(s1 - 60, line.length, -60, 50);
  return site;
}

/**
 * A steelworks, along its two lines. On the left, the coke ovens by the
 * sidings, coal going up a conveyor to their tower; the ore in its
 * stockyard under a travelling crane; the blast furnaces, each with its cast
 * house by the iron road and its stoves behind, and the house of the
 * engines that blow them; and the slag tip out at the end. On the right,
 * the rolling mills with a crane over the roads they load on, and the
 * soaking pits. At the end of both lines, the melting shop.
 */
export function planSteelPlant(
  f: Pick<WorksFrame, 'at' | 'heading' | 'spacing' | 'sidings'> & {
    line: { z: number; over: number; oreEnd: number; furnacesEnd: number; tipEnd: number; millsEnd: number; pitsEnd: number; shopEnd: number; length: number };
  },
  rng: Rng,
): WorksSite {
  const { site, put, structure, chimney, level } = builder(f, rng);
  const { line, spacing } = f;
  const [s0] = f.sidings;
  const across = f.heading + Math.PI / 2;
  const fume = (x: number, z: number, y: number, radius: number) => site.vents.push({ ...xz(f.at(x, z)), y, radius, plume: 'fume' });
  /** Midway between the two roads of a pair, off either line. */
  const pair = line.z + line.over + spacing / 2;

  // The coke ovens: the battery, its coal tower at the end, and the chimney behind.
  const ovens = { x: s0 + 22, z: -48, length: 100 };
  structure(ovens.x, ovens.z, 'cokeOvens', 8, 6.5, { length: ovens.length });
  const tower = { x: ovens.x + ovens.length / 2 + 9, z: ovens.z };
  put(tower.x, tower.z, 'works', 12, 14, 21, 'flat', 'sootyBrick');
  structure(tower.x, -5, 'conveyor', 18, -5 - (tower.z + 7), {}, across + Math.PI);
  chimney(ovens.x + 10, ovens.z - 18, range(rng, 52, 60));
  fume(ovens.x - 20, ovens.z, 9, 2.5);

  // The ore stockyard, under its crane with the two ore roads.
  const ore = { from: line.oreEnd - 105, to: line.oreEnd - 5 };
  const yard = { near: -pair + spacing / 2 + 4, far: -78 };
  structure((ore.from + ore.to) / 2, (yard.near + yard.far) / 2, 'gantry', 15, (yard.near - yard.far) / 2, { length: ore.to - ore.from });
  for (let i = 0; i < 4; i++) structure(ore.from + 14 + i * 24, -55, 'stockpile', range(rng, 5.5, 7.5), range(rng, 10.5, 12), { tone: i === 3 ? 'stone' : 'ore' });

  // The blast furnaces.
  const height = range(rng, 28, 32);
  for (let i = 0; i < 3; i++) {
    const x = line.furnacesEnd - 148 + i * 62;
    structure(x, -60, 'blastFurnace', height, 5);
    fume(x, -60, height + 1, 2.5);
    for (let k = 0; k < 3; k++) structure(x - 9 + k * 9, -81, 'stove', height - 4, 3.6);
    put(x, -44.5, 'works', 30, 15, 10, 'pitched', 'sootyBrick');
  }
  const blowing = line.furnacesEnd - 85;
  put(blowing, -103, 'engineHouse', 54, 16, 15, 'pitched', 'redBrick', 3);
  put(blowing + 44, -103, 'works', 26, 16, 9, 'pitched', 'sootyBrick');
  chimney(blowing + 64, -103, range(rng, 48, 56));

  // The slag: a bank along the outside of its road, where the ladles are tipped, and the old heap beyond the end of it.
  const r = range(rng, 38, 44);
  const tip = -(line.z + line.over + spacing);
  structure(line.tipEnd - 34, tip - 11.5, 'stockpile', 5, 8, { length: 66, tone: 'ash' });
  structure(line.tipEnd + r * 1.1 + 4, tip, 'stockpile', r * range(rng, 0.4, 0.5), r, { tone: 'ash' });

  // The rolling mills, long sheds one after the other, and the crane over the roads beside them.
  const mill = { x: line.millsEnd - 75, z: pair + 22 };
  structure(line.millsEnd - 72, pair, 'gantry', 11, spacing / 2 + 4.4, { length: 110 });
  put(mill.x, mill.z, 'works', 150, 26, 14, 'pitched', 'sootyBrick');
  put(mill.x - 10, mill.z + 25, 'works', 120, 22, 12, 'pitched', 'redBrick');
  put(mill.x + 66, mill.z + 25, 'engineHouse', 24, 18, 15, 'pitched', 'redBrick', 3);
  for (const dx of [-30, 10]) chimney(mill.x + dx, mill.z + 40, range(rng, 34, 42));
  // The soaking pits, where the ingots are brought to an even heat.
  put(line.pitsEnd - 60, pair + 20, 'works', 90, 22, 13, 'pitched', 'sootyBrick');
  chimney(line.pitsEnd - 60, pair + 37, range(rng, 36, 44));

  // The melting shop over the ends of both lines, its furnaces' chimneys in a row down the middle.
  const shop = { x: line.shopEnd - 28, length: 76, height: 21 };
  structure(shop.x, 0, 'meltingShop', shop.height, line.z + 5, { length: shop.length });
  for (let i = 0; i < 4; i++) chimney(shop.x - 27 + i * 18, 0, 46);
  fume(shop.x, 8, shop.height + 3, 3);

  // The offices and the laboratory by the gate, and the engines' shed and coal.
  put(s0 - 34, 30, 'office', 40, 12, 10, 'hipped', 'redBrick', 3);
  put(s0 + 4, 30, 'office', 20, 9, 6, 'pitched', 'redBrick', 2);
  put(line.pitsEnd + 20, pair + 4, 'shed', 24, 14, 6, 'pitched', 'sootyBrick');
  level(s0 - 70, line.length, -125, 95);
  return site;
}

const xz = (p: { x: number; z: number }) => ({ x: p.x, z: p.z });
