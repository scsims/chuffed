import { PSI } from '../units';
import { SHOVELFUL, type SteamLocomotive } from './SteamLocomotive';

/** The least fire he lets her have, kg per unit of grate (`grateScale`): about two-thirds of the thinnest he'd fire to. */
const BED = 75;
/** He lets fresh coal catch down to this before firing again, kg per unit of grate: a big grate takes more at a time, and burns it faster. */
const CATCHING = 15;

/**
 * A steady, competent fireman, as an assist for players who only want to
 * drive and as a reliable crew for tests. He fires little and often to a
 * fire thickness that follows the work being done, keeps the water between
 * half and three-quarters of a glass, and tries not to blow off or make
 * smoke in the yard. Near blowing off he holds back, but never lets the
 * fire burn down below a bed it can come back from: on a long easy run a
 * fire left alone burns away, and the steam goes with it.
 */
export class AutoFireman {
  /** Steam demand smoothed over the last half minute or so, kg/s. */
  private demand = 0;
  private shovelfulsToGo = 0;
  private doorTimer = 0;

  step(engine: SteamLocomotive, h: number, regulator: number): void {
    const f = engine.fireman;
    const t = engine.telemetry;
    const set = engine.spec.workingPressure;
    const gauge = engine.pressureGauge;
    const working = regulator > 0.05 && t.steamToCylinders > 0.05;

    this.demand += ((t.steamToCylinders - this.demand) * h) / 25;
    const nearBlowingOff = gauge > set - 6 * PSI;

    // ---- Fire ----------------------------------------------------------------
    // Fire to the work, but hold off just short of blowing off.
    const target = (110 + 150 * Math.min(1, this.demand / engine.grateScale)) * engine.grateScale;
    const holdOff = gauge > set - 4 * PSI || (nearBlowingOff && !working);
    const bed = BED * engine.grateScale;
    if (this.shovelfulsToGo === 0 && engine.green < CATCHING * engine.grateScale) {
      if (engine.fireMass < target - SHOVELFUL && !holdOff) this.shovelfulsToGo = Math.min(4, Math.ceil((target - engine.fireMass) / SHOVELFUL));
      // Holding off or not, the bed's kept up: a shovelful or two at a time.
      else if (engine.fireMass < bed) this.shovelfulsToGo = Math.min(2, Math.ceil((bed - engine.fireMass) / SHOVELFUL));
    }
    if (this.shovelfulsToGo > 0) {
      f.fireholeDoor = true;
      this.doorTimer = 0.8;
      if (engine.canFire && engine.fire()) this.shovelfulsToGo--;
      if (engine.bunkerCoal <= 0) this.shovelfulsToGo = 0;
    } else if (this.doorTimer > 0) {
      this.doorTimer -= h;
      if (this.doorTimer <= 0) f.fireholeDoor = false;
    }

    f.damper = working ? 1 : nearBlowingOff ? 0.15 : 0.4;
    f.blower = !working ? (t.smoke > 0.2 || engine.green > 10 ? 0.6 : 0.25) : t.smoke > 0.5 ? 0.3 : 0;

    // ---- Water -----------------------------------------------------------------
    const glass = engine.glassLevel;
    const injector = f.injectors[0];
    let want = injector;
    if (glass < 0.5) want = true;
    if (glass > 0.75) want = false;
    // Put the feed on to keep her quiet rather than blow off, if there is room.
    if (gauge > set - 2 * PSI && glass < 0.85) want = true;
    // Don't knock the pressure down further when struggling for steam.
    if (gauge < 100 * PSI && glass > 0.3) want = false;
    f.injectors[0] = want && engine.tankWater > 0;
    // The second injector is for emergencies.
    f.injectors[1] = glass < 0.15 && engine.tankWater > 0;
  }
}
