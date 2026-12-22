import { gradeText, MPH, railwayTime, type DutyRun, type GameTime, type LineAhead } from '../sim';
import { tellDistance, type Units } from './units';

/** How far ahead the card draws the gradients, m. */
const PROFILE_REACH = 3000;

/** What's due at the next call, when, and how it's running. */
export function callStatus(run: DutyRun, now: GameTime): { what: 'Pass' | 'Depart' | 'Arrive'; booked: GameTime | undefined; status: string } | null {
  const next = run.nextCall;
  if (!next) return null;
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
  return { what, booked, status };
}

/**
 * The duty card: the turn, where the train's due next and how it's running,
 * the average speed that keeps time to there, the calls after it, the
 * gradients ahead, and the jobs to do.
 */
export function renderDuty(run: DutyRun, now: GameTime, ahead?: LineAhead, units: Units = 'miles'): string {
  const d = run.duty;
  const next = run.nextCall;
  let line = '';
  if (next) {
    const c = next.call;
    const { what, booked, status } = callStatus(run, now)!;
    line = `<div class="next">${what} <b>${c.name}</b> ${booked !== undefined ? railwayTime(booked) : ''} · ${status}</div>`;
    // To be there on time: how far, and how fast on average (not once it's late, nor waiting to leave).
    const far = ahead?.distance;
    if (far != null && far > 50 && booked !== undefined && what !== 'Depart') {
      const left = booked - now;
      line += `<div class="pace">${tellDistance(far, units)} · ${left > 30 ? `average ${Math.ceil(far / left / MPH)} mph to keep time` : 'make up what you can'}</div>`;
    }
    // The calls after it, as on the working timetable.
    const i = run.calls.indexOf(next);
    const later = run.calls
      .slice(i + 1, i + 5)
      .map((r) => {
        const t = r.call.pass ?? r.call.arrive ?? r.call.depart;
        const how = r.call.pass !== undefined ? 'pass' : r.call.arrive !== undefined ? 'arr' : 'dep';
        return `<tr><td>${t !== undefined ? railwayTime(t) : ''}</td><td>${how}</td><td>${r.call.name}</td></tr>`;
      })
      .join('');
    if (later) line += `<table class="later">${later}</table>`;
  } else if (run.calls.length > 0) {
    line = '<div class="next">Journey done</div>';
  }
  if (ahead && ahead.stretches.length > 0) line += profile(ahead, units);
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

/** The gradients over the next few kilometres: the line's rise and fall drawn small, and the steepest named. */
function profile(ahead: LineAhead, units: Units): string {
  const pts = ahead.profile.filter(([d]) => d <= PROFILE_REACH);
  const cut = ahead.profile.find(([d]) => d > PROFILE_REACH);
  if (cut) {
    const [d0, h0] = pts.at(-1)!;
    pts.push([PROFILE_REACH, h0 + ((cut[1] - h0) * (PROFILE_REACH - d0)) / (cut[0] - d0)]);
  }
  const reach = pts.at(-1)![0];
  if (reach < 200) return '';
  const hs = pts.map(([, h]) => h);
  // At least 20 m of rise across the box, so a level road looks level.
  const lo = Math.min(...hs);
  const span = Math.max(20, Math.max(...hs) - lo);
  const W = 270;
  const H = 34;
  const line = pts.map(([d, h]) => `${((d / PROFILE_REACH) * W).toFixed(1)},${(H - 3 - ((h - lo) / span) * (H - 6)).toFixed(1)}`).join(' ');
  const near = ahead.stretches.filter((s) => s.from < reach);
  const steepest = near.reduce((a, b) => (Math.abs(b.grade) > Math.abs(a.grade) ? b : a));
  const first = near[0]!;
  const now = gradeText(first.grade);
  const then =
    steepest !== first && Math.abs(steepest.grade) >= 1 / 400
      ? ` · ${gradeText(steepest.grade)} in ${tellDistance(steepest.from, units)}`
      : '';
  return `<div class="profile"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><polyline points="${line}" /></svg><div>Now ${now} for ${tellDistance(Math.min(first.length, reach), units)}${then}</div></div>`;
}
