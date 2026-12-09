import { buildSmallYard, type TrackEvent, type TrackPosition } from './sim';
import { createWorld } from './render/scene';
import { createTrackMesh } from './render/trackMesh';
import { createWagonMarker, placeOnTrack } from './render/wagonMarker';

/**
 * Prototype 0: the small yard in 3D, with a wagon you can push around it
 * and points you can throw, to exercise the track graph.
 */

const SPEED = 6; // m/s, a brisk shunting pace for the marker

const yard = buildSmallYard();
const { track } = yard;
const world = await createWorld(document.getElementById('app')!);
world.scene.add(createTrackMesh(track));

const wagon = createWagonMarker();
world.scene.add(wagon);

const headshunt = track.segments.find((s) => s.name === 'Headshunt')!;
let position: TrackPosition = { seg: headshunt.id, s: 60, dir: 1 };
const log: string[] = [];

const held = new Set<string>();
window.addEventListener('keydown', (e) => {
  held.add(e.key);
  const n = Number(e.key);
  const id = yard.ladder[n];
  if (Number.isInteger(n) && id && !e.repeat) {
    note(`${id} thrown to ${track.togglePoints(id)}`);
    drawHud();
  }
});
window.addEventListener('keyup', (e) => held.delete(e.key));

function note(text: string) {
  log.unshift(text);
  log.length = Math.min(log.length, 5);
}

function describe(e: TrackEvent): string | null {
  switch (e.type) {
    case 'points-facing':
      return `Facing through ${e.points} (${e.leg})`;
    case 'points-trailing':
      return `Trailing through ${e.points} (${e.leg})`;
    case 'points-run-through':
      return `<span class="warn">Ran through ${e.points}! Set for the other leg</span>`;
    case 'end-of-line':
      return 'Buffers';
  }
}

const hud = document.getElementById('hud')!;
function drawHud() {
  const seg = track.segment(position.seg);
  const points = yard.ladder
    .map((id, i) => {
      const setting = track.points(id).setting;
      return `<span>[${i}]</span><span>${id}</span><span class="${setting}">${setting}</span>`;
    })
    .join('');
  hud.innerHTML = `
    <h1>Chuffed · goods yard</h1>
    <div>On: ${seg.name ?? `segment ${seg.id}`} @ ${position.s.toFixed(1)} m</div>
    <div class="points">${points}</div>
    <div class="keys">↑/↓ push the wagon · 0–3 throw points · drag to orbit</div>
    <div class="log">${log.join('<br>')}</div>`;
}

let last = performance.now();
let lastSeg = -1;
world.renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  const dir = (held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0);
  if (dir !== 0) {
    const r = track.move(position, dir * SPEED * dt);
    position = r.position;
    for (const e of r.events) {
      const text = describe(e);
      if (text && text !== log[0]) note(text);
    }
  }

  const pose = track.poseAt(position);
  placeOnTrack(wagon, pose);
  // Keep the camera looking at the wagon, preserving the user's orbit.
  const dx = pose.x - world.controls.target.x;
  const dz = pose.z - world.controls.target.z;
  world.controls.target.x += dx;
  world.controls.target.z += dz;
  world.camera.position.x += dx;
  world.camera.position.z += dz;
  world.controls.update();

  if (dir !== 0 || position.seg !== lastSeg || hud.innerHTML === '') drawHud();
  lastSeg = position.seg;
  world.renderer.render(world.scene, world.camera);
});
drawHud();
