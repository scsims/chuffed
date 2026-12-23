import { AutoFireman, engineAtFront, equalOf, wagonOf, labelOf, LONG_TON, OPEN_WAGON_12T, COVERED_VAN, CONFLAT, CATTLE_WAGON, MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN, BRAKE_VAN_20T, FOWLER_4F, BOGIE_BOLSTER, ROYAL_SCOT, JUBILEE, BLACK_FIVE, CRAB, LMS_BRAKE_THIRD, LMS_THIRD, BOGIE_VAN, SIX_WHEEL_VAN, FISH_VAN, type Duty, type Railway, type TimetabledTrain, type Vehicle, type VehicleSpec } from '../sim';
import { serviceOn, type GameDate } from './calendar';
import { allYards, type Network, type NetworkYard } from './network';
import { mulberry32 } from './random';
import { isCoast } from './regions';

/**
 * What's standing about the railway when a turn starts, none of it the
 * player's to work: wagons on the roads of the yards down the line, engines
 * in steam on shed and at the head of a goods, coaches in the terminus.
 */
export function standStock(railway: Railway, network: Network, options: { day: TimetabledTrain[]; date: GameDate | null; sorting?: Duty['sorting'] }): Vehicle[] {
  const { track } = railway;
  const { day, date, sorting } = options;
  const road = (yard: NetworkYard, n: number) => yard.layout.roadSegments[n - 1]!;
  const loaded = (v: Vehicle) => ((v.load = 12 * LONG_TON), v);
  const standing: Vehicle[] = [];
  /** What the line's own company has for an LMS class. */
  const own = (spec: VehicleSpec) => equalOf(network.company ?? 'lms', spec);
  /** Wagons and vans, put on a road as the company has them. */
  const place = (at: Parameters<Railway['placeRake']>[0], rake: Array<[VehicleSpec, string]>) =>
    railway.placeRake(at, rake.map(([spec, label]) => { const w = wagonOf(network.company ?? 'lms', { spec, label }); return [w.spec, w.label]; }));
  let engineCount = 0;
  /** The engines at work today, none of which can be standing here; and those that are. */
  const taken = new Set(day.flatMap((t) => t.formation.filter((c) => c.spec.traction).map((c) => c.label)));
  const freeLabel = (lms: VehicleSpec): string => {
    const spec = own(lms);
    let n = 11 + engineCount++ * 3;
    // (No class has more names than this to try.)
    for (let k = 0; k < 600 && taken.has(labelOf(spec, n)); k++) n++;
    const label = labelOf(spec, n);
    taken.add(label);
    return label;
  };
  /** An engine (and tender) standing with its front towards the way `rearOf` faces, behind `train` (rear first). */
  function standEngine(rearOf: { seg: number; s: number; dir: 1 | -1 }, spec: VehicleSpec, train: Array<[VehicleSpec, string]> = []): Vehicle[] {
    const items = engineAtFront(own(spec), freeLabel(spec));
    const placed = place(rearOf, [...train, ...items.map((c) => [c.spec, c.label] as [VehicleSpec, string])]);
    placed.forEach((v, i) => {
      const item = items[i - train.length];
      if (item) v.load = v.spec.capacity * item.load;
      if (v.spec.kind === 'tender' || v.spec.kind === 'brake-van') v.handBrakeOn = true;
      if (v.engine) {
        v.autoFireman = new AutoFireman();
        v.controls!.brake = 1;
        standing.push(v);
      }
    });
    return placed;
  }

  /**
   * A marshalling yard at the start of the day: the reception roads (1 and 2)
   * clear for what's coming in, and on the sorting roads, cuts put together
   * for where they're going, some roads nearly made up, others just begun:
   * coal in the merchants' and collieries' wagons, vans of merchandise, and
   * the odd flat or cattle wagon. The last road's the brake vans', waiting
   * to go out on the back of a train.
   */
  function marshallingStock(yard: NetworkYard): void {
    const rng = mulberry32(network.seed ^ 0x3a77);
    const kinds: Array<[VehicleSpec, () => string, number]> = [
      [OPEN_WAGON_12T, () => `LMS ${300000 + Math.floor(rng() * 9000)}`, 0.4],
      [OPEN_WAGON_12T, () => `${['Wardle Bros.', 'Ashworth Coal Co.', 'Hulme & Pryce', 'Kirkby Coal Co.'][Math.floor(rng() * 4)]} ${1 + Math.floor(rng() * 400)}`, 0.25],
      [COVERED_VAN, () => `LMS ${508000 + Math.floor(rng() * 6000)}`, 0.25],
      [CONFLAT, () => `LMS ${300500 + Math.floor(rng() * 400)}`, 0.05],
      [CATTLE_WAGON, () => `LMS ${14000 + Math.floor(rng() * 900)}`, 0.05],
    ];
    const pick = () => {
      let r = rng();
      for (const k of kinds) if ((r -= k[2]) <= 0) return k;
      return kinds[0]!;
    };
    const vans = yard.layout.roadSegments.length;
    const van = (): [VehicleSpec, string] => [[MIDLAND_BRAKE_VAN, LNWR_BRAKE_VAN, BRAKE_VAN_20T][Math.floor(rng() * 3)]!, `LMS brake van ${357000 + Math.floor(rng() * 900)}`];
    // (The Great Western's are longer, and may want more room to the end of the road.)
    const waiting = Array.from({ length: 4 + Math.floor(rng() * 6) }, van);
    const room = Math.max(70, 3 + waiting.reduce((m, [spec, label]) => { const w = wagonOf(network.company ?? 'lms', { spec, label }).spec; return m + w.lengthOverBuffers + w.couplingSlack; }, 0));
    place({ seg: road(yard, vans), s: track.segment(road(yard, vans)).length - room, dir: 1 }, waiting).forEach((v) => (v.handBrakeOn = true));
    for (let n = 3; n < vans; n++) {
      const length = Math.floor(6 + rng() * 34);
      const rake: Array<[VehicleSpec, string]> = [];
      // Each road's cut is mostly of a kind: the merchants' coal for one place, vans for another.
      const main = pick();
      for (let i = 0; i < length; i++) {
        const k = rng() < 0.7 ? main : pick();
        rake.push([k[0], k[1]()]);
      }
      const seg = road(yard, n);
      const laid = rake.reduce((m, [spec]) => m + spec.lengthOverBuffers + spec.couplingSlack, 0);
      place({ seg, s: Math.max(5, track.segment(seg).length - 4 - laid), dir: 1 }, rake).forEach((v) => {
        if (v.spec.kind !== 'brake-van' && rng() < 0.6) loaded(v);
      });
    }
  }

  // Empties waiting to be fetched from the next yard along the line; there, a
  // 4F stands with a goods ready to go; flats with a container and a load of
  // rails; and on Road 4, as the yard's kind has it, vans at the goods shed,
  // merchants' coal at the staithes, or a cattle wagon at the dock.
  for (const other of allYards(network).slice(1)) {
    if (other.kind === 'marshalling') {
      marshallingStock(other);
      // On the pilot's turn, the through goods he's to sort, left on a reception road as it was put there: the van at
      // the buffer end, its brake down.
      const through = sorting && day.find((t) => t.id === sorting!.train);
      if (through && sorting!.yard === `${other.name} Sidings`) {
        const seg = sorting!.road;
        const items = through.formation.filter((c) => c.sortTo !== undefined);
        place({ seg, s: track.segment(seg).length - 3, dir: -1 }, items.map((c) => [c.spec, c.label])).forEach((v, i) => {
          v.load = v.spec.capacity * items[i]!.load;
          v.cargo = items[i]!.cargo ?? v.cargo;
          if (i === 0) v.handBrakeOn = true;
        });
      }
      continue;
    }
    place({ seg: road(other, 1), s: 80, dir: 1 }, [
      [OPEN_WAGON_12T, `${other.name} Colliery 18`],
      [OPEN_WAGON_12T, `${other.name} Colliery 23`],
      [OPEN_WAGON_12T, 'LMS 288140'],
    ]);
    const goods = standEngine({ seg: road(other, 2), s: track.segment(road(other, 2)).length - 2, dir: -1 }, FOWLER_4F, [
      [MIDLAND_BRAKE_VAN, 'LMS brake van 357210'],
      [CATTLE_WAGON, 'LMS 14630'],
      [COVERED_VAN, 'LMS 510733'],
      [COVERED_VAN, 'LMS 512918'],
      [OPEN_WAGON_12T, `${other.name} Colliery 31`],
      [OPEN_WAGON_12T, 'LMS 301145'],
    ]);
    goods.slice(4, 6).forEach(loaded);
    place({ seg: road(other, 3), s: 40, dir: 1 }, [
        [CONFLAT, 'LMS 300644'],
        [CONFLAT, 'LMS 300702'],
        [BOGIE_BOLSTER, 'LMS 720155'],
        [LNWR_BRAKE_VAN, 'LMS brake van 290418'],
      ])
      .slice(0, 3)
      .forEach((v) => (v.load = v.spec.capacity * 0.6));
    // At the works along a town yard's private siding: what it's sent, waiting to be unloaded, and its empties.
    const works = network.yards.find((y) => y.name === other.name)?.works;
    if (works && other.layout.works) {
      const seg = other.layout.works.siding;
      const rakes: Record<string, Array<[VehicleSpec, string, number]>> = {
        mill: [[OPEN_WAGON_12T, `${works.name} 4`, 1], [OPEN_WAGON_12T, `${works.name} 9`, 0.4], [COVERED_VAN, 'LMS 508812', 0.7], [COVERED_VAN, 'LMS 511340', 0]],
        foundry: [[OPEN_WAGON_12T, 'LMS 302217', 0.9], [OPEN_WAGON_12T, 'LMS 305561', 0.6], [CONFLAT, 'LMS 300511', 0.6], [OPEN_WAGON_12T, 'LMS 301874', 0]],
        gasWorks: [[OPEN_WAGON_12T, `${works.name} 21`, 1], [OPEN_WAGON_12T, `${works.name} 34`, 1], [OPEN_WAGON_12T, `${works.name} 8`, 0.6], [OPEN_WAGON_12T, `${works.name} 15`, 0], [OPEN_WAGON_12T, `${works.name} 40`, 0]],
        creamery: [[COVERED_VAN, 'LMS 509233', 0.6], [COVERED_VAN, 'LMS 513377', 0], [OPEN_WAGON_12T, `${works.name} 2`, 0.7]],
        brewery: [[COVERED_VAN, 'LMS 507114', 0.8], [COVERED_VAN, 'LMS 512065', 0.5], [OPEN_WAGON_12T, `${works.name} 3`, 1]],
      };
      const rake = rakes[works.kind]!;
      place({ seg, s: track.segment(seg).length - 2 - rake.reduce((s, [spec]) => s + spec.lengthOverBuffers, 0), dir: 1 }, rake.map(([spec, label]) => [spec, label]))
        .forEach((v, i) => {
          v.load = v.spec.capacity * rake[i]![2];
          if (works.kind === 'foundry' && v.spec === OPEN_WAGON_12T) v.cargo = i === 0 ? 'scrap' : 'stone';
          if (works.kind !== 'foundry' && v.spec === OPEN_WAGON_12T) v.cargo = 'coal';
        });
    }
    if (other.kind === 'coal') {
      place({ seg: road(other, 4), s: 30, dir: 1 }, [
        [OPEN_WAGON_12T, 'Wardle Bros. 214'],
        [OPEN_WAGON_12T, 'Ashworth Coal Co. 87'],
        [OPEN_WAGON_12T, 'Wardle Bros. 330'],
        [OPEN_WAGON_12T, 'Hulme & Pryce 45'],
        [OPEN_WAGON_12T, 'Kirkby Coal Co. 162'],
      ]).forEach((v, i) => (v.load = i === 2 ? 0 : 12 * LONG_TON * (0.5 + 0.1 * i)));
    } else if (other.kind === 'country') {
      place({ seg: road(other, 4), s: 40, dir: 1 }, [
        [COVERED_VAN, 'LMS 509420'],
        [OPEN_WAGON_12T, 'Kirkby Coal Co. 58'],
        [CATTLE_WAGON, 'LMS 14211'],
      ]).forEach((v, i) => i === 1 && loaded(v));
    } else {
      place({ seg: road(other, 4), s: 40, dir: 1 }, [
        [COVERED_VAN, 'LMS 509420'],
        [COVERED_VAN, 'LMS 511986'],
        [COVERED_VAN, 'LMS 513577'],
      ]);
    }
  }

  // On shed at the terminus: the express engines and the mixed-traffic ones,
  // two to a road, facing out, a 4F at the end of the coaling road.
  const shedRoads = track.segments.filter((s) => /^Shed road \d$/.test(s.name ?? '') && track.isEndOfLine({ seg: s.id, end: 'B' }));
  const shedRoad = (n: number) => shedRoads.find((s) => s.name === `Shed road ${n}`);
  for (const [n, specs] of [
    [1, [FOWLER_4F]],
    [2, [ROYAL_SCOT, JUBILEE]],
    [3, [BLACK_FIVE, CRAB]],
  ] as Array<[number, VehicleSpec[]]>) {
    const seg = shedRoad(n);
    if (!seg) continue;
    let s = seg.length - 3;
    for (const spec of specs) {
      standEngine({ seg: seg.id, s, dir: -1 }, spec);
      s -= spec.lengthOverBuffers + (spec.tender?.lengthOverBuffers ?? 0) + 3;
    }
  }

  // Coaches standing in the terminus: a set in the bay, spares on the carriage siding.
  const crowded = isCoast(network.region) && date !== null && serviceOn(date) === 'summerSaturday';
  for (const [seg, s, specs] of [
    [network.terminus.bay, crowded ? 14 : 40, crowded ? [LMS_BRAKE_THIRD, ...Array.from({ length: 6 }, () => LMS_THIRD), LMS_BRAKE_THIRD] : [LMS_BRAKE_THIRD, LMS_THIRD, LMS_THIRD, LMS_BRAKE_THIRD]],
    // (On a summer Saturday by the sea it's full of them, from the trains that have brought the visitors.)
    [network.terminus.siding, crowded ? 12 : 35, crowded ? [LMS_BRAKE_THIRD, ...Array.from({ length: Math.min(8, Math.floor((track.segment(network.terminus.siding).length - 20) / 18.6) - 2) }, () => LMS_THIRD), LMS_BRAKE_THIRD] : [LMS_THIRD, LMS_THIRD, LMS_BRAKE_THIRD]],
  ] as const) {
    railway.placeRake({ seg, s, dir: 1 }, specs.map(own)).forEach((v) => (v.handBrakeOn = true));
  }
  // Vans for the parcels and the fish traffic, beyond the coaches.
  if (!crowded) place({ seg: network.terminus.siding, s: 95, dir: 1 }, [
    [BOGIE_VAN, 'LMS 31215'],
    [SIX_WHEEL_VAN, 'LMS 33870'],
  ]);
  if (!crowded) place({ seg: network.terminus.bay, s: 120, dir: 1 }, [
    [FISH_VAN, 'LMS 40312'],
    [FISH_VAN, 'LMS 40377'],
  ]);
  return standing;
}
