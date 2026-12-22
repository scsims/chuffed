/**
 * The button that fills the screen, which takes the browser's address bar off
 * it, and the phone's own: there from the first, while the game's loading.
 */
export function fullscreenButton(touch: boolean): void {
  const button = document.getElementById('fullscreen')!;
  // (Nothing to do where the browser can't, or it was opened from the home screen and has the screen already.)
  button.hidden = !document.fullscreenEnabled || matchMedia('(display-mode: fullscreen)').matches;
  button.addEventListener('click', () => {
    button.blur();
    if (document.fullscreenElement) return void document.exitFullscreen();
    void document.documentElement
      .requestFullscreen({ navigationUI: 'hide' })
      // On its side, where it'll go.
      .then(() => (touch ? (screen.orientation as unknown as { lock?(way: string): Promise<void> }).lock?.('landscape') : undefined))
      .catch(() => undefined);
  });
  document.addEventListener('fullscreenchange', () => button.classList.toggle('on', document.fullscreenElement !== null));
}
