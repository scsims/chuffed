# Timetables and longer journeys

A design for giving the player a turn of duty to choose and work: a passenger
or goods train, run to time, calling where it should, and made up or broken up
in the yards along the way.

## What there is now

- **The player's engine** (`main.ts`) starts on a yard's headshunt. Rakes of
  wagons stand in the yards and on the quays. The player can couple and
  uncouple (C/X), set hand brakes (H) and load or empty wagons (L). Nothing
  asks them to do anything in particular.
- **Other trains** come from `Traffic`. Each `ServiceRoute` is a start
  position, a list of `Stop`s (where the front should stand, and for how long)
  and a fixed interval. A `Driver` runs each train: line speed, signals,
  stops, trains ahead, buffers.
- **Signal boxes** give a route when an engine whistles at a signal, or when a
  train comes on the approach track circuit.

So nearly all the parts exist. What's missing is a plan that ties them
together: which train, when, what it's made of, and where it goes.

## The ideas

### A working timetable

In the period, the railway ran to a Working Time Table (WTT), not the public
one. It listed every train, goods included, with:

- a **reporting number** or class letter;
- **times at every timing point**, "pass" times for places it runs through as
  well as arrival and departure times where it stops;
- the **engine diagram** it was worked by.

A game day is built the same way:

```ts
/** One train in the working timetable. */
interface TimetabledTrain {
  id: string;                 // '2P14', 'Class H 6.42 Stoneburn–Docks'
  kind: 'express' | 'stopping' | 'parcels' | 'goods' | 'mineral' | 'light-engine' | 'ecs';
  /** 1930s headcode (lamp positions on the engine), decided by kind. */
  headcode: Headcode;
  /** Where it starts and what it's made of there. */
  origin: { place: PlaceId; road: RoadRef; formation: Formation };
  calls: Call[];
  /** Who works it: the player, the computer, or either (offered to the player). */
  crew: 'player' | 'ai' | 'either';
}

interface Call {
  place: PlaceId;             // a station, yard, junction or other timing point
  arrive?: GameTime;          // missing at the origin, and at a place it passes
  depart?: GameTime;          // missing at the destination
  pass?: GameTime;            // a timing point it runs through
  /** Which platform or yard road, if it matters. */
  road?: RoadRef;
  /** What happens here: set down and pick up passengers, attach or detach vehicles, take water... */
  work: Work[];
}
```

`Call` is `Stop` grown up. `Stop` keeps its job (where the front should stand)
and becomes what a `Call` turns into once a road is known.

### Places

Today stations and yards are separate lists on the network. Timetables need
one name for each: a **`Place`** with an id, a name, a kind (station, yard,
junction, docks, shed) and the roads in it (platforms, yard roads, loops), each
with where the front of a train should stand on it. Timing points that aren't
stations (a junction, a box) are places too. The network generator already
knows all of these; it only needs to list them in one table.

### Formations

A formation is the train's vehicles, front to rear, behind the engine:

```ts
type Formation = Array<{ spec: VehicleSpec; label?: string; load?: number; for?: PlaceId }>;
```

`for` is a vehicle's **destination**, as on a wagon label or a coach's
destination board: the place it's to be detached at. That one field carries
most of the shunting game:

- a goods train is "make up a train for the Docks and Brackley, Docks wagons
  next to the engine";
- at a station the job is "detach the last two vans for Brackley";
- the **wagon label** shown when a vehicle is selected says where it's going,
  so the player can tell which ones to shunt where.

Formations use whatever `VehicleSpec`s exist. The locomotives and rolling
stock being added in the other session (4F, Royal Scot, vans, flats, brake
vans) slot straight in.

### Work at a call

```ts
type Work =
  | { type: 'passengers'; set: number; pick: number }      // dwell from numbers, not a fixed time
  | { type: 'parcels'; minutes: number }
  | { type: 'detach'; vehicles: 'rear' | 'front'; count: number; to: RoadRef }
  | { type: 'attach'; from: RoadRef; at: 'rear' | 'front' }
  | { type: 'water' }
  | { type: 'shunt'; task: ShuntTask }                     // a yard job, below
  | { type: 'run-round' };                                 // engine to the other end
```

For a player's train each piece is a **task**, checked by the game:

- *detach*: the named vehicles are uncoupled, standing on `to`, with a hand
  brake on;
- *attach*: they're coupled into the train and the brake is through
  (vacuum pipes joined, which today is implied by coupling);
- *run-round*: the engine has been uncoupled, has crossed to the other road
  (this is what the new yard crossovers are for), and is coupled at the
  other end.

For a computer train the same `Work` drives a **`Shunter`** (below) or, until
that exists, is simply done in place out of the player's sight.

### Running to time

Everything is in **game time**: a clock that starts at the time the duty is
booked on and runs at 1:1 by default, with time compression the player can
choose when nothing is near.

- Each `Call` has a time. The game shows the next one and how late or early the
  train is ("Right time", "3 late"), as the guard would.
- A computer `Driver` keeps time simply: it won't leave a call before its
  departure time and runs at line speed otherwise. Timetables are written with
  a little recovery time so trains can make up delay.
- `Traffic` is replaced by a **`Timetable` runner**. Each train comes on (out
  of sight, as now) a set time before its first timing point, rather than every
  `interval` seconds. Trains that leave the generated world go off as now.
- **Signalmen** should give priority by class, as was done: an express before
  a stopper before a goods. Where there's a loop, the box can put the goods
  inside. Their order comes from the WTT, so boxes do not need to look ahead.

### Choosing a duty

The start screen offers a list of **turns of duty** for the day:

| Book on | Engine | Work | Length |
|---|---|---|---|
| 05.40 | Jinty 7456, Stoneburn shed | Stoneburn yard pilot until 08.00 | 2 h |
| 06.42 | 4F 4312 | Class H goods, Stoneburn – Docks, shunt the quays, back with coal empties | 1½ h |
| 07.15 | 2P 563 | 7.15 stopping to Brackley and back, attaching parcels van at Linthorpe | 1 h |
| 17.10 | Royal Scot 6115 | 5.10 express, non-stop through the city | 20 min |

Each turn is an **engine diagram**: the list of trains an engine works in the
day, with light-engine and shunting moves between them. The player picks one
and takes the engine off shed at the booked time; every other diagram runs
under computer drivers.

How it's generated:

1. From the network's places, lay down a **pattern**: stopping trains each way
   every 30 or 60 minutes, an express or two at the peaks, and goods between
   the yards and the docks out of the busy hours. Times are worked out from
   running times over the line (distance, line speed, stops), with recovery
   time added.
2. Chain trains into **diagrams**: an engine that arrives at the terminus works
   the next suitable departure after its turnround; an engine that arrives at a
   yard shunts it until its next train.
3. **Formations** come from the kind of train and from the places: goods
   trains carry wagons with `for` set to yards and docks further along, so
   there is something to detach.
4. All of it is seeded from the network seed. The same world gives the same
   day, and each player turn is the same one every time it's chosen.

### Scoring and progress

The game doesn't need points to be fun, but it does need to notice:

- **time-keeping** at each timing point, and overall;
- **safety**: SPADs, rough shunts (buffing speed over about 4 mph), running
  through points, slipping, a train divided;
- **the job done**: every vehicle detached where it was labelled for, every
  call made.

At the end of a turn the player gets a **driver's ticket** (the card the
crew filled in): times, what went wrong, and a word from the shed foreman.
Turns could unlock in order, from the yard pilot to the express. The
locomotives a turn needs are its natural ladder.

## Making it work: the new pieces

1. **`Place`s and roads** on the network, in one table (from the existing
   stations, yards, quays and shed).
2. **The game clock**, with time compression. This is needed by everything
   else.
3. **`TimetabledTrain`, `Call`, `Formation`** as data, and a **`Timetable`
   runner** that replaces `Traffic`'s fixed intervals with a list of trains
   due at times. Existing `Traffic` routes become one generated timetable.
4. **Train descriptions for the boxes.** Each train carries its id, kind and
   next places. A `Signalman` reads them when one is offered, to set the
   route at a junction and to order trains by class.
5. **A duty card and tasks for the player**: the next call, its time and
   lateness, and the work there, ticked off as done. This is a panel
   like the box panels.
6. **The day's generator**: pattern, diagrams, formations.
7. **`Shunter`**, the computer driver for yard work: a sequence of moves
   (draw forward, set back on to road n, uncouple k vehicles). It reuses
   `Driver` for each move, plus a call to the box for each route. Until it
   exists, computer trains do their yard work in place, unseen.
8. **The driver's ticket** at the end of a turn.

Pieces 1–3 and 5 give a playable loop on today's line: choose the stopping
train or the docks goods, and work it to time. Pieces 4, 6 and 7 bring the
rest of the railway to life around the player. The larger network
(`large-world.md`) adds longer journeys and junctions without changing any of
this: a `Call` just names places further away.

## Decided

The game stays relaxed: the player can take it seriously, but doesn't have to.

- **Time compression**, chosen by the player (×1, ×2, ×4, ×8). It drops back to
  1:1 on its own whenever anything needs the player's attention:
  - a signal ahead showing **caution or danger** is about to come into view
    (within sighting distance, about 400 m, plus braking distance at the
    present speed);
  - the next call is coming up;
  - a task at a call is waiting;
  - another train is near.

  The player puts it back up when they're ready. Computer trains are unaffected,
  except that they run faster too.
- **Shunting and formation rules are not enforced** for now. Wagon labels say
  where vehicles are going, and tasks check that they got there, but the game
  doesn't check marshalling order, a brake van at the rear, hand signals or
  hand brakes on running wagons. These could come later as an option.
- **Preparing the engine** (oil round, fire up, raise steam, take water,
  check the sand) is offered on the start screen and **skipped by default**.
  When it's skipped, the duty starts with the engine ready, in steam, at the
  shed exit signal. The start screen has a "Prepare the engine yourself"
  option beside the duty list.
