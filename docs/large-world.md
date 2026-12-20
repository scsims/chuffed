# A larger world: can it be generated at scale?

A review of how the railway and the town are generated today, and what it
would take to make a network many times bigger, with towns and country
generated only as the player comes within sight of them.

**In short: yes.** The simulation's model of the railway already scales: track
as a graph of segments and points, signal boxes each working their own piece,
and drivers that read signals and stops. Three things do not scale:

1. the network plan is a single line with a fixed list of features;
2. the town is generated all at once at load, from one random stream, so no
   part of it can be made on its own;
3. every mesh is built up front, in one set of world coordinates.

Each can be changed without rewriting what's there. The rest of this note
says how, and in what order.

## Where it stands

Measured on seeds 1930, 42 and 7 (the town under load from another build, so
its times are high):

| | Today |
|---|---|
| Line | one double-track main, 7.6–8.4 km |
| Track | about 220 segments; generated in 5–18 ms |
| Features | terminus and shed, yard, station, yard, docks, station, in that order |
| Town | 7.7 × 2 km; 10–11 thousand buildings, 2,900–3,200 blocks, about 110 districts |
| Town generation | about 3 s, all at load |
| Drawing | everything built at load; city in 320 m tiles and track in 200 m blocks, culled by the fog (460 m) |

## What already scales

- **Track** (`src/sim/track`) is a general graph: segments joined end to end,
  and points with a toe, a normal and a reverse leg. Junctions, loops and
  branches need nothing new. A 100 km network would be a few thousand
  segments, which is nothing.
- **Signalling** is per box (`SignalBox`, `Signalman`), with routes named by
  their levers. A junction box is a new lever frame and set of routes, not a
  new kind of thing. `yardBoxSpec` is the pattern.
- **Driving**: `Driver` follows signals, stops, trains ahead and buffer stops
  by looking along the track from the front of its train. It doesn't care how
  big the network is.
- **Drawing**: the city tiles, track blocks, chunked sleepers and fog culling
  added for performance are already the shape that streaming needs. (What
  keeps the game quick now is in [performance.md](performance.md).)

## What doesn't, and how to change it

### 1. The network plan: from one line to a graph of routes

`planLine` lays one centre line from west to east, as pieces of straight and
curve, with the features in a fixed order. `layLine` then lays the Down and Up
lines beside it, by chainage, with hooks that lay each feature's points.

The change is to plan a **region**, then each **route** within it:

- **Towns** are placed on a coarse jittered grid, with each cell seeded from
  (seed, cell): a large town every 15–30 km, small ones between. Size decides
  what a town gets: a terminus or a through station, goods yards, an engine
  shed, docks if it is on the river or coast.
- **Routes** join the towns: a main line through the large ones, and branches
  to the rest. Each route keeps today's plan, generalised.
  - `planLine` takes a start pose and an end pose and steers between them,
    instead of drifting back to z = 0.
  - Its features come from the towns it passes, instead of a fixed order.
  - Chainage stays per route, so the existing hooks, `layLine` and the signal
    offsets all keep working within a route.
- **Junctions** are a new layout, like `smallYard`: a standard LMS double
  junction (the facing points on the Down, a diamond crossing over the Up),
  and its box. The box needs one thing yards don't: choosing the route for
  each train. In the period, the box knew each train's class and destination
  from the bell code sent ahead by the previous box, and from the lamps on the
  engine. Here the train carries its route (see the timetable design), and the
  junction box's `Signalman` reads it.
- **Through stations with loops**, so a slow goods can be put inside for an
  express to pass, are another layout, and the first place where the
  signalman must decide which train goes first.
- **Terrain** today follows the one line (`LineFrame` along the centre line,
  with hills only in the gaps between features). For many routes it should
  become one regional height field, made from noise and seeded per cell. Each
  route is then cut into it and embanked across it, within a corridor. Tunnels
  and cuttings come from where a route's level and the ground's part.

Generating the whole network eagerly stays right. It is the skeleton
everything else hangs from: the simulation needs all of it (trains run where
the player can't see), and it is cheap. Scaling today's 18 ms by length, a
150 km network would take about 0.3 s.

### 2. Town and country, generated as you come near

`generateCity` builds the whole town at once and can't build part of it:

- one random stream (`mulberry32(seed)`) is used for everything, in order,
  so a district's buildings depend on every district generated before it;
- districts are one Voronoi diagram over the whole bounds (`placeDistricts`),
  and `nearestDistrict` searches all of them;
- a few passes are global: one canal along the whole line, and the gasworks
  placed "in the eastern half" of the town, sorted across all blocks.

To make any part generate on its own and the same every time:

- **Seed by place, not by order.**
  - District centres come from a jittered grid, seeded per cell as
    `hash(seed, i, j)`. So the districts near a point, and so the nearest
    one, depend only on the cells around it.
  - Each district takes its own random stream from its id.
  - A block's buildings take theirs from the block's own seed.
- **Make the global passes local.**
  - The canal belongs to a town (or there's none).
  - The gasworks rule becomes "the industrial district downwind of each
    town's centre".
  - The infill between district grids needs only the districts on either
    side.
- **Generate tiles on demand.** Using today's 320 m city tile:
  - when the camera comes within about 700 m of a tile, generate it: its
    districts' blocks and buildings, from the data that's already global
    (the track, which nothing is built over);
  - build its meshes;
  - drop tiles that fall far behind.

  A tile is about 330 buildings, about a thirtieth of today's town, so about
  0.1 s. That is still a hitch if done in one frame, so tiles are generated in
  a Web Worker (the generator is plain data with no Three.js, so it moves
  across easily) and meshed a few per frame.
- **Country between the towns.** Most of a long route is country: fields with
  hedges or dry-stone walls, farms, villages, woods and rivers. It needs a
  generator of its own, much simpler and cheaper than the town's, using the
  same tiles.
- **Things the town keeps for the railway.** Station buildings, the
  terminus's headhouse and dock buildings come from the network today
  (`network.buildings`, `reserved`), and they still would. Each tile takes
  those that fall in it.

### 3. Drawing far from the origin

Positions on the GPU are 32-bit floats. At 50 km from the origin they are
good to about 4 mm, which shows as a shimmer close up in the cab. At 100 km
it's 8 mm. So once the network is more than about 20 km across, the scene
should be **rebased**. When the camera is more than 5 km from the scene's
origin, move the origin to it: shift every placed object and the camera by the
same whole number of kilometres. The simulation keeps its own coordinates in
64-bit numbers and never sees the shift.

### 4. Running a busy railway

- `Railway.step` integrates every vehicle each frame. That is fine for dozens
  of trains near the player. Trains far away (more than about 2 km) don't
  need couplings and buffers. They can run on a timetable model instead:
  - each train is a position on its route that moves by its speed;
  - it occupies block sections, so signals still respond to it;
  - it becomes vehicles again when the player comes near.
- Each `Signalman` checks every vehicle each frame (to see passed signals,
  approaching trains and occupied lines). With many boxes, index vehicles by
  segment so each box looks only at its own.

## In what order

1. **Two routes and a junction.**
   - Generalise `planLine` to plan between two poses, with features passed in.
   - Lay a branch off the main line through a new double-junction layout and
     box.
   - Test it like the yards: every line can be run end to end meeting only
     trailing points, and a train can be routed either way.
2. **The region plan.** Towns and routes from a seeded grid, and terrain as a
   regional height field with routes cut into it.
3. **Districts seeded by place.** Rework `generateCity` so that a region
   generates the same whether built whole or tile by tile. A test can check
   exactly that, comparing the two.
4. **Tile streaming.** Generate in a worker, mesh a few tiles a frame, cache
   them, and drop those far behind.
5. **The country generator.**
6. **Rebasing the origin**, once routes run beyond about 20 km.
7. **Trains far away on the timetable model**, once there are more than a
   few dozen.

Steps 1 and 2 can go ahead without the rest. The present town can sit on top
of a larger network, around its own stretch of line, until step 3.
