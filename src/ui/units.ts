/** Distances as the player likes them: miles and yards, as the railway had them, or kilometres. */
export type Units = 'miles' | 'km';

const YARD = 0.9144;
const MILE = 1760 * YARD;

export function tellDistance(m: number, units: Units): string {
  const d = Math.max(0, m);
  if (units === 'km') return d >= 150 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`;
  // Under a quarter of a mile in yards, to the nearest ten.
  return d >= MILE / 4 ? `${(d / MILE).toFixed(1)} miles` : `${Math.round(d / YARD / 10) * 10} yds`;
}
