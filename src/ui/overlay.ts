import { MPH, type RoadAhead } from '../sim';
import { tellDistance, type Units } from './units';

/**
 * What's laid over the picture: a strip along the top with the road ahead,
 * a column of icons that open the panels one at a time, and the messages,
 * which come up under the strip and go again.
 */
export type PanelId = 'duty' | 'footplate' | 'hud' | 'signalbox' | 'map' | 'settings';

export interface Settings {
  units: Units;
  /** Signals told before they're in sight. */
  early: boolean;
  /** The driving controls on the screen. */
  levers: boolean;
  /** Icons on couplings and hand points, out on the railway. */
  icons: boolean;
}

const ICONS: Array<{ id: PanelId; title: string; draw: string }> = [
  { id: 'duty', title: 'Your turn', draw: '<path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4"/>' },
  { id: 'footplate', title: 'Footplate', draw: '<circle cx="12" cy="12" r="9"/><path d="M12 12l4-5M6.5 15.5l1-.7M17.5 15.5l-1-.7M12 5v1.5"/>' },
  { id: 'hud', title: 'Train, points and messages', draw: '<path d="M3 7h8v8H3zM13 7h8v8h-8zM11 13h2"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>' },
  { id: 'signalbox', title: 'Signal box', draw: '<path d="M8 21V4M8 5h12v4H8M5 21h6"/>' },
  { id: 'map', title: 'Map of the line (P)', draw: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>' },
  { id: 'settings', title: 'Settings and keys', draw: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>' },
];

const STORE = 'chuffed.settings';
function stored(touch: boolean): Settings {
  const standard: Settings = { units: 'miles', early: false, levers: touch, icons: true };
  try {
    return { ...standard, ...(JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Settings>) };
  } catch {
    return standard;
  }
}

/** How long a message stays up, ms; and how many at once. */
const TOLD_FOR = 6000;
const MOST = 3;

/** Put into the page only when it's changed. */
const shown = new WeakMap<HTMLElement, string>();
export function put(el: HTMLElement, html: string): void {
  if (shown.get(el) === html) return;
  shown.set(el, html);
  el.innerHTML = html;
}

/** A semaphore: the arm level at danger or caution and raised when it's off; pale, with no telling, till it's in sight. */
export function semaphore(distant: boolean, aspect: 'danger' | 'caution' | 'clear' | null): string {
  const arm = distant ? 'M0-4H-19l4 4-4 4H0z' : 'M0-4H-19V4H0z';
  const turn = aspect === 'clear' ? 45 : 0;
  const stripe = distant ? 'M-14-4l4 4-4 4' : 'M-14-4V4';
  return `<svg class="semaphore ${aspect ?? 'unseen'} ${distant ? 'distant' : 'stop'}" viewBox="0 0 34 34" aria-hidden="true"><path class="post" d="M25 4V32"/><g transform="translate(25 12) rotate(${turn})"><path class="arm" d="${arm}"/><path class="stripe" d="${stripe}"/></g></svg>`;
}

const TOLD = { danger: 'at danger', caution: 'at caution', clear: 'clear' };

export interface StripState {
  clock: string;
  /** Times normal. */
  rate: number;
  /** m/s. */
  speed: number;
  road: RoadAhead;
  /** The next call, and how it's running. */
  stop: { name: string; status: string } | null;
  /** What can't wait. */
  warnings: string[];
}

export function renderStrip(s: StripState, units: Units): string {
  const { signal } = s.road;
  const mph = Math.round(Math.abs(s.speed) / MPH);
  const next = signal
    ? `<div class="ahead">${semaphore(signal.distant, signal.aspect)}<div><b>${tellDistance(signal.distance, units)}</b><span>${signal.name}${signal.aspect ? ` ${TOLD[signal.aspect]}` : ''}</span></div></div>`
    : `<div class="ahead none"><span>No signal ahead</span></div>`;
  const far = s.road.toStop;
  const stop = s.stop
    ? `<div class="stop"><i></i><div><b>${far === null ? '–' : tellDistance(far, units)}</b><span>${s.stop.name}${s.stop.status ? ` · ${s.stop.status}` : ''}</span></div></div>`
    : '';
  return `<div class="now"><b>${mph}<small> mph</small></b><span>${s.clock}${s.rate > 1 ? ` ×${s.rate}` : ''}</span></div>${next}${stop}<div class="grade"><span>${s.road.grade}</span></div>${s.warnings.length ? `<div class="urgent">${s.warnings.join(' · ')}</div>` : ''}`;
}

export class Overlay {
  readonly settings: Settings;
  /** The panel that's open, and the last that was. */
  open: PanelId | null = null;
  private last: PanelId = 'duty';
  private readonly strip: HTMLElement;
  private readonly messages: HTMLElement;
  private readonly buttons = new Map<PanelId, HTMLButtonElement>();

  constructor(
    /** A panel's been opened or shut: draw it now. */
    private readonly changed: (open: PanelId | null) => void,
    /** The machine's told by touch, with no keys to list. */
    private readonly touch: boolean,
  ) {
    this.settings = stored(touch);
    this.strip = document.getElementById('strip')!;
    this.messages = document.getElementById('messages')!;
    this.strip.addEventListener('click', () => {
      this.strip.blur();
      this.toggle('map');
    });
    const bar = document.getElementById('icons')!;
    for (const { id, title, draw } of ICONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${draw}</svg>`;
      b.addEventListener('click', () => {
        // Not left with the keyboard: the space bar's the brake.
        b.blur();
        this.toggle(id);
      });
      this.buttons.set(id, b);
      bar.append(b);
    }
    document.getElementById('settings')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.dataset.set === 'units') this.settings.units = this.settings.units === 'miles' ? 'km' : 'miles';
      if (b.dataset.set === 'early') this.settings.early = !this.settings.early;
      if (b.dataset.set === 'icons') this.settings.icons = !this.settings.icons;
      if (b.dataset.set === 'levers') this.settings.levers = !this.settings.levers;
      try {
        localStorage.setItem(STORE, JSON.stringify(this.settings));
      } catch {
        // Not kept, where the browser won't have it.
      }
      this.drawSettings();
    });
    this.drawSettings();
    // Filling the screen takes the browser's address bar off it, and the phone's own.
    const full = document.getElementById('fullscreen')!;
    full.hidden = !document.fullscreenEnabled;
    full.addEventListener('click', () => {
      full.blur();
      if (document.fullscreenElement) return void document.exitFullscreen();
      void document.documentElement
        .requestFullscreen({ navigationUI: 'hide' })
        // On its side, where it'll go.
        .then(() => (touch ? (screen.orientation as unknown as { lock?(way: string): Promise<void> }).lock?.('landscape') : undefined))
        .catch(() => undefined);
    });
    document.addEventListener('fullscreenchange', () => full.classList.toggle('on', document.fullscreenElement !== null));
  }

  toggle(id: PanelId): void {
    this.show(this.open === id ? null : id);
  }

  /** Shut what's open, or open again what last was. */
  flip(): void {
    this.show(this.open ? null : this.last);
  }

  show(id: PanelId | null): void {
    this.open = id;
    if (id) this.last = id;
    for (const { id: each } of ICONS) {
      this.buttons.get(each)!.classList.toggle('on', each === id);
      this.buttons.get(each)!.setAttribute('aria-pressed', String(each === id));
      if (each !== 'map') document.getElementById(each)!.classList.toggle('open', each === id);
    }
    this.changed(id);
  }

  /** Everything off the picture, or back. */
  clear(): void {
    document.body.classList.toggle('overlay-off');
  }

  drawStrip(s: StripState): void {
    put(this.strip, renderStrip(s, this.settings.units));
    this.buttons.get('footplate')!.classList.toggle('urgent', s.warnings.length > 0);
  }

  tell(html: string): void {
    const again = [...this.messages.children].find((m) => shown.get(m as HTMLElement) === html);
    again?.remove();
    const m = document.createElement('div');
    put(m, html);
    this.messages.append(m);
    while (this.messages.children.length > MOST) this.messages.firstElementChild!.remove();
    setTimeout(() => m.classList.add('going'), TOLD_FOR);
    setTimeout(() => m.remove(), TOLD_FOR + 600);
  }

  private drawSettings(): void {
    const { units, early, levers, icons } = this.settings;
    document.body.classList.toggle('no-markers', !icons);
    document.body.classList.toggle('levers', levers);
    const row = (set: string, text: string, value: string) => `<div class="row"><span>${text}</span><button type="button" data-set="${set}">${value}</button></div>`;
    put(
      document.getElementById('settings')!,
      `<h2>Settings</h2>${row('units', 'Distances in', units === 'miles' ? 'miles and yards' : 'kilometres')}${row('early', 'Show how signals stand before they’re in sight', early ? 'on' : 'off')}${row('levers', 'Driving controls on the screen', levers ? 'on' : 'off')}${row('icons', 'Icons on couplings and hand points, from outside', icons ? 'on' : 'off')}${this.touch ? '' : KEYS}`,
    );
  }
}

const KEYS = `<h2 class="second">Keys</h2><div class="keys">
  <b>W S</b> regulator · <b>A D</b> reverser · <b>Space</b> steam brake · <b>.</b> cylinder cocks<br>
  <b>Q</b> whistle (at a signal: ask for the road) · <b>G</b> sanders<br>
  <b>0–4</b> hand points · <b>↑ ↓</b> next vehicle ahead or behind · <b>Tab</b> next engine<br>
  <b>C X</b> couple (either end) or uncouple front, rear · <b>H</b> hand brake · <b>L</b> load<br>
  <b>E F R B I O</b> fire door, shovel, damper, blower, injectors · <b>Y</b> auto-fireman<br>
  <b>N</b> take water at a column<br>
  <b>[ ]</b> time slower, faster · <b>T</b> an hour on, with Shift back · <b>K</b> weather<br>
  <b>V</b> views · <b>Z</b> lean out · <b>P</b> map · <b>U</b> open or shut the panel, with Shift clear the screen<br>
  <b>M</b> sound · <b>J</b> soft shading<br>
  On the footplate: drag handles, click valves and coal, click a window to go to it, again to step back; drag to look, wheel to look closer</div>`;
