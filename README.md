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

In the prototype: ↑/↓ push the wagon, 0–3 throw points P0–P3, drag to orbit.

## Layout

- `src/sim/` – the simulation: pure TypeScript with no browser, Three.js or
  rendering imports (`tests/simPurity.test.ts` enforces this). SI units
  internally; see `units.ts`.
  - `track/` – track graph (segments, joints, points), geometry, the
    `TrackBuilder` cursor, and hand-laid layouts.
- `src/render/` – Three.js (WebGPU renderer, with WebGL2 fallback) scene.
- `src/ui/` – HUD and styles.
- `tests/` – Vitest tests, run in Node.
