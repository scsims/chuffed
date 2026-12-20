import { railwayTime, type Duty, type TimetabledTrain } from '../sim';
import { aboutNetwork, dayTimetable, generateNetwork, linesOf, playerDuties, REGION_KINDS, regionNamed, regionOf, REGIONS, type Network, type RegionKind } from '../world';
import { drawn, stage } from './splash';
import { SurveyMap, surveyShape } from './surveyMap';

/**
 * Booking on: the sheet of turns over the poster, with a rough map of the
 * country they run over. A seed can be typed in, or the ones either side
 * stepped through, and its map and turns are shown without building any of
 * it; the turn picked is drawn on the map. Booking on takes that seed.
 */

/** A seed's railway, its day's trains and the turns there are in them: all that's wanted to choose by, and then to build from. */
export interface Offer {
  seed: number;
  region: RegionKind;
  network: Network;
  day: TimetabledTrain[];
  offered: Duty[];
}

export function offerOf(seed: number, region: RegionKind): Offer {
  const network = generateNetwork(seed, region);
  const day = dayTimetable(network);
  return { seed, region, network, day, offered: playerDuties(network, day) };
}

/** Seeds go from nought to this. */
const LAST_SEED = 999_999;
const inRange = (seed: number) => Math.max(0, Math.min(LAST_SEED, Math.floor(seed)));

/** The kind of turn, by the letters its id starts with: the kind picked is kept to from one seed to the next. */
const kindOf = (id: string) => id.replace(/\d+$/, '');

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The country asked for: a region, or whichever the seed decides on. */
export type RegionChoice = RegionKind | 'any';
export const regionFor = (choice: RegionChoice, seed: number): RegionKind => (choice === 'any' ? regionOf(seed) : choice);

/** `region` is what's picked at first; what is picked is kept to from one seed to the next. */
export async function bookOn(first: number, region: RegionChoice): Promise<Offer & { id: string; prepare: boolean; region: RegionKind; picked: RegionChoice }> {
  const sheet = byId('splash-duties');
  const list = byId('splash-duty-list');
  const book = byId<HTMLButtonElement>('splash-book');
  const form = byId<HTMLFormElement>('splash-seed');
  const entry = byId<HTMLInputElement>('splash-seed-number');
  const about = byId('splash-about');
  const country = byId<HTMLSelectElement>('splash-region');
  country.replaceChildren(
    Object.assign(document.createElement('option'), { value: 'any', textContent: 'Let the seed decide', title: 'Each seed has a country of its own choosing' }),
    ...REGION_KINDS.map((k) => Object.assign(document.createElement('option'), { value: k, textContent: REGIONS[k].name, title: REGIONS[k].about })),
  );
  let picked = region;
  country.value = picked;
  const canvas = byId<HTMLCanvasElement>('splash-map');

  let offer: Offer | null = null;
  let map: SurveyMap | null = null;
  let seed = inRange(Number.isFinite(first) ? first : 1930);
  let id = 'pilot';
  /** The kind of turn last picked by hand: gone back to wherever there's one, past seeds that have none. */
  let wanted = id;
  /** Which survey's the latest: one overtaken by another is given up. */
  let latest = 0;

  const redraw = () => map?.draw(canvas, offer?.offered.find((d) => d.id === id) ?? null);
  const heading = (text: string) => Object.assign(document.createElement('li'), { className: 'shift', textContent: text });
  const showTurns = (turns: Duty[]) => {
    list.replaceChildren(
      ...turns.flatMap((d, i) => {
        const li = document.createElement('li');
        const label = document.createElement('label');
        const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'duty', value: d.id, checked: d.id === id });
        radio.addEventListener('change', () => {
          id = d.id;
          wanted = kindOf(id);
          redraw();
        });
        label.append(
          radio,
          Object.assign(document.createElement('span'), { className: 'time', textContent: railwayTime(d.bookOn) }),
          Object.assign(document.createElement('span'), { textContent: d.title }),
          Object.assign(document.createElement('span'), { className: 'summary', textContent: d.summary }),
        );
        li.append(label);
        // The night turns under a heading of their own.
        const starts = turns.some((x) => x.night) && (i === 0 || !!d.night !== !!turns[i - 1]!.night);
        return starts ? [heading(d.night ? 'Night turns' : 'Day turns'), li] : [li];
      }),
    );
    list.querySelector('input:checked')?.scrollIntoView({ block: 'nearest' });
  };

  /** Show a seed's map, then its turns: the map's quick, the day's trains take a little longer. */
  const survey = async (next: number) => {
    const mine = ++latest;
    seed = inRange(next);
    entry.value = String(seed);
    offer = null;
    book.disabled = true;
    about.textContent = `Surveying ${seed}…`;
    await drawn();
    if (mine !== latest) return;
    try {
      const region = regionFor(picked, seed);
      const network = generateNetwork(seed, region);
      const lines = linesOf(network);
      map = new SurveyMap(network, lines);
      canvas.style.aspectRatio = String(1 / surveyShape(lines));
      const words = aboutNetwork(network).join('; ');
      about.textContent = `${REGIONS[region].name}: ${words}.`;
      list.replaceChildren(heading('Making out the day’s trains…'));
      redraw();
      await drawn();
      if (mine !== latest) return;
      const day = dayTimetable(network);
      const offered = playerDuties(network, day);
      offer = { seed, region, network, day, offered };
      id = (offered.find((d) => d.id === id && kindOf(id) === wanted) ?? offered.find((d) => kindOf(d.id) === wanted) ?? offered[0]!).id;
      showTurns(offered);
      redraw();
      book.disabled = false;
    } catch (e) {
      console.error(e);
      map = null;
      canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
      list.replaceChildren();
      about.textContent = `No railway could be laid for ${seed}: try another seed.`;
    }
  };

  sheet.hidden = false;
  await stage(0.12, 'Choose your turn, then book on');
  const resized = new ResizeObserver(() => redraw());
  resized.observe(canvas);
  const onSubmit = (e: Event) => {
    e.preventDefault();
    const typed = entry.value.trim();
    if (/^\d+$/.test(typed)) void survey(Number(typed));
    else entry.value = String(seed);
  };
  form.addEventListener('submit', onSubmit);
  country.addEventListener('change', () => {
    picked = country.value === 'any' ? 'any' : (regionNamed(country.value) ?? picked);
    void survey(seed);
  });
  byId('splash-seed-back').addEventListener('click', () => void survey(seed - 1));
  byId('splash-seed-on').addEventListener('click', () => void survey(seed + 1));
  byId('splash-seed-any').addEventListener('click', () => void survey(Math.random() * 10_000));
  void survey(seed).then(() => book.focus());

  return new Promise((resolve) => {
    const done = () => {
      if (!offer) return;
      window.removeEventListener('keydown', onKey, true);
      book.removeEventListener('click', done);
      resized.disconnect();
      latest++;
      sheet.hidden = true;
      resolve({ ...offer, id, picked, prepare: byId<HTMLInputElement>('splash-prepare').checked });
    };
    const onKey = (e: KeyboardEvent) => {
      // Enter books on, but among the seed's own controls it's theirs.
      if (e.key !== 'Enter' || (e.target instanceof Node && form.contains(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
      done();
    };
    window.addEventListener('keydown', onKey, true);
    book.addEventListener('click', done);
  });
}
