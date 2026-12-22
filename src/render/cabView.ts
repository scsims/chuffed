import * as THREE from 'three/webgpu';
import type { Cab, CabControl } from './cab';
import { JINTY_CAB, type CabSpec } from './vehicleMesh';
import { RAIL_TOP } from './trackMesh';

/**
 * Where the camera is: outside, orbiting the selected vehicle, or on the
 * footplate at the driver's or the fireman's place, free to look round and
 * to lean out over the cab side for a view along the engine.
 */
export type ViewMode = 'outside' | 'driver' | 'fireman';

type Place = { x: number; y: number; z: number };
/**
 * Standing at your place, head up to the spectacle: level with the middle of
 * the lookout and in line with it, so the road ahead shows past the boiler,
 * far enough back from the backhead to work at it (at an open cab's back edge,
 * where the footplate is short).
 */
const standing = (c: CabSpec): Place => ({ x: Math.max(c.front - 1.45, c.back + (c.openBack ? 0.08 : 0.35)), y: c.lookout.y + 0.01, z: c.lookout.z });
/** Leaning out through the cab side opening, near its front edge, head clear of the sheet. */
const leaning = (c: CabSpec): Place => ({ x: c.back + c.opening.x1 - 0.2, y: Math.min(c.floor + 1.62, c.opening.y1 - 0.2), z: c.halfWidth + 0.52 });
const CAB_FOV = 68;

export class CabCamera {
  mode: ViewMode = 'outside';
  leaning = false;
  /** Head turned left (+) or right (-) from straight ahead, and up (+) or down (-), radians. */
  yaw = 0;
  pitch = -0.08;
  private lean = 0;
  private outsideFov = 55;
  private readonly eye = new THREE.Vector3();
  /** Where you stand and where you lean out to, in the engine's frame: see `footplate`. */
  private standAt: Place = { x: -3.1, y: JINTY_CAB.lookout.y + 0.01, z: JINTY_CAB.lookout.z };
  private leanAt: Place = { x: -2.25, y: JINTY_CAB.floor + 1.62, z: JINTY_CAB.halfWidth + 0.52 };

  /** The cab you stand in: the engine's own, in its body's frame. */
  set footplate(c: CabSpec) {
    this.standAt = standing(c);
    this.leanAt = leaning(c);
  }
  private readonly q = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private static readonly UP = new THREE.Vector3(0, 1, 0);
  private static readonly ACROSS = new THREE.Vector3(1, 0, 0);

  get inCab(): boolean {
    return this.mode !== 'outside';
  }

  /** Which side of the cab you're on: the driver's on the left (-z), the fireman's on the right. */
  get side(): number {
    return this.mode === 'driver' ? -1 : 1;
  }

  setMode(mode: ViewMode, camera: THREE.PerspectiveCamera): void {
    if (mode === this.mode) return;
    if (this.mode === 'outside') this.outsideFov = camera.fov;
    this.mode = mode;
    // Glancing across at the backhead, as you would on taking over.
    this.yaw = mode === 'driver' ? -0.3 : mode === 'fireman' ? 0.3 : 0;
    this.pitch = -0.18;
    this.leaning = false;
    camera.fov = mode === 'outside' ? this.outsideFov : CAB_FOV;
    camera.updateProjectionMatrix();
  }

  /** Lean out (or back in), looking ahead along the engine. */
  setLeaning(leaning: boolean): void {
    this.leaning = leaning;
    // Turned a touch inwards when leaning out, to see along the boiler; across to the backhead when back in.
    this.yaw = this.side * (leaning ? 0.04 : 0.3);
    this.pitch = leaning ? -0.06 : -0.18;
  }

  look(dx: number, dy: number): void {
    this.yaw += dx;
    this.pitch = Math.min(1.1, Math.max(-1.25, this.pitch + dy));
  }

  /** Put the camera at your place on the engine (the vehicle view's root). */
  update(dt: number, camera: THREE.PerspectiveCamera, root: THREE.Object3D, speed: number): void {
    this.lean += Math.sign((this.leaning ? 1 : 0) - this.lean) * Math.min(Math.abs((this.leaning ? 1 : 0) - this.lean), dt * 2.5);
    const s = this.lean * this.lean * (3 - 2 * this.lean);
    const side = this.side;
    // A footplate is never still: she rocks and pitches with the speed.
    const t = performance.now() / 1000;
    const shake = Math.min(1, Math.abs(speed) / 15);
    const { standAt: STANDING, leanAt: LEANING } = this;
    this.eye.set(
      STANDING.x + (LEANING.x - STANDING.x) * s,
      STANDING.y + (LEANING.y - STANDING.y) * s + RAIL_TOP + shake * 0.012 * Math.sin(t * 11.3),
      side * (STANDING.z + (LEANING.z - STANDING.z) * s) + shake * 0.01 * Math.sin(t * 7.1),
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
 * look round. The wheel adjusts whatever is under the pointer.
 */
export class CabInput {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  // Each by its own finger: one can look about while another works a handle.
  private active: { id: number; control: CabControl; x: number; y: number } | null = null;
  private looking: { id: number; x: number; y: number } | null = null;
  private hovered: CabControl | null = null;
  private readonly hitOwner = new Map<THREE.Object3D, CabControl>();
  private readonly hitRoots: THREE.Object3D[] = [];

  constructor(
    private readonly dom: HTMLElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly cab: Cab,
    private readonly view: CabCamera,
    private readonly tip: HTMLElement,
  ) {
    view.footplate = cab.footplate;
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

  private pick(e: PointerEvent | WheelEvent): { control: CabControl; object: THREE.Object3D } | null {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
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
      if (this.looking) return;
      if (!this.active) this.tip.style.display = 'none';
      this.looking = { id: e.pointerId, x: e.clientX, y: e.clientY };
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
    if (this.looking?.id === e.pointerId) {
      const k = (this.camera.fov * Math.PI) / 180 / this.dom.clientHeight;
      this.view.look((e.clientX - this.looking.x) * k, (e.clientY - this.looking.y) * k);
      this.looking = { id: e.pointerId, x: e.clientX, y: e.clientY };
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
    if (this.looking?.id === e.pointerId) {
      this.dom.style.cursor = '';
      this.looking = null;
    }
  }

  private wheel(e: WheelEvent): void {
    if (!this.view.inCab) return;
    const hit = this.pick(e);
    if (!hit || (hit.control.kind !== 'drag' && hit.control.kind !== 'turn')) return;
    e.preventDefault();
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
