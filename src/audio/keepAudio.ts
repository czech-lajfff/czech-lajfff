// Zvuk po startu bez úvodní nabídky (přímý odkaz, obnova na telefonu) a po skrytí stránky.
import type { AudioFx } from './AudioFx';

/** skrytá stránka zvuk pozastaví; návrat nebo první dotek či klávesa ho znovu rozběhnou */
export function keepAudio(audio: Pick<AudioFx, 'context' | 'resume' | 'suspend'>, started: () => boolean, signal: AbortSignal,
  doc: Pick<Document, 'hidden' | 'addEventListener'> = document, win: Pick<Window, 'addEventListener'> = window): void {
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) audio.suspend();
    else if (started()) audio.resume();
  }, { signal });
  // bez uživatelského gesta zůstane kontext pozastavený a nikdo jiný ho po startu neprobudí
  const wake = (): void => {
    if (started() && !doc.hidden && audio.context && audio.context.state !== 'running') audio.resume();
  };
  for (const type of ['pointerdown', 'touchend', 'keydown']) win.addEventListener(type, wake, { capture: true, passive: true, signal });
}
