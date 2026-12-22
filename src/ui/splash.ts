/**
 * Progress for the splash screen in index.html: its pressure gauge rises
 * as each stage of building the world is done. The world is built on the
 * main thread, so each stage yields for a frame to let the gauge and its
 * caption be drawn, and the long ones stop for breath as they go.
 */

interface SplashApi {
  progress(fraction: number, caption?: string): void;
  ready(): Promise<void>;
}

const api = (window as unknown as { chuffedSplash?: SplashApi }).chuffedSplash;

/** Let the page draw: after the next frame, or soon anyway if the tab is hidden and frames aren't coming. */
export const drawn = () =>
  new Promise<void>((resolve) => {
    const fallback = setTimeout(resolve, 50);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });

/** The page is never left longer than this without a chance to draw and to answer, ms, if the work can be broken off. */
const BREATH = 30;
let breathed = performance.now();
const channel = new MessageChannel();
const waiting: Array<() => void> = [];
channel.port1.onmessage = () => waiting.shift()?.();

/**
 * Break off for a moment, if it's a while since the last time, to let the
 * page draw and answer. (By a message: a timer would be held back to one a
 * second with the page out of sight.)
 */
export async function breathe(): Promise<void> {
  if (performance.now() - breathed < BREATH) return;
  await new Promise<void>((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });
  breathed = performance.now();
}

/** Report a stage begun, `fraction` of the way to full pressure, and let the page show it. */
export async function stage(fraction: number, caption: string): Promise<void> {
  api?.progress(fraction, caption);
  await drawn();
}

/** Show full pressure and wait for the player to give the right away. */
export function ready(): Promise<void> {
  return api ? api.ready() : Promise.resolve();
}
