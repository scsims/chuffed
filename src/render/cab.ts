import * as THREE from 'three/webgpu';
import { PSI, type Vehicle } from '../sim';
import { JINTY_CAB, footplateOf, type CabSpec } from './vehicleMesh';

/**
 * An engine's footplate: the backhead with its fittings, the gauges, and the
 * handles the crew work, built into the engine's model so they ride with it.
 * They're laid out for the Jinty's cab (`JINTY_CAB`) and moved to stand in
 * each engine's own: the backhead and its fittings behind its cab front, on
 * its floor; the hand brake and the coal at the back of its cab.
 * Every handle can be worked with the mouse (see CabInput); the keyboard
 * still works too, and the handles follow whichever moved them.
 *
 * LMS engines were driven from the left, so the driver's fittings are on
 * the left (-z) and the fireman's on the right (+z). Positions are in the
 * engine's frame: x forward, y up from the rail top, z to the right.
 */

export type ControlKind = 'drag' | 'turn' | 'click' | 'hold';

export interface CabControl {
  name: string;
  kind: ControlKind;
  /** Objects the pointer picks the control up by. */
  hit: THREE.Object3D[];
  /** drag and turn: the setting, and its range. */
  get?: () => number;
  set?: (value: number) => void;
  range?: [number, number];
  /** drag: where the hand is at a setting, in the engine's frame. */
  grip?: (value: number) => THREE.Vector3;
  /** turn: change per pixel dragged upwards. */
  rate?: number;
  /** click: what a click does, and a hold's press and release. */
  click?: (target: THREE.Object3D) => void;
  hold?: (down: boolean) => void;
  /** What it is and how it's set, for the tooltip. */
  describe: () => string;
}

const C = JINTY_CAB;
/** The face of the firebox backhead, where most fittings are. */
const BH = -1.96;
const FLOOR = C.floor;

const mat = (color: number, roughness = 0.6, metalness = 0, emissive = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive });
const M = {
  backhead: mat(0x1c1b19, 0.55, 0.3),
  brass: mat(0xb8913f, 0.3, 0.85),
  steel: mat(0x8e8a82, 0.3, 0.9),
  iron: mat(0x26231f, 0.7, 0.5),
  red: mat(0x8a1f17, 0.5, 0.1),
  wood: mat(0x5a3d22, 0.8),
  glass: new THREE.MeshStandardMaterial({ color: 0xcfe3e8, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.25 }),
  water: mat(0x6f8f96, 0.2, 0.1),
  coal: mat(0x111010, 0.85, 0.2),
  glow: new THREE.MeshBasicMaterial({ color: 0xff8a2a }),
};

const box = (l: number, h: number, w: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(l, h, w), m);
  mesh.position.set(x, y, z);
  return mesh;
};
/** A rod along y. */
const rod = (r: number, l: number, m: THREE.Material) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), m);
/** A handwheel facing the crew (axis along x). */
function handwheel(radius: number, m: THREE.Material, spokes = 4): THREE.Group {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.12, 8, 28), m);
  rim.rotation.y = Math.PI / 2;
  g.add(rim);
  for (let i = 0; i < spokes; i++) {
    const s = box(0.012, radius * 2, radius * 0.14, m);
    s.rotation.x = (i / spokes) * Math.PI;
    g.add(s);
  }
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, 0.04, 12), m);
  boss.rotation.z = Math.PI / 2;
  g.add(boss);
  return g;
}

/** A dial's face: a cream card with a 270° scale. Angles run clockwise from straight up. */
const SWEEP = (3 * Math.PI) / 4;
function dialFace(max: number, step: number, red: number | null, label: string): THREE.CanvasTexture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d')!;
  const c = n / 2;
  ctx.fillStyle = '#e9e0c8';
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();
  const at = (v: number) => -SWEEP + (2 * SWEEP * v) / max;
  const point = (a: number, r: number) => [c + Math.sin(a) * r, c - Math.cos(a) * r] as const;
  if (red !== null) {
    ctx.strokeStyle = '#b3261e';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.8, at(red) - Math.PI / 2, at(red + max * 0.03) - Math.PI / 2);
    ctx.stroke();
  }
  ctx.strokeStyle = '#1b1712';
  ctx.fillStyle = '#1b1712';
  ctx.font = `bold ${n * 0.09}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= max + 1e-6; v += step / 5) {
    const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const a = at(v);
    const [x0, y0] = point(a, c * 0.88);
    const [x1, y1] = point(a, c * (major ? 0.72 : 0.8));
    ctx.lineWidth = major ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (major) {
      const [tx, ty] = point(a, c * 0.56);
      ctx.fillText(String(Math.round(v)), tx, ty);
    }
  }
  // The name under the hub, clear of the figures at the foot of the scale.
  let size = n * 0.075;
  ctx.font = `${size}px Georgia, serif`;
  const width = ctx.measureText(label).width;
  if (width > c * 0.8) ctx.font = `${(size *= (c * 0.8) / width)}px Georgia, serif`;
  ctx.fillText(label, c, c * 1.24);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * A pressure gauge facing the crew, with a needle that `set` moves: the
 * dial sunk in a brass case, behind a rim. Out along the line, far from
 * the world's origin, positions are good to about a millimetre: the dial
 * stands a centimetre clear of the case's back, the needle clear of the
 * dial, or they flicker through each other as she moves.
 */
function gauge(max: number, step: number, red: number | null, label: string, radius = 0.1) {
  const g = new THREE.Group();
  // The case (x from −0.025 to +0.025, the crew towards −x), closed at the back.
  const R = radius * 1.08;
  const turn = (m: THREE.Mesh) => ((m.rotation.z = Math.PI / 2), m);
  g.add(turn(new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.05, 28, 1, true), M.brass)));
  const back = new THREE.Mesh(new THREE.CircleGeometry(R, 28).rotateY(Math.PI / 2), M.brass);
  back.position.x = 0.025;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, radius * 0.07, 8, 28).rotateY(Math.PI / 2), M.brass);
  rim.position.x = -0.025;
  g.add(back, rim);
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 1.04, 32).rotateY(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: dialFace(max, step, red, label), roughness: 0.4 }),
  );
  face.position.x = 0.012;
  g.add(face);
  const needle = new THREE.Group();
  const blade = box(0.004, radius * 0.85, 0.008, M.iron, 0, radius * 0.35, 0);
  const hub = turn(new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.08, radius * 0.08, 0.006, 12), M.iron));
  needle.add(blade, hub);
  needle.position.x = 0.004;
  g.add(needle);
  return {
    group: g,
    set(value: number) {
      const v = Math.min(Math.max(value, 0), max * 1.04);
      needle.rotation.x = -SWEEP + (2 * SWEEP * v) / max;
    },
  };
}

export interface CabState {
  /** The driver's steam brake handle has been moved with the mouse: the keyboard ramp leaves it be. */
  brakeByHand: boolean;
  /** The whistle handle is held down. */
  whistle: boolean;
}

export class Cab {
  readonly group = new THREE.Group();
  readonly controls: CabControl[] = [];
  /** The engine's cab, in its body's frame. */
  readonly footplate: CabSpec;
  readonly state: CabState = { brakeByHand: false, whistle: false };
  private readonly animate: Array<(dt: number) => void> = [];
  private readonly fireLight: THREE.PointLight;
  private readonly glow: THREE.Mesh;

  constructor(
    private readonly loco: Vehicle,
    body: THREE.Object3D,
    private readonly note: (text: string) => void,
  ) {
    const engine = loco.engine!;
    const controls = loco.controls!;
    const f = engine.fireman;
    const g = this.group;
    body.add(g);
    const F = (this.footplate = footplateOf(loco.spec));
    g.position.set(F.front - C.front, F.floor - C.floor, 0);
    // What stands at the back of the cab, moved again for a longer or shorter cab.
    const rear = new THREE.Group();
    rear.position.x = F.back - F.front - (C.back - C.front);
    g.add(rear);

    // ---- The backhead: the back of the firebox, standing into the cab ------
    const top = 2.96;
    g.add(box(BH - C.front, top - FLOOR, 1.3, M.backhead, (BH + C.front) / 2, (top + FLOOR) / 2, 0));
    // Clothing band and a handrail across the top.
    g.add(box(0.02, 0.04, 1.3, M.brass, BH - 0.005, top - 0.08, 0));

    // ---- Firehole: two sliding doors over the glow -------------------------
    const fireY = FLOOR + 0.55;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3).rotateY(-Math.PI / 2), M.glow);
    this.glow.position.set(BH - 0.004, fireY, 0);
    g.add(this.glow);
    g.add(box(0.03, 0.05, 0.62, M.iron, BH - 0.012, fireY + 0.18, 0), box(0.03, 0.05, 0.62, M.iron, BH - 0.012, fireY - 0.18, 0));
    const doors = [-1, 1].map((side) => {
      const d = box(0.02, 0.32, 0.21, M.iron, BH - 0.03, fireY, side * 0.105);
      const handle = box(0.03, 0.03, 0.05, M.steel, -0.02, 0, side * 0.06);
      d.add(handle);
      g.add(d);
      return { d, side };
    });
    let doorOpen = f.fireholeDoor ? 1 : 0;
    this.animate.push((dt) => {
      doorOpen += Math.sign((f.fireholeDoor ? 1 : 0) - doorOpen) * Math.min(Math.abs((f.fireholeDoor ? 1 : 0) - doorOpen), dt * 4);
      for (const { d, side } of doors) d.position.z = side * (0.105 + doorOpen * 0.21);
    });
    this.controls.push({
      name: 'Firehole doors',
      kind: 'click',
      hit: doors.map((d) => d.d),
      click: () => (f.fireholeDoor = !f.fireholeDoor),
      describe: () => `Firehole doors ${f.fireholeDoor ? 'open' : 'shut'} · click to ${f.fireholeDoor ? 'shut' : 'open'}`,
    });
    const shovel = () => {
      if (engine.fire()) return;
      if (!f.fireholeDoor) this.note('Open the firehole doors first');
      else if (engine.bunkerCoal <= 0) this.note('The bunker is empty');
    };
    this.controls.push({
      name: 'Fire',
      kind: 'click',
      hit: [this.glow],
      click: shovel,
      describe: () => `The fire: ${engine.fireMass.toFixed(0)} kg on the grate · click to fire a shovelful`,
    });
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 4.5, 2);
    this.fireLight.position.set(BH - 0.35, fireY, 0);
    g.add(this.fireLight);
    // A gauge lamp, so the dials can be read in a dark cab.
    const lamp = new THREE.PointLight(0xffd9a0, 0.5, 2.5, 2);
    lamp.position.set(BH - 0.3, 3.35, 0);
    g.add(lamp);

    // ---- Regulator: a handle pivoted on the backhead, swung to the driver's side to open ----
    const REG_PIVOT = new THREE.Vector3(BH - 0.05, 2.76, -0.2);
    const REG_LENGTH = 0.44;
    const REG_SWING = (70 * Math.PI) / 180;
    const regulator = new THREE.Group();
    regulator.position.copy(REG_PIVOT);
    const regBar = box(0.035, REG_LENGTH, 0.05, M.steel, 0, -REG_LENGTH / 2, 0);
    const regGrip = rod(0.026, 0.14, M.wood);
    regGrip.rotation.z = Math.PI / 2;
    regGrip.position.set(-0.06, -REG_LENGTH, 0);
    const regBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 16), M.brass);
    regBoss.rotation.z = Math.PI / 2;
    regulator.add(regBar, regGrip, regBoss);
    g.add(regulator);
    this.controls.push({
      name: 'Regulator',
      kind: 'drag',
      hit: [regBar, regGrip],
      get: () => controls.regulator,
      set: (v) => (controls.regulator = v),
      range: [0, 1],
      grip: (v) => {
        const a = v * REG_SWING;
        return new THREE.Vector3(REG_PIVOT.x - 0.06, REG_PIVOT.y - REG_LENGTH * Math.cos(a), REG_PIVOT.z - REG_LENGTH * Math.sin(a));
      },
      describe: () => `Regulator ${(controls.regulator * 100).toFixed(0)}% · drag to open or shut`,
    });
    this.animate.push(() => (regulator.rotation.x = controls.regulator * REG_SWING));

    // ---- Steam brake valve, below the regulator on the driver's side --------
    const BRAKE_PIVOT = new THREE.Vector3(BH - 0.05, 2.3, -0.58);
    const BRAKE_LENGTH = 0.3;
    const brakeAngle = (v: number) => -0.6 + v * 1.4;
    const brake = new THREE.Group();
    brake.position.copy(BRAKE_PIVOT);
    const brakeBar = box(0.03, BRAKE_LENGTH, 0.035, M.steel, 0, BRAKE_LENGTH / 2, 0);
    const brakeKnob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), M.red);
    brakeKnob.position.y = BRAKE_LENGTH;
    const brakeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 14), M.brass);
    brakeBody.rotation.z = Math.PI / 2;
    brake.add(brakeBar, brakeKnob, brakeBody);
    g.add(brake);
    this.controls.push({
      name: 'Steam brake',
      kind: 'drag',
      hit: [brakeBar, brakeKnob],
      get: () => controls.brake,
      set: (v) => {
        controls.brake = v;
        this.state.brakeByHand = true;
      },
      range: [0, 1],
      grip: (v) => {
        const a = brakeAngle(v);
        return new THREE.Vector3(BRAKE_PIVOT.x, BRAKE_PIVOT.y + BRAKE_LENGTH * Math.cos(a), BRAKE_PIVOT.z + BRAKE_LENGTH * Math.sin(a));
      },
      describe: () => `Steam brake ${(controls.brake * 100).toFixed(0)}% · drag across to apply or release`,
    });
    this.animate.push(() => (brake.rotation.x = brakeAngle(controls.brake)));

    // ---- Whistle: a handle at the top of the backhead, pulled down ----------
    const whistle = new THREE.Group();
    whistle.position.set(BH - 0.04, 3.02, -0.62);
    const whistleHandle = box(0.2, 0.03, 0.035, M.steel, -0.1, 0, 0);
    const whistleKnob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), M.wood);
    whistleKnob.position.x = -0.2;
    whistle.add(whistleHandle, whistleKnob);
    g.add(whistle, box(0.06, 0.12, 0.06, M.brass, BH - 0.02, 3.04, -0.62));
    this.controls.push({
      name: 'Whistle',
      kind: 'hold',
      hit: [whistleHandle, whistleKnob],
      hold: (down) => (this.state.whistle = down),
      describe: () => 'Whistle · hold down to sound (at a signal: ask for the road)',
    });
    this.animate.push(() => (whistle.rotation.z = this.state.whistle || controls.whistle ? 0.45 : 0));

    // ---- Screw reverser on its pedestal, the driver's side, with its indicator ----
    const REV = { x: -2.12, z: -1.02, y: 2.42 };
    g.add(box(0.12, REV.y - FLOOR - 0.05, 0.12, M.iron, REV.x, (REV.y + FLOOR) / 2, REV.z));
    const revWheel = handwheel(0.15, M.steel, 3);
    revWheel.position.set(REV.x - 0.1, REV.y, REV.z);
    const revHandle = rod(0.016, 0.1, M.wood);
    revHandle.rotation.z = Math.PI / 2;
    revHandle.position.set(-0.05, 0.13, 0);
    revWheel.add(revHandle);
    g.add(revWheel);
    // The cut-off scale: fore gear at the top, back gear below.
    const scale = new THREE.Mesh(
      new THREE.PlaneGeometry(0.07, 0.3).rotateY(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: reverserScale(), roughness: 0.5 }),
    );
    scale.position.set(REV.x - 0.062, REV.y - 0.33, REV.z);
    const pointer = box(0.02, 0.012, 0.09, M.brass, REV.x - 0.07, 0, REV.z);
    g.add(scale, pointer);
    this.controls.push({
      name: 'Reverser',
      kind: 'turn',
      hit: [revWheel],
      get: () => controls.reverser,
      set: (v) => (controls.reverser = v),
      range: [-1, 1],
      rate: 0.005,
      describe: () => {
        const r = controls.reverser;
        const gear = Math.abs(r) < 0.02 ? 'mid gear' : `${r > 0 ? 'fore' : 'back'} gear, ${Math.abs(r * 75).toFixed(0)}% cut-off`;
        return `Reverser: ${gear} · drag up for forward, down for back`;
      },
    });
    this.animate.push(() => {
      revWheel.rotation.x = controls.reverser * Math.PI * 12;
      pointer.position.y = REV.y - 0.33 + controls.reverser * 0.13;
    });

    // ---- Gauges: boiler pressure in the middle, the steam chest on the driver's side ----
    const boilerGauge = gauge(250, 50, engine.spec.workingPressure / PSI, 'BOILER', 0.11);
    boilerGauge.group.position.set(BH - 0.02, 3.2, 0.02);
    const chestGauge = gauge(250, 50, null, 'STEAM CHEST', 0.085);
    chestGauge.group.position.set(BH - 0.02, 3.18, -0.3);
    g.add(boilerGauge.group, chestGauge.group);
    // Their pipes down to the backhead.
    g.add(box(0.025, 0.2, 0.025, M.brass, BH - 0.01, 3.02, 0.02), box(0.025, 0.2, 0.025, M.brass, BH - 0.01, 3.02, -0.3));
    this.animate.push(() => {
      boilerGauge.set(engine.pressureGauge / PSI);
      chestGauge.set(Math.max(0, (engine.chestPressure - (engine.pressure - engine.pressureGauge)) / PSI));
    });

    // ---- Water gauge glasses, one each side ---------------------------------
    const GLASS = { bottom: 2.28, length: 0.44 };
    for (const z of [-0.44, 0.44]) {
      g.add(box(0.06, 0.07, 0.06, M.brass, BH - 0.04, GLASS.bottom - 0.04, z), box(0.06, 0.07, 0.06, M.brass, BH - 0.04, GLASS.bottom + GLASS.length + 0.04, z));
      const tube = rod(0.017, GLASS.length, M.glass);
      tube.position.set(BH - 0.04, GLASS.bottom + GLASS.length / 2, z);
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 8).translate(0, 0.5, 0), M.water);
      column.position.set(BH - 0.04, GLASS.bottom, z);
      // The protector: brass rods round the glass.
      for (const dz of [-0.03, 0.03]) {
        const guard = rod(0.005, GLASS.length, M.brass);
        guard.position.set(BH - 0.075, GLASS.bottom + GLASS.length / 2, z + dz);
        g.add(guard);
      }
      g.add(tube, column);
      this.animate.push(() => {
        const level = Math.min(Math.max(engine.glassLevel, 0), 1);
        column.visible = engine.glassLevel > 0;
        // Bobbing a little as she rides: the real glass is never still on the move.
        const bob = Math.min(1, Math.abs(loco.velocity) / 10) * 0.015 * Math.sin(performance.now() / 180 + z * 9);
        column.scale.y = Math.max(0.001, Math.min(1, level + bob) * GLASS.length);
      });
    }

    // ---- Injector steam valves: the fireman's on his side, the driver's on his ----
    for (const [i, z] of [
      [0, 0.56],
      [1, -0.56],
    ] as const) {
      const wheel = handwheel(0.065, M.red, 3);
      wheel.position.set(BH - 0.06, 2.95, z);
      g.add(wheel, box(0.05, 0.05, 0.05, M.brass, BH - 0.02, 2.95, z));
      let turned = f.injectors[i] ? 1 : 0;
      this.animate.push((dt) => {
        const want = f.injectors[i] ? 1 : 0;
        turned += Math.sign(want - turned) * Math.min(Math.abs(want - turned), dt * 2.5);
        wheel.rotation.x = turned * Math.PI * 1.5;
      });
      this.controls.push({
        name: `Injector ${i + 1}`,
        kind: 'click',
        hit: [wheel],
        click: () => (f.injectors[i] = !f.injectors[i]),
        describe: () => `Injector ${i + 1} (${i === 0 ? "fireman's" : "driver's"} side) ${f.injectors[i] ? 'on' : 'off'} · click to turn ${f.injectors[i] ? 'off' : 'on'}`,
      });
    }

    // ---- Blower valve: a handwheel on the fireman's side -------------------
    const blower = handwheel(0.075, M.steel, 4);
    blower.position.set(BH - 0.06, 2.6, 0.3);
    g.add(blower, box(0.05, 0.05, 0.05, M.brass, BH - 0.02, 2.6, 0.3));
    this.controls.push({
      name: 'Blower',
      kind: 'turn',
      hit: [blower],
      get: () => f.blower,
      set: (v) => (f.blower = v),
      range: [0, 1],
      rate: 0.006,
      describe: () => `Blower ${(f.blower * 100).toFixed(0)}% · drag up to open, down to shut`,
    });
    this.animate.push(() => (blower.rotation.x = f.blower * Math.PI * 4));

    // ---- Ashpan damper: a lever on the floor, the fireman's side -----------
    const DAMPER_PIVOT = new THREE.Vector3(-2.06, FLOOR + 0.04, 0.6);
    const DAMPER_LENGTH = 0.55;
    const damperAngle = (v: number) => 0.45 - 0.9 * v;
    const damper = new THREE.Group();
    damper.position.copy(DAMPER_PIVOT);
    const damperBar = box(0.03, DAMPER_LENGTH, 0.03, M.iron, 0, DAMPER_LENGTH / 2, 0);
    const damperGrip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), M.steel);
    damperGrip.position.y = DAMPER_LENGTH;
    damper.add(damperBar, damperGrip);
    g.add(damper, box(0.25, 0.05, 0.06, M.iron, DAMPER_PIVOT.x, FLOOR + 0.03, DAMPER_PIVOT.z));
    this.controls.push({
      name: 'Damper',
      kind: 'drag',
      hit: [damperBar, damperGrip],
      get: () => f.damper,
      set: (v) => (f.damper = v),
      range: [0, 1],
      grip: (v) => {
        const a = damperAngle(v);
        return new THREE.Vector3(DAMPER_PIVOT.x - Math.sin(a) * DAMPER_LENGTH, DAMPER_PIVOT.y + Math.cos(a) * DAMPER_LENGTH, DAMPER_PIVOT.z);
      },
      describe: () => `Ashpan damper ${(f.damper * 100).toFixed(0)}% open · drag forward to open`,
    });
    this.animate.push(() => (damper.rotation.z = damperAngle(f.damper)));

    // ---- Sanding lever, on the cab side by the driver ----------------------
    const sander = new THREE.Group();
    sander.position.set(-1.9, 2.05, -C.halfWidth + 0.1);
    const sanderBar = box(0.025, 0.32, 0.025, M.steel, 0, 0.16, 0);
    const sanderKnob = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), M.wood);
    sanderKnob.position.y = 0.32;
    sander.add(sanderBar, sanderKnob);
    g.add(sander);
    this.controls.push({
      name: 'Sanders',
      kind: 'click',
      hit: [sanderBar, sanderKnob],
      click: () => (loco.sanding = !loco.sanding),
      describe: () => `Sanders ${loco.sanding ? 'on' : 'off'} · click to ${loco.sanding ? 'shut off' : 'sand the rails'}`,
    });
    this.animate.push(() => (sander.rotation.z = loco.sanding ? -0.5 : 0.25));

    // ---- Hand brake: a screw column at the back, the fireman's side ---------
    const HB = { x: -3.4, z: 0.95 };
    const column = rod(0.035, 1.0, M.iron);
    column.position.set(HB.x, FLOOR + 0.5, HB.z);
    rear.add(column);
    const crank = new THREE.Group();
    crank.position.set(HB.x, FLOOR + 1.02, HB.z);
    const crankArm = box(0.03, 0.03, 0.22, M.iron, 0, 0, 0.11);
    const crankHandle = rod(0.018, 0.1, M.wood);
    crankHandle.position.set(0, 0.05, 0.22);
    crank.add(crankArm, crankHandle);
    rear.add(crank);
    let wound = loco.handBrakeOn ? 1 : 0;
    this.animate.push((dt) => {
      const want = loco.handBrakeOn ? 1 : 0;
      wound += Math.sign(want - wound) * Math.min(Math.abs(want - wound), dt * 0.8);
      crank.rotation.y = wound * Math.PI * 10;
    });
    this.controls.push({
      name: 'Hand brake',
      kind: 'click',
      hit: [crankArm, crankHandle],
      click: () => (loco.handBrakeOn = !loco.handBrakeOn),
      describe: () => `Hand brake ${loco.handBrakeOn ? 'on' : 'off'} · click to ${loco.handBrakeOn ? 'wind off' : 'screw on'}`,
    });

    // ---- The coal: the shovelling plate at the bunker's front ---------------
    const coal = new THREE.Group();
    const rng = mulberry(7);
    for (let i = 0; i < 26; i++) {
      const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.05 + rng() * 0.07, 0), M.coal);
      lump.position.set(C.back + 0.15 + rng() * 0.3, FLOOR + 0.04 + rng() * 0.16 * (1 - Math.abs(rng() - 0.5)), 0.05 + rng() * 0.7);
      lump.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      coal.add(lump);
    }
    rear.add(coal);
    // The shovel, propped against the bunker.
    const blade = box(0.32, 0.02, 0.26, M.steel, C.back + 0.5, FLOOR + 0.06, -0.2);
    blade.rotation.z = 0.1;
    rear.add(blade);
    this.controls.push({
      name: 'Coal',
      kind: 'click',
      hit: [coal, blade],
      click: shovel,
      describe: () => `Bunker: ${(engine.bunkerCoal / 1000).toFixed(2)} t · click to fire a shovelful`,
    });
    this.animate.push(() => (coal.visible = engine.bunkerCoal > 0));

    // ---- The coal door: the hole through the bunker's front ----------------
    // A sliding door in angle-iron guides, over the opening the coal comes
    // forward through on to the shovelling plate.
    const hole = { z: 0.42, width: 0.6, height: 0.55 };
    const face = C.back + 0.012;
    // The opening: dark, with the bunker's coal heaped up behind.
    rear.add(box(0.01, hole.height, hole.width, M.coal, face, FLOOR + hole.height / 2, hole.z));
    const heaped = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.05 + rng() * 0.05, 0), M.coal);
      lump.position.set(face + 0.01 + rng() * 0.04, FLOOR + 0.05 + rng() * (hole.height - 0.15) * (1 - rng() * 0.4), hole.z - hole.width / 2 + 0.07 + rng() * (hole.width - 0.14));
      lump.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      heaped.add(lump);
    }
    rear.add(heaped);
    // The frame round it, and the guides the door runs in, up to above the opening.
    const guide = hole.height * 2 + 0.1;
    rear.add(box(0.05, 0.05, hole.width + 0.14, M.iron, face + 0.02, FLOOR + hole.height + 0.025, hole.z));
    for (const side of [-1, 1]) {
      rear.add(box(0.05, guide, 0.04, M.iron, face + 0.02, FLOOR + guide / 2, hole.z + side * (hole.width / 2 + 0.05)));
      rear.add(box(0.015, guide, 0.03, M.iron, face + 0.055, FLOOR + guide / 2, hole.z + side * (hole.width / 2 + 0.03)));
    }
    // The door itself: a plate with a stiffening rib and a handle.
    const door = new THREE.Group();
    door.add(box(0.015, hole.height + 0.04, hole.width + 0.04, M.iron, 0, 0, 0));
    door.add(box(0.03, 0.04, hole.width, M.iron, 0.015, hole.height * 0.15, 0));
    const handle = box(0.03, 0.03, 0.16, M.steel, 0.05, -hole.height * 0.25, 0);
    door.add(handle);
    for (const dz of [-0.07, 0.07]) door.add(box(0.04, 0.03, 0.02, M.steel, 0.03, -hole.height * 0.25, dz));
    door.position.set(face + 0.04, FLOOR + hole.height / 2 + 0.02, hole.z);
    rear.add(door);
    let coalDoor = true;
    let lift = 1;
    this.animate.push((dt) => {
      lift += Math.sign((coalDoor ? 1 : 0) - lift) * Math.min(Math.abs((coalDoor ? 1 : 0) - lift), dt * 2.5);
      door.position.y = FLOOR + hole.height / 2 + 0.02 + lift * (hole.height + 0.02);
      heaped.visible = engine.bunkerCoal > 0;
    });
    this.controls.push({
      name: 'Coal door',
      kind: 'click',
      hit: [...door.children],
      click: () => (coalDoor = !coalDoor),
      describe: () => `Coal door ${coalDoor ? 'open' : 'shut'} · click to ${coalDoor ? 'drop it shut' : 'lift it open'}`,
    });
  }

  /** Move the handles and needles to match the engine. */
  update(dt: number): void {
    for (const a of this.animate) a(dt);
    const engine = this.loco.engine!;
    const open = engine.fireman.fireholeDoor;
    // Fire glow through the open doors, brighter with a hot fire and a strong draught.
    const heat = Math.min(1, engine.fireMass / 250) * (0.6 + 0.4 * Math.min(1, engine.telemetry.draught / 2));
    const flicker = 0.85 + 0.15 * Math.sin(performance.now() / 70) * Math.sin(performance.now() / 113);
    this.fireLight.intensity = open ? 6 * heat * flicker : 0;
    (this.glow.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.35 + 0.3 * heat, 0.08 * heat);
    this.glow.visible = open;
  }
}

/** The reverser's cut-off scale: FORE above, BACK below, MID in the middle. */
function reverserScale(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b8913f';
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = '#1b1712';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('FORE', 32, 18);
  ctx.fillText('MID', 32, 133);
  ctx.fillText('BACK', 32, 248);
  for (let i = 0; i <= 10; i++) {
    const y = 128 + (i - 5) * 21;
    ctx.fillRect(i === 5 ? 6 : 16, y - 1, i === 5 ? 52 : 32, 2);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
