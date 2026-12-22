import * as THREE from 'three/webgpu';
import type { PointsId, Track } from '../sim';

/**
 * Clicking things out in the world: points and signals, worked from where
 * they stand. Each has an invisible box to aim at. A click is a press and
 * release without the pointer moving, so dragging still swings the view.
 */

export interface Pickable {
  object: THREE.Object3D;
  /** What it is and how it lies, for the tooltip. */
  describe(): string;
  act(): void;
}

const HIT_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });
/** How far the pointer may wander between press and release and still click, px. */
const CLICK_SLOP = 5;
/** Farthest a click reaches, m. */
const REACH = 600;

/** An invisible box over each set of points' switch blades and crossing, from the toe along the legs. */
export function pointsHitBoxes(track: Track): Array<{ id: PointsId; object: THREE.Object3D }> {
  return track.allPoints.map((p) => {
    const toe = track.endPoseOutward(p.normal);
    const length = Math.min(track.segment(p.normal.seg).length, 16);
    const box = new THREE.Mesh(new THREE.BoxGeometry(length, 1.2, 4.5), HIT_MATERIAL);
    box.position.set(toe.x + (Math.cos(toe.heading) * length) / 2, toe.y + 0.4, toe.z + (Math.sin(toe.heading) * length) / 2);
    box.rotation.y = -toe.heading;
    box.updateMatrixWorld();
    return { id: p.id, object: box };
  });
}

export class WorldPicker {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly owner = new Map<THREE.Object3D, Pickable>();
  private readonly objects: THREE.Object3D[];
  private pressed: { id: number; x: number; y: number } | null = null;
  private hovering = false;

  constructor(
    private readonly dom: HTMLElement,
    private readonly camera: THREE.Camera,
    items: Pickable[],
    private readonly tip: HTMLElement,
    /** Whether something else (a cab control) has the pointer. */
    private readonly busy: (e: PointerEvent) => boolean,
  ) {
    for (const i of items) this.owner.set(i.object, i);
    this.objects = items.map((i) => i.object);
    this.ray.far = REACH;
    dom.addEventListener('pointerdown', (e) => {
      // A second finger's looking closer, not tapping; and what has it when it goes down has it when it comes up.
      this.pressed = e.button === 0 && e.isPrimary && !this.busy(e) ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    });
    window.addEventListener('pointerup', (e) => this.release(e));
    window.addEventListener('pointermove', (e) => this.move(e));
  }

  /** Whether there's something out there to work under the pointer. */
  over(e: PointerEvent): boolean {
    return this.pick(e) !== null;
  }

  private pick(e: PointerEvent): Pickable | null {
    if (e.target !== this.dom || this.busy(e)) return null;
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.intersectObjects(this.objects, false)[0];
    return hit ? (this.owner.get(hit.object) ?? null) : null;
  }

  private release(e: PointerEvent): void {
    const p = this.pressed;
    if (p?.id !== e.pointerId) return;
    this.pressed = null;
    if (e.button !== 0 || Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_SLOP) return;
    const item = this.pick(e);
    if (!item) return;
    item.act();
    // (A finger lifted leaves nothing to hang the label on.)
    if (e.pointerType !== 'touch') this.show(item, e);
  }

  private move(e: PointerEvent): void {
    if (e.buttons !== 0) return;
    const item = this.pick(e);
    if (item) this.show(item, e);
    else if (this.hovering) {
      this.hovering = false;
      this.tip.style.display = 'none';
      this.dom.style.cursor = '';
    }
  }

  private show(item: Pickable, e: PointerEvent): void {
    this.hovering = true;
    this.dom.style.cursor = 'pointer';
    this.tip.textContent = item.describe();
    this.tip.style.display = 'block';
    this.tip.style.left = `${e.clientX + 16}px`;
    this.tip.style.top = `${e.clientY + 14}px`;
  }
}
