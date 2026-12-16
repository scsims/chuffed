import type { SignalBox, Signalman, SignallingEvent } from '../sim';

/**
 * The lever frame as seen from the box: each lever painted by what it
 * works, pulled ones leaning towards you, with the signals' aspects and the
 * signalman's latest word below.
 */
export function renderSignalBox(box: SignalBox, signalman: Signalman): string {
  const levers = box.levers
    .map(
      (l) =>
        `<div class="lever ${l.kind} ${l.state}" title="${l.number}: ${l.name}"><i></i><span>${l.number}</span></div>`,
    )
    .join('');
  const signals = box.signals
    .map((s) => {
      const aspect = box.aspect(s);
      return `<div><b class="lamp ${aspect}"></b>${s.lever} ${s.name}</div>`;
    })
    .join('');
  return `
    <h2>${box.name}</h2>
    <div class="frame">${levers}</div>
    <div class="signals">${signals}</div>
    <div class="man">${signalman.status}</div>
    <div class="keys">Stand at a signal and whistle (Q) for the road</div>`;
}

export function describeSignallingEvent(e: SignallingEvent): string | null {
  switch (e.type) {
    case 'signalman':
      return `<span class="signalman">Signalman: ${e.text}</span>`;
    case 'spad':
      return `<span class="warn">SPAD: ${e.vehicle.label} passed ${e.signal.lever} (${e.signal.name}) at danger!</span>`;
    case 'lever':
    case 'staff':
      return null;
  }
}
