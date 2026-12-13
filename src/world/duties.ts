import { PSI, railwayTime, type Duty, type DutyTask, type GameTime, type TimetabledTrain } from '../sim';
import type { Network } from './network';

/**
 * The turns of duty on offer: the yard pilot at the first yard, and five
 * trains out of the day's timetable: a stopper each way, the Down express
 * the length of the line, a branch train, and the pick-up goods, putting off
 * wagons at every yard on the way. Then the night turns: the yard pilot
 * again, and the goods that run from the evening to the small hours. Each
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
  // The first Down goods of the day.
  ['DG', 6 * 3600],
];

/** Night, for the goods turns: dark from start to finish, or nearly. */
const NIGHT = { from: 20 * 3600, to: 5 * 3600 };
const atNight = (t: GameTime) => t >= NIGHT.from || t < NIGHT.to;

export function playerDuties(network: Network, day: TimetabledTrain[]): Duty[] {
  const home = network.yards[0]!;
  const yardName = `${home.name} Sidings`;
  const road = (n: number) => home.layout.roadSegments[n - 1]!;
  const road3 = ['Hulme Gas Works 9', 'Irwell Chemical 33', 'Pendlebury Coal 270'];
  const cattle = ['LMS 14402', 'LMS 14517'];
  const pilot: Duty = {
    id: 'pilot',
    title: `${yardName} pilot`,
    summary: `Jinty LMS 7456, on the headshunt. Put Road 3's three wagons with the coal on Road 2 (one has its brake pinned down), then get the two cattle wagons out of Road 1 and stand them on Road 3.`,
    bookOn: 13 * 3600,
    engine: 'LMS 7456',
    tasks: [
      { text: `Road 3's wagons on to Road 2`, check: { type: 'stand', labels: road3, segments: [road(2)], detached: true } },
      { text: 'The cattle wagons from Road 1 on to Road 3', check: { type: 'stand', labels: cattle, segments: [road(3)], detached: true } },
    ],
    destinations: Object.fromEntries([...road3.map((l) => [l, `${yardName}, Road 2`]), ...cattle.map((l) => [l, `${yardName}, Road 3`])]),
  };

  const nightPilot: Duty = { ...pilot, id: 'pilot-night', title: `${yardName} night pilot`, summary: `The yard pilot's work in the dark, by the yard lamps. ${pilot.summary}`, bookOn: 22 * 3600, night: true };

  /** A train as a turn; `brief` leaves out how the yards are worked, told once for the day's goods. */
  const turn = (t: TimetabledTrain, brief = false): Duty => {
    const engine = t.formation.find((c) => c.spec.traction)!;
    const first = t.calls.find((c) => c.depart !== undefined);
    const isRefuge = (c: (typeof t.calls)[number]) => c.work.some((w) => w.type === 'refuge');
    const stops = t.calls.filter((c) => c.arrive !== undefined && !isRefuge(c) && !(t.enters.place && c === t.calls[0])).map((c) => c.name);
    const refuges = t.calls.filter(isRefuge).map((c) => `${c.name.replace(/ \(into the yard\)$/, '')} (${railwayTime(c.arrive!)} to ${railwayTime(c.depart!)})`);
    const length = Math.round(network.length / 100) / 10;
    // The goods's work at each yard: the wagons labelled for it, put off on any of its roads.
    const tasks: DutyTask[] = [];
    const destinations: Record<string, string> = {};
    if (t.kind === 'goods') {
      for (const c of t.calls) {
        const wagons = t.formation.filter((v) => v.for === c.place).map((v) => v.label);
        const yard = network.yards.find((y) => `${y.name} Sidings` === c.name);
        if (!wagons.length || !yard) continue;
        // On its headshunt or any road: the yard pilot sorts them.
        const segments = [...yard.layout.roadSegments, yard.layout.headshunt];
        tasks.push({ text: `Put off the ${wagons.length} wagons for ${c.name} in the yard`, check: { type: 'stand', labels: wagons, segments, detached: true }, call: c.place });
        for (const w of wagons) destinations[w] = c.name;
      }
    }
    const starts = t.enters.place ? `in the platform at ${t.calls[0]!.name}` : 'coming on from the east';
    // A branch train's route is the signalman's business: he'll set it from the description.
    const junction = t.route === 'branch' ? t.calls.find((c) => c.pass !== undefined) : undefined;
    const via = junction ? ` Over ${junction.name} on to the branch.` : '';
    const wagons = t.formation.filter((v) => v.for).length;
    const what =
      t.kind === 'goods' && !tasks.length
        ? `${wagons} wagons for ${t.calls.at(-1)!.name}, straight through past the yards.`
        : t.kind === 'goods' && brief
          ? `Calls at ${stops.slice(0, -1).join(', ')} and ${stops.at(-1)} to put off ${wagons} wagons, worked as the pick-up goods is by day.${refuges.length ? ` Booked into the yard out of the way at ${refuges.join(' and ')}.` : ''}`
          : t.kind === 'goods'
        ? `Calls at ${stops.slice(0, -1).join(', ')} and ${stops.at(-1)}, standing on the main short of each yard's points. Uncouple behind the wagons for the yard (next to the engine), draw them forward past the disc, whistle, and set them back into the yard's headshunt (hand points 0). Then whistle at the exit signal, come out on to the main, and set back on to your train.${
            refuges.length
              ? ` Booked into the yard out of the way of faster trains at ${refuges.join(' and ')}: once your train's made up, draw on beyond the points, whistle at the disc, and set the whole train back into the headshunt (hand points 0) till the engine's past the exit signal. Whistle there at your time to come out.`
              : ''
          }`
        : t.kind === 'express'
          ? `Non-stop the length of the line, ${length} km, through ${network.towns.slice(1).map((x) => x.name).join(' and ')}.`
          : stops.length > 1
            ? `Calls at ${stops.slice(0, -1).join(', ')} and ${stops.at(-1)}.`
            : 'Non-stop.';
    const duty: Duty = {
      id: t.id,
      title: t.name,
      summary: `${engine.label} (${engine.spec.name}), ${starts}. ${what}${via}`,
      // In time to look round the engine before the right away.
      bookOn: t.enters.place && first?.depart !== undefined ? first.depart - 5 * 60 : t.enters.time - 60,
      engine: engine.label,
      train: { ...t, crew: 'player' },
      tasks,
      destinations,
    };
    return duty;
  };
  const trains = TRAIN_TURNS.flatMap(([kind, after]) => day.find((x) => x.id.startsWith(kind) && (x.calls[0]?.depart ?? x.enters.time) >= after) ?? []).map((t) => turn(t));
  // The night's goods, from the evening round past midnight. An Up goods that waits in a yard on the way goes in over
  // the crossover and engine first, which the signalman only works for the timetable's own drivers: not offered.
  const refuges = (t: TimetabledTrain) => t.calls.some((c) => c.work.some((w) => w.type === 'refuge'));
  const goods = day
    .filter((t) => t.kind === 'goods' && atNight(t.enters.time) && !(t.id.startsWith('U') && refuges(t)) && !trains.some((d) => d.id === t.id))
    .sort((a, b) => ((a.enters.time + 24 * 3600 - NIGHT.from) % (24 * 3600)) - ((b.enters.time + 24 * 3600 - NIGHT.from) % (24 * 3600)))
    .map((t) => ({ ...turn(t, true), night: true }));
  return [pilot, ...trains, nightPilot, ...goods];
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
