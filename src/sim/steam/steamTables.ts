/**
 * Saturated steam properties, interpolated from standard steam tables
 * (IAPWS-IF97 values, rounded). Pressures are absolute, in pascals;
 * enthalpies in J/kg; specific volumes in m³/kg.
 *
 * Covers atmospheric pressure to about 220 psi gauge, the whole working
 * range of a 1930s saturated locomotive boiler.
 */

// p (bar abs), T (°C), hf (kJ/kg), hg (kJ/kg), vf (m³/kg), vg (m³/kg)
const TABLE: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [1.0, 99.6, 417.4, 2675.0, 0.001043, 1.694],
  [2.0, 120.2, 504.7, 2706.2, 0.001061, 0.8857],
  [3.0, 133.5, 561.4, 2724.7, 0.001073, 0.6058],
  [4.0, 143.6, 604.7, 2738.1, 0.001084, 0.4624],
  [5.0, 151.8, 640.1, 2748.1, 0.001093, 0.3748],
  [6.0, 158.8, 670.4, 2756.1, 0.001101, 0.3156],
  [7.0, 165.0, 697.0, 2762.8, 0.001108, 0.2728],
  [8.0, 170.4, 720.9, 2768.3, 0.001115, 0.2403],
  [9.0, 175.4, 742.6, 2773.0, 0.001121, 0.2149],
  [10.0, 179.9, 762.6, 2777.1, 0.001127, 0.1944],
  [11.0, 184.1, 781.1, 2780.6, 0.001133, 0.1774],
  [12.0, 188.0, 798.4, 2783.7, 0.001139, 0.1632],
  [13.0, 191.6, 814.7, 2786.5, 0.001144, 0.1512],
  [14.0, 195.0, 830.1, 2788.9, 0.001149, 0.1408],
  [15.0, 198.3, 844.7, 2791.0, 0.001154, 0.1317],
  [16.0, 201.4, 858.6, 2792.8, 0.001159, 0.1237],
];

const BAR = 1e5;
export const ATMOSPHERE = 101_325; // Pa

const P = TABLE.map((r) => r[0] * BAR);

/** Linear interpolation of column `col` at pressure p, clamped to the table. */
function at(p: number, col: number, scale: number): number {
  if (p <= P[0]!) return TABLE[0]![col]! * scale;
  const last = TABLE.length - 1;
  if (p >= P[last]!) return TABLE[last]![col]! * scale;
  let i = 0;
  while (P[i + 1]! < p) i++;
  const t = (p - P[i]!) / (P[i + 1]! - P[i]!);
  return (TABLE[i]![col]! + t * (TABLE[i + 1]![col]! - TABLE[i]![col]!)) * scale;
}

/** Saturation temperature, °C. */
export const satTemp = (p: number) => at(p, 1, 1);
/** Enthalpy of saturated water, J/kg. */
export const hf = (p: number) => at(p, 2, 1000);
/** Enthalpy of saturated steam, J/kg. */
export const hg = (p: number) => at(p, 3, 1000);
/** Specific volume of saturated water, m³/kg. */
export const vf = (p: number) => at(p, 4, 1);
/** Density of saturated steam, kg/m³. Specific volume is interpolated in log space, where it is nearly linear. */
export function steamDensity(p: number): number {
  if (p <= P[0]!) return (1 / TABLE[0]![5]!) * (p / P[0]!); // below 1 bar, roughly ideal gas
  const last = TABLE.length - 1;
  if (p >= P[last]!) return (1 / TABLE[last]![5]!) * (p / P[last]!);
  let i = 0;
  while (P[i + 1]! < p) i++;
  const t = (p - P[i]!) / (P[i + 1]! - P[i]!);
  const lv = Math.log(TABLE[i]![5]!) + t * (Math.log(TABLE[i + 1]![5]!) - Math.log(TABLE[i]![5]!));
  return 1 / Math.exp(lv);
}

/**
 * The saturation pressure at which water has enthalpy h, J/kg: the inverse
 * of hf. Clamped to the table's range.
 */
export function pressureFromHf(h: number): number {
  const kj = h / 1000;
  if (kj <= TABLE[0]![2]) return P[0]!;
  const last = TABLE.length - 1;
  if (kj >= TABLE[last]![2]) return P[last]!;
  let i = 0;
  while (TABLE[i + 1]![2] < kj) i++;
  const t = (kj - TABLE[i]![2]) / (TABLE[i + 1]![2] - TABLE[i]![2]);
  return P[i]! + t * (P[i + 1]! - P[i]!);
}

/** Enthalpy of cold feed water at the given temperature (°C), J/kg. */
export const waterEnthalpy = (tempC: number) => 4186 * tempC;
