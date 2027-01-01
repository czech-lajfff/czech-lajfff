// Životní cyklus novoročního ohňostroje bez three.js a zvuku (testy v tests/unit/fireworkRunner.test.ts): kdy efekt
// vznikne a zanikne, co se děje uvnitř budovy a kdy se ruší už naplánované rány. Volá se každý snímek, i v interiéru.
import { SHOW_PREPARE_SECONDS, buildShow, showEnd, showTime, type Shell } from './fireworkShow';

/** vypínač celého představení; v adrese `?fireworks=0` */
const FIREWORKS = true;
export const fireworksAllowed = (search: string): boolean => FIREWORKS && new URLSearchParams(search).get('fireworks') !== '0';

/** nejvíc ran naplánovaných nebo znějících najednou */
export const VOICES = 6;

export interface ShowEffect {
  readonly flash: number;
  update(t: number, density: number, smoke: boolean, reflect: boolean, cityDetail?: boolean): void;
  dispose(): void;
}
/** naplánovaná rána: zrušení a za kolik sekund dozní */
export interface Bang { stop(): void; lasts: number }
export interface ShowDeps {
  create(shells: readonly Shell[], city: readonly Shell[], extra: readonly Shell[]): ShowEffect;
  city?(seed: number): Shell[];
  cityExtra?(seed: number): Shell[];
  cityDetail?(): boolean;
  distance?(shell: Shell): number;
  bang(shell: Shell): Bang | null;
  density(): number;
  smoke(): boolean;
  reflect(): boolean;
  flash(v: number): void;
}

export class ShowRunner {
  enabled = true;
  effect: ShowEffect | null = null;
  private shells: Shell[] = [];
  private city: Shell[] = [];
  private extra: Shell[] = [];
  private audible: Shell[] = [];
  private seed = 0;
  private end = 0;
  private heard: number | null = null;
  private readonly bangs: { stop(): void; until: number; distance: number }[] = [];

  constructor(private readonly deps: ShowDeps) {}

  /** sekundy od půlnoci v okně představení (od přípravy před ním), jinak `null`; připraví program daného roku */
  private load(day: { y: number; m: number; d: number }, seconds: number): number | null {
    const t = this.enabled ? showTime(day.m, day.d, seconds) : null;
    if (t === null || t < -SHOW_PREPARE_SECONDS) { this.cancel(); this.drop(); return null; }
    const seed = day.m === 1 ? day.y : day.y + 1;
    if (seed !== this.seed) {
      this.cancel(); this.drop();
      this.seed = seed;
      this.shells = buildShow(seed);
      this.city = this.deps.city?.(seed) ?? [];
      this.extra = this.deps.cityExtra?.(seed) ?? [];
      this.audible = [...this.shells, ...this.city].sort((a, b) => a.burst - b.burst);
      this.end = Math.max(showEnd(this.audible), showEnd(this.extra));
    }
    return t;
  }

  /** při načítání: vytvoří efekt, je-li okno představení, ale nic nekreslí ani neozvučí */
  prepare(day: { y: number; m: number; d: number }, seconds: number): void {
    const t = this.load(day, seconds);
    if (t !== null && t <= this.end) this.effect ??= this.deps.create(this.shells, this.city, this.extra);
  }

  tick(day: { y: number; m: number; d: number }, seconds: number, outdoors: boolean): void {
    const t = this.load(day, seconds);
    if (t === null) return;
    // skok času (i návrat na kartu): co čekalo ve frontě, už k obrazu nepatří, a nic se nedohání
    const jumped = this.heard !== null && (t < this.heard || t - this.heard >= 1);
    if (jumped || !outdoors) this.cancel();
    // doběhlé rány pryč i po konci představení, ať nedrží zdroje zvuku
    for (let i = this.bangs.length - 1; i >= 0; i--) if (this.bangs[i].until <= t) this.bangs.splice(i, 1);
    if (t > this.end) { this.drop(); this.heard = t; return; }
    if (!outdoors) {
      // uvnitř se nekreslí ani nezní; po návratu naváže na čas
      this.deps.flash(0);
      this.heard = null;
      return;
    }
    this.effect ??= this.deps.create(this.shells, this.city, this.extra);
    this.effect.update(t, this.deps.density(), this.deps.smoke(), this.deps.reflect(), this.deps.cityDetail?.());
    this.deps.flash(this.effect.flash);
    if (this.heard !== null && !jumped && t > this.heard) this.explode(this.heard, t);
    this.heard = t;
  }

  private explode(from: number, to: number): void {
    let lo = 0, hi = this.audible.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.audible[mid].burst <= from) lo = mid + 1;
      else hi = mid;
    }
    if (lo === this.audible.length || this.audible[lo].burst > to) return;
    const candidates: { shell: Shell; distance: number }[] = [];
    for (let i = lo; i < this.audible.length && this.audible[i].burst <= to; i++) {
      const shell = this.audible[i];
      candidates.push({ shell, distance: this.deps.distance?.(shell) ?? 0 });
    }
    for (const { shell, distance } of candidates.sort((a, b) => a.distance - b.distance)) {
      if (this.bangs.length >= VOICES) {
        const far = this.bangs.reduce((best, bang, i) => bang.distance > this.bangs[best].distance ? i : best, 0);
        if (this.bangs[far].distance <= distance) break;
        this.bangs[far].stop();
        this.bangs.splice(far, 1);
      }
      const bang = this.deps.bang(shell);
      if (bang) this.bangs.push({ stop: bang.stop, until: to + bang.lasts, distance });
    }
  }

  private cancel(): void {
    for (const b of this.bangs) b.stop();
    this.bangs.length = 0;
  }

  private drop(): void {
    if (!this.effect) return;
    this.effect.dispose();
    this.effect = null;
    this.deps.flash(0);
  }
}
