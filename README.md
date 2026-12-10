# Chuffed

A simulation of 1930s British steam locomotive operation in a fictional,
procedurally generated industrial city, running in the browser.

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
- 0–3 throw the nearest yard's hand points P0–P3 (refused while a vehicle stands on them)
- Tab / Shift+Tab select a vehicle; the camera follows it
- C / X couple or uncouple the selected vehicle's front / rear (buffers must be close)
- H pin down or release a hand brake, L load or empty a wagon
- G sanders on or off, K weather (dry, drizzle on a greasy rail, heavy rain).
  Open up too hard on a bad rail and she'll slip: shut the regulator, then
  try again gently or with sand. Brake too hard and the wheels lock.
- Q whistle, M sound on or off (sound starts on the first key press or click)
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
will put you in the sand. Further east along the Down line there's a
second yard with wagons waiting to be fetched.

You can also climb aboard. The buttons at the bottom of the screen (or V)
put you on the footplate at the driver's side (left, as on the LMS) or the
fireman's side; Z or "Lean out" puts your head out over the cab side for
the view along the engine, and U hides the panels. On the footplate the
engine can be worked with the mouse alone: drag the regulator, the steam
brake handle and the damper lever; drag the reverser and blower wheels up
or down (or use the scroll wheel on them); click the firehole doors, the
injector valves, the sanding lever and the hand brake; click the fire or
the coal to fire a shovelful; and hold the whistle handle down. Drag
anywhere else to look round. The gauges and the water in the gauge glasses
show the boiler's state.

You share the line with a stopping passenger service: Fowler 2-6-4 tank
engines with four crimson-lake suburban coaches, one train each way every
six minutes, calling at each station. Their drivers obey the signals and
keep their distance from the train ahead, so the signalman may hold a
train at the junction while you're out on the main. Each train comes on at
the start of its line and goes off at the far end, always out of sight of
the camera.

Around the railway stands a procedurally generated city: red-brick
terraces, sandstone tenements, cotton mills along the canal with their
chimneys smoking, sawtooth-roofed works, a gasworks, churches and a town
hall. The same seed always builds the same city; add `?seed=N` to the URL
for another.

In a dev build, `window.chuffed` exposes the railway, track and engine for poking at
from the browser console.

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
  yards, stations and the passenger routes over them) and city: seeded districts, blocks and
  buildings laid out clear of the railway and canal. Pure TypeScript like
  the simulation (it may use `src/sim`, nothing else).
- `src/render/` – Three.js (WebGPU renderer, with WebGL2 fallback) scene,
  including instanced smoke and steam particles driven by the exhaust beats.
- `src/audio/` – procedural Web Audio sound: chuffs, clanks, rail joints,
  safety valves, blower, injectors, whistle. No recordings.
- `src/ui/` – HUD and styles.
- `tests/` – Vitest tests, run in Node.
