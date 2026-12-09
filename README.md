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

In the prototype you drive an LMS 3F "Jinty" round a small goods yard:

- W/S regulator, A/D reverser (fore/back gear), hold Space for the steam brake
- 0–3 throw points P0–P3 (refused while a vehicle stands on them)
- Tab / Shift+Tab select a vehicle; the camera follows it
- C / X couple or uncouple the selected vehicle's front / rear (buffers must be close)
- H pin down or release a hand brake, L load or empty a wagon
- Drag to orbit, scroll to zoom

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
- `src/render/` – Three.js (WebGPU renderer, with WebGL2 fallback) scene.
- `src/ui/` – HUD and styles.
- `tests/` – Vitest tests, run in Node.
