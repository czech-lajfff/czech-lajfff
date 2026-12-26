// Průběh před pádem (#1712): co se od otevření stránky dělo a kdy. Bez polohy, jen názvy fází a kroků načítání.
import type { TKey } from '../i18n';

export const MAX_TRAIL = 16;
/** delší mezera mezi snímky viditelné karty se zapíše jako zaseknutí */
export const STALL_MS = 1000;

export type TrailKind = 'load' | 'title' | 'flight' | 'simulation' | 'interior' | 'outside' | 'hidden' | 'visible' | 'quality' | 'stall';
export interface TrailStep { seconds: number; key: TKey; detail: string }

export class Trail {
  readonly items: TrailStep[] = [];
  private frameAt = 0;
  private stalls = 0;
  private longest = 0;

  /** Stejný krok po sobě (načtené dlaždice 3/40, 4/40…) se nezapisuje znovu. */
  add(kind: TrailKind, detail = '', now = performance.now()): void {
    const key: TKey = `report.trail.${kind}`, clean = kind === 'load' ? detail.replace(/\d+(?:\s*\/\s*\d+)?/g, '#').trim().slice(0, 60) : detail;
    const last = this.items[this.items.length - 1];
    if (last && last.key === key && last.detail === clean) return;
    this.items.push({ seconds: Math.round(now / 1000), key, detail: clean });
    if (this.items.length > MAX_TRAIL) this.items.shift();
  }

  /** Vykreslený snímek: mezera od minulého prozradí zaseknutí i uspání počítače. */
  frame(now = performance.now()): void {
    const gap = this.frameAt ? now - this.frameAt : 0;
    this.frameAt = now;
    if (gap <= STALL_MS) return;
    // na pomalém stroji jich je mnoho za sebou: jediný řádek, jinak by vytlačily kroky načítání
    const last = this.items[this.items.length - 1], again = last?.key === 'report.trail.stall';
    this.stalls = again ? this.stalls + 1 : 1;
    this.longest = again ? Math.max(this.longest, gap) : gap;
    const detail = `${(this.longest / 1000).toFixed(1)} s${this.stalls > 1 ? ` (${this.stalls}×)` : ''}`;
    if (again) { last.detail = detail; last.seconds = Math.round(now / 1000); } else this.add('stall', detail, now);
  }

  /** Smyčka stojí záměrně (skrytá karta): mezera se nepočítá. */
  rest(): void { this.frameAt = 0; }
}

/** Jediný průběh stránky. */
export const trail = new Trail();

/** Dotaz prohlížeče zastaví snímky, dokud člověk neodpoví; zaseknutí to není. */
export function ask(text: string): boolean {
  const yes = confirm(text);
  trail.rest();
  return yes;
}

/** Paměť a procesor, které prohlížeč sám sděluje; prázdné, když nic. */
export function deviceText(nav: Pick<Navigator, 'hardwareConcurrency'> & { deviceMemory?: number } = navigator,
  used = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize): string {
  return [used && `JS ${Math.round(used / 1048576)} MB`, nav.deviceMemory && `RAM ≥ ${nav.deviceMemory} GB`, nav.hardwareConcurrency && `CPU ${nav.hardwareConcurrency}×`]
    .filter(Boolean).join(', ');
}
