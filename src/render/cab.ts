import * as THREE from 'three/webgpu';
import { PSI, type Vehicle } from '../sim';
import { JINTY_CAB, SHEET, cabSide, footplateOf, lookoutOutline, tenderFrontOf, type CabSpec, type Lookout } from './vehicleMesh';
import { driversSide, pipeVacuum, reversedBy, SWINDON_VACUUM } from './cabWindows';
import { backheadFinish, cabFloor, cabPaint, cabRoof, enclosed, fittingShade, worn, type BackheadBox } from './cabFinish';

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
 *
 * The Great Western's were driven from the right: theirs is the same
 * footplate the other way about, mirrored whole, with what's written on it
 * turned back to be read. Their gauges and regulator are Swindon's own, with
 * a vacuum gauge where the others' steam chest gauge is. They've one water
 * glass, with test cocks to check it by, and the smaller engines a lever to
 * reverse them.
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
  enclosed({ color, roughness, metalness, emissive });
// The fittings as they'd be a few weeks out of the works: brass tarnished
// where the cleaners don't reach, steel grimed but bright where it's
// handled, iron black and rusty, wood dark with grease. Colours linear.
const M = {
  brass: worn({ colour: [0.5, 0.34, 0.11], roughness: 0.32, metalness: 0.85, dull: [0.12, 0.09, 0.045], amount: 0.55 }),
  /** The gauge cases and the clothing band, which the crew kept polished. */
  brightBrass: worn({ colour: [0.56, 0.4, 0.14], roughness: 0.22, metalness: 0.9, dull: [0.2, 0.14, 0.06], amount: 0.2 }),
  steel: worn({ colour: [0.26, 0.25, 0.23], roughness: 0.4, metalness: 0.85, dull: [0.03, 0.028, 0.025], amount: 0.6 }),
  /** Worn bright by hands: the regulator, the reverser's wheel, the brake handle's ball. */
  polished: worn({ colour: [0.58, 0.57, 0.54], roughness: 0.18, metalness: 0.95, dull: [0.18, 0.17, 0.16], amount: 0.25 }),
  iron: worn({ colour: [0.028, 0.026, 0.023], roughness: 0.75, metalness: 0.45, dull: [0.07, 0.04, 0.022], amount: 0.35 }),
  red: worn({ colour: [0.22, 0.028, 0.016], roughness: 0.55, metalness: 0.1, dull: [0.04, 0.012, 0.008], amount: 0.5 }),
  wood: worn({ colour: [0.075, 0.042, 0.02], roughness: 0.55, metalness: 0, dull: [0.022, 0.014, 0.008], amount: 0.5, scale: 40 }),
  copper: worn({ colour: [0.42, 0.16, 0.07], roughness: 0.35, metalness: 0.85, dull: [0.07, 0.045, 0.028], amount: 0.6 }),
  enamel: worn({ colour: [0.08, 0.1, 0.12], roughness: 0.35, metalness: 0.05, dull: [0.02, 0.02, 0.02], amount: 0.45, scale: 30 }),
  seat: worn({ colour: [0.11, 0.07, 0.035], roughness: 0.7, metalness: 0, dull: [0.03, 0.02, 0.012], amount: 0.4, scale: 12 }),
  glass: enclosed({ color: 0xcfe3e8, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.25 }),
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

/** A dial's face: a cream card with a 270° scale. Angles run clockwise from straight up. Swindon's are white enamel, lettered plainly, with the company's initials. */
const SWEEP = (3 * Math.PI) / 4;
function dialFace(max: number, step: number, red: number | null, label: string, swindon: boolean): THREE.CanvasTexture {
  const letters = swindon ? "'Gill Sans', 'Trebuchet MS', sans-serif" : 'Georgia, serif';
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d')!;
  const c = n / 2;
  ctx.fillStyle = swindon ? '#f0efe9' : '#e9e0c8';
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
  ctx.font = `bold ${n * (swindon ? 0.1 : 0.09)}px ${letters}`;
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
  ctx.font = `${size}px ${letters}`;
  const width = ctx.measureText(label).width;
  if (width > c * 0.8) ctx.font = `${(size *= (c * 0.8) / width)}px ${letters}`;
  ctx.fillText(label, c, c * 1.24);
  if (swindon) {
    ctx.font = `bold ${n * 0.075}px ${letters}`;
    ctx.fillText('G.W.R.', c, c * 0.72);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.91, -SWEEP - Math.PI / 2, SWEEP - Math.PI / 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * A pressure gauge facing the crew, with a needle that `set` moves: the
 * dial sunk in a brass case, behind a rim. Out along the line, far from
 * the world's origin, positions are good to about a millimetre: the dial
 * stands a centimetre clear of the case's back, the needle clear of the
 * dial, or they flicker through each other as she moves. Swindon's have a
 * heavy rim, on a flange held by screws. `still`, a second needle, red, that
 * stands at a reading.
 */
function gauge(max: number, step: number, red: number | null, label: string, radius = 0.1, { swindon = false, still }: { swindon?: boolean; still?: number } = {}) {
  const g = new THREE.Group();
  // The case (x from −0.025 to +0.025, the crew towards −x), closed at the back.
  const R = radius * 1.08;
  const turn = (m: THREE.Mesh) => ((m.rotation.z = Math.PI / 2), m);
  g.add(turn(new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.05, 28, 1, true), M.brightBrass)));
  const back = new THREE.Mesh(new THREE.CircleGeometry(R, 28).rotateY(Math.PI / 2), M.brightBrass);
  back.position.x = 0.025;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, radius * (swindon ? 0.11 : 0.07), 8, 28).rotateY(Math.PI / 2), M.brightBrass);
  rim.position.x = -0.025;
  g.add(back, rim);
  if (swindon) {
    const flange = turn(new THREE.Mesh(new THREE.CylinderGeometry(R * 1.2, R * 1.2, 0.012, 32), M.brightBrass));
    flange.position.x = 0.032;
    g.add(flange);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const screw = turn(new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.006, 8), M.steel));
      screw.position.set(0.024, Math.cos(a) * R * 1.14, Math.sin(a) * R * 1.14);
      g.add(screw);
    }
  }
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 1.04, 32).rotateY(-Math.PI / 2),
    enclosed({ map: dialFace(max, step, red, label, swindon), roughness: 0.4 }),
  );
  face.position.x = 0.012;
  g.add(face);
  const reading = (v: number) => -SWEEP + (2 * SWEEP * v) / max;
  if (still !== undefined) {
    const mark = new THREE.Group();
    mark.add(box(0.003, radius * 0.7, 0.006, M.red, 0, radius * 0.33, 0));
    mark.position.x = 0.009;
    mark.rotation.x = reading(still);
    g.add(mark);
  }
  const needle = new THREE.Group();
  const blade = box(0.004, radius * 0.85, 0.008, M.iron, 0, radius * 0.35, 0);
  const hub = turn(new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.08, radius * 0.08, 0.006, 12), M.iron));
  needle.add(blade, hub);
  needle.position.x = 0.004;
  g.add(needle);
  return {
    group: g,
    set(value: number) {
      needle.rotation.x = reading(Math.min(Math.max(value, 0), max * 1.04));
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
  /** What stands at a tender's front, in the tender's body: empty on a tank engine. */
  readonly tenderGroup = new THREE.Group();
  readonly controls: CabControl[] = [];
  /** The engine's cab, in its body's frame. */
  readonly footplate: CabSpec;
  /** The side she's driven from: left (-1) or right (1). */
  readonly driversSide: 1 | -1;
  readonly state: CabState = { brakeByHand: false, whistle: false };
  private readonly animate: Array<(dt: number) => void> = [];
  private readonly fireLight: THREE.PointLight;
  private readonly glow: THREE.Mesh;

  constructor(
    private readonly loco: Vehicle,
    body: THREE.Object3D,
    private readonly note: (text: string) => void,
    /** The tender behind, and its body: the coal comes through its front, and the hand brake is on it. */
    tender?: { vehicle: Vehicle; body: THREE.Object3D },
    /** Automatic train control, if she's fitted with it. */
    warning?: { sounding(): boolean; acknowledge(): void },
  ) {
    const engine = loco.engine!;
    const controls = loco.controls!;
    const f = engine.fireman;
    const g = this.group;
    body.add(g);
    const F = (this.footplate = footplateOf(loco.spec));
    g.position.set(F.front - C.front, F.floor - C.floor, 0);
    // What stands at the back of the cab, moved again for a longer or shorter cab.
    this.driversSide = driversSide(loco.spec);
    const swindon = this.driversSide > 0;
    /** Something with writing on it, to be read the right way round. */
    const legible = <T extends THREE.Object3D>(o: T): T => (swindon && (o.scale.z = -1), o);
    if (swindon) g.scale.z = -1;
    const rear = new THREE.Group();
    rear.position.x = F.back - F.front - (C.back - C.front);
    g.add(rear);
    // The coal and its door, the shovel and the hand brake: at the bunker's
    // front, or a tender's, moving with it as the two turn on a curve.
    const bunker = tender ? this.tenderGroup : rear;
    if (tender) {
      bunker.position.set(tenderFrontOf(tender.vehicle.spec) - C.back, F.floor - C.floor, 0);
      if (swindon) bunker.scale.z = -1;
      tender.body.add(bunker);
    }

    // ---- The backhead: the back of the firebox, standing into the cab ------
    const top = 2.96;
    const fireY = FLOOR + 0.55;
    {
      const centre: [number, number, number] = [(BH + C.front) / 2, (top + FLOOR) / 2, 0];
      // Where the fittings stand on its face, for the shade round them.
      const on = (y: number, z: number, r: number) => ({ at: [BH - centre[0], y - centre[1], z] as [number, number, number], r });
      const shade = fittingShade([
        on(fireY, 0, 0.32),
        on(2.76, -0.2, 0.12),
        on(2.3, -0.58, 0.1),
        on(2.5, 0.44, 0.1),
        on(2.5, -0.44, 0.1),
        on(2.95, 0.56, 0.09),
        on(2.95, -0.56, 0.09),
        on(2.6, 0.3, 0.1),
        on(2.88, 0, 0.06),
        on(top - 0.08, 0, 0.05),
      ]);
      g.add(box(BH - C.front, top - FLOOR, 1.3, backheadFinish(shade, top - FLOOR), ...centre));
    }
    // Clothing band across the top.
    g.add(box(0.02, 0.04, 1.3, M.brightBrass, BH - 0.005, top - 0.08, 0));

    // ---- The cab's inside: its sheets lined in sooty stone paint, the roof, the floorboards ----
    const shift = g.position.clone();
    const backhead: BackheadBox = { x: BH + shift.x, top: top + shift.y, halfWidth: 0.65 };
    const lining = cabLining(F, backhead, C.back + 0.3 + (F.back - C.back));
    lining.position.copy(shift).negate();
    g.add(lining);

    // ---- Firehole: two sliding doors over the glow -------------------------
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

    // ---- Regulator: a handle pivoted on the backhead, swung to the driver's side to open ----
    // (Swindon's stands further out from the backhead, and is longer.)
    const REG_PIVOT = new THREE.Vector3(BH - (swindon ? 0.13 : 0.05), 2.76, -0.2);
    const REG_LENGTH = swindon ? 0.52 : 0.44;
    const REG_SWING = (70 * Math.PI) / 180;
    const regulator = new THREE.Group();
    regulator.position.copy(REG_PIVOT);
    let regHit: THREE.Object3D[];
    if (swindon) regHit = swindonRegulator(g, regulator, REG_PIVOT, REG_LENGTH, REG_SWING);
    else {
      // A forged handle, tapering from the boss, with a wooden grip and a balance weight above.
      const regBar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.022, REG_LENGTH, 10).translate(0, -REG_LENGTH / 2, 0), M.polished);
      regBar.scale.set(1, 1, 1.5);
      const regGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.15, 12), M.wood);
      regGrip.rotation.z = Math.PI / 2;
      regGrip.position.set(-0.07, -REG_LENGTH, 0);
      const regWeight = box(0.04, 0.09, 0.07, M.steel, 0, 0.1, 0);
      const regBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.07, 18), M.brass);
      regBoss.rotation.z = Math.PI / 2;
      const regNut = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 6), M.steel);
      regNut.rotation.z = Math.PI / 2;
      regNut.position.x = -0.045;
      regulator.add(regBar, regGrip, regWeight, regBoss, regNut);
      regHit = [regBar, regGrip];
      // The quadrant it swings over, with a stop at each end of its travel.
      const quadrant = new THREE.Mesh(new THREE.TorusGeometry(REG_LENGTH * 0.82, 0.012, 6, 24, REG_SWING).rotateZ(-Math.PI / 2).rotateY(Math.PI / 2), M.brass);
      quadrant.position.copy(REG_PIVOT).add(new THREE.Vector3(0.03, 0, 0));
      g.add(quadrant);
      for (const a of [0, REG_SWING]) g.add(box(0.03, 0.03, 0.03, M.iron, REG_PIVOT.x + 0.02, REG_PIVOT.y - REG_LENGTH * 0.82 * Math.cos(a), REG_PIVOT.z - REG_LENGTH * 0.82 * Math.sin(a)));
    }
    g.add(regulator);
    this.controls.push({
      name: 'Regulator',
      kind: 'drag',
      hit: regHit,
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
    const brakeBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, BRAKE_LENGTH, 10).translate(0, BRAKE_LENGTH / 2, 0), M.steel);
    const brakeKnob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 10), M.polished);
    brakeKnob.position.y = BRAKE_LENGTH;
    const brakeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 16), M.brass);
    brakeBody.rotation.z = Math.PI / 2;
    brake.add(brakeBar, brakeKnob, brakeBody);
    g.add(brake);
    // The valve's body behind the handle, its gland nut, and the steam pipe down from it.
    g.add(box(0.05, 0.14, 0.12, M.brass, BRAKE_PIVOT.x + 0.04, BRAKE_PIVOT.y - 0.02, BRAKE_PIVOT.z));
    const brakeGland = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 6), M.brass);
    brakeGland.rotation.z = Math.PI / 2;
    brakeGland.position.set(BRAKE_PIVOT.x - 0.06, BRAKE_PIVOT.y, BRAKE_PIVOT.z);
    const brakePipe = rod(0.016, BRAKE_PIVOT.y - FLOOR - 0.1, M.copper);
    brakePipe.position.set(BRAKE_PIVOT.x + 0.04, (BRAKE_PIVOT.y - 0.1 + FLOOR) / 2, BRAKE_PIVOT.z + 0.07);
    g.add(brakeGland, brakePipe);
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
    const whistleHandle = box(0.2, 0.025, 0.03, M.polished, -0.1, 0, 0);
    const whistleKnob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), M.wood);
    whistleKnob.position.x = -0.2;
    whistle.add(whistleHandle, whistleKnob);
    const whistleValve = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.12, 12), M.brass);
    whistleValve.position.set(BH - 0.02, 3.04, -0.62);
    const whistlePipe = rod(0.012, 0.5, M.copper);
    whistlePipe.position.set(BH - 0.01, 3.35, -0.62);
    g.add(whistle, whistleValve, whistlePipe);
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
    if (reversedBy(loco.spec) === 'lever') this.reversingLever(REV.z);
    else {
      const columnHeight = REV.y - FLOOR - 0.12;
      const revColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, columnHeight, 14), M.iron);
      revColumn.position.set(REV.x, FLOOR + 0.04 + columnHeight / 2, REV.z);
      const revFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.04, 16), M.iron);
      revFoot.position.set(REV.x, FLOOR + 0.06, REV.z);
      // The screw's housing across the top, the wheel on its end, and a catch to lock it.
      const revHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 14), M.iron);
      revHousing.rotation.z = Math.PI / 2;
      revHousing.position.set(REV.x + 0.03, REV.y, REV.z);
      const revCatch = box(0.02, 0.1, 0.02, M.steel, REV.x - 0.03, REV.y + 0.09, REV.z + 0.05);
      revCatch.rotation.x = 0.3;
      g.add(revColumn, revFoot, revHousing, revCatch);
      // The scale's frame.
      g.add(box(0.012, 0.34, 0.1, M.iron, REV.x - 0.055, REV.y - 0.33, REV.z));
      const revWheel = handwheel(0.15, M.polished, 3);
      revWheel.position.set(REV.x - 0.1, REV.y, REV.z);
      const revHandle = rod(0.016, 0.1, M.wood);
      revHandle.rotation.z = Math.PI / 2;
      revHandle.position.set(-0.05, 0.13, 0);
      revWheel.add(revHandle);
      g.add(revWheel);
      // The cut-off scale: fore gear at the top, back gear below.
      const scale = new THREE.Mesh(
        new THREE.PlaneGeometry(0.07, 0.3).rotateY(-Math.PI / 2),
        enclosed({ map: reverserScale(), roughness: 0.5 }),
      );
      scale.position.set(REV.x - 0.068, REV.y - 0.33, REV.z);
      const pointer = box(0.02, 0.012, 0.09, M.brass, REV.x - 0.082, 0, REV.z);
      g.add(legible(scale), pointer);
      this.controls.push({
        name: 'Reverser',
        kind: 'turn',
        hit: [revWheel],
        get: () => controls.reverser,
        set: (v) => (controls.reverser = v),
        range: [-1, 1],
        rate: 0.005,
        describe: () => `Reverser: ${gearOf(controls.reverser)} · drag up for forward, down for back`,
      });
      this.animate.push(() => {
        revWheel.rotation.x = controls.reverser * Math.PI * 12;
        pointer.position.y = REV.y - 0.33 + controls.reverser * 0.13;
      });
    }

    // ---- Gauges: boiler pressure in the middle, the steam chest on the driver's side: or, on the Great Western, the brake's vacuum ----
    const boilerGauge = gauge(250, 50, engine.spec.workingPressure / PSI, swindon ? 'LBS. PER SQ. IN.' : 'BOILER', 0.11, { swindon });
    boilerGauge.group.position.set(BH - 0.02, 3.2, 0.02);
    const chestGauge = swindon ? gauge(30, 5, null, 'VACUUM', 0.095, { swindon, still: SWINDON_VACUUM }) : gauge(250, 50, null, 'STEAM CHEST', 0.085);
    chestGauge.group.position.set(BH - 0.02, 3.18, -0.3);
    g.add(legible(boilerGauge.group), legible(chestGauge.group));
    // Their pipes down to the backhead, from under their cases.
    g.add(box(0.025, 0.16, 0.025, M.brass, BH - 0.01, 3, 0.02), box(0.025, 0.16, 0.025, M.brass, BH - 0.01, 3, -0.3));
    this.animate.push(() => {
      boilerGauge.set(engine.pressureGauge / PSI);
      if (swindon) chestGauge.set(pipeVacuum(loco.trainBrake));
      else chestGauge.set(Math.max(0, (engine.chestPressure - (engine.pressure - engine.pressureGauge)) / PSI));
    });

    // ---- Water gauge glasses, one each side: or one alone, the driver's, and test cocks in place of the other ----
    const GLASS = { bottom: 2.28, length: 0.44 };
    if (swindon) {
      // One at the water's lowest, one at its working level, one above it: each blows steam or water when it's opened.
      for (const y of [GLASS.bottom, GLASS.bottom + 0.16, GLASS.bottom + 0.32]) {
        const cock = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.09, 10), M.brass);
        cock.rotation.z = Math.PI / 2;
        cock.position.set(BH - 0.045, y, 0.44);
        g.add(cock, box(0.012, 0.012, 0.11, M.polished, BH - 0.08, y, 0.49), box(0.025, 0.05, 0.025, M.brass, BH - 0.075, y - 0.03, 0.44));
      }
    }
    for (const z of swindon ? [-0.44] : [-0.44, 0.44]) {
      g.add(box(0.06, 0.07, 0.06, M.brass, BH - 0.04, GLASS.bottom - 0.04, z), box(0.06, 0.07, 0.06, M.brass, BH - 0.04, GLASS.bottom + GLASS.length + 0.04, z));
      // The cocks top and bottom, each with its handle, and the drain cock below with its pipe to the floor.
      for (const y of [GLASS.bottom - 0.04, GLASS.bottom + GLASS.length + 0.04]) {
        g.add(box(0.03, 0.03, 0.04, M.brass, BH - 0.075, y, z), box(0.012, 0.012, 0.12, M.polished, BH - 0.09, y, z - Math.sign(z) * 0.06));
      }
      const drain = rod(0.012, GLASS.bottom - 0.1 - FLOOR, M.copper);
      drain.position.set(BH - 0.04, (GLASS.bottom - 0.1 + FLOOR) / 2, z);
      g.add(drain, box(0.03, 0.04, 0.03, M.brass, BH - 0.04, GLASS.bottom - 0.12, z));
      // The backing plate behind the glass, striped so the water's line shows by the stripes' bend.
      const backing = new THREE.Mesh(new THREE.PlaneGeometry(0.05, GLASS.length).rotateY(-Math.PI / 2), enclosed({ map: gaugeStripes(), roughness: 0.6 }));
      backing.position.set(BH - 0.012, GLASS.bottom + GLASS.length / 2, z);
      g.add(backing);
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
      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.07, 12), M.brass);
      valve.rotation.z = Math.PI / 2;
      valve.position.set(BH - 0.03, 2.95, z);
      const pipe = rod(0.016, 2.88 - FLOOR, M.copper);
      pipe.position.set(BH - 0.025, (2.88 + FLOOR) / 2, z + Math.sign(z) * 0.06);
      g.add(wheel, valve, box(0.05, 0.08, 0.05, M.brass, BH - 0.02, 2.9, z), pipe);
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

    // The steam pipe across the top of the backhead, feeding them.
    const steamPipe = rod(0.018, 1.12, M.copper);
    steamPipe.rotation.x = Math.PI / 2;
    steamPipe.position.set(BH - 0.03, 2.86, 0);
    g.add(steamPipe);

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
    const damperGrip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), M.polished);
    damperGrip.position.y = DAMPER_LENGTH;
    damper.add(damperBar, damperGrip);
    g.add(damper, box(0.25, 0.05, 0.06, M.iron, DAMPER_PIVOT.x, FLOOR + 0.03, DAMPER_PIVOT.z));
    // The notched rack that holds it, beside it.
    const rack = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.012, 4, 16, 1.0).rotateZ(Math.PI / 2 - 0.5), M.iron);
    rack.position.set(DAMPER_PIVOT.x, DAMPER_PIVOT.y, DAMPER_PIVOT.z + 0.035);
    g.add(rack);
    for (let i = 0; i <= 5; i++) {
      const a = 0.45 - 0.18 * i;
      g.add(box(0.015, 0.03, 0.02, M.iron, DAMPER_PIVOT.x - Math.sin(a) * 0.3, DAMPER_PIVOT.y + Math.cos(a) * 0.3, DAMPER_PIVOT.z + 0.035));
    }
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
    g.add(sander, box(0.1, 0.03, 0.02, M.iron, -1.9, 2.1, -C.halfWidth + 0.13));
    this.controls.push({
      name: 'Sanders',
      kind: 'click',
      hit: [sanderBar, sanderKnob],
      click: () => (loco.sanding = !loco.sanding),
      describe: () => `Sanders ${loco.sanding ? 'on' : 'off'} · click to ${loco.sanding ? 'shut off' : 'sand the rails'}`,
    });
    this.animate.push(() => (sander.rotation.z = loco.sanding ? -0.5 : 0.25));

    if (warning) this.trainControl(warning);

    // ---- Cylinder cocks: a lever on the floor, the driver's side --------------
    const cocks = new THREE.Group();
    cocks.position.set(-2.06, FLOOR + 0.04, -0.64);
    const cocksBar = box(0.028, 0.5, 0.028, M.steel, 0, 0.25, 0);
    const cocksGrip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), M.polished);
    cocksGrip.position.y = 0.5;
    cocks.add(cocksBar, cocksGrip);
    // Its plate: the rod to the cylinders runs under the floor.
    g.add(cocks, box(0.24, 0.05, 0.06, M.iron, -2.06, FLOOR + 0.03, -0.64));
    this.controls.push({
      name: 'Cylinder cocks',
      kind: 'click',
      hit: [cocksBar, cocksGrip],
      click: () => (engine.cylinderCocks = !engine.cylinderCocks),
      describe: () => `Cylinder cocks ${engine.cylinderCocks ? 'open' : 'shut'} · click to ${engine.cylinderCocks ? 'shut' : 'open: lets the water out of the cylinders'}`,
    });
    let cocksAt = engine.cylinderCocks ? 1 : 0;
    this.animate.push((dt) => {
      const want = engine.cylinderCocks ? 1 : 0;
      cocksAt += Math.sign(want - cocksAt) * Math.min(Math.abs(want - cocksAt), dt * 5);
      cocks.rotation.z = 0.3 - 0.65 * cocksAt;
    });

    // ---- Hand brake: a screw column at the back, the fireman's side ---------
    const HB = { x: -3.4, z: 0.95 };
    const column = rod(0.035, 1.0, M.iron);
    column.position.set(HB.x, FLOOR + 0.5, HB.z);
    bunker.add(column);
    const hbFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.06, 14), M.iron);
    hbFoot.position.set(HB.x, FLOOR + 0.07, HB.z);
    const hbThread = rod(0.04, 0.12, M.steel);
    hbThread.position.set(HB.x, FLOOR + 0.94, HB.z);
    bunker.add(hbFoot, hbThread);
    const crank = new THREE.Group();
    crank.position.set(HB.x, FLOOR + 1.02, HB.z);
    const crankArm = box(0.03, 0.03, 0.22, M.iron, 0, 0, 0.11);
    const crankHandle = rod(0.018, 0.1, M.wood);
    crankHandle.position.set(0, 0.05, 0.22);
    crank.add(crankArm, crankHandle);
    bunker.add(crank);
    const braked = tender?.vehicle ?? loco;
    let wound = braked.handBrakeOn ? 1 : 0;
    this.animate.push((dt) => {
      const want = braked.handBrakeOn ? 1 : 0;
      wound += Math.sign(want - wound) * Math.min(Math.abs(want - wound), dt * 0.8);
      crank.rotation.y = wound * Math.PI * 10;
    });
    this.controls.push({
      name: 'Hand brake',
      kind: 'click',
      hit: [crankArm, crankHandle],
      click: () => (braked.handBrakeOn = !braked.handBrakeOn),
      describe: () => `Hand brake ${braked.handBrakeOn ? 'on' : 'off'} · click to ${braked.handBrakeOn ? 'wind off' : 'screw on'}`,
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
    bunker.add(coal);
    // The shovel, propped against the bunker.
    const blade = box(0.32, 0.02, 0.26, M.steel, C.back + 0.5, FLOOR + 0.06, -0.2);
    blade.rotation.z = 0.1;
    bunker.add(blade);
    // Its handle from the blade's back up against the bunker, with the T-grip at the top.
    const heel = new THREE.Vector3(C.back + 0.35, FLOOR + 0.07, -0.2);
    const grip = new THREE.Vector3(C.back + 0.06, FLOOR + 0.82, -0.2);
    const shaft = rod(0.018, heel.distanceTo(grip), M.wood);
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), grip.clone().sub(heel).normalize());
    shaft.position.copy(heel).add(grip).multiplyScalar(0.5);
    const tHandle = rod(0.02, 0.13, M.wood);
    tHandle.rotation.x = Math.PI / 2;
    tHandle.position.copy(grip);
    bunker.add(shaft, tHandle);

    // ---- The crew's things: a tea can warming on the shelf over the firehole, and the oil feeder ----
    const shelfY = fireY + 0.3;
    g.add(box(0.14, 0.015, 0.5, M.iron, BH - 0.07, shelfY, 0));
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 16), M.enamel);
    can.position.set(BH - 0.08, shelfY + 0.08, 0.14);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 16), M.enamel);
    lid.position.set(BH - 0.08, shelfY + 0.16, 0.14);
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.004, 4, 16, Math.PI), M.steel);
    bail.position.set(BH - 0.08, shelfY + 0.15, 0.14);
    g.add(can, lid, bail);
    const feeder = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.09, 14), M.steel);
    feeder.position.set(BH - 0.08, shelfY + 0.05, -0.14);
    const spout = rod(0.006, 0.28, M.steel);
    spout.rotation.z = 1.05;
    spout.position.set(BH - 0.2, shelfY + 0.12, -0.14);
    g.add(feeder, spout);
    this.controls.push({
      name: 'Coal',
      kind: 'click',
      hit: [coal, blade],
      click: shovel,
      describe: () => `${tender ? 'Tender' : 'Bunker'}: ${(engine.bunkerCoal / 1000).toFixed(2)} t · click to fire a shovelful`,
    });
    this.animate.push(() => (coal.visible = engine.bunkerCoal > 0));

    // ---- The coal door: the hole through the bunker's front ----------------
    // A sliding door in angle-iron guides, over the opening the coal comes
    // forward through on to the shovelling plate.
    const hole = { z: 0.42, width: 0.6, height: 0.55 };
    const face = C.back + 0.012;
    // The opening: dark, with the bunker's coal heaped up behind.
    bunker.add(box(0.01, hole.height, hole.width, M.coal, face, FLOOR + hole.height / 2, hole.z));
    const heaped = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.05 + rng() * 0.05, 0), M.coal);
      lump.position.set(face + 0.01 + rng() * 0.04, FLOOR + 0.05 + rng() * (hole.height - 0.15) * (1 - rng() * 0.4), hole.z - hole.width / 2 + 0.07 + rng() * (hole.width - 0.14));
      lump.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      heaped.add(lump);
    }
    bunker.add(heaped);
    // The frame round it, and the guides the door runs in, up to above the opening.
    const guide = hole.height * 2 + 0.1;
    bunker.add(box(0.05, 0.05, hole.width + 0.14, M.iron, face + 0.02, FLOOR + hole.height + 0.025, hole.z));
    for (const side of [-1, 1]) {
      bunker.add(box(0.05, guide, 0.04, M.iron, face + 0.02, FLOOR + guide / 2, hole.z + side * (hole.width / 2 + 0.05)));
      bunker.add(box(0.015, guide, 0.03, M.iron, face + 0.055, FLOOR + guide / 2, hole.z + side * (hole.width / 2 + 0.03)));
    }
    // The door itself: a plate with a stiffening rib and a handle.
    const door = new THREE.Group();
    door.add(box(0.015, hole.height + 0.04, hole.width + 0.04, M.iron, 0, 0, 0));
    door.add(box(0.03, 0.04, hole.width, M.iron, 0.015, hole.height * 0.15, 0));
    const handle = box(0.03, 0.03, 0.16, M.steel, 0.05, -hole.height * 0.25, 0);
    door.add(handle);
    for (const dz of [-0.07, 0.07]) door.add(box(0.04, 0.03, 0.02, M.steel, 0.03, -hole.height * 0.25, dz));
    door.position.set(face + 0.04, FLOOR + hole.height / 2 + 0.02, hole.z);
    bunker.add(door);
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

  /** The train control's box on the cab side by the driver, ahead of the window: the bell, the siren's horn below it, and the handle that's lifted to stop it. */
  private trainControl(warning: { sounding(): boolean; acknowledge(): void }): void {
    const g = this.group;
    const at = new THREE.Vector3(-1.86, 2.66, -C.halfWidth + 0.15);
    const back = at.x - 0.08;
    const gong = new THREE.Mesh(new THREE.SphereGeometry(0.052, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(Math.PI / 2), M.brightBrass);
    gong.position.set(back - 0.006, at.y + 0.075, at.z);
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.042, 0.11, 16, 1, true).rotateZ(-Math.PI / 2), M.brass);
    horn.position.set(back - 0.05, at.y - 0.075, at.z);
    const throat = new THREE.Mesh(new THREE.CircleGeometry(0.036, 16).rotateY(-Math.PI / 2), M.iron);
    throat.position.set(back - 0.085, at.y - 0.075, at.z);
    const pipe = rod(0.012, at.y - 0.14 - FLOOR, M.copper);
    pipe.position.set(at.x + 0.03, (at.y - 0.14 + FLOOR) / 2, at.z - 0.03);
    const case_ = box(0.16, 0.28, 0.13, M.wood, at.x, at.y, at.z);
    g.add(case_, box(0.17, 0.02, 0.14, M.brass, at.x, at.y + 0.14, at.z), box(0.17, 0.02, 0.14, M.brass, at.x, at.y - 0.14, at.z), gong, horn, throat, pipe);
    const handle = new THREE.Group();
    handle.position.set(at.x, at.y, at.z + 0.08);
    const arm = box(0.14, 0.018, 0.018, M.polished, -0.07, 0, 0);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), M.red);
    knob.position.x = -0.15;
    handle.add(arm, knob);
    g.add(handle);
    let lifted = 0;
    this.controls.push({
      name: 'Train control',
      kind: 'click',
      hit: [arm, knob, case_, gong, horn],
      click: () => {
        lifted = 1;
        warning.acknowledge();
      },
      describe: () => (warning.sounding() ? 'Train control: the distant is at caution · click to stop the siren and release the brakes' : 'Train control: a bell for a distant that’s clear, a siren for one at caution'),
    });
    this.animate.push((dt) => {
      lifted = Math.max(0, lifted - dt * 2.5);
      handle.rotation.z = -0.7 * Math.min(1, lifted * 2);
    });
  }

  /** A reversing lever, standing up from the floor by the driver at `z`: forward for fore gear, back for back, held by a catch in its rack. */
  private reversingLever(z: number): void {
    const controls = this.loco.controls!;
    const g = this.group;
    const PIVOT = new THREE.Vector3(-2.2, FLOOR + 0.05, z);
    const LENGTH = 1.08;
    const SWING = 0.34;
    const lever = new THREE.Group();
    lever.position.copy(PIVOT);
    const bar = box(0.045, LENGTH - 0.16, 0.022, M.steel, 0, (LENGTH - 0.16) / 2, 0);
    const handle = rod(0.019, 0.22, M.polished);
    handle.position.y = LENGTH - 0.08;
    const end = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), M.steel);
    end.position.y = LENGTH + 0.02;
    // The catch: a second, smaller handle behind the grip, and its rod down to the rack.
    const trigger = box(0.014, 0.15, 0.018, M.polished, -0.05, LENGTH - 0.1, 0);
    trigger.rotation.z = -0.16;
    const catchRod = rod(0.007, 0.36, M.steel);
    catchRod.position.set(-0.034, LENGTH - 0.35, 0);
    lever.add(bar, handle, end, trigger, catchRod, box(0.075, 0.07, 0.035, M.iron, 0, LENGTH - 0.52, 0));
    g.add(lever, box(0.5, 0.05, 0.12, M.iron, PIVOT.x, FLOOR + 0.06, z));
    // The rack it's held in, an arc each side of the lever on two legs, notched along the top.
    const R = LENGTH - 0.52;
    const over = SWING + 0.07;
    for (const dz of [-0.03, 0.03]) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(R, 0.012, 6, 24, 2 * over).rotateZ(Math.PI / 2 - over), M.iron);
      arc.position.set(PIVOT.x, PIVOT.y, z + dz);
      g.add(arc);
      for (const a of [-over, over]) {
        const foot = rod(0.012, Math.cos(over) * R, M.iron);
        foot.position.set(PIVOT.x + Math.sin(a) * R, PIVOT.y + (Math.cos(over) * R) / 2, z + dz);
        g.add(foot);
      }
      for (let i = -6; i <= 6; i++) {
        const a = (i / 6) * SWING;
        const tooth = box(0.014, 0.022, 0.014, i === 0 ? M.brass : M.steel, PIVOT.x + Math.sin(a) * (R + 0.014), PIVOT.y + Math.cos(a) * (R + 0.014), z + dz);
        tooth.rotation.z = -a;
        g.add(tooth);
      }
    }
    this.controls.push({
      name: 'Reverser',
      kind: 'drag',
      hit: [bar, handle, end, trigger],
      get: () => controls.reverser,
      set: (v) => (controls.reverser = v),
      range: [-1, 1],
      grip: (v) => new THREE.Vector3(PIVOT.x + Math.sin(v * SWING) * LENGTH, PIVOT.y + Math.cos(v * SWING) * LENGTH, z),
      describe: () => `Reversing lever: ${gearOf(controls.reverser)} · drag it forward to go forward, back to go back`,
    });
    this.animate.push(() => (lever.rotation.z = -controls.reverser * SWING));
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

/**
 * Swindon's regulator: a long flat handle of bright steel on a spindle through
 * a studded brass stuffing box, swung over a plain steel sector with a stop at
 * each end. What turns goes in `turning`, the rest in `g`; returns what it's
 * taken hold of by.
 */
function swindonRegulator(g: THREE.Group, turning: THREE.Group, pivot: THREE.Vector3, length: number, swing: number): THREE.Object3D[] {
  // Broad at the spindle and drawn down to a round grip.
  const flat = new THREE.Shape();
  const neck = length - 0.15;
  flat.moveTo(0.034, 0);
  flat.lineTo(0.013, -neck);
  flat.lineTo(-0.013, -neck);
  flat.lineTo(-0.034, 0);
  flat.absarc(0, 0, 0.034, Math.PI, 0, true);
  const bar = new THREE.Mesh(new THREE.ExtrudeGeometry(flat, { depth: 0.018, bevelEnabled: false }).translate(0, 0, -0.009).rotateY(-Math.PI / 2), M.polished);
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.13, 6, 12), M.polished);
  grip.position.y = -length + 0.06;
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.028, 6).rotateZ(Math.PI / 2), M.steel);
  nut.position.x = -0.022;
  turning.add(bar, grip, nut);
  const { x, y, z } = pivot;
  const round = (r: number, l: number, m: THREE.Material, at: number) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 24).rotateZ(Math.PI / 2), m);
    c.position.set(at, y, z);
    g.add(c);
  };
  // From the backhead out: the flange, the stuffing box, its gland, and the spindle.
  round(0.095, 0.02, M.brass, BH - 0.01);
  round(0.055, 0.05, M.brass, BH - 0.045);
  round(0.07, 0.014, M.brightBrass, BH - 0.077);
  round(0.018, BH - x, M.steel, (BH + x) / 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.014, 6).rotateZ(Math.PI / 2), M.steel);
    stud.position.set(BH - 0.026, y + Math.cos(a) * 0.077, z + Math.sin(a) * 0.077);
    g.add(stud);
  }
  // The sector behind the handle, on a bracket at each end, and its stops standing out either side of the handle's travel.
  // (Close in, or it'd hide the water glass.)
  const R = length * 0.4;
  const over = 0.22;
  const plate = new THREE.Shape();
  plate.absarc(0, 0, R + 0.02, -Math.PI / 2 - over, -Math.PI / 2 + swing + over, false);
  plate.absarc(0, 0, R - 0.02, -Math.PI / 2 + swing + over, -Math.PI / 2 - over, true);
  plate.closePath();
  // (Drawn in x and y, then turned so that x runs to the driver's side, -z.)
  const sector = new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.01, bevelEnabled: false, curveSegments: 24 }).rotateY(Math.PI / 2), M.steel);
  sector.position.set(x + 0.022, y, z);
  g.add(sector);
  for (const [a, stop] of [[0, -0.17], [swing, swing + 0.17]] as const) {
    const on = (angle: number) => [y - R * Math.cos(angle), z - R * Math.sin(angle)] as const;
    g.add(box(BH - x - 0.02, 0.022, 0.022, M.iron, (BH + x + 0.02) / 2, ...on(a)), box(0.04, 0.022, 0.022, M.steel, x + 0.006, ...on(stop)));
  }
  return [bar, grip];
}

/** How the reverser's set, in words. */
const gearOf = (r: number) => (Math.abs(r) < 0.02 ? 'mid gear' : `${r > 0 ? 'fore' : 'back'} gear, ${Math.abs(r * 75).toFixed(0)}% cut-off`);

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

/** The stripes behind a water gauge glass: black and white diagonals, which the water bends the other way. */
function gaugeStripes(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e4ddcc';
  ctx.fillRect(0, 0, 32, 256);
  ctx.fillStyle = '#16130f';
  for (let y = -32; y < 288; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(32, y + 14);
    ctx.lineTo(32, y + 22);
    ctx.lineTo(0, y + 8);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The inside of the cab, in the engine's frame: a lining of painted sheet a
 * little inside the cab's own sheets (clear of them, so they never show
 * through), the roof's underside, the floorboards, and a tip-up seat for
 * each of the crew under the side openings. The painted and boarded
 * surfaces are built where they stand, not moved there: their patterns and
 * shade are worked out from the geometry's own coordinates.
 */
function cabLining(c: CabSpec, backhead: BackheadBox, coalAt: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'cab lining';
  const paint = cabPaint(c, backhead);
  const IN = 0.065;
  const inner = c.halfWidth - IN;
  const under = c.halfWidth + 0.1;
  const R = (under * under + c.rise * c.rise) / (2 * c.rise);
  const roofY = (z: number) => c.eaves + c.rise - R + Math.sqrt(R * R - z * z);
  // Across the cab (z) from one side to the other, floor to roof, with holes.
  const across = (bottom: number, look: Lookout, x: number) => {
    const s = new THREE.Shape();
    s.moveTo(-inner, bottom);
    s.lineTo(inner, bottom);
    for (let k = 0; k <= 16; k++) {
      const z = inner - (2 * inner * k) / 16;
      s.lineTo(z, roofY(z) - 0.015);
    }
    s.closePath();
    for (const side of [-1, 1]) s.holes.push(lookoutOutline(new THREE.Path(), look, side, 0.01));
    const geometry = new THREE.ShapeGeometry(s, 24).rotateY(-Math.PI / 2).translate(x, 0, 0);
    g.add(new THREE.Mesh(geometry, paint));
  };
  across(c.floor, c.lookout, c.front - 0.035);
  if (!c.openBack) {
    const y = (c.backSheet + c.eaves) / 2 + 0.05;
    across(c.backSheet, { z: 0.62, y, r: 0.16 }, c.back + 0.035);
  }
  // The sides, round their openings.
  const length = c.front - c.back;
  const { x0, y0, y1 } = c.opening;
  for (const side of [-1, 1]) {
    const s = cabSide(c, c.floor, 0.04);
    g.add(new THREE.Mesh(new THREE.ShapeGeometry(s, 8).translate(c.back, 0, side * inner), paint));
    // Its openings' edges, closing the gap between the lining and the sheet outside, whose own edge is seen beyond:
    // all the way round, corners too, and no further out, or the two would show through each other.
    const { shape: outer, holes } = s.extractPoints(8);
    const cut = outer.map((p, i) => [p, outer[(i + 1) % outer.length]!] as const).filter(([p, q]) => [p, q].every((v) => v.y > y0 - 0.01 && v.y < y1 + 0.01) && Math.max(p.x, q.x) > 0.05);
    const edge: number[] = [];
    const [zi, zo] = [side * inner, side * (c.halfWidth - SHEET)];
    for (const [p, q] of [...(c.cutaway ? cut : []), ...holes.flatMap((h) => h.map((v, i) => [v, h[(i + 1) % h.length]!] as const))]) {
      const [ax, bx] = [c.back + p.x, c.back + q.x];
      edge.push(ax, p.y, zi, bx, q.y, zi, bx, q.y, zo, ax, p.y, zi, bx, q.y, zo, ax, p.y, zo);
    }
    const band = new THREE.BufferGeometry();
    band.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
    band.computeVertexNormals();
    g.add(new THREE.Mesh(band, paint));
    // A tip-up seat on its iron bracket under the opening, towards its back.
    const seatX = c.back + x0 + 0.32;
    const seatY = y0 - 0.14;
    const seatZ = side * (inner - 0.17);
    g.add(box(0.34, 0.035, 0.3, M.seat, seatX, seatY, seatZ));
    g.add(box(0.36, 0.05, 0.03, M.seat, seatX, seatY - 0.01, side * (inner - 0.015)));
    for (const dx of [-0.13, 0.13]) {
      const strut = box(0.025, 0.36, 0.025, M.iron, seatX + dx, seatY - 0.14, side * (inner - 0.1));
      strut.rotation.x = side * 0.85;
      g.add(strut);
    }
  }
  // The roof's underside.
  const roof = new THREE.BufferGeometry();
  const pos: number[] = [];
  const STEPS = 16;
  for (let k = 0; k < STEPS; k++) {
    const za = -inner + (2 * inner * k) / STEPS;
    const zb = -inner + (2 * inner * (k + 1)) / STEPS;
    const ya = roofY(za) - 0.015;
    const yb = roofY(zb) - 0.015;
    const xa = c.back + 0.04;
    const xb = c.front - 0.04;
    pos.push(xa, ya, za, xb, ya, za, xb, yb, zb, xa, ya, za, xb, yb, zb, xa, yb, zb);
  }
  roof.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roof.computeVertexNormals();
  g.add(new THREE.Mesh(roof, cabRoof(c, backhead)));
  // The floorboards, a centimetre over the shell's floor.
  const boards = new THREE.PlaneGeometry(length - 0.08, 2 * inner).rotateX(-Math.PI / 2).translate((c.front + c.back) / 2, c.floor + 0.05, 0);
  g.add(new THREE.Mesh(boards, cabFloor(c, backhead, coalAt)));
  return g;
}
