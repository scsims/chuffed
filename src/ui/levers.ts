/**
 * The driving controls on the screen, for a thumb: the regulator and the
 * reverser, which stay where they're put; the brake, which comes off when
 * it's let go unless it's held on; and the whistle. They work the same
 * handles as the cab's, and follow them.
 */
export interface Handles {
  regulator: number;
  reverser: number;
  brake: number;
}
export interface HandState {
  /** The brake stays where it was put, rather than springing back. */
  brakeByHand: boolean;
  whistle: boolean;
}

/** How near a notch a handle drops into it, of its whole travel. */
const CATCH = 0.035;

/** Where a handle comes to: within its travel, and into a notch if it's by one. */
export function settle(raw: number, lo: number, hi: number, notches: number[]): number {
  const v = Math.min(hi, Math.max(lo, raw));
  return notches.find((n) => Math.abs(n - v) < CATCH * (hi - lo)) ?? v;
}

interface Slide {
  name: string;
  lo: number;
  hi: number;
  notches: number[];
  get(): number;
  set(v: number): void;
  /** Taken hold of, and let go. */
  grab?(): void;
  drop?(): void;
  tell(v: number): string;
  /** Pulled down for more, from the top. */
  down?: boolean;
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

export class Levers {
  private readonly updates: Array<() => void> = [];

  constructor(root: HTMLElement, handles: Handles, state: HandState) {
    const { updates } = this;
    // A long press is a long pull, not a menu.
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    const whistle = button('whistle', 'Whistle');
    const sound = (on: boolean) => {
      state.whistle = on;
      whistle.classList.toggle('on', on);
    };
    whistle.addEventListener('pointerdown', (e) => {
      whistle.setPointerCapture(e.pointerId);
      sound(true);
    });
    whistle.addEventListener('lostpointercapture', () => sound(false));

    const hold = button('hold', 'Hold on');
    hold.addEventListener('click', () => {
      hold.blur();
      state.brakeByHand = !state.brakeByHand;
    });
    updates.push(() => {
      const on = state.brakeByHand && !pulling;
      hold.classList.toggle('on', on);
      hold.setAttribute('aria-pressed', String(on));
    });

    /** The brake's in hand, and whether it was held on before. */
    let pulling = false;
    let wasHeld = false;
    const side = document.createElement('div');
    side.className = 'side';
    side.append(whistle, hold);
    root.append(
      side,
      this.slide({
        name: 'Brake',
        lo: 0,
        hi: 1,
        notches: [0],
        down: true,
        get: () => handles.brake,
        set: (v) => (handles.brake = v),
        grab: () => {
          wasHeld = state.brakeByHand;
          pulling = !wasHeld;
          state.brakeByHand = true;
        },
        drop: () => {
          pulling = false;
          state.brakeByHand = wasHeld;
        },
        tell: (v) => (v < 0.005 ? 'off' : percent(v)),
      }),
      this.slide({
        name: 'Reverser',
        lo: -1,
        hi: 1,
        notches: [0],
        get: () => handles.reverser,
        set: (v) => (handles.reverser = v),
        // As the cab's own scale has it: three-quarters at the ends.
        tell: (v) => (Math.abs(v) < 0.02 ? 'mid' : `${v > 0 ? 'fore' : 'back'} ${Math.round(Math.abs(v) * 75)}`),
      }),
      this.slide({
        name: 'Regulator',
        lo: 0,
        hi: 1,
        notches: [0],
        get: () => handles.regulator,
        set: (v) => (handles.regulator = v),
        tell: (v) => (v < 0.005 ? 'shut' : percent(v)),
      }),
    );
  }

  /** Follow the handles, however they're worked. */
  update(): void {
    for (const u of this.updates) u();
  }

  private slide(s: Slide): HTMLElement {
    const el = document.createElement('div');
    el.className = `lever-slide ${s.name.toLowerCase()}`;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', s.name);
    el.setAttribute('aria-valuemin', String(s.lo));
    el.setAttribute('aria-valuemax', String(s.hi));
    el.innerHTML = `<span>${s.name}</span><div class="slot">${s.lo < 0 ? '<i class="notch"></i>' : ''}<i class="knob"></i></div><b></b>`;
    const slot = el.querySelector<HTMLElement>('.slot')!;
    const knob = el.querySelector<HTMLElement>('.knob')!;
    const value = el.querySelector('b')!;

    // It moves as far as the thumb does, from wherever that came down: touching it never makes it jump.
    let hand: { id: number; y: number; raw: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (hand || e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      s.grab?.();
      hand = { id: e.pointerId, y: e.clientY, raw: s.get() };
      el.classList.add('held');
    });
    el.addEventListener('pointermove', (e) => {
      if (hand?.id !== e.pointerId) return;
      const travel = slot.clientHeight - knob.offsetHeight;
      const by = ((e.clientY - hand.y) / travel) * (s.hi - s.lo) * (s.down ? 1 : -1);
      hand.y = e.clientY;
      hand.raw = Math.min(s.hi, Math.max(s.lo, hand.raw + by));
      const v = settle(hand.raw, s.lo, s.hi, s.notches);
      if (v !== s.get() && s.notches.includes(v)) navigator.vibrate?.(10);
      s.set(v);
    });
    el.addEventListener('lostpointercapture', (e) => {
      if (hand?.id !== e.pointerId) return;
      hand = null;
      el.classList.remove('held');
      s.drop?.();
    });

    let drawn = NaN;
    this.updates.push(() => {
      const v = s.get();
      if (v === drawn) return;
      drawn = v;
      const f = (v - s.lo) / (s.hi - s.lo);
      // By its share of the slot, less the knob's own height.
      knob.style.top = `calc((100% - var(--knob)) * ${(s.down ? f : 1 - f).toFixed(4)})`;
      const text = s.tell(v);
      value.textContent = text;
      el.setAttribute('aria-valuenow', v.toFixed(2));
      el.setAttribute('aria-valuetext', text);
    });
    return el;
  }
}

function button(cls: string, text: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  return b;
}
