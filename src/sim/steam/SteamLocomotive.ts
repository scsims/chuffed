import { PSI } from '../units';
import { ATMOSPHERE, hf, hg, pressureFromHf, satTemp, steamDensity, vf, waterEnthalpy } from './steamTables';

/**
 * A saturated, two-cylinder tank engine: fire, boiler, injectors and
 * cylinders, as lumped models tuned to plausible figures for a small
 * 1930s British goods engine. Everything is SI internally; pressures are
 * absolute pascals unless a name says "gauge".
 *
 *   coal ─▶ fire ─(heat)─▶ boiler water ─(steam)─▶ regulator ─▶ steam chest ─▶ cylinders ─▶ exhaust
 *             ▲                 ▲    │                                                        │
 *             └── draught ◀─────┼────┼──────────── blast pipe ◀───────────────────────────────┘
 *                               │    └─▶ blower, injectors, safety valves
 *                 injectors ────┘  (tank water)
 *
 * The exhaust blast draws the fire, so working harder burns coal faster:
 * the engine is self-regulating so long as the fireman keeps the fire
 * fed and the boiler topped up.
 */

export interface BoilerGeometry {
  /** Volume of water when the level is exactly at the firebox crown, m³. */
  crownVolume: number;
  /** Area of the water surface, m²: how fast the level moves per volume. */
  waterSurfaceArea: number;
  /** Bottom and top of the gauge glass's visible range, metres above the crown. */
  glassBottom: number;
  glassTop: number;
}

export interface SteamSpec {
  /** Safety valves' set pressure, Pa gauge. */
  workingPressure: number;
  grateArea: number; // m²
  cylinders: number;
  bore: number; // m
  stroke: number; // m
  /** Clearance volume as a fraction of the swept volume. */
  clearance: number;
  /** Longest cut-off the valve gear allows, as a fraction of the stroke. */
  maxCutoff: number;
  /** Effective area of the regulator fully open, m² (discharge coefficient included). */
  regulatorArea: number;
  /** Steam chest, pipes and passages between the regulator and the valves, m³. */
  steamChestVolume: number;
  mechanicalEfficiency: number;
  boiler: BoilerGeometry;
  tankCapacity: number; // kg of water
  bunkerCapacity: number; // kg of coal
  /** Water each injector delivers when working, kg/s. */
  injectorDelivery: number;
  /** Mass on the coupled wheels, kg. */
  adhesiveMass: number;
}

export interface FiremanControls {
  /** Firehole door open: needed to fire, but lets cold air over the fire. */
  fireholeDoor: boolean;
  /** Ashpan damper opening, 0–1: the primary air under the grate. */
  damper: number;
  /** Blower valve, 0–1: draught for the fire when not working. */
  blower: number;
  /** Two live-steam injectors, one each side of the cab. */
  injectors: [boolean, boolean];
}

export type SteamEvent =
  | { type: 'safety-valves'; lifted: boolean }
  | { type: 'injector-knocked-off'; injector: number; reason: string }
  | { type: 'priming' }
  /** More water in the cylinders than she can work with, and the cocks shut: the relief valves lift. */
  | { type: 'water-in-cylinders' }
  | { type: 'fusible-plug-melted' }
  | { type: 'fire-out' }
  /** A shovelful went on, by hand or by the auto-fireman. */
  | { type: 'fired' };

export interface SteamState {
  pressureGauge: number; // Pa
  glassLevel: number; // fraction of the glass
  burning: number; // kg
  green: number; // kg
}

// ---- Constants of the models ---------------------------------------------

/** Calorific value of a decent Lancashire steam coal, J/kg. */
const COAL_CV = 28e6;
/** Air needed per kg of coal, with the excess a locomotive firebox runs on, kg. */
const AIR_PER_COAL = 12;
/** A shovelful of coal, kg (about 15 lb). */
export const SHOVELFUL = 7;
/** Shortest time between shovelfuls, s. */
const SHOVEL_INTERVAL = 1.4;
/** Fresh coal on a good fire takes this long to catch, s (time constant). */
const IGNITION_TIME = 35;
/** Thermal inertia of firebox, brick arch and tubes, s (time constant). */
const FIREBOX_LAG = 12;
/** Draught (inches of water) from the blast pipe at a reference exhaust flow. */
const BLAST = { draught: 4, flow: 1.2, exponent: 1.2 };
const BLOWER = { draught: 1.6, steam: 0.07 }; // in H2O, kg/s at full
const WHISTLE_STEAM = 0.1; // kg/s while it sounds
const NATURAL_DRAUGHT = 0.12; // in H2O, a hot chimney
/** Air drawn through the fire per sqrt(inch of water) of draught, kg/s, for the reference grate. */
const AIR_PER_ROOT_DRAUGHT = 1.1;
/**
 * The fire's figures (air, a good thickness of fire) are for a 16 sq ft
 * grate, the Jinty's; a bigger grate takes proportionally more of both.
 * So are the blast pipe's: a bigger engine's passes proportionally more
 * steam for the same draught, and the same back pressure.
 */
export const REFERENCE_GRATE = 1.486; // m²
/** Steam an injector consumes per kg of water it delivers. */
const INJECTOR_STEAM_RATIO = 1 / 12;
const INJECTOR_MIN_PRESSURE = 40 * PSI; // gauge
const TANK_WATER_TEMP = 12; // °C
/** Safety valves reseat this far below their set pressure. */
const SAFETY_BLOWDOWN = 3 * PSI;
const SAFETY_FLOW_PER_PSI = 0.8; // kg/s per psi above the set pressure
/** Heat lost from the boiler's lagging to the air at working temperature, W. */
const BOILER_HEAT_LOSS = 25_000;
/** Cylinder condensation in a saturated engine: steam used per steam that does work. */
const CONDENSATION = 1.2;
/** Choked flow of saturated steam through an opening, kg/s per m² per Pa of the pressure behind it. */
const CHOKED_FLUX = 0.00139;
/**
 * Cylinder cocks, one at each end of each cylinder: the area of one, as a
 * fraction of the bore squared. About half the ends have steam in them at
 * any time; in mid gear the valves hardly let any in.
 */
const COCK_AREA = 3.8e-4;
const COCK_MID_GEAR = 0.15;
/** Cylinders gone cold condense this much steam warming through, kg per m³ they sweep, taking about this long, s. */
const WARMING_STEAM = 55;
const WARMING_TIME = 45;
/** With no steam in them they cool over about this long, s. */
const COOLING_TIME = 25 * 60;
/** Water they can take without harm, as a fraction of their clearance: past this it's knocking at the covers. */
const WATER_ROOM = 0.15;
/** Water goes out of the cocks in about this long, s: blown out by steam, or just draining. */
const DRAIN_TIME = { blown: 4, dripping: 30 };
/** And some goes up the chimney with the exhaust, as a fraction of it each stroke; or past the relief valves, per s. */
const CARRIED_OVER = 0.01;
const RELIEVED = 0.15;
/** Water brought over from the boiler when priming, as a fraction of the steam. */
const PRIMING_WATER = 0.5;
/** Working with water in the cylinders or coming over, she gives this much of her effort. */
const WET_EFFORT = 0.6;
/** Leakage of the steam chest to atmosphere through the cylinders, kg/s per Pa. */
const CHEST_LEAK = 2e-7;
/** Exhaust back pressure rises with the square of the flow through the (reference engine's) blast pipe, Pa per (kg/s)². */
const BACK_PRESSURE = 2.8e4;
/** The water must stay off the crown; this long uncovered and the lead plug melts, s. */
const PLUG_MELT_TIME = 8;

/**
 * Fraction of the regulator's full area open at a given handle position.
 * The first fifth of the handle's travel opens only a small pilot valve,
 * for starting gently.
 */
export function regulatorOpening(handle: number): number {
  const h = Math.min(Math.max(handle, 0), 1);
  return h < 0.2 ? (h / 0.2) * 0.1 : 0.1 + ((h - 0.2) / 0.8) * 0.9;
}

/**
 * Mean effective pressure over a stroke, as a fraction of the steam chest
 * pressure: admission to cut-off, then hyperbolic expansion (pV = const) to
 * the end of the stroke, clearance volume included.
 */
export function admissionFactor(cutoff: number, clearance: number): number {
  if (cutoff <= 0) return 0;
  return cutoff + (cutoff + clearance) * Math.log((1 + clearance) / (cutoff + clearance));
}

export class SteamLocomotive {
  // Boiler
  waterMass: number; // kg in the boiler
  private energy: number; // J, waterMass × hf(p)
  pressure: number; // Pa abs

  // Fire
  burning: number; // kg of coal alight on the grate
  green: number; // kg of fresh coal not yet caught
  /** Heat reaching the water, W, lagging the heat released. */
  heatToWater = 0;

  // Supplies
  tankWater: number;
  bunkerCoal: number;

  /** Fill the side tanks at `rate` kg/s for `dt` s; returns the water taken, kg. */
  takeWater(rate: number, dt: number): number {
    const taken = Math.min(rate * dt, Math.max(0, this.spec.tankCapacity - this.tankWater));
    this.tankWater += taken;
    return taken;
  }

  get tanksFull(): boolean {
    return this.tankWater >= this.spec.tankCapacity - 1;
  }

  // Cylinders
  chestPressure: number;
  /** The cylinder cocks, worked by the driver: open, they let out the water, and steam with it. */
  cylinderCocks = false;
  /** How warm the cylinders are: 1 as hot as the steam, 0 stone cold. */
  cylinderWarmth = 1;
  /** Water lying in them, kg. */
  cylinderWater = 0;
  /** Too much water in them, the cocks shut, and the wheels turning. */
  waterlogged = false;

  readonly fireman: FiremanControls = {
    fireholeDoor: false,
    damper: 0.5,
    blower: 0,
    injectors: [false, false],
  };

  /** Readouts of the last step, for gauges and the auto-fireman. */
  readonly telemetry = {
    draught: 0, // in H2O
    combustion: 0, // kg coal/s
    efficiency: 0,
    steamToCylinders: 0, // kg/s
    exhaust: 0, // kg/s
    evaporation: 0, // kg/s, all steam leaving the boiler
    smoke: 0, // 0–1
    cutoff: 0,
    meanEffectivePressure: 0, // Pa
    safetyValveFlow: 0, // kg/s
    cocks: 0, // kg/s, steam out of the cylinder cocks
  };

  /** Mean force the cylinders put on the wheel treads, N, along the engine's front. */
  tractiveForce = 0;
  safetyValvesLifted = false;
  whistleSounding = false;
  priming = false;
  plugMelted = false;
  private crownExposed = 0;
  private shovelCooldown = 0;
  private events: SteamEvent[] = [];
  private readonly swept: number;

  constructor(
    readonly spec: SteamSpec,
    readonly driverDiameter: number,
    initial: Partial<SteamState> = {},
  ) {
    this.swept = (Math.PI / 4) * spec.bore ** 2 * spec.stroke;
    this.pressure = ATMOSPHERE + (initial.pressureGauge ?? spec.workingPressure - 10 * PSI);
    const glass = initial.glassLevel ?? 0.6;
    const b = spec.boiler;
    const height = b.glassBottom + glass * (b.glassTop - b.glassBottom);
    this.waterMass = (b.crownVolume + height * b.waterSurfaceArea) / vf(this.pressure);
    this.energy = this.waterMass * hf(this.pressure);
    // The same good thickness on any grate.
    this.burning = initial.burning ?? 160 * Math.max(1, this.grateScale);
    this.green = initial.green ?? 0;
    this.tankWater = spec.tankCapacity;
    this.bunkerCoal = spec.bunkerCapacity;
    this.chestPressure = ATMOSPHERE;
    // Start with the fire in equilibrium with a banked boiler.
    this.heatToWater = BOILER_HEAT_LOSS;
  }

  /**
   * As the engine is found at the start of a turn the player prepares
   * themselves: steam low, a thin fire, and water to be got.
   */
  standCold(pressureGauge: number, burning: number, glassLevel: number, tankFraction: number): void {
    this.pressure = ATMOSPHERE + pressureGauge;
    const b = this.spec.boiler;
    const height = b.glassBottom + glassLevel * (b.glassTop - b.glassBottom);
    this.waterMass = (b.crownVolume + height * b.waterSurfaceArea) / vf(this.pressure);
    this.energy = this.waterMass * hf(this.pressure);
    this.burning = burning;
    this.green = 0;
    this.tankWater = this.spec.tankCapacity * tankFraction;
    this.cylinderWarmth = 0;
    this.cylinderWater = this.cylinderWaterRoom * 0.8;
    this.cylinderCocks = true;
  }

  /** As she's found after standing in steam a good while: the cylinders cooled, and the cocks left open, as they should be. */
  standIdle(): void {
    this.cylinderWarmth = 0.45;
    this.cylinderCocks = true;
  }

  // ---- Readouts ------------------------------------------------------------

  /** Volume swept by all the cylinders' pistons in one stroke of each, m³. */
  private get sweptByAll(): number {
    return this.swept * this.spec.cylinders;
  }

  /** Water the cylinders can take, all told, kg. */
  private get cylinderWaterRoom(): number {
    return 2 * this.sweptByAll * this.spec.clearance * 1000 * WATER_ROOM;
  }

  /** Water in the cylinders as a fraction of what they can take. */
  get cylinderWetness(): number {
    return this.cylinderWater / this.cylinderWaterRoom;
  }

  get pressureGauge(): number {
    return this.pressure - ATMOSPHERE;
  }

  get waterTemperature(): number {
    return satTemp(this.pressure);
  }

  /** Water level above the firebox crown, m (negative: the crown is uncovered). */
  get levelAboveCrown(): number {
    const b = this.spec.boiler;
    return (this.waterMass * vf(this.pressure) - b.crownVolume) / b.waterSurfaceArea;
  }

  /** Level in the gauge glass: 0 bottom nut, 1 top nut; beyond either it is out of sight. */
  get glassLevel(): number {
    const b = this.spec.boiler;
    return (this.levelAboveCrown - b.glassBottom) / (b.glassTop - b.glassBottom);
  }

  /** Size of the grate relative to the reference: scales the fire. */
  get grateScale(): number {
    return this.spec.grateArea / REFERENCE_GRATE;
  }

  get fireMass(): number {
    return this.burning + this.green;
  }

  drainEvents(): SteamEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---- The fireman's work ---------------------------------------------------

  /** One shovelful through the firehole. Returns false if it can't be done now. */
  fire(): boolean {
    if (!this.fireman.fireholeDoor || this.shovelCooldown > 0 || this.bunkerCoal <= 0) return false;
    const coal = Math.min(SHOVELFUL, this.bunkerCoal);
    this.bunkerCoal -= coal;
    this.green += coal;
    this.shovelCooldown = SHOVEL_INTERVAL;
    this.events.push({ type: 'fired' });
    return true;
  }

  get canFire(): boolean {
    return this.fireman.fireholeDoor && this.shovelCooldown <= 0 && this.bunkerCoal > 0;
  }

  // ---- Simulation -----------------------------------------------------------

  /**
   * Advance by h seconds. `speed` is the surface speed of the driving
   * wheels (m/s, either direction; faster than the train when slipping),
   * which sets how fast the cylinders use steam.
   */
  step(h: number, speed: number, regulator: number, reverser: number, whistle = false): void {
    this.shovelCooldown = Math.max(0, this.shovelCooldown - h);
    const p = this.pressure;
    const gauge = p - ATMOSPHERE;
    const steamOut = hg(p);

    // ---- Fire --------------------------------------------------------------
    const f = this.fireman;
    const t = this.telemetry;
    const blast = BLAST.draught * Math.pow(Math.max(t.exhaust, 0) / (BLAST.flow * this.grateScale), BLAST.exponent);
    const blowerOn = gauge > 5 * PSI ? f.blower : 0;
    const alight = this.burning > 1;
    t.draught = (alight ? NATURAL_DRAUGHT : 0) + blowerOn * BLOWER.draught + blast;

    const grate = this.grateScale;
    const thickness = this.fireMass / grate;
    const resistance = Math.min(1, Math.max(0.3, 1 - (thickness - 320) / 400));
    // A shut damper still leaks a little air round its edges.
    const air = AIR_PER_ROOT_DRAUGHT * grate * Math.sqrt(t.draught) * (0.05 + 0.95 * f.damper) * resistance;
    const combustion = alight ? Math.min(air / AIR_PER_COAL, this.burning / 60) : 0;

    // Fresh coal catches from the fire already burning.
    const ignition = alight ? (this.green / IGNITION_TIME) * Math.min(1, Math.max(0.1, this.burning / (100 * grate))) : 0;
    this.green -= ignition * h;
    this.burning += (ignition - combustion) * h;
    if (this.burning < 1 && alight) {
      this.burning = 0;
      this.events.push({ type: 'fire-out' });
    }

    // Efficiency falls at high firing rates (lb per sq ft of grate per hour),
    // with holes in a thin fire, and with the firehole door open.
    const firingRate = (combustion * 3600 * 2.20462) / (this.spec.grateArea * 10.7639);
    let efficiency = Math.min(0.82, Math.max(0.35, 0.82 - 0.0018 * firingRate));
    if (this.burning < 80 * grate) efficiency *= 0.5 + (0.5 * this.burning) / (80 * grate);
    if (f.fireholeDoor) efficiency *= 0.88;
    t.combustion = combustion;
    t.efficiency = efficiency;
    t.smoke = Math.min(1, Math.max(0, ignition / 0.4 - (f.fireholeDoor ? 0.4 : 0) - blowerOn * 0.2));

    const released = combustion * COAL_CV * efficiency;
    this.heatToWater += ((released - this.heatToWater) * h) / FIREBOX_LAG;

    // ---- Steam users other than the cylinders --------------------------------
    const blowerSteam = blowerOn * BLOWER.steam;
    const whistleSteam = whistle && gauge > 10 * PSI ? WHISTLE_STEAM : 0;
    this.whistleSounding = whistleSteam > 0;

    let feed = 0; // kg/s into the boiler
    let feedEnergy = 0; // W carried in with it
    let injectorSteam = 0;
    f.injectors.forEach((on, i) => {
      if (!on) return;
      let reason: string | null = null;
      if (gauge < INJECTOR_MIN_PRESSURE) reason = 'not enough steam';
      else if (this.tankWater <= 0) reason = 'tanks empty';
      if (reason) {
        f.injectors[i] = false;
        this.events.push({ type: 'injector-knocked-off', injector: i, reason });
        return;
      }
      const water = this.spec.injectorDelivery;
      const steam = water * INJECTOR_STEAM_RATIO;
      this.tankWater = Math.max(0, this.tankWater - water * h);
      injectorSteam += steam;
      feed += water + steam;
      // The steam's heat goes back into the boiler with the water it warmed.
      feedEnergy += water * waterEnthalpy(TANK_WATER_TEMP) + steam * steamOut;
    });

    // Safety valves: pop open at the set pressure, reseat a little below.
    const set = this.spec.workingPressure;
    if (!this.safetyValvesLifted && gauge >= set) {
      this.safetyValvesLifted = true;
      this.events.push({ type: 'safety-valves', lifted: true });
    } else if (this.safetyValvesLifted && gauge < set - SAFETY_BLOWDOWN) {
      this.safetyValvesLifted = false;
      this.events.push({ type: 'safety-valves', lifted: false });
    }
    t.safetyValveFlow = this.safetyValvesLifted
      ? 0.3 + Math.max(0, (gauge - (set - SAFETY_BLOWDOWN)) / PSI) * SAFETY_FLOW_PER_PSI
      : 0;

    const plugLeak = this.plugMelted ? Math.min(2, gauge / (20 * PSI)) : 0;

    // ---- Regulator, steam chest and cylinders ---------------------------------
    const toCylinders = this.stepCylinders(h, speed, regulator, reverser);

    // ---- Boiler mass and energy balance ---------------------------------------
    const loss = (BOILER_HEAT_LOSS * (this.waterTemperature - 15)) / 170;
    const steamLeaving =
      toCylinders + blowerSteam + whistleSteam + injectorSteam + t.safetyValveFlow + Math.max(0, plugLeak);
    t.evaporation = steamLeaving;
    this.waterMass += (feed - steamLeaving) * h;
    this.energy += (this.heatToWater - loss - steamLeaving * steamOut + feedEnergy) * h;
    this.waterMass = Math.max(this.waterMass, 1);
    this.pressure = pressureFromHf(this.energy / this.waterMass);
    // At atmospheric pressure the boiler cannot cool below boiling; extra heat loss just stops.
    if (this.pressure <= ATMOSPHERE) {
      this.pressure = ATMOSPHERE;
      this.energy = Math.max(this.energy, this.waterMass * hf(ATMOSPHERE));
    }

    this.checkWaterLevel(h, regulator);
  }

  private stepCylinders(h: number, speed: number, regulator: number, reverser: number): number {
    const s = this.spec;
    const t = this.telemetry;
    const pb = this.pressure;
    let pc = Math.min(this.chestPressure, pb);

    // Flow through the regulator: choked below about 58% pressure ratio,
    // falling linearly to nothing as the chest reaches boiler pressure.
    const chokedFlux = CHOKED_FLUX * pb; // kg/s per m², saturated steam
    const ratio = pc / pb;
    const inflow = s.regulatorArea * regulatorOpening(regulator) * chokedFlux * Math.min(1, (1 - ratio) / 0.42);

    // Steam drawn into the cylinders: each stroke fills cut-off plus clearance.
    const cutoff = Math.min(Math.abs(reverser), 1) * s.maxCutoff;
    const revsPerSecond = Math.abs(speed) / (Math.PI * this.driverDiameter);
    const strokesPerSecond = 2 * s.cylinders * revsPerSecond;
    const rho = steamDensity(pc);
    const demand =
      cutoff > 0.01 ? strokesPerSecond * this.swept * (cutoff + s.clearance) * rho * CONDENSATION : 0;
    const leak = CHEST_LEAK * Math.max(0, pc - ATMOSPHERE);

    // Out of the cocks, and condensing on cold cylinder walls.
    const above = Math.max(0, pc - ATMOSPHERE);
    const cocks = this.cylinderCocks ? CHOKED_FLUX * above * COCK_AREA * s.bore ** 2 * s.cylinders * (cutoff > 0.01 ? 1 : COCK_MID_GEAR) : 0;
    const condensing = this.stepCylinderWater(h, above, strokesPerSecond / (2 * s.cylinders), cutoff > 0.01 ? 1 : COCK_MID_GEAR);

    // Chest pressure from its mass balance; steam density ≈ proportional to pressure.
    const capacity = (s.steamChestVolume * rho) / pc; // kg per Pa
    pc += ((inflow - demand - leak - cocks - condensing) / capacity) * h;
    pc = Math.min(Math.max(pc, ATMOSPHERE), pb);
    this.chestPressure = pc;

    t.cutoff = cutoff;
    t.steamToCylinders = inflow;
    t.exhaust = demand;
    t.cocks = cocks;

    // Indicated mean effective pressure, then force at the rail.
    const back = ATMOSPHERE + BACK_PRESSURE * (demand / this.grateScale) ** 2;
    let mep = cutoff > 0.01 ? pc * admissionFactor(cutoff, s.clearance) - back : 0;
    mep = Math.max(0, mep);
    if (this.priming || this.waterlogged) mep *= WET_EFFORT;
    t.meanEffectivePressure = mep;
    // Mean force at the wheel treads over a revolution; whether the rail can
    // take it is the railway's business (see adhesion.ts).
    const force = (mep * this.swept * 2 * s.cylinders * s.mechanicalEfficiency) / (Math.PI * this.driverDiameter);
    this.tractiveForce = force * Math.sign(reverser);

    return inflow;
  }

  /**
   * The cylinders' warmth and the water in them. Steam let into cold
   * cylinders condenses till they're warmed through; the water goes out of
   * the cocks, or a little at a time up the chimney. Left in with the cocks
   * shut, there's soon more than the pistons have room for. Returns the
   * steam condensing, kg/s.
   */
  private stepCylinderWater(h: number, above: number, revsPerSecond: number, admitted: number): number {
    const t = this.telemetry;
    const toWarm = WARMING_STEAM * this.sweptByAll; // kg to warm through from cold
    const steam = Math.min(1, above / 5e5) * admitted;
    const condensing = ((1 - this.cylinderWarmth) * toWarm * steam) / WARMING_TIME;
    this.cylinderWarmth += (condensing / toWarm) * h - (this.cylinderWarmth * (1 - steam) * h) / COOLING_TIME;

    const primed = this.priming ? t.steamToCylinders * PRIMING_WATER : 0;
    let out = CARRIED_OVER * 2 * revsPerSecond;
    if (this.cylinderCocks) out += (1 - steam) / DRAIN_TIME.dripping + steam / DRAIN_TIME.blown;
    if (this.waterlogged) out += RELIEVED;
    this.cylinderWater = Math.max(0, this.cylinderWater + (condensing + primed - this.cylinderWater * out) * h);

    if (!this.waterlogged && !this.cylinderCocks && revsPerSecond > 0.02 && this.cylinderWetness > 1) {
      this.waterlogged = true;
      this.events.push({ type: 'water-in-cylinders' });
    } else if (this.waterlogged && (this.cylinderCocks || this.cylinderWetness < 0.5)) {
      this.waterlogged = false;
    }
    return condensing;
  }

  private checkWaterLevel(h: number, regulator: number): void {
    // Water carried over into the cylinders with the steam.
    const nowPriming = this.glassLevel > 1.1 && regulator > 0.05 && this.telemetry.steamToCylinders > 0.1;
    if (nowPriming && !this.priming) this.events.push({ type: 'priming' });
    this.priming = nowPriming;

    if (this.levelAboveCrown < 0 && !this.plugMelted) {
      this.crownExposed += h;
      if (this.crownExposed > PLUG_MELT_TIME) {
        this.plugMelted = true;
        // Steam and water through the plug put the fire out.
        this.burning = 0;
        this.green = 0;
        this.heatToWater = 0;
        this.events.push({ type: 'fusible-plug-melted' });
      }
    } else {
      this.crownExposed = 0;
    }
  }
}
