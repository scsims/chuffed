import * as THREE from 'three/webgpu';
import type { Cab, CabControl } from './cab';
import { JINTY_CAB, JINTY_SHELL, type CabSpec } from './vehicleMesh';
import { windowSeen, type CabWindow, type Place } from './cabWindows';
import { RAIL_TOP } from './trackMesh';

/**
 * Where the camera is: outside, orbiting the selected vehicle, or on the
 * footplate at the driver's or the fireman's place, free to look round and
 * to lean out over the cab side for a view along the engine.
 */
export type ViewMode = 'outside' | 'driver' | 'fireman';

/**
 * Standing at your place, head up to the spectacle: level with the middle of
 * the lookout and in line with it, so the road ahead shows past the boiler,
 * far enough back from the backhead to work at it (at an open cab's back edge,
 * where the footplate is short).
 */
const standing = (c: CabSpec): Place => ({ x: Math.max(c.front - 1.45, c.back + (c.openBack ? 0.08 : 0.35)), y: c.lookout.y + 0.01, z: c.lookout.z });
/** Leaning out through the cab side opening, near its front edge, head clear of the sheet. */
const leaning = (c: CabSpec): Place => ({ x: c.back + c.opening.x1 - 0.2, y: Math.min(c.floor + 1.62, c.opening.y1 - 0.2), z: c.halfWidth + 0.52 });
/** Up to the lookout, to see out ahead. */
const atGlass = (c: CabSpec): Place => ({ x: c.front - 0.24, y: c.lookout.y + 0.01, z: c.lookout.z });
const CAB_FOV = 68;
/** Peered at as closely as this. */
const CLOSEST_FOV = 18;


export class CabCamera {
  mode: ViewMode = 'outside';
  leaning = false;
  /** Head turned left (+) or right (-) from straight ahead, and up (+) or down (-), radians. */
  yaw = 0;
  pitch = -0.08;
  /** Up at the lookout. */
  glass = false;
  private lean = 0;
  private up = 0;
  private fov = CAB_FOV;
  private outsideFov = 55;
  private readonly eye = new THREE.Vector3();
  /** Where you stand and where you lean out to, in the engine's frame: see `footplate`. */
  private standAt: Place = { x: -3.1, y: JINTY_CAB.lookout.y + 0.01, z: JINTY_CAB.lookout.z };
  private leanAt: Place = { x: -2.25, y: JINTY_CAB.floor + 1.62, z: JINTY_CAB.halfWidth + 0.52 };

  private glassAt: Place = atGlass(JINTY_SHELL);
  private cab: CabSpec = JINTY_SHELL;

  /** The cab you stand in: the engine's own, in its body's frame. */
  set footplate(c: CabSpec) {
    this.standAt = standing(c);
    this.leanAt = leaning(c);
    this.glassAt = atGlass(c);
    this.cab = c;
  }
  private readonly q = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private static readonly UP = new THREE.Vector3(0, 1, 0);
  private static readonly ACROSS = new THREE.Vector3(1, 0, 0);

  get inCab(): boolean {
    return this.mode !== 'outside';
  }

  /** The side she's driven from: left (-1) or right (1). */
  driversSide: 1 | -1 = -1;
  /** Which side of the cab you're on: left (-z) or right. */
  get side(): number {
    return this.mode === 'driver' ? this.driversSide : -this.driversSide;
  }

  setMode(mode: ViewMode, camera: THREE.PerspectiveCamera): void {
    if (mode === this.mode) return;
    if (this.mode === 'outside') this.outsideFov = camera.fov;
    this.mode = mode;
    // Glancing across at the backhead, as you would on taking over.
    this.yaw = mode === 'outside' ? 0 : this.side * 0.3;
    this.pitch = -0.18;
    this.leaning = this.glass = false;
    this.fov = CAB_FOV;
    camera.fov = mode === 'outside' ? this.outsideFov : CAB_FOV;
    camera.updateProjectionMatrix();
  }

  /** Lean out (or back in), looking ahead along the engine. */
  setLeaning(leaning: boolean): void {
    this.leaning = leaning;
    this.glass = false;
    this.fov = CAB_FOV;
    // Turned a touch inwards when leaning out, to see along the boiler; across to the backhead when back in.
    this.yaw = this.side * (leaning ? 0.04 : 0.3);
    this.pitch = leaning ? -0.06 : -0.18;
  }

  /** Go up to the lookout, or step back from it. */
  setGlass(on: boolean): void {
    this.setLeaning(false);
    this.glass = on;
    if (on) [this.yaw, this.pitch] = [0, -0.04];
  }

  /** The window that's in some direction, given in the world. */
  windowTowards(direction: THREE.Vector3, root: THREE.Object3D): CabWindow | null {
    const way = direction.clone().applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).invert());
    // (The eye's been left where it is in the world.)
    const eye = root.worldToLocal(this.eye.clone());
    eye.y -= RAIL_TOP;
    return windowSeen(this.cab, eye, way);
  }

  /** Look closer, by so many times, or wider. */
  zoom(times: number): void {
    this.fov = Math.min(CAB_FOV, Math.max(CLOSEST_FOV, this.fov / times));
  }

  look(dx: number, dy: number): void {
    this.yaw += dx;
    this.pitch = Math.min(1.1, Math.max(-1.25, this.pitch + dy));
  }

  /** Put the camera at your place on the engine (the vehicle view's root). */
  update(dt: number, camera: THREE.PerspectiveCamera, root: THREE.Object3D, speed: number): void {
    this.lean += Math.sign((this.leaning ? 1 : 0) - this.lean) * Math.min(Math.abs((this.leaning ? 1 : 0) - this.lean), dt * 2.5);
    this.up += Math.sign((this.glass ? 1 : 0) - this.up) * Math.min(Math.abs((this.glass ? 1 : 0) - this.up), dt * 2.5);
    const s = this.lean * this.lean * (3 - 2 * this.lean);
    const g = this.up * this.up * (3 - 2 * this.up);
    if (camera.fov !== this.fov) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
    const side = this.side;
    // A footplate is never still: she rocks and pitches with the speed.
    const t = performance.now() / 1000;
    const shake = Math.min(1, Math.abs(speed) / 15);
    const { standAt: STANDING, leanAt: LEANING, glassAt: GLASS } = this;
    this.eye.set(
      STANDING.x + (LEANING.x - STANDING.x) * s + (GLASS.x - STANDING.x) * g,
      STANDING.y + (LEANING.y - STANDING.y) * s + (GLASS.y - STANDING.y) * g + RAIL_TOP + shake * 0.012 * Math.sin(t * 11.3),
      side * (STANDING.z + (LEANING.z - STANDING.z) * s + (GLASS.z - STANDING.z) * g) + shake * 0.01 * Math.sin(t * 7.1),
    );
    root.updateMatrixWorld();
    camera.position.copy(root.localToWorld(this.eye));
    // Facing forward along the engine (+x), then the head's turn and tilt.
    this.turn.setFromAxisAngle(CabCamera.UP, -Math.PI / 2 + this.yaw);
    this.tilt.setFromAxisAngle(CabCamera.ACROSS, this.pitch);
    this.q.copy(root.quaternion).multiply(this.turn).multiply(this.tilt);
    camera.quaternion.copy(this.q);
    camera.updateMatrixWorld();
  }
}

/**
 * The mouse on the footplate: pick up a handle and drag it, turn a wheel,
 * click a valve or the coal, hold the whistle down; drag anywhere else to
 * look round. The wheel adjusts whatever is under the pointer, or looks
 * closer, as two fingers do. A tap that's on no control is told to `tapped`,
 * with the window it was on.
 */
/** A finger may wander this far and still have tapped, px. */
const TAP = 8;
/** How far to the side of a finger a handle may be and still be taken hold of, px. */
const FINGER = 14;

export class CabInput {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  // Each by its own finger: one can look about while another works a handle.
  private active: { id: number; control: CabControl; x: number; y: number } | null = null;
  private looking: { id: number; x: number; y: number; from: { x: number; y: number }; still: boolean } | null = null;
  /** A second finger, to look closer with. */
  private pinch: { id: number; x: number; y: number } | null = null;
  private hovered: CabControl | null = null;
  private readonly hitOwner = new Map<THREE.Object3D, CabControl>();
  private readonly hitRoots: THREE.Object3D[] = [];

  constructor(
    private readonly dom: HTMLElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly cab: Cab,
    private readonly view: CabCamera,
    private readonly tip: HTMLElement,
    /** The engine's own frame. */
    private readonly root: THREE.Object3D,
    private readonly tapped: (e: PointerEvent, window: CabWindow | null) => void,
  ) {
    view.footplate = cab.footplate;
    view.driversSide = cab.driversSide;
    for (const c of cab.controls) {
      for (const h of c.hit) {
        this.hitRoots.push(h);
        h.traverse((o) => this.hitOwner.set(o, c));
      }
    }
    dom.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    for (const end of ['pointerup', 'pointercancel'] as const) window.addEventListener(end, (e) => this.up(e));
    dom.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    dom.addEventListener('contextmenu', (e) => this.view.inCab && e.preventDefault());
  }

  /** Whether the pointer is on one of the cab's controls. */
  over(e: PointerEvent): boolean {
    return this.view.inCab && this.pick(e) !== null;
  }

  /** The window the pointer's on. */
  window(e: PointerEvent): CabWindow | null {
    if (!this.view.inCab || this.pick(e)) return null;
    return this.view.windowTowards(this.ray.ray.direction, this.root);
  }

  private pick(e: PointerEvent | WheelEvent): { control: CabControl; object: THREE.Object3D } | null {
    const at = (dx: number, dy: number) => this.pickAt(e.clientX + dx, e.clientY + dy);
    let hit = at(0, 0);
    if (hit || !('pointerType' in e) || e.pointerType !== 'touch') return hit;
    // A finger's broad: what's just beside it will do.
    for (let i = 0; i < 8 && !hit; i++) hit = at(FINGER * Math.cos((i * Math.PI) / 4), FINGER * Math.sin((i * Math.PI) / 4));
    // (And the ray left where the finger is.)
    if (!hit) at(0, 0);
    return hit;
  }

  private pickAt(x: number, y: number): { control: CabControl; object: THREE.Object3D } | null {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    // Within arm's reach only.
    this.ray.far = 2.2;
    for (const hit of this.ray.intersectObjects(this.hitRoots, true)) {
      if (!hit.object.visible) continue;
      const control = this.hitOwner.get(hit.object);
      if (control) return { control, object: hit.object };
    }
    return null;
  }

  private down(e: PointerEvent): void {
    if (!this.view.inCab || e.button !== 0) return;
    const hit = this.pick(e);
    if (!hit) {
      if (this.looking) {
        this.looking.still = false;
        this.pinch ??= { id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      if (!this.active) this.tip.style.display = 'none';
      const from = { x: e.clientX, y: e.clientY };
      this.looking = { id: e.pointerId, ...from, from, still: true };
      this.dom.style.cursor = 'grabbing';
      return;
    }
    if (this.active) return;
    const { control } = hit;
    if (control.kind === 'click') control.click?.(hit.object);
    else if (control.kind === 'hold') control.hold?.(true);
    this.active = { id: e.pointerId, control, x: e.clientX, y: e.clientY };
    this.dom.setPointerCapture?.(e.pointerId);
  }

  private move(e: PointerEvent): void {
    if (!this.view.inCab) {
      this.tip.style.display = 'none';
      return;
    }
    if (this.looking && this.pinch && (e.pointerId === this.looking.id || e.pointerId === this.pinch.id)) {
      const [one, two] = [this.looking, this.pinch];
      const was = Math.hypot(one.x - two.x, one.y - two.y);
      const finger = e.pointerId === one.id ? one : two;
      [finger.x, finger.y] = [e.clientX, e.clientY];
      if (was > 10) this.view.zoom(Math.hypot(one.x - two.x, one.y - two.y) / was);
      return;
    }
    if (this.looking?.id === e.pointerId) {
      const { from } = this.looking;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > TAP) this.looking.still = false;
      if (this.looking.still) return;
      const k = (this.camera.fov * Math.PI) / 180 / this.dom.clientHeight;
      this.view.look((e.clientX - this.looking.x) * k, (e.clientY - this.looking.y) * k);
      [this.looking.x, this.looking.y] = [e.clientX, e.clientY];
      return;
    }
    if (this.active?.id === e.pointerId) {
      const { control } = this.active;
      const dx = e.clientX - this.active.x;
      const dy = e.clientY - this.active.y;
      this.active.x = e.clientX;
      this.active.y = e.clientY;
      if (control.kind === 'drag') this.drag(control, dx, dy);
      else if (control.kind === 'turn') this.adjust(control, -dy * (control.rate ?? 0.005));
      this.showTip(control, e);
      return;
    }
    // Nothing's hovered over while there's a hand at work, nor from off the picture.
    if (this.active || this.looking || e.target !== this.dom) return;
    const hit = this.pick(e);
    this.hovered = hit?.control ?? null;
    this.dom.style.cursor = hit ? (hit.control.kind === 'click' ? 'pointer' : 'grab') : '';
    if (hit) this.showTip(hit.control, e);
    else this.tip.style.display = 'none';
  }

  private up(e: PointerEvent): void {
    if (this.active?.id === e.pointerId) {
      if (this.active.control.kind === 'hold') this.active.control.hold?.(false);
      this.active = null;
      // A finger lifted isn't resting on anything.
      if (e.pointerType === 'touch') this.tip.style.display = 'none';
    }
    if (this.pinch?.id === e.pointerId) this.pinch = null;
    if (this.looking?.id === e.pointerId) {
      const tap = this.looking.still && e.type === 'pointerup';
      this.dom.style.cursor = '';
      this.looking = this.pinch = null;
      if (tap) this.tapped(e, this.window(e));
    }
  }

  private wheel(e: WheelEvent): void {
    if (!this.view.inCab) return;
    const hit = this.pick(e);
    e.preventDefault();
    if (!hit) this.view.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    if (!hit || (hit.control.kind !== 'drag' && hit.control.kind !== 'turn')) return;
    const [lo, hi] = hit.control.range ?? [0, 1];
    this.adjust(hit.control, (-Math.sign(e.deltaY) * (hi - lo)) / 40);
    this.showTip(hit.control, e);
  }

  private adjust(control: CabControl, by: number): void {
    const [lo, hi] = control.range ?? [0, 1];
    control.set?.(Math.min(hi, Math.max(lo, (control.get?.() ?? 0) + by)));
  }

  /**
   * Follow the hand: the setting moves so the grip goes the way the mouse
   * did, as near as its path allows (the grip's on-screen direction of travel).
   */
  private drag(control: CabControl, dx: number, dy: number): void {
    const value = control.get!();
    const [lo, hi] = control.range ?? [0, 1];
    const eps = (hi - lo) * 0.02;
    const a = this.screen(control.grip!(value));
    const b = this.screen(control.grip!(Math.min(hi, value + eps)));
    const c = this.screen(control.grip!(Math.max(lo, value - eps)));
    const span = Math.min(hi, value + eps) - Math.max(lo, value - eps);
    const d = { x: (b.x - c.x) / span, y: (b.y - c.y) / span };
    const len2 = d.x * d.x + d.y * d.y;
    if (len2 < 1e-6 || !Number.isFinite(a.x)) return;
    this.adjust(control, (dx * d.x + dy * d.y) / len2);
  }

  /** A point in the engine's frame, in pixels on screen. */
  private screen(p: THREE.Vector3): { x: number; y: number } {
    const w = this.cab.group.localToWorld(p.clone()).project(this.camera);
    return { x: ((w.x + 1) / 2) * this.dom.clientWidth, y: ((1 - w.y) / 2) * this.dom.clientHeight };
  }

  private showTip(control: CabControl, e: PointerEvent | WheelEvent): void {
    this.tip.textContent = control.describe();
    this.tip.style.display = 'block';
    this.tip.style.left = `${e.clientX + 16}px`;
    this.tip.style.top = `${e.clientY + 14}px`;
  }

  /** Keep the tooltip's text current while the pointer rests on a control. */
  refresh(): void {
    const c = this.active?.control ?? this.hovered;
    if (c && this.tip.style.display === 'block') this.tip.textContent = c.describe();
  }
}
