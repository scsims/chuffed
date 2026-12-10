import type { Railway } from '../rolling/Railway';
import type { PointsId } from '../track/Track';
import type { Lever, SignalBox, SignalSpec } from './SignalBox';

/**
 * Working points and signals yourself, from the map or by clicking them in
 * the world. Points worked from a box are moved by pulling or putting back
 * their lever, so the interlocking still has its say; hand points are
 * simply thrown. A signal is cleared or put back by its lever.
 */

export interface Worked {
  ok: boolean;
  /** What happened, or why not, for the player. */
  text: string;
}

/** The box lever that works some points, if a box works them. */
export function leverFor(boxes: SignalBox[], id: PointsId): { box: SignalBox; lever: Lever } | null {
  for (const box of boxes) {
    const lever = box.levers.find((l) => l.points === id);
    if (lever) return { box, lever };
  }
  return null;
}

const flip = (state: Lever['state']) => (state === 'normal' ? 'reverse' : 'normal');

/** Move some points over: by their box lever, or by hand. */
export function workPoints(railway: Railway, boxes: SignalBox[], id: PointsId): Worked {
  const worked = leverFor(boxes, id);
  if (worked) {
    const { box, lever } = worked;
    const to = flip(lever.state);
    const r = box.pull(lever.number, to);
    if (!r.ok) return { ok: false, text: `${box.name}: lever ${lever.number} won't come: ${r.reason}` };
    return { ok: true, text: `${box.name}: lever ${lever.number} ${to}, ${id} lying ${railway.track.points(id).setting}` };
  }
  const r = railway.throwPoints(id);
  return r.ok ? { ok: true, text: `${id} thrown to ${r.setting}` } : { ok: false, text: `Can't throw ${r.reason}` };
}

/** Clear a signal, or put it back to danger. */
export function workSignal(box: SignalBox, signal: SignalSpec): Worked {
  const to = flip(box.lever(signal.lever).state);
  const r = box.pull(signal.lever, to);
  const name = `${signal.lever} ${signal.name}`;
  if (!r.ok) return { ok: false, text: `${box.name}: ${name} won't come off: ${r.reason}` };
  return { ok: true, text: `${box.name}: ${name} ${to === 'reverse' ? 'off' : 'back to danger'}` };
}
