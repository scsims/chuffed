import { railwayTime, type DutyRun, type GameTime } from '../sim';

/** The duty card: the turn, where the train's due next and how it's running, and the jobs to do. */
export function renderDuty(run: DutyRun, now: GameTime): string {
  const d = run.duty;
  const next = run.nextCall;
  let line = '';
  if (next) {
    const c = next.call;
    const booked = c.pass ?? (next.arrived !== undefined ? c.depart : (c.arrive ?? c.depart));
    const what = c.pass !== undefined ? 'Pass' : next.arrived !== undefined || c.arrive === undefined ? 'Depart' : 'Arrive';
    const late = booked === undefined ? 0 : Math.floor((now - booked) / 60);
    const status =
      booked === undefined
        ? ''
        : late > 0
          ? `<span class="late">${late} late</span>`
          : late < -1
            ? `<span class="early">${what === 'Depart' ? `in ${-late} min` : `${-late} min in hand`}</span>`
            : 'right time';
    line = `<div class="next">${what} <b>${c.name}</b> ${booked !== undefined ? railwayTime(booked) : ''} · ${status}</div>`;
  } else if (run.calls.length > 0) {
    line = '<div class="next">Journey done</div>';
  }
  const tasks = d.tasks.map((t, i) => `<li class="${run.done[i] ? 'done' : ''}">${t.text}</li>`).join('');
  return `<h2>${d.title}</h2>${line}${tasks ? `<ul>${tasks}</ul>` : ''}`;
}

/** The driver's ticket for the turn, with a button to carry on. */
export function renderTicket(run: DutyRun): string {
  const t = run.ticket();
  const rows = t.lines
    .map((l) => `<tr><td>${l.place}</td><td>${l.booked}</td><td>${l.actual}</td><td>${l.late === null ? '' : l.late > 0 ? `${l.late} late` : l.late < 0 ? `${-l.late} early` : 'RT'}</td></tr>`)
    .join('');
  return `
    <h2>Driver's ticket</h2>
    <div>${t.duty}</div>
    ${rows ? `<table><tr><th>Place</th><th>Booked</th><th>Actual</th><th></th></tr>${rows}</table>` : ''}
    <div>Work done: ${t.tasksDone} of ${t.tasksTotal} · Signals passed at danger: ${t.spads} · Rough shunts: ${t.roughShunts}</div>
    <div class="remark">${t.remark}</div>
    <button type="button" id="ticket-close">CARRY ON</button>`;
}
