/**
 * Steam in one end of a double-acting cylinder, as a fraction of the steam
 * chest's pressure: full up to cut-off, falling as it expands, and nothing
 * on the way back with the exhaust open.
 *
 * `crank` is the crank pin's angle, anticlockwise from straight ahead, seen
 * with the front of the engine to the right (so running forward it falls);
 * `end` is 1 for the front end of a cylinder ahead of its axle, −1 for the
 * back; `gear` is the reverser's sign.
 */
export function endPressure(crank: number, end: 1 | -1, gear: number, cutoff: number, clearance: number): number {
  const pushed = Math.sin(crank) >= 0 ? -1 : 1; // the end that drives her forward
  if (end !== pushed * (gear < 0 ? -1 : 1)) return 0;
  const along = (1 - end * Math.cos(crank)) / 2;
  return along <= cutoff ? 1 : (cutoff + clearance) / (along + clearance);
}
