// Jídlo a pití z trhu v ruce hráče: jak dlouho se jí, kdy jde sousto k ústům a kolik zbývá. Čistá logika, kreslí HeldSnack.ts.
import type { SnackItem, SnackPose } from '../player/snackPose';

interface Portion { item: SnackItem; /** skutečná doba jídla ve stoje (min) */ minutes: number; bites: number }
/** Délky a počty soust jsou odhad: horký svařák 0,2 l se upíjí, trdelník a klobása se jedí po 20–30 s na sousto. */
export const PORTIONS: Readonly<Record<string, Portion>> = {
  'item.mulledWine': { item: 'mug', minutes: 10, bites: 20 },
  'item.punch': { item: 'mug', minutes: 10, bites: 20 },
  'item.tea': { item: 'mug', minutes: 10, bites: 20 },
  'item.lemonade': { item: 'cup', minutes: 6, bites: 15 },
  'item.trdelnik': { item: 'trdelnik', minutes: 6, bites: 14 },
  'item.sausage': { item: 'tray', minutes: 7, bites: 15 },
};
/** cesta k ústům, u úst a zpátky (s) */
const UP = 0.95, HOLD = 0.8, DOWN = 1.05, MOVE = UP + HOLD + DOWN;
/** první sousto přijde krátce po koupi (s) */
const FIRST = 5;
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

export interface SavedSnack { key: string; eaten: number }
export function readSnack(raw: unknown): SavedSnack | undefined {
  const s = raw as Partial<SavedSnack> | null | undefined, p = typeof s?.key === 'string' && Object.hasOwn(PORTIONS, s.key) ? PORTIONS[s.key] : null;
  return p && Number.isInteger(s!.eaten) && s!.eaten! >= 0 && s!.eaten! <= p.bites ? { key: s!.key!, eaten: s!.eaten! } : undefined;
}

export class Meal {
  readonly item: SnackItem;
  private readonly period: number;
  private readonly bites: number;
  private t: number;
  private shown: number;

  constructor(readonly key: string, public eaten = 0) {
    const p = PORTIONS[key];
    this.item = p.item; this.bites = p.bites;
    this.period = p.minutes * 60 / p.bites;
    this.t = this.done ? 0 : this.period - MOVE - FIRST; // prázdný obal po načtení už k ústům nejde
    this.shown = this.left;
  }

  /** kolik zbývá (0–1) */
  get left(): number { return 1 - this.eaten / this.bites; }
  get done(): boolean { return this.eaten >= this.bites; }
  /** sousto klobásy je v prstech: na tácku už chybí */
  get morsel(): boolean { const m = this.t - (this.period - MOVE); return this.item === 'tray' && !this.done && m > 0 && m < UP + HOLD / 2; }
  /** kolik je vidět v nádobě nebo na tácku */
  get visible(): number { return this.left - (this.morsel ? 1 / this.bites : 0); }

  pose(): SnackPose {
    const m = this.t - (this.period - MOVE);
    return { item: this.item, bite: m <= 0 ? 0 : m < UP + HOLD ? ease(m / UP) : 1 - ease((m - UP - HOLD) / DOWN), left: this.shown };
  }

  /** posune jídlo o `dt` s; vrací podíl porce, který hráč právě snědl nebo vypil (jinak 0) */
  update(dt: number): number {
    // sklon nádoby a výška trdelníku se s úbytkem mění plynule
    this.shown += Math.max(-dt * 0.2, Math.min(dt * 0.2, this.left - this.shown));
    if (this.done && this.t === 0) return 0;
    const bite = this.period - DOWN - HOLD / 2, before = this.t;
    this.t += Math.min(dt, 0.5);
    const tasted = before < bite && this.t >= bite && !this.done;
    if (tasted) this.eaten++;
    if (this.t >= this.period) this.t = this.done ? 0 : this.t - this.period;
    return tasted ? 1 / this.bites : 0;
  }

  /** odložené jídlo: rozdělané sousto se vrátí, po návratu začíná klidem */
  pause(): void { this.t = Math.min(this.t, this.done ? 0 : this.period - MOVE - 1); }

  save(): SavedSnack { return { key: this.key, eaten: this.eaten }; }
}
