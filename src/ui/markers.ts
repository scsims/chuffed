import * as THREE from 'three/webgpu';

/**
 * Icons laid over things out on the railway, to be tapped: a coupling to
 * make or part, hand points to move over. They keep to their places as the
 * view swings, and where they'd lie on each other only the first is shown.
 */
export interface Marker {
  key: string;
  x: number;
  y: number;
  z: number;
  kind: 'coupled' | 'apart' | 'normal' | 'reverse';
  title: string;
  act(): void;
}

const DRAWN: Record<Marker['kind'], string> = {
  // Two links joined; and two apart.
  coupled: '<rect x="2" y="8" width="12" height="8" rx="4"/><rect x="10" y="8" width="12" height="8" rx="4"/>',
  apart: '<rect x="1" y="8" width="9" height="8" rx="4"/><rect x="14" y="8" width="9" height="8" rx="4"/>',
  // The road they're set for bold, the other faint.
  normal: '<path class="other" d="M12 21C12 14 18 12 18 3"/><path class="set" d="M12 21V3"/>',
  reverse: '<path class="other" d="M12 21V3"/><path class="set" d="M12 21C12 14 18 12 18 3"/>',
};

/** Nearer than this to one already shown, px, it's left out. */
const APART = 42;

/** Which of some spots on the screen to show: in order, none on top of another. */
export function clear(spots: Array<{ x: number; y: number } | null>, apart = APART): boolean[] {
  const kept: Array<{ x: number; y: number }> = [];
  return spots.map((s) => {
    if (!s || kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < apart)) return false;
    kept.push(s);
    return true;
  });
}

export class Markers {
  private items: Marker[] = [];
  private readonly shown = new Map<string, { button: HTMLButtonElement; item: Marker; kind: string }>();
  private readonly v = new THREE.Vector3();

  constructor(private readonly root: HTMLElement) {}

  /** What there is to work now, the ones that matter most first. */
  set(items: Marker[]): void {
    this.items = items;
    const keys = new Set(items.map((i) => i.key));
    for (const [key, { button }] of this.shown) {
      if (keys.has(key)) continue;
      button.remove();
      this.shown.delete(key);
    }
    for (const item of items) {
      let s = this.shown.get(item.key);
      if (!s) {
        const button = document.createElement('button');
        button.type = 'button';
        const made = { button, item, kind: '' };
        button.addEventListener('click', () => {
          button.blur();
          made.item.act();
        });
        this.root.append(button);
        this.shown.set(item.key, (s = made));
      }
      s.item = item;
      if (s.kind !== item.kind) {
        s.kind = item.kind;
        s.button.className = item.kind;
        s.button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${DRAWN[item.kind]}</svg>`;
      }
      if (s.button.title !== item.title) {
        s.button.title = item.title;
        s.button.setAttribute('aria-label', item.title);
      }
    }
  }

  /** Put them where they belong in the picture. */
  place(camera: THREE.Camera, width: number, height: number): void {
    if (this.items.length === 0) return;
    const spots = this.items.map((i) => {
      const p = this.v.set(i.x, i.y, i.z).project(camera);
      if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
      return { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
    });
    const show = clear(spots);
    this.items.forEach((item, i) => {
      const { button } = this.shown.get(item.key)!;
      button.hidden = !show[i];
      const at = spots[i];
      if (at && show[i]) button.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
    });
  }
}
