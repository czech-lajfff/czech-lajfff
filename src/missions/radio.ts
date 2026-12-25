import type { GameCtx } from '../core/ctx';
import { speechLang, t } from '../i18n';

/** Textový kanál má vlastní dobu čtení i bez hlasu. Hlas řadí nativní fronta prohlížeče. */
export class DispatchRadio {
  private queue: (() => string)[] = [];
  private busy = false;

  constructor(private ctx: Pick<GameCtx, 'hud' | 'audio'>) {}

  send(message: () => string): void {
    this.queue.push(message);
    if (!this.busy) this.next();
  }

  private next(): void {
    const message = this.queue.shift();
    this.busy = !!message;
    if (!message) return;
    const line = t('mission.radio', { text: message() });
    this.ctx.hud.notify(line, 'info', 4000);
    this.ctx.audio.say(line, speechLang());
    setTimeout(() => this.next(), 4000);
  }
}
