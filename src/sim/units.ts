/**
 * The simulation works in SI units throughout (metres, seconds, kilograms,
 * newtons, pascals). Imperial units are for display and for entering
 * historical data, which was published in feet, inches, tons and psi.
 */

export const FOOT = 0.3048; // m
export const INCH = 0.0254; // m
export const CHAIN = 20.1168; // m (66 ft, used for curve radii and distances)
export const MILE = 1609.344; // m
export const MPH = MILE / 3600; // m/s
export const LONG_TON = 1016.0469; // kg (imperial ton, used by British railways)
export const LBF = 4.448222; // N (pound-force)
export const PSI = 6894.757; // Pa
/** Imperial gallon of water, as mass, kg. */
export const GALLON = 4.54609;

export const GRAVITY = 9.80665; // m/s²

/** Standard gauge, between running edges of the rails. */
export const STANDARD_GAUGE = 1.435; // m

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

/** A gradient expressed the British way, "1 in N", as a rise per metre. */
export const oneIn = (n: number): number => 1 / n;
