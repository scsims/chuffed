# Performance

How the game keeps up, what was measured when it was last gone over (after
step 19), and how to go over it again.

## What was found

Measured in real play on seed 42, in the desktop app's browser pane (835 ×
889) on an **Intel UHD** graphics chip. Frames a second, with the clock at ×1
and at ×8:

| Where | Before ×1 | Before ×8 | After ×1 | After ×8 |
|---|---|---|---|---|
| Behind the engine, at the start | 33 | 5 | 67 | 66 |
| Home yard from above | 27 | 5 | 55 | 55 |
| Marshalling yard from above | 12 | 4 | 60 | 59 |
| Docks | 34 | 5 | 87 | 87 |
| Country yard | 26 | 5 | 60 | 59 |
| High over the city | 28 | 5 | 68 | 68 |

Loading went from 45 s to about 20 s.

## What keeps it quick

**The railway** (`sim/rolling/Railway.ts`)

- Nearly every wagon stands still with nothing moving near it. What's on
  either side of it and the forces on it are kept, and worked out again only
  when something near moves, points are thrown, a coupling is made or parted,
  its brake or load changes, or somebody puts it elsewhere. Engines are always
  worked out: they're in steam.
- It gives exactly the results it did before, to the last bit, over an hour
  and a half's traffic on three seeds. Keep it so: it's the only easy way to
  be sure of a change here.
- Anything new that can set a standing vehicle moving must be noticed in
  `lookAround` or by `rest` in `substep`. `tests/rolling/atRest.test.ts` has
  the cases there are now. A vehicle's `position` is replaced, never altered
  in place: that's how a move is seen.
- `Track.changes` counts the points thrown. Set points through the `Track`.

**The signalmen** look only at vehicles that have moved since they last
looked, and for a train approaching, only at those on the line they're
looking along (`Railway.on`).

**The drawing**

- `freeze` fixed scenery. three.js otherwise goes through every object in the
  scene each frame, shown or not: there are over 90,000. To move part of
  something frozen, as a signal's arm, call `moved` on it after.
- `FogCull` leaves out what's lost in the fog. Give it anything fixed that's
  added to the scene.
- A vehicle that's still, or beyond the fog, is left as it was
  (`updateVehicleView`). One with something in it worked by other code, as the
  cab, must be marked `live`.
- A vehicle's parts are merged into a mesh to a material, and vehicles alike
  share the geometry (`pooled`).
- Hedges and tree crowns are drawn plainer beyond 130 m.
- Aboard, your own engine is drawn before anything else (`engineFirst`), so
  the scenery the cab hides isn't shaded. Skipping what can't be seen through
  the cab's openings was tried, and gained nothing: the scenery's in pieces
  too big for it.
- The lamps' glows, their pools of light and their streaks in the wet aren't
  drawn by day (`updateNearLamps`). Anything new that shows only when the
  lamps are lit belongs in `litOnly` there.
- The shading in corners is worked out at half resolution outside, and about
  a third in the cab.

**The shaders** use `smoothNoise`, read from a texture, not `mx_noise_float`,
which is worked out for every pixel. The lamps' light on the stock is skipped
by day.

**Building the world**: nearest-point searches (`LineFrame.locate`,
`PointField.distance`) pass over ground that can't hold the answer. The towns,
timetable and ground come out identical.

## The graphics card

On a laptop with two, Chrome on Windows gives a page the slower one, and takes
no notice of the game asking for the faster. To change it: Windows Settings,
System, Display, Graphics; add the browser; Options; High performance; then
restart the browser.

## Where the time goes now

- On the Intel chip, the graphics card is the limit nearly everywhere; the
  processor needs 5–11 ms a frame.
- The heaviest view is close in among a full marshalling yard: 35–40 a second.
- The cab at the steelworks (seed 3) was 37, and is 48. Of what's left there,
  the country's hedges and trees take some 3 ms a frame, and the cab's own
  paint and the track under 2 each.
- Of the loading, about 7 s goes on the towns and the ground, 4 s on the
  lineside and 3 s on the stock.

## Going over it again

- The browser pane must be on show, and nothing else running: a hidden page is
  held to a few frames a second.
- Check the clock is running before measuring. With the start screen up, the
  simulation stands still.
- Time `railway.step`, `traffic.update`, the signalmen's `update` and
  `renderer.render` by wrapping them through `window.chuffed`. If they come to
  much less than the frame, the graphics card is the limit: halve
  `renderer.setPixelRatio` to see whether it's pixels or triangles.
