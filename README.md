# Chuffed

A simulation of 1930s British steam locomotive operation in a fictional,
procedurally generated industrial city, running in the browser.

Play it at https://scsims.github.io/chuffed/ (needs a browser with WebGPU:
recent Chrome or Edge, or Firefox on Windows). Every push to `main` is
tested, built and published there by `.github/workflows/pages.yml`.

## Running

```
npm install
npm run dev      # http://localhost:5173
npm test         # headless simulation tests
npm run build    # typecheck and production build to dist/
```

In the prototype you drive an LMS 3F "Jinty" round a small goods yard
beside a double-track main line, joined to the Down line at its own
signal box:

- W/S regulator, A/D reverser (fore/back gear), hold Space for the steam brake
- . (full stop) opens or shuts the cylinder cocks. Standing, the cylinders cool, and
  the first steam into them condenses: start away with the cocks open, till
  the water's blown out and the cylinders are warm, then shut them, or
  you're wasting steam. Left shut on a cold engine the water knocks in the
  cylinders, and she loses a good part of her pull till it's gone.
- 0–3 throw the nearest yard's hand points P0–P3 (refused while a vehicle stands on them).
  On a works's own railway its points are on the keys from 1, as the turn's card says.
- Click points or a signal, out in the world or on the map (P), to work it yourself:
  hand points are thrown, box points and signals moved by their levers, so the
  interlocking still decides (it tells you why a lever won't come)
- Up / Down arrow select the next vehicle ahead or behind on the same track (ahead
  is the way your engine faces); Tab / Shift+Tab go round the engines, and from a
  wagon back to yours. Or click a vehicle on the map. The camera follows it.
  The map rings the wagons for your next job in pink and lights up the road
  to leave them on in blue-green, with the job along the bottom.
- C / X couple or uncouple the selected vehicle's front / rear (buffers must be
  close). With nothing within reach at that end, either key couples the other.
- H pin down or release a hand brake, L load or empty a wagon
- G sanders on or off, K weather: clear, overcast, drizzle, heavy rain, a gale, fog, frost, snow, and round to the day's own.
  You hear the rain: a wash all round and drops pattering close by out in
  the open, drumming on the cab roof on the footplate, and only the odd
  echoing drip in a tunnel.
  Around the railway you hear work going on: doors slamming, barrows and
  the guard's whistle at the terminus, fitters hammering and engines
  blowing off in the shed, wagon doors and crane chains at the goods sheds.
- T / Shift+T move the clock on or back an hour. Otherwise it runs in real
  time from 13:00; at dusk the lamps are lit, and the town's windows light up.
  When that is goes by the date: about four in December, and nearly ten in June.
  Open up too hard on a bad rail and she'll slip: shut the regulator, then
  try again gently or with sand. Brake too hard and the wheels lock.
- N take water at a column (stop with a tank filler by one)
- Q whistle, M sound on or off (sound starts on the first key press or click)
  Everything you work in the cab is heard, by key or by mouse: levers squeak
  and clank home, the reverser and hand brake click round, the firehole doors
  clang. Couplings rattle out tight one after another as a train sets off,
  wheels clatter over the rail joints, and iron bridges boom under them.
- Enter acknowledges the siren, on a Great Western engine. They have
  automatic train control: at each distant signal a bell rings in the cab if
  it's clear, and a siren sounds if it's at caution. Unless you acknowledge
  the siren (or click its handle in the cab, or the button on the screen)
  the brakes go on by themselves.
- Drag to orbit, scroll to zoom

On the fireman's side (the footplate panel, top right):

- E firehole door, F fire a shovelful (door must be open)
- R damper, B blower (each press steps it up, wrapping to shut)
- I / O injectors 1 and 2
- Y auto-fireman on or off (starts on)

Keep the water in the glass and the needle near the red line: let the
water drop off the firebox crown and the fusible plug melts.

Each yard's junction is worked by the signalman in its box (the panel
bottom left shows the nearest box's lever frame). To leave the yard, set P0 for the exit
line, draw up to the small-arm signal 7 and whistle: he'll set the
connection (5) and trap points (6) and clear 7 and the Down starter (3). To
come back, stand on the main beyond the ground disc (4) by the junction and
whistle again, then set back into the yard. Trains approaching along the
Down main get the home (2) and distant (1) automatically. He puts each
signal back once you've passed it, and the points once you're clear. Pass a
signal at danger and it's reported; pass 7 at danger and the trap points
will turn you into the trap siding and up against its buffer stop. Further east along the Down line there's a
second yard with wagons waiting to be fetched. Each yard has a goods shed
over Road 4, with a loading platform inside and a canopy over the cart road.

At the west end the line runs into a terminus under a single-span arched
trainshed of wrought-iron lattice ribs, glazed down the middle, with an
island platform, a bay road and a carriage siding, and a headhouse with a
clock tower across the end. The Down stopping trains start from it and
the Up trains end their run there. A little way out, an engine shed and
coaling stage stand off the Up line.

East of the second yard, the docks lie low on the south side of the line.
A branch leaves the Up line and fans out to both quays of a wet basin.
Brick warehouses line the north quay and transit sheds the south, and
cargo steamers and a coaster lie alongside with smoke at their funnels,
their ports and wheelhouses lit at night. The dock junction's signalman
lets goods trains set back off the Up main to leave wagons on one quay and
take the loaded ones from the other. You can take that goods yourself, or
a shift on the dock company's own engine, by day or night. The electric cranes travel, slew and
luff between wagons, ships, quayside and narrow boats, emptying what came
and loading it again. The canal has an arm to the docks, under the main
line and up a lock, its boats lettered for their carrying companies or the
boatmen who own them. The basin opens on to the river, which follows the
railway across the city, through a channel crossed by a swing bridge, with
room for each ship to turn out of it; the road bridges between there and
the sea, away to the west, have swing spans too.

You can also climb aboard. The buttons at the bottom of the screen (or V)
put you on the footplate at the driver's side (left on the LMS, right on the Great Western) or the
fireman's side; Z or "Lean out" puts your head out over the cab side for
the view along the engine, and U opens or shuts the panel (Shift+U
clears the screen). The strip along the top has the next signal, the next stop and the gradient;
the icons open the panels one at a time, and the last has the settings and the keys. Phones get
a lighter picture (`light=1` or `light=0` in the address says either way), and sliders on the
screen for the regulator, reverser and brake, with the whistle by them; the settings have them
for the desktop too. In the cab, tap a window to go to it and again to step back, drag to look
round, and pinch (or turn the wheel) to look closer. From outside, tap the icons between standing
wagons to couple or uncouple them, and those on hand points to move them over. The button under
the icons fills the screen. Added to a phone's home screen, it opens that way. The game stops while
you're in another app or tab. J turns off the
ambient occlusion (the soft shading where things meet), for a slow machine. On the footplate the
engine can be worked with the mouse alone: drag the regulator, the steam
brake handle and the damper lever; drag the reverser and blower wheels up
or down (or use the scroll wheel on them); click the firehole doors, the
injector valves, the sanding lever, the cylinder cocks' lever (on the
floor by the driver) and the hand brake; click the fire or
the coal to fire a shovelful; and hold the whistle handle down. Drag
anywhere else to look round. The gauges (on the Great Western, the smaller
is the brake's vacuum: 25 inches with the brakes off, falling as they go
on) and the water in the gauge glasses show how she's doing.

You share the line with a stopping passenger service: Fowler 2-6-4 tank
engines with four crimson-lake suburban coaches, one train each way every
six minutes, calling at each station. Their drivers obey the signals and
keep their distance from the train ahead, so the signalman may hold a
train at the junction while you're out on the main. Each train comes on at
the start of its line and goes off at the far end, always out of sight of
the camera.

Around the railway stands a procedurally generated city: red-brick
terraces, sandstone tenements, cotton mills along the canal with their
chimneys smoking, a gasworks, churches and a town hall. Industrial blocks
are split into plots, a firm to each: canal warehouses with their hoists,
sawtooth-roofed works, small factories with a square stack, foundries
under lanterned roofs, multi-span depots, breweries with maltings and
kilns, chemical works with their tanks, and open merchants' yards; only
some have a tall chimney. The centre is built plot by plot, warehouses,
offices, banks and stores of differing heights. A slowly varying
neighbourhood character makes streets differ: house widths and heights,
three-storey rows, brick or stone colour, and small works among the houses
where the streets are older and poorer. The same seed always builds the same city; for
another, type a seed on the booking-on sheet or step through them: each
shows a rough map of its country, its lines and works, with the turn you
pick drawn on it (`ui/booking.ts`, `ui/surveyMap.ts`). `?seed=N` in the URL
starts there, and `&region=mill`, `coast` or `wakes` (a resort at one end of the line and a mill
town at the other) picks the country (`world/regions.ts`). The season and its weather are picked there
too, or left to the seed: a day like it is found in the seed's year (`world/conditions.ts`; `&date=1934-08-04` in the URL asks for one day). On the
coast it sets how busy the line is, whether there's an excursion from the mill towns
to be taken to the sea and home (June to September), and what the farms are sending away
(`world/calendar.ts`). Each date has its own weather, by the month and the country, changing
through the hours (`world/weather.ts`): the wind, the fog and the snow, and the frost and the
autumn leaves on the rails, are all to be driven through. In thick fog there are fogmen at the
distants, with detonators down while they're at caution. Some trains come on late
(`world/happenings.ts`), some dates have a special (`world/specials.ts`), to the town with
the football ground, the racecourse (where the circus pitches too) or the theatre for it (`world/venues.ts`, `world/racecourse.ts`), and there's a turn taking
an engine out to a train that's failed on the road (`world/breakdown.ts`). The trees, the hedges and the fields go by the date too
(`world/seasons.ts`), and frost and snow lie on the ground and the roofs (`render/mantle.ts`).

In a dev build, `window.chuffed` exposes the railway, track and engine for poking at
from the browser console.

## Rolling stock

All LMS, as it stood in the mid-1930s (`sim/rolling/stock.ts` for the
specs, `render/vehicleMesh.ts` for the models, `render/livery.ts` for the
paint):

- Engines: 3F 0-6-0T "Jinty" (yours), Fowler 4P 2-6-4T, Fowler 4F 0-6-0,
  Hughes-Fowler 5MT 2-6-0 "Crab", Stanier 5MT 4-6-0 "Black Five", 6P Royal
  Scot 4-6-0 and 5XP Jubilee 4-6-0. Each has its own mass, axles and wheel
  sizes, boiler pressure, grate, cylinders and rated tractive effort, and
  its own whistle: bell whistles on the Midland and Fowler engines, a
  deeper hooter on Stanier's. Tender engines run with their own tender
  (Fowler 3,500 gallon, high-sided on the Royal Scots, Stanier 4,000
  gallon) as a second vehicle on the drawbar. Royal Scots and Jubilees are
  crimson lake, lined and named; the rest black, the Black Fives lined red.
- Goods: 12T open wagons (LMS and private owners), 12T covered vans, cattle
  wagons with limewashed sides, Conflats carrying a "door to door"
  container, 30T bogie bolsters with rails, and 20T brake vans: the LMS
  standard, an ex-Midland and an ex-LNWR van.
- Passenger and parcels: non-corridor thirds and brake thirds, 10T fish
  vans, a six-wheel passenger brake van and a 50 ft bogie full brake.

Stopping trains (`sim/rolling/consists.ts`) are four coaches, sometimes
with a van at the back, behind a 2-6-4T or one of the tender engines in
turn. Goods rakes stand in the yards, a 4F with a goods train ready in one,
engines on the shed roads, vans in the terminus bay and fish vans on the
quay.

## Layout

- `src/sim/` – the simulation: pure TypeScript with no browser, Three.js or
  rendering imports (`tests/simPurity.test.ts` enforces this). SI units
  internally; see `units.ts`.
  - `track/` – track graph (segments, joints, points), geometry, the
    `TrackBuilder` cursor, and hand-laid layouts.
  - `rolling/` – vehicles, stock specifications and `Railway`, the
    longitudinal dynamics (buffers, slack couplings, brakes, gradients).
  - `steam/` – steam tables, the engine's fire, boiler, injectors and
    cylinders (`SteamLocomotive`), and the `AutoFireman` assist.
  - `signalling/` – mechanical signal box: lever frame, locking table and
    detection (`SignalBox`), the automatic `Signalman` (routes, whistle
    calls, replacement, SPAD detection), and the yard box's levers, locking
    and routes.
  - `driving/` – the automatic `Driver` (line speed, braking curves for
    stops, signals and trains ahead, station dwells) and `Traffic`, the
    passenger timetable that brings trains on and takes them off.
- `src/world/` – the procedural railway (`network.ts`: running lines,
  yards, stations and the passenger routes over them; `docks.ts`: the
  dock estate's plan, its buildings and the river's outline) and city: seeded districts, blocks and
  buildings laid out clear of the railway and canal, the gaps where
  districts' grids meet filled with smaller blocks so the city is close
  built, each block with a road round it. Pure TypeScript like
  the simulation (it may use `src/sim`, nothing else).
- `src/render/` – Three.js (WebGPU renderer, with WebGL2 fallback) scene,
  including instanced smoke and steam particles driven by the exhaust beats.
  Ground surfaces (`ground.ts`) are painted on canvases and sampled in
  world metres with TSL node materials: stone ballast on the running lines,
  and for each yard an ash surface with its roads, oil, a rutted cart road
  and puddles painted in; all of them darken and shine in the rain.
  The river and basin (`waterMesh.ts`) are cut out of the ground: still,
  rippled water that reflects the sky, between stone walls. The docks'
  quays and swing bridge are in `dockMesh.ts`, the cranes (worked by
  `world/dockWork.ts`) in `craneMesh.ts`, the ships in `shipModel.ts` and
  `shipTextures.ts`, the narrow boats in `boatMesh.ts` and the lock in
  `lockMesh.ts`.
  The rolling stock gets its relief from procedural normal maps
  (`surfaceDetail.ts`): riveted, lapped plating and boiler bands on the
  engines, planking and strapping on wagons and vans, sunk windows and
  mouldings on coach sides. Parts' UVs are rescaled to metres so rivets stay
  round, and the stock reflects a soft prefiltered sky so its sheen shows
  the shapes.
  The engines are shaped from turned and extruded parts: Belpaire
  fireboxes, flared chimneys, domes and pop safety valves, dished smokebox
  doors on saddles, side tanks with rounded (or, on the 2-6-4T, sloped)
  fronts, bunkers with rounded corners and coal rails, valanced running
  plates with steps, and cabs with curved roofs, placed and windowed from
  side-on photographs: sliding windows on Stanier's engines, whose tenders
  share the cab's profile, and sides cut away on Fowler's.
  Streets (`cityMesh.ts`) are granite setts between flagged pavements with
  kerbs, both textured in world metres so neighbouring blocks' roads meet
  without a seam; the setts stop short of the ballast and the canal.
  Road vehicles (`world/roadVehicles.ts`, `roadVehicleMesh.ts`): horses
  and coal carts, drays, petrol lorries, undertype steam wagons, delivery
  vans and costers' barrows, parked at the kerb on the left in the mix to
  suit the district, on each goods yard's cart road by the coal wagons, and
  along the dock road. Instanced, one draw call per kind and material, with
  paints and horses' coats varied.
  Vegetation (`world/vegetation.ts`, `vegetationMesh.ts`): weeds in the
  six-foot between yard roads, along the yard wall and round the buffer
  stops; rough grass and scrub on the railway's banks; and on unbuilt
  ground, grass, brambles and buddleia and the odd self-sown tree, kept
  back from the line. Grass is crossed cards of painted blades. Vegetation
  and road vehicles are split into chunks (`chunks.ts`) so each can be
  culled, and hidden beyond the fog.
  About the works (`world/stabling.ts`, `outbuildings.ts`, `worksGround.ts`;
  `railwayBuildings.ts`, `ground.ts`, `litterMesh.ts`): sheds, coal and
  water for a large works's own engines, the men's and fitters' small
  buildings, and stained ground with weeds, puddles and scrap.
  Platelayers' huts (`world/platelayers.ts`) stand along all the lines.
  The railway's boundary (`world/boundaries.ts`, `boundaryMesh.ts`): the
  line is fenced off from the public both sides, a few metres beyond its
  outermost track or building, out round the yards (with a gate on to the
  cart road) and along the tops of the cuttings; not over the tunnels,
  along the viaducts and platforms (walled already) or round the docks.
  The style suits what it passes and changes with the property next door:
  concrete posts and line wire, timber post-and-rail and dry-stone walls
  in the hills, brick walls with blue-brick coping, spear-topped railings
  on a dwarf wall, close pales, old sleepers on end and corrugated iron.
  Walls step down slopes as built (dry stone follows them); wire, railings
  and pales are panels cut out by their texture's alpha.
  Grime (`grime.ts`) is laid over every facade in the shader, in world
  space so it doesn't repeat with the bricks: soot in broad patches and
  heavier higher up, rain streaks down it, a stain under each sill, and a
  damp, splashed band at the foot of the walls.
  Residential districts have pubs and corner shops at the ends of the
  rows, with painted fronts from one atlas (`signs.ts`: fascias and goods
  in the window, tiled pub fronts under the brewer's name, lit after
  dark); allotments (by the railway where they can be) with dug plots,
  sheds and fences; a recreation ground with paths, railings, trees and a
  bandstand; and public baths, a picture house, a chapel and a club.
  Zoning follows the period's pattern: the commercial centre (spreading to
  a second district if one's close); industry along the railway and canal
  and further from them downwind, to the east, with the gasworks there;
  close-packed working-class housing beside the works; and villa suburbs
  upwind to the west, well away from the line, semi-detached pairs and
  detached houses set back in gardens with hedges and trees.
  Bridges (`world/bridges.ts`, `bridgeMesh.ts`): hump-backed stone road
  bridges over the canal every few hundred metres, the towpath under the
  arch; and two over the river, ramped up from the banks on embanked
  approaches: one of five segmental stone arches with cutwaters on the
  piers, one with wrought-iron lattice girders on cast-iron piers. Gas
  lamps on the parapets; the city keeps off their approaches.
  Heavy industry (`industryMesh.ts`): a coal-fired power station on the
  canal, its boiler house, turbine hall, two tall chimneys and steaming
  hyperboloid cooling towers; the grid carried out of town on lattice
  pylons, wires sagging between three cross-arms a side, the wayleave
  kept clear; an ironworks on the railway, blast furnaces with their
  skip inclines, downcomers and hot-blast stoves, fuming; a colliery out
  at the edge of town, two headframes with their sheave wheels, winding
  engine houses, screens and a spoil heap; and a waterworks pumping
  station with an ornamental chimney. Out in the country, where there's
  room, a steelworks on a branch of its own: coke ovens, an ore stockyard
  under a travelling crane, blast furnaces, rolling mills and a melting
  shop, its furnaces glowing.
  The lie of the land (`world/terrain.ts`, `terrainMesh.ts`): the town
  stands on a valley floor, the docks lowest of all at the river. North
  of the line, in its longest open stretches, hills rise to 25–40 m,
  falling steeply on the south to the river's old bluff, with the canal
  winding through them in a valley of its own. The line keeps its level:
  through a shallow hill in a cutting with clay and rock sides, through a
  deeper one (more than 14 m of cover) in a tunnel, with a sooty brick
  lining and a masonry headwall at each mouth. The hills are left unbuilt,
  rough grass with gorse and trees; the colliery sinks its shafts at the
  foot of one, and pylons and plants stand on the ground's real height.
  The map of the line (P; `world/lines.ts`, `world/blocks.ts`,
  `ui/networkMap.ts`): a signal-box diagram of whichever line the vehicle
  you're looking at is on, the main, the branch, the line across the
  country or a mineral branch, with a label wherever another joins it
  (click it to look along that one). The Down line above the Up
  straightened out by chainage, each block section lit red while occupied, the signals'
  lamps showing their aspects, stations, yards, docks and tunnels marked,
  and every train where it is, yours picked out. Below it the yard or works
  nearest what you're looking at, drawn from its real track with the roads opened out: each set of
  points showing which way it lies, each signal its aspect, every vehicle
  in place. Points and signals on the map, and out in the world
  (`render/worldPick.ts`, `sim/signalling/handWork.ts`), can be clicked to
  work them.
  Liveries (`livery.ts`) are painted on canvases from each vehicle's
  label: private-owner wagons in their owners' colours with the name, an
  invented home town, number and load; LMS wagons and vans in grey, lettered
  small; tank engines with "LMS" in shaded gold on the tanks, the number on
  the bunker and a cast plate on the smokebox door (the 2-6-4T lined in
  red); tender engines with the number on the cab and "LMS" on the tender,
  crimson engines lined and their names cast on the splasher; vans in
  grey, cattle wagons limewashed, passenger-rated vans crimson;
  coaches with "LMS", the number and a "3" on every passenger door.
  Water (`sim/rolling/water.ts`, `waterColumnMesh.ts`): columns stand at
  the terminus platform ends, by the engine shed (fed from a tank on a
  brick tower) and beside each yard's headshunt. Stop with a tank filler
  within the arm's reach and press N to put the bag in; the arm swings over
  and the tanks fill at about 1,000 gallons a minute until they are full or
  the engine moves. The auto-fireman takes water himself when the engine
  stands at a column with the tanks below 85%.
  Time of day (`daylight.ts`, `lighting.ts`, and `world/sun.ts` for the date): the sun moves round a low
  northern sky, reddens at dusk and gives way to a dim moon under a brown,
  lamp-lit smog. Nothing but the footplate fire is a real light. Gas lamps
  in the streets and yards, on the platforms and under the canopies are
  glowing lanterns with halos and pools of light on the ground. Windows in
  town light up at random behind their glazing bars. Coaches' compartments,
  signal boxes, the station clocks, engines' head lamps, brake vans' tail
  lamps and signal lamps all glow.
- `src/audio/` – procedural Web Audio sound: chuffs, clanks, rail joints,
  safety valves, blower, injectors, whistle. No recordings.
  Each works, mill and quay near by is heard too (`world/industryPlaces.ts`
  says where): its machinery as a loop worked out once at the start
  (`audio/clips.ts`), and what happens there now and then, from steam
  hammers and winding engines to gulls and riveters. The hooters go at
  half past seven, noon, one and half past five.
  Whistles (`audio/Whistle.ts`) are modelled on a bell whistle: a
  fundamental with a slightly detuned second voice so it beats, weak
  harmonics, breath tuned by the bell plus a hiss, a waver in the pitch, a
  chiff as the valve opens and the note rising as steam builds, sagging as
  it shuts, following boiler pressure. Each class has its own note, the
  Jinty's shrillest; Stanier's engines have a hooter instead, and the passenger engines whistle as they start away. Distance
  takes the top off a sound and sends more of it into a synthetic town
  echo, which everything feeds a little.
- `src/ui/` – HUD and styles.
- `tests/` – Vitest tests, run in Node.
