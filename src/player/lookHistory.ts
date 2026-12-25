// Kroky zpět a znovu v editoru postavy. Čistá logika.
import { sameLook, type PlayerLook } from './playerLook';

const LIMIT = 100;

export class LookHistory {
  private past: PlayerLook[] = [];
  private next: PlayerLook[] = [];
  private slider = '';
  private at = 0;
  /** `saved` = podoba při otevření editoru, ke které se jde vrátit */
  constructor(readonly saved: PlayerLook) {}

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.next.length > 0; }

  /** Zapíše změnu z `from` na `to`; volba téže podoby krok nepřidá. Rychlé kroky téhož posuvníku (`slider`) jsou jeden krok zpět. */
  push(from: PlayerLook, to: PlayerLook, slider = '', now = 0): void {
    if (sameLook(from, to)) return;
    const more = slider !== '' && slider === this.slider && now - this.at < 1000 && this.past.length > 0;
    this.slider = slider;
    this.at = now;
    if (more) { this.next = []; return; }
    this.past.push(from);
    if (this.past.length > LIMIT) this.past.shift();
    this.next = [];
  }
  undo(now: PlayerLook): PlayerLook | null { this.slider = ''; return LookHistory.step(this.past, this.next, now); }
  redo(now: PlayerLook): PlayerLook | null { this.slider = ''; return LookHistory.step(this.next, this.past, now); }

  private static step(from: PlayerLook[], to: PlayerLook[], now: PlayerLook): PlayerLook | null {
    const l = from.pop();
    if (!l) return null;
    to.push(now);
    return l;
  }
}
