import type { TownKind, Network } from './network';

/** Where people go of a Saturday: which towns have what, for the towns to be built with and the specials to run to. */

/** A town's football ground: a big club's, with stands and terracing; a small one's; or a pitch with a rope round it. */
export function footballOf(town: TownKind): 'stadium' | 'ground' | 'field' {
  return town === 'city' || town === 'mill' || town === 'steel' ? 'stadium' : town === 'port' ? 'field' : 'ground';
}

/** How many theatres and music halls a town keeps. */
export function theatresOf(town: TownKind): number {
  return town === 'city' ? 2 : town === 'port' ? 0 : 1;
}

/** The main station of the town furthest down the line that a special's crowd, or company, would be going to. */
export function specialTo(network: Network, what: 'football' | 'races' | 'theatre' | 'circus'): string | undefined {
  // (The circus pitches on the grass inside the course.)
  if (what === 'races' || what === 'circus') return network.racecourse?.station;
  const towns = network.towns.slice(1).filter((t) => (what === 'football' ? footballOf(t.kind ?? 'market') !== 'field' : theatresOf(t.kind ?? 'market') > 0));
  for (const t of towns.reverse()) {
    const stations = network.places.filter((p) => p.kind === 'station' && !p.branch && p.chainage >= t.c0 && p.chainage <= (t.c1 || Infinity));
    const main = stations.find((p) => p.name.startsWith(t.name)) ?? stations[0];
    if (main) return main.id;
  }
  return undefined;
}
