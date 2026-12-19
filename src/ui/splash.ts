/**
 * Progress for the splash screen in index.html: its pressure gauge rises
 * as each stage of building the world is done. The world is built in one
 * long run on the main thread, so each stage yields for a frame to let the
 * gauge and its caption be drawn.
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

/** Report a stage begun, `fraction` of the way to full pressure, and let the page show it. */
export async function stage(fraction: number, caption: string): Promise<void> {
  api?.progress(fraction, caption);
  await drawn();
}

/** Show full pressure and wait for the player to give the right away. */
export function ready(): Promise<void> {
  return api ? api.ready() : Promise.resolve();
}
