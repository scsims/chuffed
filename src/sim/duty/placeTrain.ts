import type { Railway } from '../rolling/Railway';
import type { Vehicle } from '../rolling/Vehicle';
import type { Duty } from './types';

/** Put a turn's train on the railway, loaded, rear first: made up, or standing in pieces where its engine's to collect it. */
export function placeTrain(railway: Railway, duty: Duty): Vehicle[] {
  const { formation, enters } = duty.train!;
  const stands = duty.stands ?? [{ rearOf: enters.at, count: formation.length }];
  let from = 0;
  const placed = stands.flatMap(({ rearOf, count }) => railway.placeRake(rearOf, formation.slice(from, (from += count)).map((c) => [c.spec, c.label])));
  if (placed.length !== formation.length) throw new Error(`${duty.id}: ${placed.length} of its ${formation.length} vehicles stand anywhere`);
  placed.forEach((v, i) => {
    v.load = v.spec.capacity * formation[i]!.load;
    v.cargo = formation[i]!.cargo ?? v.cargo;
  });
  return placed;
}
