import { isFishVan, homePilot, internalPoints, pilotLabel, PSI, railwayTime, RECEPTION_ROADS, trackOf, type Cargo, type Duty, type DutyTask, type GameTime, type InternalRoad, type PointsId, type TimetabledTrain } from '../sim';
import { breakdown } from './breakdown';
import { dockWaiting, internalEngine, internalRailwaySpecs, laidLength, marshallingRoads, mineralSidingsSpec, tripWaiting } from './dayTimetable';
import { shipName } from './dockShipping';
import { dockEngine, warehouseStock } from './dockWork';
import { quayName } from './fishQuay';
import { hasDocks, type Network, type NetworkMineral, type WithDocks } from './network';
import { pilotEngines, pilotShift, pilotTasks, type Shift } from './pilotJobs';
import { roadOf } from './places';

/**
 * The turns of duty on offer: the yard pilot at the first yard, with jobs
 * made up for the seed (`pilotJobs.ts`), and five trains out of the day's timetable: a stopper each way, the Down express
 * the length of the line, a branch train, and the pick-up goods, putting off
 * wagons at every yard on the way; a goods made up in the marshalling yard,
 * and its pilot, sorting a through goods; and two mineral trips, out to a works
 * with the branch's train staff to swap wagons; and two long turns, over the
 * hills to the branch's far town and back with the same coaches, and one the
 * length of the region, from there on across the country to the main line's
 * other end; and a shift on the engine of each large works's own railway;
 * and at the docks, the goods down to the quays and back, and a shift on the
 * dock company's engine.
 * Then the night turns: the yard pilot
 * again, a steelworks's iron and slag, and the goods that run from the evening to the small hours. Each
 * can be taken with the engine ready in steam, or found cold to be
 * prepared first.
 */

/** How long before the booked time a turn starts when the player prepares the engine, s. */
export const PREPARATION_TIME = 40 * 60;

/**
 * The trains offered: the first after each time of a Down stopper, an Up
 * stopper, a Down express and a Down branch train (by the start of their
 * timetable ids).
 */
const TRAIN_TURNS: Array<[string, number]> = [
  ['DS', 13 * 3600 + 15 * 60],
  ['US', 13 * 3600 + 15 * 60],
  ['DE', 13 * 3600 + 15 * 60],
  ['DB', 14 * 3600],
  // Across the country, from the branch's town.
  ['DX', 9 * 3600],
  // The day's special, if there is one.
  ['DZ', 0],
  // A summer Saturday's relief express, by the sea.
  ['DR', 9 * 3600],
  // The first Down goods of the day.
  ['DG', 6 * 3600],
  // And the first out of the marshalling yard.
  ['DM', 6 * 3600],
  // The branch's goods, the morning one.
  ['DL', 0],
];

/**
 * The long turns: out on the first branch train from each time, by day and
 * of an evening, and home from the far end at least this long after, s, to
 * give time to run round and take water.
 */
const LONG_TURNS = [9.5 * 3600, 17.5 * 3600];
const RUN_ROUND_TIME = 25 * 60;
/** The turn the length of the region goes on from the far town after this, and within this long of getting there, s. */
const REGION_AFTER = 9 * 3600;
const REGION_WAIT = 75 * 60;
/** Another train away from the other platform meanwhile leaves this long after it's gone, s, to run round if it wasn't done before it came in. */
const REGION_AFTER_OTHER = 14 * 60;

/** Collecting the fish off a quay: how many of its vans stand with the guard's on the road by the water; how long before it's away the engine's crew book on, s; and how far she stands short of the points there, m. */
const QUAY_ROAD_SHARE = 0.4;
const QUAY_BOOK_ON = 25 * 60;
const ENGINE_OFF_FAN = 40;
/** On a harbour's one road: the same, with only the one lot to couple to, s; how far along it her tender stands; and the vans on from there, m. */
const HARBOUR_BOOK_ON = 15 * 60;
const ENGINE_ON_QUAY = 45;
const VANS_FROM_ENGINE = 30;

/** Night, for the goods turns: dark from start to finish, or nearly, but for the long twilights of the summer. */
const NIGHT = { from: 20 * 3600, to: 5 * 3600 };
const atNight = (t: GameTime) => t >= NIGHT.from || t < NIGHT.to;

/** Whether a train's made up in a yard and goes out over the crossover, van first, to go away on the Up. */
const outOverCrossover = (t: TimetabledTrain) => t.calls[0]!.work.some((w) => w.type === 'refuge' && w.start === true && w.over !== undefined);
const OUT_OVER =
  "the engine at the far end and the van just inside the exit signal. Whistle for the road out, and set back out of the yard on to the Down line till she's stood clear beyond the disc at the crossover; whistle again there, and go forward over it on to the Up at your time";

export function playerDuties(network: Network, day: TimetabledTrain[]): Duty[] {
  const home = network.yards[0]!;
  const yardName = `${home.name} Sidings`;
  /** The depot's own trains during a pilot turn, which use its headshunt: the pilot keeps out of their way. */
  const depotTimes = () => {
    const here = (c: (typeof day)[number]['calls'][number] | undefined) => c?.name.replace(/ \(into the yard\)$/, '') === yardName;
    const times = day.flatMap((t) => {
      const first = t.calls[0];
      const last = t.calls.at(-1);
      const out = first && here(first) && t.enters.place === first.place && first.work.some((w) => w.type === 'refuge') ? [[first.depart!, `the ${railwayTime(first.depart!)} away`] as const] : [];
      const back = last && here(last) && last.depart === undefined && last.work.some((w) => w.type === 'refuge') ? [[last.arrive!, `the ${t.name.split(' ')[0]} in about ${railwayTime(last.arrive!)}`] as const] : [];
      return [...out, ...back];
    });
    return times;
  };
  const depotTrains = (from: GameTime, to: GameTime) => depotTimes().filter(([t]) => t >= from && t < to).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const keepClear = (from: GameTime) => {
    const due = depotTrains(from, from + 3 * 3600);
    return due.length
      ? ` The yard's the city's goods depot: its goods are made up in the headshunt and leave by the exit signal, and come back in over the crossover into it. Keep the headshunt clear for ${due.slice(0, -1).join(', ')}${due.length > 1 ? ' and ' : ''}${due.at(-1)}.`
      : '';
  };
  const yardPilot = (shift: Shift, bookOn: GameTime): Duty => {
    const work = pilotShift(network, shift);
    const pinned = work.roads.flat().filter((w) => w.pinned).length;
    const engines = pilotEngines(homePilot(network.company), network.seed, network.company);
    return {
      id: shift === 'night' ? 'pilot-night' : 'pilot',
      title: `${yardName} ${shift === 'night' ? 'night ' : ''}pilot`,
      summary:
        `${shift === 'night' ? "The yard pilot's work in the dark, by the yard lamps" : 'The yard pilot, on the headshunt'}. ${work.jobs.map((j) => `${j.text}.`).join(' ')}` +
        `${pinned ? ` ${pinned === 1 ? 'One wagon has its' : 'Some have their'} brake${pinned === 1 ? '' : 's'} pinned down.` : ''}${keepClear(bookOn)}`,
      bookOn,
      ...(shift === 'night' ? { night: true } : {}),
      engine: engines[0]!.label,
      engines,
      tasks: pilotTasks(work, home.layout.roadSegments),
      destinations: Object.fromEntries(work.jobs.flatMap((j) => j.labels.map((l) => [l, `${yardName}, Road ${j.road + 1}`]))),
    };
  };
  const pilot = yardPilot('day', 13 * 3600);
  const nightPilot = yardPilot('night', 22 * 3600);

  /** A train as a turn; `brief` leaves out how the yards are worked, told once for the day's goods. */
  const turn = (t: TimetabledTrain, brief = false): Duty => {
    const engine = t.formation.find((c) => c.spec.traction)!;
    const first = t.calls.find((c) => c.depart !== undefined);
    // Into a yard on the way, out of the way of faster trains (not the depot it starts in or goes into at the end).
    const isRefuge = (c: (typeof t.calls)[number]) => c.work.some((w) => w.type === 'refuge') && c.arrive !== undefined && c.depart !== undefined;
    const stops = t.calls.filter((c) => c.arrive !== undefined && !isRefuge(c) && !(t.enters.place && c === t.calls[0])).map((c) => c.name);
    const refuges = t.calls.filter(isRefuge).map((c) => `${c.name.replace(/ \(into the yard\)$/, '')} (${railwayTime(c.arrive!)} to ${railwayTime(c.depart!)})`);
    const length = Math.round(network.length / 100) / 10;
    // The goods's work at each yard: the wagons labelled for it, put off on any of its roads.
    const tasks: DutyTask[] = [];
    const destinations: Record<string, string> = {};
    if (t.kind === 'goods') {
      for (const c of t.calls) {
        const yard = network.yards.find((y) => `${y.name} Sidings` === c.name);
        const forYard = t.formation.filter((v) => v.for === c.place);
        if (!forYard.length || !yard) continue;
        // Those for the works on a town yard's private siding go in there, by its hand points off Road 4's approach.
        const siding = yard.works && yard.layout.works ? forYard.filter((v) => v.siding).map((v) => v.label) : [];
        const wagons = forYard.filter((v) => !siding.includes(v.label)).map((v) => v.label);
        // On its headshunt or any road: the yard pilot sorts them.
        const segments = [...yard.layout.roadSegments, yard.layout.headshunt];
        if (wagons.length) tasks.push({ text: `Put off the ${wagons.length} wagons for ${c.name} in the yard`, check: { type: 'stand', labels: wagons, segments, detached: true }, call: c.place });
        if (siding.length) {
          const name = `${yard.works!.name} siding`;
          tasks.push({ text: `Put the ${siding.length === 1 ? 'wagon' : `${siding.length} wagons`} for ${yard.works!.name} into its siding (hand points 4)`, check: { type: 'stand', labels: siding, segments: [yard.layout.works!.siding], detached: true }, call: c.place });
          for (const w of siding) destinations[w] = name;
        }
        for (const w of wagons) destinations[w] = c.name;
      }
    }
    // A branch's goods ends in the yard at its town: the whole train's put away there, anywhere on the yard's roads.
    const last = t.calls.at(-1)!;
    const branchYard = t.kind === 'goods' && t.route === 'branch' ? network.branches.find((b) => last.place === network.places.find((p) => p.name === `${b.yard.name} Sidings`)!.id)?.yard : undefined;
    if (branchYard) {
      const labels = t.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender').map((c) => c.label);
      tasks.push({
        text: `Put the train away in ${branchYard.name} yard: its ${labels.length - 1} wagons and the van, on the headshunt or any road`,
        check: { type: 'stand', labels, segments: [...branchYard.layout.roadSegments, branchYard.layout.headshunt], detached: true },
        call: last.place,
      });
      for (const l of labels) destinations[l] = `${branchYard.name} yard`;
    }
    const fromDepot = t.enters.place && t.calls[0]!.work.some((w) => w.type === 'refuge');
    const fromMarshalling = t.calls[0]!.work.some((w) => w.type === 'refuge' && w.makeUp);
    const over = outOverCrossover(t);
    const starts = over
      ? `made up at ${t.calls[0]!.name}${fromMarshalling ? ', the marshalling yard' : ''}, ${OUT_OVER}`
      : fromMarshalling
      ? `made up at ${t.calls[0]!.name}, the marshalling yard, the engine just inside the exit signal: whistle there for the road out`
      : fromDepot
      ? `made up in the headshunt at ${t.calls[0]!.name}, the goods depot, the engine at the exit signal: whistle there for the road out`
      : t.enters.place
        ? `in the platform at ${t.calls[0]!.name}`
        : 'coming on from the east';
    // A branch train's route is the signalman's business: he'll set it from the description.
    const junction = t.route === 'branch' ? t.calls.find((c) => c.pass !== undefined) : undefined;
    const x = network.crossCountry;
    const via = junction
      ? ` Over ${junction.name} on to the branch.`
      : x && t.route === x.description
        ? ` Off the branch at ${x.junctions.branch}, ${Math.round(x.length / 1000)} km across the country, and on to the main at ${x.junctions.main}: not by way of the city.`
        : '';
    const wagons = t.formation.filter((v) => v.for).length;
    const what = branchYard
      ? `${wagons} wagons out over the hills for ${branchYard.name}, the goods yard short of ${network.branches.find((b) => b.yard === branchYard)!.name}, due ${railwayTime(last.arrive!)}, with nothing to stop for on the way. Mind the van's brake going down the far side. Draw on past the yard's points till the whole train's beyond the disc, whistle there, and set it back into the headshunt (hand points 0). Uncouple, and leave it in the yard.`
      : t.kind === 'goods' && !tasks.length
        ? `${wagons} wagons for ${t.calls.at(-1)!.name.replace(/ \(into the yard\)$/, '')}, the goods depot, straight through past the yards. Stand on the Up main there short of the crossover: the yard's pilot takes them in from there.`
        : t.kind === 'goods' && brief
          ? `Calls at ${stops.slice(0, -1).join(', ')} and ${stops.at(-1)} to put off ${wagons} wagons, worked as the pick-up goods is by day.${refuges.length ? ` Booked into the yard out of the way at ${refuges.join(' and ')}.` : ''}`
          : t.kind === 'goods'
        ? `Calls at ${stops.slice(0, -1).join(', ')} and ${stops.at(-1)}, standing on the main short of each yard's points. Uncouple behind the wagons for the yard (next to the engine), draw them forward past the disc, whistle, and set them back into the yard's headshunt (hand points 0). Then whistle at the exit signal, come out on to the main, and set back on to your train.${
            refuges.length
              ? ` Booked into the yard out of the way of faster trains at ${refuges.join(' and ')}: once your train's made up, draw on beyond the points, whistle at the disc, and set the whole train back into the headshunt (hand points 0) till the engine's past the exit signal. Whistle there at your time to come out.`
              : ''
          }`
        : t.about && stops.some((n) => n !== network.terminus.name)
          ? `Set them down at ${stops.find((n) => n !== network.terminus.name)}, and run on empty to the end of the line, ${length} km in all.`
        : t.kind === 'express'
          ? stops.some((n) => n !== network.terminus.name)
            ? `Calls only at ${stops.filter((n) => n !== network.terminus.name).join(' and ')}, the large station on the way, ${length} km in all, through ${network.towns.slice(1).map((x) => x.name).join(' and ')}.`
            : `Non-stop the length of the line, ${length} km, through ${network.towns.slice(1).map((x) => x.name).join(' and ')}.`
          : stops.length > 1
            ? `Calls at ${stops.slice(0, -1).join(', ')} and ${stops.at(-1)}.`
            : 'Non-stop.';
    const duty: Duty = {
      id: t.id,
      title: t.name,
      summary: `${engine.label} (${engine.spec.name}), ${starts}. ${t.about ? `${t.about} ` : ''}${what}${via}`,
      // In time to look round the engine before the right away.
      bookOn: t.enters.place && first?.depart !== undefined ? first.depart - (over ? 10 : 5) * 60 : t.enters.time - 60,
      engine: engine.label,
      // Made up in the marshalling yard, it's ready when the player books on.
      train: { ...t, crew: 'player', ...(fromMarshalling && first?.depart !== undefined ? { enters: { ...t.enters, time: first.depart - (over ? 10 : 5) * 60 } } : {}) },
      tasks,
      destinations,
    };
    return duty;
  };
  /** What won't keep, away from a yard by the sea to the east for the markets, or its empty vans in, as a turn. */
  const perishableTurn = (t: TimetabledTrain): Duty => {
    const base = turn(t);
    const engine = t.formation.find((c) => c.spec.traction)!;
    const vans = t.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender').length - 1;
    const first = t.calls[0]!;
    const last = t.calls.at(-1)!;
    const what = t.name.replace(/^.* to the east /, '');
    const cattle = t.formation.some((c) => c.spec.kind === 'cattle-wagon');
    const load = what === 'fish' ? "fish vans, the day's catch in ice," : what === 'milk' ? 'vans of milk in churns' : `${cattle ? 'vans and scrubbed-out cattle wagons' : 'vans'} of ${what}`;
    return {
      ...base,
      ...(atNight(t.enters.time) ? { night: true } : {}),
      summary: t.id.startsWith('U')
        ? `${engine.label} (${engine.spec.name}), coming on from the east with ${vans} empty fish vans and the guard's van for ${last.name.replace(/ \(into the yard\)$/, '')}, due ${railwayTime(last.arrive!)}, not stopping on the way. Stand on the Up main there short of the crossover: the yard's pilot takes them in from there, for the evening's catch.`
        : `${engine.label} (${engine.spec.name}), made up in the headshunt at ${first.name} with ${vans} ${load} and the guard's van. Whistle at the exit signal for the road out, away at ${railwayTime(first.depart!)}, and run fast to the east without a stop. ` +
          (what === 'milk' ? "It's for tomorrow's doorsteps, and it won't wait." : what === 'fish' ? "It's for the morning's markets inland, and it won't keep." : `It was ${what.endsWith('potatoes') ? 'lifted' : what === 'broccoli' ? 'cut' : 'picked'} this morning, for tomorrow's markets.`),
    };
  };
  /** The fish from a port's quay, its vans to be collected there; or the empties down to it. */
  const quayTurn = (t: TimetabledTrain): Duty => {
    const base = turn(t);
    const { track } = network;
    const engine = t.formation.find((c) => c.spec.traction)!;
    const vehicles = t.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender');
    const empties = !t.calls[0]!.name.endsWith(quayName(''));
    const call = empties ? t.calls.at(-1)! : t.calls[0]!;
    const quay = network.fishQuays!.find((q) => quayName(q.town) === call.name)!;
    if (empties) {
      return {
        ...base,
        summary:
          `${engine.label} (${engine.spec.name}), coming on from the east with ${vehicles.length - 1} empty fish vans and the guard's van for ${call.name}, due ${railwayTime(call.arrive!)}, not stopping on the way. ` +
          `The signalman there turns you off the Up main by the small arm. Go down the siding at 10 miles an hour, and stand on the Market road alongside the fish market, for the evening's catch.`,
      };
    }
    const out = `Away at ${railwayTime(call.depart!)}: up the siding at 10 miles an hour to the exit signal, and whistle there for the road over to the ${quay.junction.offDown ? 'Up' : 'Down'} main. Then run fast ${quay.junction.offDown ? `over the hills to ${t.calls.at(-1)!.name}, due ${railwayTime(t.calls.at(-1)!.arrive!)}, without a stop on the way` : 'to the east without a stop'}: it's for the morning's markets inland, and it won't keep.`;
    // The one road there: all of it's together, alongside the market.
    if (!quay.fan || quay.roads.edge === undefined) {
      const engineAt = track.move({ seg: quay.roads.market, s: ENGINE_ON_QUAY, dir: 1 }, 0).position;
      return {
        ...base,
        night: true,
        summary:
          `${engine.label} (${engine.spec.name}), standing alone on the siding at ${call.name}. The day's catch is in ice and loaded: ${vehicles.length - 1} fish vans and the guard's van, along the quay by the fish market. ` +
          `Set back on to them and couple up. ${out}`,
        bookOn: call.depart! - HARBOUR_BOOK_ON,
        stands: [
          { rearOf: { seg: quay.roads.market, s: ENGINE_ON_QUAY + VANS_FROM_ENGINE + laidLength(t.formation), dir: -1 }, count: vehicles.length },
          { rearOf: { ...engineAt, dir: -1 }, count: t.formation.length - vehicles.length },
        ],
        tasks: [{ text: `Couple on to the ${vehicles.length - 1} fish vans and the guard's van on the quay`, check: { type: 'coupled', labels: vehicles.map((c) => c.label) }, call: call.place }],
        destinations: Object.fromEntries(vehicles.map((c) => [c.label, t.calls.at(-1)!.name])),
      };
    }
    // Loaded as the boats came in: the guard's van and the last few on the Quay road, the rest on the Market road.
    const last = 1 + Math.floor((vehicles.length - 1) * QUAY_ROAD_SHARE);
    const pieces = [t.formation.slice(0, last), t.formation.slice(last, vehicles.length), t.formation.slice(vehicles.length)];
    const labels = pieces.map((x) => x.map((c) => c.label));
    const along = (seg: number, items: typeof t.formation) => ({ rearOf: { seg, s: (track.segment(seg).length + laidLength(items)) / 2, dir: -1 as const }, count: items.length });
    const lead = quay.line.at(-1)!;
    return {
      ...base,
      summary:
        `${engine.label} (${engine.spec.name}), standing alone on the siding at ${call.name}. The day's catch is in ice and loaded: ${pieces[1]!.length} fish vans on the Market road, and ${pieces[0]!.length - 1} and the guard's van on the Quay road. ` +
        `With ${quay.fan} normal (key 1), set back on to the vans on the Market road and couple up. Draw them forward clear of ${quay.fan}, reverse it (key 1), set back on to the rest and couple up. ` +
        out,
      bookOn: call.depart! - QUAY_BOOK_ON,
      stands: [along(quay.roads.edge, pieces[0]!), along(quay.roads.market, pieces[1]!), { rearOf: { seg: lead, s: track.segment(lead).length - ENGINE_OFF_FAN, dir: -1 }, count: pieces[2]!.length }],
      tasks: [
        { text: `Couple on to the ${pieces[1]!.length} vans on the Market road`, check: { type: 'coupled', labels: labels[1]! }, call: call.place },
        { text: `Couple on to the ${pieces[0]!.length - 1} vans and the guard's van on the Quay road`, check: { type: 'coupled', labels: labels[0]! }, call: call.place },
      ],
      destinations: Object.fromEntries(vehicles.map((c) => [c.label, `the ${railwayTime(call.depart!)} to the east`])),
    };
  };
  /** A fish train, the vans empty or loaded, as a turn. */
  const fishTurn = (t: TimetabledTrain): Duty => {
    const base = turn(t);
    const engine = t.formation.find((c) => c.spec.traction)!;
    const vans = t.formation.filter((c) => isFishVan(c.spec)).length;
    const first = t.calls[0]!;
    const last = t.calls.at(-1)!;
    const junction = t.calls.find((c) => c.pass !== undefined && network.junctions.some((j) => j.name === c.name && !j.branch));
    const loaded = t.id.startsWith('U');
    return {
      ...base,
      ...(loaded ? { night: true } : {}),
      summary:
        `${engine.label} (${engine.spec.name}), in the platform at ${first.name} with ${vans} ${loaded ? "fish vans, the day's catch in ice," : 'empty fish vans'} and the guard's van. ` +
        `Away at ${railwayTime(first.depart!)}, over the hills${junction ? ` and ${junction.name}` : ''} to ${last.name}${loaded ? '' : ', the fishing harbour'}, not stopping on the way, due ${railwayTime(last.arrive!)}. ` +
        (loaded ? "It's fast for a goods, and nothing's to hold it up: it's for the morning's markets." : 'The vans are wanted there for the catch.'),
    };
  };
  /**
   * A mineral trip as a turn: out with the staff, swap the wagons at the works's exchange sidings by running round,
   * and back tender first with what was waiting there.
   */
  const trip = (t: TimetabledTrain): Duty => {
    const base = turn(t);
    const m = network.minerals.find((x) => x.description === t.route)!;
    const works = network.places.find((p) => p.kind === 'works' && p.branch === m.name)!;
    const depot = t.calls[0]!.name;
    const back = t.calls.at(-1)!;
    const brought = t.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender').map((c) => c.label);
    const waiting = mineralSidingsSpec(network, m, day, t.enters.time).waiting.map((w) => w.label);
    const away = tripWaiting(network, m, day, t)[0]!;
    const brings = t.formation.find((c) => c.for)!.cargo;
    const wagons = brought.length - 1;
    const loaded = t.formation.some((c) => c.for && c.load > 0);
    const engine = t.formation.find((c) => c.spec.traction)!;
    const x = t.calls.find((c) => c.work.some((w) => w.type === 'exchange'))!;
    const { west, road3, east } = m.exchange;
    return {
      ...base,
      summary:
        `${engine.label} (${engine.spec.name}), ${wagons} ${brings === 'ore' || brings === 'stone' ? (loaded ? 'hoppers of iron ore and limestone' : 'empties') : brings === 'steel' ? 'empty bolster wagons' : loaded ? 'wagons of coal' : 'empties'} and a van made up in the headshunt at ${depot}, the goods depot. Whistle at the exit signal for the road out. ` +
        `Out along the main to ${m.junction}, where the signalman hands you the staff for the branch, and up it to ${m.name}: due ${railwayTime(x.arrive!)}. ` +
        `Stand on Road 1 of the exchange sidings and uncouple behind the engine. Run forward on to the works line clear of the far points, and throw them (${east}, key 3). ` +
        `Come back along Road 2, with ${road3} normal (key 2) and ${west} reversed (key 1), out on to the single line clear of ${west}. ` +
        `Then reverse ${road3} (key 2) and go forward into Road 3 on to the ${waiting.length - 1} wagons waiting${away.cargo === 'steel' ? ', loaded with steel' : ''}. ` +
        `Couple up, and at ${railwayTime(x.depart!)} bring them back tender first, giving up the staff at the junction, to stand on the Up main at ${depot} short of the crossover, due ${railwayTime(back.arrive!)}: the yard's pilot takes them in from there.`,
      tasks: [
        { text: `Leave your wagons and van on Road 1 at ${m.name}`, check: { type: 'stand', labels: brought, segments: [roadOf(works, 'Road 1').at.seg], detached: true }, call: works.id },
        { text: `Couple on to the wagons waiting in Road 3`, check: { type: 'coupled', labels: waiting }, call: works.id },
      ],
      destinations: Object.fromEntries([...brought.map((l) => [l, `${m.name}, Road 1`]), ...waiting.map((l) => [l, depot])]),
      rearFrom: { [works.id]: waiting.at(-1)! },
    };
  };
  /**
   * Out to the branch's far town and home again: the train down, and the next
   * one up, on the same coaches, the engine having run round them.
   */
  const outAndHome = (out: TimetabledTrain, back: TimetabledTrain): Duty => {
    const base = turn(out);
    const branch = network.branches.find((b) => network.places.some((p) => p.id === out.calls.at(-1)!.place && p.branch === b.name))!;
    const end = out.calls.at(-1)!;
    const away = back.calls[0]!.depart!;
    const home = back.calls.at(-1)!;
    const engine = out.formation.find((c) => c.spec.traction)!;
    const tender = out.formation.some((c) => c.spec.kind === 'tender');
    const coaches = out.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender').map((c) => c.label);
    const i = network.branches.indexOf(branch);
    const summit = network.terrain.dales[i]?.dale.plan.name;
    const calls = [...out.calls.slice(0, -1), { ...end, depart: away, work: [{ type: 'run-round' as const, crossovers: branch.crossovers }] }, ...back.calls.slice(1)];
    const km = Math.round((2 * (network.places.find((p) => p.id === end.place)!.chainage - network.places.find((p) => p.id === out.calls[0]!.place)!.chainage)) / 1000);
    const stops = out.calls.slice(1, -1).filter((c) => c.arrive !== undefined).map((c) => c.name);
    return {
      ...base,
      id: out.id.replace(/^D/, 'L'),
      title: `${out.name} and back`,
      summary:
        `${engine.label} (${engine.spec.name}), in the platform at ${out.calls[0]!.name}. The long turn: ${km} km, out over the hills${summit ? ` by ${summit} summit` : ''} to ${end.name} and home again, calling at ${stops.slice(0, -1).join(', ')}${stops.length > 1 ? ' and ' : ''}${stops.at(-1)} each way. ` +
        `Due at ${end.name} at ${railwayTime(end.arrive!)}. Uncouple there and draw forward past the release crossover, stopping at the water column. Set it to cross over (key 2), run back along the other platform and out beyond the throat crossover, set that (key 1), and come forward on to your coaches. ` +
        `Away again at ${railwayTime(away)} ${tender ? 'tender' : 'bunker'} first, over the throat crossover, and home at ${railwayTime(home.arrive!)}.`,
      train: { ...base.train!, name: `${out.name} and back`, calls },
      replaces: [out.id, back.id],
      tasks: [{ text: `Run round your train at ${end.name}`, check: { type: 'run-round', labels: coaches, next: coaches[0]! }, call: end.place }],
      destinations: {},
      rearFrom: { [end.place]: coaches.at(-1)! },
    };
  };
  /**
   * The length of the region: out to the branch's far town, and the engine
   * having run round, on from there with the same coaches as a train across
   * the country, to the main by the last town and the last station on it.
   */
  const throughRegion = (out: TimetabledTrain, on: TimetabledTrain, meanwhile: TimetabledTrain | undefined): Duty => {
    const base = outAndHome(out, on);
    const x = network.crossCountry!;
    const end = out.calls.at(-1)!;
    const last = on.calls.at(-1)!;
    const engine = out.formation.find((c) => c.spec.traction)!;
    const at = (id: string) => network.places.find((p) => p.id === id)!.chainage;
    const join = on.calls.find((c) => c.name === x.junctions.main)!;
    const off = on.calls.find((c) => c.name === x.junctions.branch)!;
    const km = Math.round((2 * at(end.place) - at(out.calls[0]!.place) - at(off.place) + x.length + at(last.place) - at(join.place)) / 1000);
    const summit = network.terrain.dales[network.branches.findIndex((b) => b.name === network.places.find((p) => p.id === end.place)!.branch)]?.dale.plan.name;
    const name = `${out.name} and ${last.name}`;
    const tender = out.formation.some((c) => c.spec.kind === 'tender');
    return {
      ...base,
      id: out.id.replace(/^DB/, 'RX'),
      title: name,
      summary:
        `${engine.label} (${engine.spec.name}), in the platform at ${out.calls[0]!.name}. The length of the region, ${km} km: out over the hills${summit ? ` by ${summit} summit` : ''} to ${end.name}, and on across the country to the far end of the main line. ` +
        `Due at ${end.name} at ${railwayTime(end.arrive!)}. Uncouple there and draw forward past the release crossover, stopping at the water column: there's time to fill her. Set it to cross over (key 2), run back along the other platform and out beyond the throat crossover, set that (key 1), and come forward on to your coaches. ` +
        (meanwhile ? `The ${railwayTime(meanwhile.calls[0]!.depart!)} goes from the other platform meanwhile: be round before it comes in, about ${railwayTime(meanwhile.enters.time)}, or wait till it's gone, and set the throat crossover over again for the road out. ` : '') +
        `Away at ${railwayTime(on.calls[0]!.depart!)} ${tender ? 'tender' : 'bunker'} first, off the branch at ${x.junctions.branch}, calling at ${x.stations.map((s) => s.name).join(' and ')}, on to the main at ${x.junctions.main}, and due at ${last.name} at ${railwayTime(last.arrive!)}.`,
      train: { ...base.train!, name, calls: base.train!.calls.map((c) => ({ ...c, work: c.work.map((w) => (w.type === 'run-round' ? { ...w, route: x.description } : w)) })) },
    };
  };
  /**
   * The wakes week excursion, there and back: taken over by the last large
   * town, run to the sea, its coaches put away in the carriage roads and the
   * engine on shed; and home of an evening, the engine turned.
   */
  const excursion = (out: TimetabledTrain, back: TimetabledTrain): Duty => {
    const { track, terminus } = network;
    const throat = terminus.throat!;
    const base = turn(out);
    const engine = out.formation.find((c) => c.spec.traction)!;
    const coaches = out.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender').map((c) => c.label);
    const i = out.calls.findIndex((c) => c.arrive !== undefined);
    const from = out.calls[i]!;
    const sea = out.calls.at(-1)!;
    const away = back.calls[0]!.depart!;
    const j = back.calls.findIndex((c) => c.place === from.place);
    const { depart: _, ...home } = back.calls[j]!;
    const length = out.formation.reduce((s, c) => s + c.spec.lengthOverBuffers + c.spec.couplingSlack / 2, 0);
    const rear = track.move({ ...from.at!, dir: (-from.at!.dir) as 1 | -1 }, length).position;
    const [crossover, toe, fan, far, shed] = [throat.crossover.down, throat.carriages.toe, throat.carriages.fan, throat.carriages.far, throat.shed.toe];
    const shedRoads = track.segments.filter((s) => /^Shed road \d$/.test(s.name ?? '')).map((s) => s.id);
    const km = Math.round((2 * network.places.find((p) => p.id === from.place)!.chainage) / 1000);
    // From the mill town's own stations, calling at each, or taken over from another crew on the way.
    const fill = out.calls.slice(i + 1, -1).filter((c) => c.arrive !== undefined).map((c) => c.name);
    const fromMills = network.towns.at(-1)!.kind === 'mill';
    const start = fromMills
      ? `She's stood in the platform at ${from.name}, the first of them getting in: away at ${railwayTime(from.depart!)}${fill.length ? `, calling at ${fill.join(' and ')} for the rest,` : ''} and then non-stop over the hills and along the sea to ${sea.name}, due ${railwayTime(sea.arrive!)}. `
      : `You take her over from the mill towns' crew in the platform at ${from.name}, away at ${railwayTime(from.depart!)}, and run non-stop to ${sea.name}, due ${railwayTime(sea.arrive!)}. `;
    const name = `The ${railwayTime(from.depart!)} wakes week excursion, ${from.name} to ${sea.name} and back`;
    return {
      ...base,
      id: `EX${railwayTime(from.depart!).replace('.', '')}`,
      title: name,
      summary:
        `${engine.label} (${engine.spec.name}) and ${coaches.length} coaches of mill workers and their families, off for the day to the sea: ${km} km there and back. ${start}` +
        `There, with the passengers off, set back out of the platform over the crossover (${crossover}, key 1) and by ${toe} (key 2) into Carriage road 1 (${fan} normal, key 3), all the coaches clear of ${fan}. Uncouple behind the engine, and draw forward over the crossover on to the Up line clear of it; put it straight, set ${shed} (key 5), and set back on to the shed. The station's man won't move the points in front of a train: wait for it. ` +
        `She'll be coaled, watered and turned there, and you can rest till she's wanted. Then come out clear of the crossover, over it again, and through Carriage road 2 (${fan} reversed, key 3) to the headshunt beyond. Reverse ${far} (key 4), set back on to your coaches, couple up, and push them back by Carriage road 1 into the Down platform, with the crossover put straight. ` +
        `Put ${toe} straight behind you, and away home at ${railwayTime(away)}, ${fromMills ? `setting down at each of the mill town's stations, the last of them at ${home.name}` : `to be handed over at ${home.name}`} at ${railwayTime(home.arrive!)}.`,
      bookOn: from.depart! - 5 * 60,
      train: {
        ...base.train!,
        name,
        enters: { at: { ...rear, dir: from.at!.dir }, time: from.depart! - 5 * 60, place: from.place },
        calls: [{ place: from.place, name: from.name, at: from.at!, depart: from.depart!, work: [] }, ...out.calls.slice(i + 1, -1), { ...sea, depart: away, work: [{ type: 'carriages', throat }] }, ...back.calls.slice(1, j), home],
      },
      replaces: [out.id, back.id],
      tasks: [
        { text: `Put your coaches away in Carriage road 1, and uncouple`, check: { type: 'stand', labels: coaches, segments: [throat.roads.one], detached: true }, call: sea.place },
        { text: 'The engine on shed, to be coaled, watered and turned', check: { type: 'engine', segments: shedRoads }, call: sea.place },
        { text: 'Run round by Carriage road 2, and couple on to the far end of your coaches', check: { type: 'run-round', labels: coaches, next: coaches[0]! }, call: sea.place },
        { text: `Push them back into the Down platform, for ${railwayTime(away)}`, check: { type: 'stand', labels: coaches, segments: [throat.platform.down], detached: false }, call: sea.place },
      ],
      destinations: {},
      rearFrom: { [sea.place]: coaches.at(-1)! },
    };
  };
  /**
   * The docks's goods as a turn: set back off the main to the empty quay,
   * its wagons left for the cranes, and the loaded ones off the other quay
   * taken on to the depot. (The day begins with those on the north one.)
   */
  const dockGoods = (t: TimetabledTrain): Duty => {
    const base = turn(t);
    if (!hasDocks(network)) throw new Error('No docks for a goods to work');
    const { docks } = network;
    const [p2, p3, p4] = dockPoints(network);
    const i = t.calls.findIndex((c) => c.work.some((w) => w.type === 'quays'));
    const call = t.calls[i]!;
    const back = t.calls.at(-1)!;
    const depot = back.name.replace(/ \(into the yard\)$/, '');
    const engine = t.formation.find((c) => c.spec.traction)!;
    const brought = t.formation.filter((c) => !c.spec.traction && c.spec.kind !== 'tender').map((c) => c.label);
    const waiting = dockWaiting(network).map((c) => c.label);
    return {
      ...base,
      ...(atNight(t.enters.time) ? { night: true } : {}),
      summary:
        `${engine.label} (${engine.spec.name}), made up at ${t.calls[0]!.name}, the marshalling yard, with ${brought.length - 1} wagons for the ships and a van, ${OUT_OVER}. ` +
        `It's a short run on the Up main to ${docks.name} Docks, due ${railwayTime(call.arrive!)}. Draw on past the dock connection till your van's beyond the disc, and whistle there. Set ${p2} normal (key 1) and ${p3} reversed (key 2), and set the train back down to the South quay, well along under the cranes. ` +
        `Uncouple behind the engine and come forward clear of ${p2}, but not past the dock exit signal. Reverse ${p2} (key 1), with ${p4} normal (key 3), and set back on to the ${waiting.length - 1} wagons and van waiting on the North quay. ` +
        `Couple up, draw up to the exit signal and whistle there: you're booked out on to the main at ${railwayTime(call.depart!)}. Take them on to ${depot}, the goods depot, and stand on the Up main there short of the crossover, due ${railwayTime(back.arrive!)}: the yard's pilot takes them in.`,
      tasks: [
        { text: `Leave your wagons and van on the South quay at ${docks.name} Docks`, check: { type: 'stand', labels: brought, segments: [docks.quays.south], detached: true }, call: call.place },
        { text: 'Couple on to the wagons waiting on the North quay', check: { type: 'coupled', labels: waiting }, call: call.place },
      ],
      destinations: Object.fromEntries([...brought.map((l) => [l, `${docks.name} Docks, South quay`]), ...waiting.map((l) => [l, depot])]),
      // (The van's the far end of what's waiting, by the buffers.)
      rearFrom: { [call.place]: waiting[0]! },
    };
  };
  const engineOf = (t: TimetabledTrain) => t.formation.find((c) => c.spec.traction)!.label;
  const tank = (t: TimetabledTrain) => !t.formation.some((c) => c.spec.kind === 'tender');
  const longTurns = LONG_TURNS.flatMap((after) => {
    const ways = day.flatMap((out) => {
      if (!out.id.startsWith('DB') || out.calls[0]!.depart! < after) return [];
      const back = day.find((t) => t.id.startsWith('UB') && t.calls[0]!.place === out.calls.at(-1)!.place && t.calls[0]!.depart! >= out.calls.at(-1)!.arrive! + RUN_ROUND_TIME);
      if (!back) return [];
      // Nothing else away from there meanwhile (the fish, say): the engine runs round by the road it would stand on.
      const [arrive, away] = [out.calls.at(-1)!.arrive!, back.calls[0]!.depart!];
      // Nor in to there: there's a train in each platform.
      const other = day.some(
        (t) => t !== back && t !== out && ((t.calls[0]!.place === back.calls[0]!.place && t.calls[0]!.depart! > arrive && t.calls[0]!.depart! <= away) || (t.calls.at(-1)!.place === back.calls[0]!.place && t.calls.at(-1)!.arrive! > arrive && t.calls.at(-1)!.arrive! <= away)),
      );
      return other ? [] : [{ out, back }];
    });
    // A tank engine's, which runs as well either way, if there's one not long after.
    const first = ways.slice(0, 4).find((w) => tank(w.out)) ?? ways[0];
    return first ? [first] : [];
  })
    // (With few trains running, the day's and the evening's may be the same.)
    .filter((w, i, all) => all.findIndex((x) => x.out === w.out) === i)
    .map((w) => outAndHome(w.out, w.back));
  const regionWays = day.flatMap((on) => {
    if (!network.crossCountry || on.route !== network.crossCountry.description || !on.enters.place || on.calls[0]!.depart! < REGION_AFTER) return [];
    const [here, away] = [on.calls[0]!.place, on.calls[0]!.depart!];
    return day.flatMap((out) => {
      const arrive = out.calls.at(-1)!.arrive!;
      if (!out.id.startsWith('DB') || out.calls.at(-1)!.place !== here || arrive + RUN_ROUND_TIME > away || arrive + REGION_WAIT < away) return [];
      // (What this engine would have gone home with doesn't run.)
      const others = day.filter((t) => t !== on && t !== out && engineOf(t) !== engineOf(out));
      // Nothing else in meanwhile: the coaches stand where it would. One may go from the other platform, with time to run round.
      if (others.some((t) => t.calls.at(-1)!.place === here && t.calls.at(-1)!.arrive! > arrive && t.calls.at(-1)!.arrive! <= away)) return [];
      const leaving = others.filter((t) => t.calls[0]!.place === here && t.calls[0]!.depart! > arrive && t.calls[0]!.depart! <= away);
      if (leaving.length > 1 || leaving.some((t) => t.calls[0]!.depart! + REGION_AFTER_OTHER > away)) return [];
      return [{ out, on, meanwhile: leaving[0] }];
    });
  });
  const region = regionWays.find((w) => tank(w.out)) ?? regionWays[0];
  if (region) longTurns.push(throughRegion(region.out, region.on, region.meanwhile));
  // The first trip after six in the morning, and the first after one in the afternoon, to another works if there's one.
  const trips = day.filter((t) => t.kind === 'mineral');
  const morning = trips.find((t) => t.calls[0]!.depart! >= 6 * 3600);
  const afternoon = trips.filter((t) => t.calls[0]!.depart! >= 13 * 3600).sort((a, b) => Number(a.route === morning?.route) - Number(b.route === morning?.route))[0];
  const tripTurns = [...new Set([morning, afternoon])].flatMap((t) => (t ? [trip(t)] : []));
  const trains = TRAIN_TURNS.flatMap(([kind, after]) => day.find((x) => x.id.startsWith(kind) && (x.calls[0]?.depart ?? x.enters.time) >= after) ?? []).map((t) => turn(t));
  // The night's goods, from the evening round past midnight. An Up goods that waits in a yard on the way goes in over
  // the crossover and engine first, which the signalman only works for the timetable's own drivers: not offered.
  const refuges = (t: TimetabledTrain) => t.calls.some((c) => c.work.some((w) => w.type === 'refuge') && c.arrive !== undefined && c.depart !== undefined);
  const goods = day
    // Nor a through goods: in to the marshalling yard, it's put on a reception road and its engine off by the computer's moves;
    // nor a trip out of there to the depot, which sets back out on to the Down main to cross over.
    .filter((t) => t.kind === 'goods' && atNight(t.enters.time) && !(t.id.startsWith('U') && refuges(t)) && !t.id.startsWith('DC') && !t.id.startsWith('UT') && !t.id.startsWith('UM') && !t.id.startsWith('UQ') && !trains.some((d) => d.id === t.id))
    .sort((a, b) => ((a.enters.time + 24 * 3600 - NIGHT.from) % (24 * 3600)) - ((b.enters.time + 24 * 3600 - NIGHT.from) % (24 * 3600)))
    .map((t) => ({ ...turn(t, true), night: true }));
  // A fishing harbour's: the empty vans out to it in the morning, and the catch away of an evening.
  const vans = day.filter((t) => /^[DU][FVK]\d/.test(t.id));
  const ownYard = (t: TimetabledTrain) => t.calls.some((c) => c.work.some((w) => w.type === 'refuge'));
  // (By the sea they're the ports' own yards': the first each way, and the first of the farms' trains of each kind.)
  // A port's with a siding down to its quay, if there's one, sooner than another's.
  const byQuay = (t: TimetabledTrain) => t.slow !== undefined;
  // (One of those that waits in a yard on the way goes in over the crossover, which only the timetable's own drivers do.)
  const waits = (t: TimetabledTrain) => byQuay(t) && refuges(t);
  const firstOf = (t: TimetabledTrain) => {
    const kind = vans.filter((o) => o.id.slice(0, 2) === t.id.slice(0, 2) && !waits(o));
    return (kind.find(byQuay) ?? kind[0]) === t;
  };
  const fish = vans.filter((t) => (!(ownYard(t) || byQuay(t)) || firstOf(t)) && !waits(t)).map((t) => (byQuay(t) ? quayTurn(t) : ownYard(t) ? perishableTurn(t) : fishTurn(t)));
  const works = network.minerals.flatMap((m) => worksTurns(network, m));
  // The docks: the first goods of the morning down to the quays, or whichever there is; and a shift there.
  const dockDay = day.filter((t) => t.id.startsWith('UQ'));
  const toDocks = dockDay.find((t) => !atNight(t.enters.time) && t.enters.time >= 6 * 3600) ?? dockDay[0];
  const docks = [...(toDocks ? [dockGoods(toDocks)] : []), ...(hasDocks(network) ? dockShifts(network, dockDay) : [])];
  const [toTheSea, backAgain] = ['UW', 'DW'].map((kind) => day.find((t) => t.id.startsWith(kind)));
  const wakes = toTheSea && backAgain && network.terminus.throat ? [excursion(toTheSea, backAgain)] : [];
  const failed = breakdown(network, day, depotTimes().map(([t]) => t));
  return [pilot, ...trains, ...wakes, ...fish.filter((d) => !d.night), ...marshallingPilot(network, day), ...tripTurns, ...works.filter((d) => !d.night), ...docks.filter((d) => !d.night), ...longTurns, ...(failed ? [failed] : []), nightPilot, ...works.filter((d) => d.night), ...docks.filter((d) => d.night), ...fish.filter((d) => d.night), ...goods];
}

/** What a works's own wagons are called, by what's in them; and what's done with it, where they're taken. */
const RAKE_NAMES: Partial<Record<Cargo, { wagons: string; emptied: string }>> = {
  coal: { wagons: 'wagons of coal', emptied: "they're emptied for washing" },
  dirt: { wagons: 'wagons of dirt', emptied: "they're emptied over the tip" },
  ash: { wagons: 'wagons of ash', emptied: "they're emptied over the tip" },
  iron: { wagons: 'ladles of molten iron', emptied: "they're charged into the steel furnaces" },
  slag: { wagons: 'ladles of slag', emptied: "they're tipped one by one down the bank" },
  ingots: { wagons: 'casting cars', emptied: 'the ingots are drawn for the soaking pits' },
};
/** A turn takes this many of a line's rakes, the first of them. */
const WORKS_ROUND = 2;

/**
 * A shift on the engine of each of a large works's own railways: its rakes
 * taken one at a time to be emptied, and put back to be filled. The iron
 * and slag of a steelworks by night too, when they light up the sky.
 */
function worksTurns(network: Network, m: NetworkMineral): Duty[] {
  return internalRailwaySpecs(m).flatMap((spec, line): Duty[] => {
    const keys = internalPoints(spec);
    const road = (name: string) => spec.roads.find((r) => r.name === name)!;
    const name = (r: InternalRoad) => ({ 'Washery coal': "the washery's coal road", 'Washery dirt': "the washery's dirt road", Tip: 'the tip', 'Ash tip': 'the ash tip', 'Slag tip': 'the slag tip' })[r.name] ?? (/ \d$/.test(r.name) ? r.name : `the ${r.name[0]!.toLowerCase()}${r.name.slice(1)}`);
    const lie = (r: InternalRoad) => r.points.map(([id, s]) => `${id} ${s === 'normal' ? 'normal' : 'reversed'}, key ${keys.indexOf(id) + 1}`).join('; ');
    const rakes = spec.rakes.slice(0, WORKS_ROUND);
    const home = road(spec.engineRoad);
    const { spec: engine, label } = internalEngine(network, m, line);
    const iron = rakes.some((r) => r.cargo === 'iron');
    const [id, what] = m.kind === 'colliery' ? ['pit', 'pit engine'] : m.kind === 'powerStation' ? ['ash', 'ash engine'] : iron ? ['iron', 'iron and slag engine'] : ['ingots', 'ingot engine'];
    const tasks: DutyTask[] = rakes.flatMap((r): DutyTask[] => {
      const names = RAKE_NAMES[r.cargo]!;
      return [
        { text: `The ${r.labels.length} ${names.wagons} from ${name(road(r.home))} to ${name(road(r.to))}, and wait while ${names.emptied}`, check: { type: 'stand', labels: r.labels, segments: trackOf(network.track, road(r.to)), detached: false, empty: true } },
        { text: `Put them back empty on ${name(road(r.home))}, to be filled`, check: { type: 'stand', labels: r.labels, segments: trackOf(network.track, road(r.home)), detached: true, empty: true } },
      ];
    });
    tasks.push({ text: `Stand the engine on ${name(home)}`, check: { type: 'engine', segments: trackOf(network.track, home) }, last: true });
    const duty: Duty = {
      id: `works-${id}`,
      title: `${m.name} ${what}`,
      summary:
        `${label} (${engine.name}), on ${name(home)}, on the works's own railway: no signals, and no other engine on it. All its roads are dead ends opening the same way, and every set of points is thrown by hand. ` +
        rakes.map((r, i) => `The ${r.labels.length} ${RAKE_NAMES[r.cargo]!.wagons} ${rakes.findIndex((x) => x.cargo === r.cargo) < i ? 'after them ' : ''}go from ${name(road(r.home))} (${lie(road(r.home))}) to ${name(road(r.to))} (${lie(road(r.to))}).`).join(' ') +
        ` Each time, set back on to them, couple up (X, behind the engine) and let off the hand brake on the one furthest from you (select it with the up and down arrow keys, or click it on the map, then H); draw out till you're just clear of the points, throw them, and push in. Stand there while they're emptied, then put them back where they came from and uncouple (Tab back to the engine, then X), to be filled. Go gently: the buffers are solid. Last, back to ${name(home)} (${lie(home)}), in her shed. There's a water column and a coal staithe just outside it.`,
      bookOn: 8 * 3600,
      engine: label,
      tasks,
      destinations: Object.fromEntries(rakes.flatMap((r) => r.labels.map((l) => [l, r.to]))),
      works: { name: m.name, line },
    };
    return iron ? [duty, { ...duty, id: `${duty.id}-night`, title: `${duty.title}, by night`, bookOn: 22 * 3600, night: true }] : [duty];
  });
}

/** The docks' hand points, in order from the main: to the north quay or the rest, to the south quay or the headshunt, and to the warehouse siding. */
export function dockPoints(network: WithDocks): [PointsId, PointsId, PointsId] {
  const { fan } = network.docks.working;
  return [fan, fan.replace(/2$/, '3'), fan.replace(/2$/, '4')];
}

/** A shift at the docks starts this long before a goods is due there, to have its wagons ready, s. */
const DOCK_SHIFT = 100 * 60;
/** The steamer on the South quay sails this long after it starts, s, her coal wanted aboard this long before. */
const SAILING = { berth: 3, after: 75 * 60, before: 10 * 60 };
/** When one can start by day. */
const DOCK_SHIFT_HOURS = { from: 6 * 3600, to: 17 * 3600, usual: 8 * 3600 };

/**
 * A shift on the dock company's engine: coal off the warehouse siding to be
 * lifted into the ships, the fish vans from behind it on to the goods that's
 * making up on the north quay, and the empties back. By day it's against the
 * clock if there's a goods to have it ready for; by night there's the light
 * of the ships and the cranes.
 */
function dockShifts(network: WithDocks, goods: TimetabledTrain[]): Duty[] {
  const { docks } = network;
  const { spec: engine, label } = dockEngine(network);
  const [p2, p3, p4] = dockPoints(network);
  const { coal, fish } = warehouseStock(docks);
  const waiting = dockWaiting(network).map((c) => c.label);
  const there = goods.map((t) => t.calls.find((c) => c.work.some((w) => w.type === 'quays'))!).map((c) => ({ arrive: c.arrive!, depart: c.depart! })).sort((a, b) => a.arrive - b.arrive);
  // Before a goods, the one before it away.
  const free = (from: GameTime) => there.every((c) => c.depart <= from || c.arrive >= from + DOCK_SHIFT);
  const starts = there.map((c) => c.arrive - DOCK_SHIFT).filter((t) => t >= DOCK_SHIFT_HOURS.from && t <= DOCK_SHIFT_HOURS.to && free(t));
  const hours = Array.from({ length: (DOCK_SHIFT_HOURS.to - DOCK_SHIFT_HOURS.usual) / 3600 + 1 }, (_, k) => DOCK_SHIFT_HOURS.usual + k * 3600);
  const day = starts[0] ?? hours.find(free) ?? DOCK_SHIFT_HOURS.usual;
  const steamer = docks.ships[SAILING.berth]!;
  const shift = (bookOn: GameTime): Duty => {
    const sails = bookOn + SAILING.after;
    const wanted = sails - SAILING.before;
    const next = there.find((c) => c.arrive >= bookOn && c.arrive <= bookOn + 4 * 3600);
    return {
      id: 'docks',
      title: `${docks.name} Docks engine`,
      summary:
        `${label} (${engine.name}), at the end of the headshunt between the quays, facing out, her water column beside her. The quays and the siding behind the warehouses are dead ends opening the same way, all on hand points. ` +
        `First the ${coal.length} wagons of coal at the near end of the warehouse siding (${p2} reversed, key 1; ${p4} reversed, key 3), to the South quay (${p2} normal, key 1; ${p3} reversed, key 2), well along under the cranes: uncouple and come away, and they'll be emptied into the ships, a quarter of an hour's work or more. They're to be empty by ${railwayTime(wanted)}: the ${shipName(steamer)}, the steamer further along that quay, is waiting for coal and sails at ${railwayTime(sails)}. She'll wait a little past her time, but not for long. ` +
        `Meanwhile fetch the ${fish.length} fish vans from further down the warehouse siding, and put them on the front of the wagons waiting on the North quay (${p2} reversed, key 1; ${p4} normal, key 3), coupled to them, to be loaded. Then the empty coal wagons back to the warehouse siding, and the engine home to the headshunt (${p2} normal, key 1; ${p3} normal, key 2). ` +
        `Each time, set back on to the wagons, couple up (X, behind the engine), and let off the hand brake on the one that has it pinned down (select it with the up and down arrow keys, or click it on the map, then H). Draw out clear of the points before you throw them, but not past the dock exit signal. ` +
        (next ? `The goods is due at ${railwayTime(next.arrive)} for what's on the North quay, and sets back into the South: have that empty, and be out of the way in the headshunt, or it'll be sent on without.` : `There's no goods due while you're on.`),
      bookOn,
      engine: label,
      tasks: [
        { text: `The ${coal.length} wagons of coal to the South quay, and wait while the cranes empty them, by ${railwayTime(wanted)} for the ${shipName(steamer)} to sail`, check: { type: 'stand', labels: coal, segments: [docks.quays.south], detached: true, empty: true }, by: wanted },
        { text: `The ${fish.length} fish vans to the North quay, coupled on to the wagons waiting there`, check: { type: 'stand', labels: fish, segments: [docks.quays.north], detached: true, on: waiting[0]! } },
        { text: 'The empty coal wagons back to the warehouse siding', check: { type: 'stand', labels: coal, segments: [docks.quays.warehouse], detached: true, empty: true } },
        { text: 'Stand the engine in the headshunt', check: { type: 'engine', segments: [docks.quays.headshunt] }, last: true },
      ],
      destinations: Object.fromEntries([...coal.map((l) => [l, 'South quay, then back']), ...fish.map((l) => [l, 'North quay'])]),
      docks: true,
      sailing: { berth: SAILING.berth, at: sails },
    };
  };
  return [shift(day), { ...shift(22 * 3600), id: 'docks-night', title: `${docks.name} Docks engine, by night`, night: true }];
}

/** The marshalling yard's pilot is on duty this long after a through goods is in, s: it's been put on a reception road. */
const SORTING_AFTER = 20 * 60;

/**
 * The marshalling yard's pilot, if there's a marshalling yard: booked on
 * once the day's first through goods after eight has been put on a
 * reception road, its engine gone, to sort it into the fan, each cut to the
 * road for its yard and the van to the vans' road.
 */
function marshallingPilot(network: Network, day: TimetabledTrain[]): Duty[] {
  const i = network.yards.findIndex((y) => y.kind === 'marshalling');
  const yard = network.yards[i];
  if (!yard) return [];
  const inAt = (t: TimetabledTrain) => t.calls.at(-1)!.arrive!;
  const through = day.filter((t) => t.id.startsWith('UT')).sort((a, b) => inAt(a) - inAt(b));
  const t = through.find((x) => inAt(x) >= 8 * 3600) ?? through[0];
  if (!t) return [];
  const yardName = `${yard.name} Sidings`;
  const roads = marshallingRoads(network);
  const nameOf = new Map(network.places.map((p) => [p.id, p.name]));
  const forRoad = new Map<number, string[]>();
  for (const c of t.formation) if (c.sortTo !== undefined) forRoad.set(c.sortTo, [...(forRoad.get(c.sortTo) ?? []), c.label]);
  const placeOf = new Map([...roads.place].map(([place, road]) => [road, nameOf.get(place)!]));
  const what = (k: number, n: number) => (k === roads.vans ? 'the van' : k === roads.other ? `the ${n === 1 ? 'wagon' : `${n} wagons`} for further afield` : `the ${n === 1 ? 'wagon' : `${n} wagons`} for ${placeOf.get(k)}`);
  const tasks: DutyTask[] = [...forRoad]
    .sort(([a], [b]) => a - b)
    .map(([k, labels]) => ({ text: `${what(k, labels.length)[0]!.toUpperCase()}${what(k, labels.length).slice(1)} on to Road ${k}`, check: { type: 'stand', labels, segments: [yard.layout.roadSegments[k - 1]!], detached: true } }));
  const destinations = Object.fromEntries([...forRoad].flatMap(([k, labels]) => labels.map((l) => [l, `${yardName}, Road ${k}`])));
  const wagons = t.formation.filter((c) => c.sortTo !== undefined && c.sortTo !== roads.vans).length;
  return [
    {
      id: 'marshalling-pilot',
      title: `${yardName} pilot`,
      summary:
        `At the buffer end of the shunting neck. The ${t.name.split(' ')[0]} through goods is in on Road 1 with ${wagons} wagons and its van, its engine gone: sort it into the fan. ` +
        `Run out on to it (hand points 0, then the ladder's L1–L9 on keys 1–9), draw it back over the neck clear of the ladder, and push it back in, leaving the cut at the far end on the road it's labelled for each time and drawing the rest back again. ` +
        `Roads 1 and ${RECEPTION_ROADS} are the reception roads: keep them clear.`,
      bookOn: inAt(t) + SORTING_AFTER,
      engine: pilotLabel(i - 1, network.company),
      engines: pilotEngines(pilotLabel(i - 1, network.company), network.seed + 31, network.company),
      tasks,
      destinations,
      sorting: { yard: yardName, train: t.id, road: yard.layout.roadSegments[0]! },
    },
  ];
}

/** The turn taken with the engine found cold: book on earlier, and get her ready first. */
export function withPreparation(duty: Duty, engine: { workingPressure: number; grateScale: number }): Duty {
  const prep: DutyTask[] = [
    { text: 'Build up the fire', check: { type: 'fire', mass: 150 * engine.grateScale }, preparation: true },
    { text: 'Raise steam to within 15 lb of the red line', check: { type: 'steam', pressure: engine.workingPressure - 15 * PSI }, preparation: true },
    { text: 'Get the water to half a glass', check: { type: 'glass', level: 0.5 }, preparation: true },
    { text: 'Fill the tanks at a water column', check: { type: 'tanks', fraction: 0.95 }, preparation: true },
  ];
  return { ...duty, bookOn: duty.bookOn - PREPARATION_TIME, tasks: [...prep, ...duty.tasks], summary: `${duty.summary} Book on at ${railwayTime(duty.bookOn - PREPARATION_TIME)} to prepare her.` };
}

/** The turn taken with one of the engines it's offered with: the usual one if there's none by that id. */
export function withEngine(duty: Duty, id: string | null): Duty {
  const engine = duty.engines?.find((e) => e.id === id) ?? duty.engines?.[0];
  return engine ? { ...duty, engine: engine.label, engines: [engine] } : duty;
}
