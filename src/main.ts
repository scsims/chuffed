import * as THREE from 'three/webgpu';
import {
  AutoFireman,
  BRAKE_VAN_20T,
  buildBlackbrook,
  buildSmallYard,
  JINTY,
  LONG_TON,
  MPH,
  OPEN_WAGON_12T,
  Railway,
  RAIL_CONDITION_NAMES,
  RAIL_CONDITIONS,
  type RailCondition,
  type RailwayEvent,
  type Vehicle,
  type VehicleEnd,
} from './sim';
import { createWorld } from './render/scene';
import { createTrackMesh } from './render/trackMesh';
import { CouplingViews, createVehicleView, updateVehicleView } from './render/vehicleMesh';
import { describeSteamEvent, renderFootplate } from './ui/footplate';
import { ParticleSystem } from './render/particles';
import { ExhaustBeats, LocoEffects } from './render/locoEffects';
import { Soundscape } from './audio/Soundscape';
import { RailJoints } from './audio/RailJoints';
import { Rain } from './render/rain';
import { createCityMesh } from './render/cityMesh';
import { CitySmoke } from './render/citySmoke';
import { generateCity, sampleTrack } from './world';
import { createSignalBoxBuilding, SignalViews } from './render/signalMesh';
import { describeSignallingEvent, renderSignalBox } from './ui/signalbox';

/**
 * Prototype 3: a Jinty in steam, a yard full of loose-coupled wagons, and a
 * signal box working the junction with the main line. Drive and fire the
 * engine, play shunter, and whistle up the signalman for the road.
 */

const yard = buildSmallYard();
const { track } = yard;
const railway = new Railway(track);
const { box, signalman } = buildBlackbrook(railway, yard);
const seg = (name: string) => track.segments.find((s) => s.name === name)!.id;

// ---- Stock ------------------------------------------------------------------

const loco = railway.addVehicle(JINTY, { seg: seg('Headshunt'), s: 40, dir: 1 }, 'LMS 7456');
const engine = loco.engine!;
// The assist starts on so the yard can be worked straight away; Y hands the shovel over.
const autoFireman = new AutoFireman();
loco.autoFireman = autoFireman;

const loaded = (v: Vehicle) => ((v.load = 12 * LONG_TON), v);
railway
  .placeRake({ seg: seg('Road 2'), s: 60, dir: 1 }, [
    [OPEN_WAGON_12T, 'Ashworth Coal Co. 112'],
    [OPEN_WAGON_12T, 'Ardwick Colliery 61'],
    [OPEN_WAGON_12T, 'Bradshaw & Sons 27'],
    [OPEN_WAGON_12T, 'LMS 304512'],
    [BRAKE_VAN_20T, 'LMS brake van 284110'],
  ])
  .slice(0, 4)
  .forEach(loaded);

const road3 = seg('Road 3');
['Hulme Gas Works 9', 'Irwell Chemical 33', 'Pendlebury Coal 270'].forEach((label, i) => {
  const w = railway.addVehicle(OPEN_WAGON_12T, { seg: road3, s: 70 + i * 7, dir: 1 }, label);
  if (i === 2) w.handBrakeOn = true;
});

railway.placeRake({ seg: seg('Road 4'), s: 55, dir: 1 }, [
  [OPEN_WAGON_12T, 'Salford Brick 14'],
  [OPEN_WAGON_12T, 'Ancoats Mill 5'],
]);

// ---- Scene ------------------------------------------------------------------

const world = await createWorld(document.getElementById('app')!);
world.scene.add(createTrackMesh(track));
const views = railway.vehicles.map((v) => {
  const view = createVehicleView(v);
  world.scene.add(view.root);
  return view;
});
const couplingViews = new CouplingViews();
world.scene.add(couplingViews.group);
// The city round the railway: the same seed always builds the same city (?seed=N for another).
const citySeed = Number(new URLSearchParams(location.search).get('seed') ?? 1930);
const city = generateCity({ seed: citySeed, rail: sampleTrack(track) });
world.scene.add(createCityMesh(city));
const signalViews = new SignalViews(box, track);
world.scene.add(signalViews.group);
// The box stands beside the main, looking across the junction.
world.scene.add(createSignalBoxBuilding(box.name, 262, -21));

const marker = new THREE.Mesh(
  new THREE.ConeGeometry(0.4, 0.9, 12),
  new THREE.MeshStandardMaterial({ color: 0xf2c35b, emissive: 0x7a5a10 }),
);
marker.rotation.x = Math.PI;
world.scene.add(marker);

const particles = new ParticleSystem();
world.scene.add(particles.mesh);
const locoEffects = new LocoEffects(particles, railway, loco);
const exhaustBeats = new ExhaustBeats();
const citySmoke = new CitySmoke(particles, city.chimneys);

// ---- Weather ----------------------------------------------------------------

const rain = new Rain();
world.scene.add(rain.lines);
/** How the sky looks for each rail condition: 0 dry, 1 pouring. */
const WETNESS: Record<RailCondition, number> = { dry: 0, damp: 0.45, wet: 1 };
function setWeather(condition: RailCondition) {
  railway.railCondition = condition;
  world.setWetness(WETNESS[condition]);
  rain.setIntensity(condition === 'dry' ? 0 : condition === 'damp' ? 0.3 : 1);
}

// ---- Sound ------------------------------------------------------------------

const sound = new Soundscape();
const railJoints = new RailJoints();
// Browsers only allow audio after a gesture: start on the first key or click.
const startSound = () => sound.start();
window.addEventListener('keydown', startSound, { once: true });
window.addEventListener('pointerdown', startSound, { once: true });
const centreOf = (v: Vehicle) => {
  const p = railway.bodyPose(v);
  return { x: p.x, y: p.y + 2, z: p.z };
};

// ---- Input ------------------------------------------------------------------

let selected: Vehicle = loco;
const held = new Set<string>();
const log: string[] = [];
const note = (text: string) => {
  if (log[0] === text) return;
  log.unshift(text);
  log.length = Math.min(log.length, 6);
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** The next setting in a list, wrapping round. */
const cycle = (value: number, steps: number[]) => steps[(steps.findIndex((s) => s >= value - 1e-6) + 1) % steps.length]!;

function toggleCoupling(end: VehicleEnd) {
  if (railway.couplingAt(selected, end)) {
    railway.uncouple(selected, end);
    note(`Uncoupled ${selected.label} (${end})`);
  } else {
    const r = railway.couple(selected, end);
    note(r.ok ? `Coupled ${r.coupling.a.label} to ${r.coupling.b.label}` : `Can't couple: ${r.reason}`);
  }
}

window.addEventListener('keydown', (e) => {
  held.add(e.code);
  const c = loco.controls!;
  switch (e.code) {
    case 'KeyW':
      c.regulator = clamp(Math.round((c.regulator + 0.1) * 10) / 10, 0, 1);
      break;
    case 'KeyS':
      c.regulator = clamp(Math.round((c.regulator - 0.1) * 10) / 10, 0, 1);
      break;
    case 'KeyD':
      c.reverser = clamp(c.reverser + 0.25, -1, 1);
      break;
    case 'KeyA':
      c.reverser = clamp(c.reverser - 0.25, -1, 1);
      break;
    case 'Tab': {
      e.preventDefault();
      const i = railway.vehicles.indexOf(selected);
      const n = railway.vehicles.length;
      selected = railway.vehicles[(i + (e.shiftKey ? n - 1 : 1)) % n]!;
      break;
    }
    case 'KeyC':
      if (!e.repeat) toggleCoupling('front');
      break;
    case 'KeyX':
      if (!e.repeat) toggleCoupling('rear');
      break;
    case 'KeyH':
      if (!e.repeat && selected.spec.handBrakeForce > 0) {
        selected.handBrakeOn = !selected.handBrakeOn;
        note(`${selected.label}: hand brake ${selected.handBrakeOn ? 'on' : 'off'}`);
      }
      break;
    case 'KeyL':
      if (!e.repeat && selected.spec.capacity > 0) {
        selected.load = selected.load > 0 ? 0 : selected.spec.capacity;
        note(`${selected.label} ${selected.load > 0 ? 'loaded' : 'emptied'}`);
      }
      break;
    // ---- The fireman's side ----
    case 'KeyF':
      if (!engine.fire()) {
        if (!engine.fireman.fireholeDoor) note('Open the firehole door first (E)');
        else if (engine.bunkerCoal <= 0) note('The bunker is empty');
      }
      break;
    case 'KeyE':
      if (!e.repeat) engine.fireman.fireholeDoor = !engine.fireman.fireholeDoor;
      break;
    case 'KeyR':
      if (!e.repeat) engine.fireman.damper = cycle(engine.fireman.damper, [0, 0.25, 0.5, 0.75, 1]);
      break;
    case 'KeyB':
      if (!e.repeat) engine.fireman.blower = cycle(engine.fireman.blower, [0, 0.25, 0.5, 1]);
      break;
    case 'KeyI':
    case 'KeyO':
      if (!e.repeat) {
        const i = e.code === 'KeyI' ? 0 : 1;
        engine.fireman.injectors[i] = !engine.fireman.injectors[i];
      }
      break;
    case 'KeyK':
      if (!e.repeat) {
        const next = RAIL_CONDITIONS[(RAIL_CONDITIONS.indexOf(railway.railCondition) + 1) % RAIL_CONDITIONS.length]!;
        setWeather(next);
        note(`Weather: ${RAIL_CONDITION_NAMES[next]}`);
      }
      break;
    case 'KeyG':
      if (!e.repeat) loco.sanding = !loco.sanding;
      break;
    case 'KeyM':
      if (!e.repeat) {
        sound.setMuted(!sound.muted);
        note(sound.muted ? 'Sound off' : 'Sound on');
      }
      break;
    case 'KeyY':
      if (!e.repeat) {
        loco.autoFireman = loco.autoFireman ? null : autoFireman;
        note(loco.autoFireman ? 'Auto-fireman on' : 'Auto-fireman off: you have the shovel');
      }
      break;
    default: {
      const id = e.code.startsWith('Digit') ? yard.ladder[Number(e.code.slice(5))] : undefined;
      if (id && !e.repeat) {
        const r = railway.throwPoints(id);
        note(r.ok ? `${id} thrown to ${r.setting}` : `Can't throw ${r.reason}`);
      }
    }
  }
});
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => held.clear());

/** Sounds for things that happen in the simulation. */
function hear(e: RailwayEvent) {
  switch (e.type) {
    case 'buffer-impact':
      sound.clank(centreOf(e.a), e.speed, 'buffer');
      break;
    case 'coupling-snatch':
      sound.clank(centreOf(e.a), e.speed, 'snatch');
      break;
    case 'coupling-broken':
      sound.clank(centreOf(e.a), 2, 'snatch');
      break;
    case 'engine':
      if (e.event.type === 'fired') sound.shovel(centreOf(e.vehicle));
      break;
  }
}

function describe(e: RailwayEvent): string | null {
  const mph = (v: number) => `${(v / MPH).toFixed(1)} mph`;
  switch (e.type) {
    case 'buffer-impact':
      return e.b ? `Buffered up: ${e.a.label} / ${e.b.label} at ${mph(e.speed)}` : `${e.a.label} hit the stops at ${mph(e.speed)}`;
    case 'coupling-snatch':
      return `Snatch: ${e.a.label} / ${e.b.label} at ${mph(e.speed)}`;
    case 'coupling-broken':
      return `<span class="warn">Coupling broken between ${e.a.label} and ${e.b.label}!</span>`;
    case 'points-run-through':
      return `<span class="warn">${e.vehicle.label} ran through ${e.points}!</span>`;
    case 'engine':
      return describeSteamEvent(e.event);
    case 'wheelslip':
      return e.slipping ? `<span class="warn">${e.vehicle.label} is slipping!</span>` : `${e.vehicle.label} has her feet again`;
    case 'skid':
      return e.skidding && Math.abs(e.vehicle.velocity) > 0.5 ? `<span class="warn">${e.vehicle.label}: wheels locked, sliding</span>` : null;
  }
}

// ---- HUD --------------------------------------------------------------------

const hud = document.getElementById('hud')!;
function endState(v: Vehicle, end: VehicleEnd): string {
  const c = railway.couplingAt(v, end);
  if (c) return `coupled to ${(c.a === v ? c.b : c.a).label}`;
  const n = railway.neighbourAt(v, end);
  if (!n || n.gap > 20) return 'free';
  return `${n.b ? n.b.label : 'buffer stop'} ${n.gap.toFixed(2)} m away`;
}

function drawHud() {
  const c = loco.controls!;
  const gear =
    c.reverser === 0 ? 'mid gear' : `${c.reverser > 0 ? 'fore' : 'back'} gear ${Math.abs(c.reverser * 100).toFixed(0)}%`;
  const points = yard.ladder
    .map((id, i) => {
      const setting = track.points(id).setting;
      const locked = railway.pointsOccupied(id) ? ' 🔒' : '';
      return `<span>[${i}]</span><span>${id}</span><span class="${setting}">${setting}${locked}</span>`;
    })
    .join('');
  const s = selected;
  hud.innerHTML = `
    <h1>Chuffed · goods yard</h1>
    <div><b>${loco.label}</b> ${(Math.abs(loco.velocity) / MPH).toFixed(1)} mph</div>
    <div>Regulator ${(c.regulator * 100).toFixed(0)}% · ${gear} · brake ${(c.brake * 100).toFixed(0)}%</div>
    <div class="points">${points}</div>
    <div><b>${s.label}</b>${s.load > 0 ? ' (loaded)' : ''}${s.handBrakeOn ? ' · <span class="reverse">hand brake on</span>' : ''}</div>
    <div>front: ${endState(s, 'front')}</div>
    <div>rear: ${endState(s, 'rear')}</div>
    <div class="keys">
      W/S regulator · A/D reverser · Space steam brake<br>
      0–3 throw hand points · Tab select vehicle<br>
      C/X couple or uncouple front/rear · H hand brake · L load<br>
      Q whistle (at a signal: ask for the road) · M sound ${sound.muted ? 'off' : sound.started ? 'on' : '(press any key)'}
    </div>
    <div class="log">${log.join('<br>')}</div>`;
  footplate.innerHTML = renderFootplate(loco, railway.railCondition, loco.autoFireman !== null);
  signalboxPanel.innerHTML = renderSignalBox(box, signalman);
}
const footplate = document.getElementById('footplate')!;
const signalboxPanel = document.getElementById('signalbox')!;

// Handle for poking at the simulation from the browser console during development.
if (import.meta.env.DEV) Object.assign(window, { chuffed: { railway, track, loco, engine, sound, particles, box, signalman, yard, world, signalViews, city } });

// ---- Loop -------------------------------------------------------------------

let last = performance.now();
let hudTimer = 0;
world.renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  const c = loco.controls!;
  c.brake = clamp(c.brake + (held.has('Space') ? 1 : -1) * dt, 0, 1);
  c.whistle = held.has('KeyQ');

  railway.step(dt);
  for (const e of railway.drainEvents()) {
    hear(e);
    const text = describe(e);
    if (text) note(text);
  }
  signalman.update(dt);
  for (const e of signalman.drainEvents()) {
    const text = describeSignallingEvent(e);
    if (text) note(text);
  }
  signalViews.update(dt);

  for (const view of views) updateVehicleView(view, railway);
  couplingViews.update(railway);

  // Smoke, steam and sound.
  const beats = exhaustBeats.update(loco, dt);
  locoEffects.update(dt, beats);
  citySmoke.update(dt, world.camera.position);
  particles.update(dt);
  const right = new THREE.Vector3().setFromMatrixColumn(world.camera.matrixWorld, 0);
  sound.setListener(world.camera.position, right.x, right.z);
  const engineAt = centreOf(loco);
  for (const steam of beats) sound.chuff(engineAt, Math.min(1.5, Math.sqrt(steam / 0.4)), loco.velocity);
  railJoints.update(railway, sound, world.camera.position);
  sound.update(engineAt, {
    safety: engine.safetyValvesLifted,
    blower: engine.fireman.blower,
    injectors: engine.fireman.injectors.filter(Boolean).length,
    speed: loco.velocity,
    whistle: engine.whistleSounding,
    pressure: engine.pressureGauge / engine.spec.workingPressure,
    slip: loco.slipping ? loco.wheelSpeed - loco.velocity : 0,
    skid: railway.vehicles.reduce((m, v) => (v.skidding ? Math.max(m, Math.abs(v.velocity)) : m), 0),
  });
  rain.update(dt, world.camera.position);

  const pose = railway.bodyPose(selected);
  marker.position.set(pose.x, pose.y + 5.2, pose.z);

  // Keep the camera on the selected vehicle, preserving the user's orbit.
  const dx = pose.x - world.controls.target.x;
  const dz = pose.z - world.controls.target.z;
  world.controls.target.x += dx;
  world.controls.target.z += dz;
  world.camera.position.x += dx;
  world.camera.position.z += dz;
  world.controls.update();

  hudTimer -= dt;
  if (hudTimer <= 0) {
    drawHud();
    hudTimer = 0.1;
  }
  world.renderer.render(world.scene, world.camera);
});
