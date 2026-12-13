/**
 * Progress for the splash screen in index.html: its pressure gauge rises
 * as each stage of building the world is done. The world is built in one
 * long run on the main thread, so each stage yields for a frame to let the
 * gauge and its caption be drawn.
 */

export interface DutyChoice {
  id: string;
  prepare: boolean;
}

interface SplashApi {
  progress(fraction: number, caption?: string): void;
  choose(duties: Array<{ id: string; time: string; title: string; summary: string; night?: boolean }>, chosen: string): Promise<DutyChoice>;
  ready(): Promise<void>;
}

const api = (window as unknown as { chuffedSplash?: SplashApi }).chuffedSplash;

/** Let the page draw: after the next frame, or soon anyway if the tab is hidden and frames aren't coming. */
const drawn = () =>
  new Promise<void>((resolve) => {
    const fallback = setTimeout(resolve, 50);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });

/** Report a stage begun, `fraction` of the way to full pressure, and let the page show it. */
export async function stage(fraction: number, caption: string): Promise<void> {
  api?.progress(fraction, caption);
  await drawn();
}

/** Offer today's turns and wait for the player to book on to one. */
export function chooseDuty(duties: Array<{ id: string; time: string; title: string; summary: string; night?: boolean }>, chosen: string): Promise<DutyChoice> {
  return api ? api.choose(duties, chosen) : Promise.resolve({ id: chosen, prepare: false });
}

/** Show full pressure and wait for the player to give the right away. */
export function ready(): Promise<void> {
  return api ? api.ready() : Promise.resolve();
}
