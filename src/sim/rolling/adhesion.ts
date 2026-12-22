/**
 * Adhesion between steel wheels and steel rails.
 *
 * The coefficient falls with speed (the Curtius–Kniffler curve, the
 * classic empirical fit) and depends heavily on the rail. A dry rail is
 * best. Heavy rain washes the rail fairly clean. The worst is a damp rail:
 * drizzle or dew on a film of soot, oil and grime, which in a 1930s
 * industrial city could leave a rail like soap.
 */

export type RailCondition = 'dry' | 'wet' | 'damp' | 'frost' | 'snow' | 'leaves';

/** Adhesion as a fraction of the Curtius–Kniffler dry-rail value. */
const CONDITION_FACTOR: Record<RailCondition, number> = {
  dry: 0.85,
  wet: 0.6,
  damp: 0.4,
  frost: 0.5,
  snow: 0.42,
  // Rolled to a black film: the worst there is.
  leaves: 0.28,
};

export const RAIL_CONDITION_NAMES: Record<RailCondition, string> = {
  dry: 'dry rail',
  wet: 'wet rail (rain)',
  damp: 'greasy rail (damp)',
  frost: 'frost on the rail',
  snow: 'snow on the rail',
  leaves: 'leaves on the rail',
};

/** Extra adhesion from sand on the rail, never better than a dry rail. */
const SAND_BONUS = 0.08;

/** Sliding friction as a fraction of the peak, once wheels are slipping or skidding. */
export const KINETIC_FRACTION = 0.65;

/** Curtius–Kniffler: adhesion on clean dry rail at speed v (m/s). */
export function curtiusKniffler(speed: number): number {
  const kmh = Math.abs(speed) * 3.6;
  return 0.161 + 7.5 / (kmh + 44);
}

/** Peak (static) adhesion coefficient for this rail at this speed. */
export function adhesion(speed: number, condition: RailCondition, sanded = false): number {
  const base = curtiusKniffler(speed);
  const mu = base * CONDITION_FACTOR[condition];
  return sanded ? Math.min(base * CONDITION_FACTOR.dry, mu + SAND_BONUS) : mu;
}

/**
 * Two cylinders with cranks at right angles: the turning force on the wheels
 * rises and falls through each revolution. Returns the instantaneous force
 * as a multiple of the mean, from about 0.79 (one crank on dead centre) to
 * 1.11 (both cranks at 45°).
 */
export function crankEffortFactor(wheelAngle: number): number {
  return (Math.abs(Math.sin(wheelAngle)) + Math.abs(Math.cos(wheelAngle))) / (4 / Math.PI);
}
