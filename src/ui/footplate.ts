import { adhesion, PSI, RAIL_CONDITION_NAMES, type RailCondition, type SteamEvent, type Vehicle } from '../sim';

/**
 * The footplate panel: the gauges and fittings a crew watches, drawn as
 * plain HTML for now.
 */

const pct = (x: number) => `${Math.round(x * 100)}%`;

function bar(fraction: number, cls: string, marks = ''): string {
  const f = Math.min(Math.max(fraction, 0), 1);
  return `<span class="bar ${cls}"><span style="width:${(f * 100).toFixed(1)}%"></span>${marks}</span>`;
}

/** What a driver must see to at once, whatever he's looking at. */
export function urgentOn(loco: Vehicle): string[] {
  const e = loco.engine!;
  return [
    loco.slipping && 'Slipping: shut the regulator',
    e.plugMelted && 'Fusible plug melted',
    e.waterlogged && 'Water in the cylinders: open the cocks',
    e.priming && 'Priming',
    e.glassLevel < 0.15 && !e.plugMelted && 'Water low',
  ].filter((w) => w !== false);
}

export function renderFootplate(loco: Vehicle, rail: RailCondition, auto: boolean): string {
  const e = loco.engine!;
  const c = loco.controls!;
  const f = e.fireman;
  const t = e.telemetry;
  const psi = e.pressureGauge / PSI;
  const redLine = e.spec.workingPressure / PSI;
  const chest = Math.max(0, (e.chestPressure - (e.pressure - e.pressureGauge)) / PSI);
  // As far as the bars go: past the red line of the highest-pressed.
  const full = Math.max(180, redLine * 1.08);
  const glass = e.glassLevel;
  const glassText = glass > 1 ? 'over the top nut!' : glass < 0 ? 'out of sight!' : pct(glass);
  const fireDesc = e.burning < 1 ? 'out' : e.burning < 80 ? 'thin' : e.fireMass > 300 ? 'too thick' : 'good';
  const cutoff = c.reverser === 0 ? 'mid gear' : `${c.reverser > 0 ? 'fore' : 'back'} ${pct(t.cutoff)} cut-off`;

  const warmth = e.cylinderWarmth > 0.85 ? 'hot' : e.cylinderWarmth > 0.5 ? 'warm' : 'cold';

  const warnings = [
    e.safetyValvesLifted && 'Blowing off',
    e.priming && 'Priming!',
    e.waterlogged && 'Water in the cylinders: open the cocks!',
    e.cylinderCocks && Math.abs(loco.velocity) > 4 && e.cylinderWetness < 0.1 && 'Cylinders clear: shut the cocks',
    e.plugMelted && 'FUSIBLE PLUG MELTED',
    t.smoke > 0.5 && 'Black smoke',
    glass < 0.15 && !e.plugMelted && 'Water low!',
  ].filter(Boolean);

  return `
    <h2>Footplate</h2>
    <div class="gauge">Boiler ${psi.toFixed(0)} psi ${bar(psi / full, psi > redLine - 5 ? 'hot' : '', `<i style="left:${(redLine / full) * 100}%"></i>`)}</div>
    <div class="gauge">Steam chest ${chest.toFixed(0)} psi ${bar(chest / full, '')}</div>
    <div class="gauge">Water ${glassText} ${bar(glass, glass < 0.25 || glass > 0.95 ? 'hot' : 'water')}</div>
    <div>Regulator ${pct(c.regulator)} · ${cutoff}</div>
    <div>Fire ${e.burning.toFixed(0)} kg alight + ${e.green.toFixed(0)} kg green (${fireDesc})</div>
    <div>Burning ${(t.combustion * 3600).toFixed(0)} kg/h · steam ${(t.evaporation * 3600).toFixed(0)} kg/h · draught ${t.draught.toFixed(1)} in</div>
    <div class="fittings">
      <span class="${f.fireholeDoor ? 'reverse' : ''}">[E] door ${f.fireholeDoor ? 'open' : 'shut'}</span>
      <span>[R] damper ${pct(f.damper)}</span>
      <span>[B] blower ${pct(f.blower)}</span>
      <span class="${f.injectors[0] ? 'reverse' : ''}">[I] injector 1 ${f.injectors[0] ? 'on' : 'off'}</span>
      <span class="${f.injectors[1] ? 'reverse' : ''}">[O] injector 2 ${f.injectors[1] ? 'on' : 'off'}</span>
      <span>[F] fire a shovelful</span>
      <span class="${e.cylinderCocks ? 'reverse' : ''}">[.] cylinder cocks ${e.cylinderCocks ? 'open' : 'shut'}</span>
      <span>Cylinders ${warmth}${e.cylinderWetness > 0.15 ? ', water in them' : ''}</span>
    </div>
    <div>Bunker ${(e.bunkerCoal / 1000).toFixed(2)} t · tanks ${Math.round(e.tankWater / 4.546)} gal</div>
    <div>[K] ${RAIL_CONDITION_NAMES[rail]} · adhesion ${adhesion(loco.velocity, rail, loco.sanding && loco.sand > 0).toFixed(2)}</div>
    <div class="${loco.sanding ? 'reverse' : ''}">[G] sanders ${loco.sanding ? (loco.sand > 0 ? 'on' : 'on, but empty!') : 'off'} · ${loco.sand.toFixed(0)} kg sand</div>
    ${loco.slipping ? `<div class="slip">SLIPPING! wheels ${(Math.abs(loco.wheelSpeed) / 0.447).toFixed(0)} mph: shut the regulator</div>` : ''}
    <div>[Y] auto-fireman: <b>${auto ? 'on' : 'off'}</b></div>
    ${warnings.length ? `<div class="warn">${warnings.join(' · ')}</div>` : ''}`;
}

/** A line for the HUD log, or null for events not worth logging. */
export function describeSteamEvent(e: SteamEvent): string | null {
  switch (e.type) {
    case 'fired':
      return null;
    case 'safety-valves':
      return e.lifted ? 'Safety valves lifted' : 'Safety valves closed';
    case 'injector-knocked-off':
      return `<span class="warn">Injector ${e.injector + 1} knocked off: ${e.reason}</span>`;
    case 'priming':
      return '<span class="warn">Priming: water going over with the steam!</span>';
    case 'water-in-cylinders':
      return '<span class="warn">Water knocking in the cylinders: open the cocks!</span>';
    case 'fusible-plug-melted':
      return '<span class="warn">Fusible plug melted! Fire out, engine failed.</span>';
    case 'fire-out':
      return '<span class="warn">The fire has gone out</span>';
  }
}
