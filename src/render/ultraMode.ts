// Přihlášky doplňků úrovně Ultra a odložené stahování jejich dat (docs/ULTRA.md). Mimo Ultra se nic nestahuje.
import { sameParts, type UltraPart } from '../settings/graphicsParts';
import { retryDelay } from '../world/tileRetry';

export interface UltraFeature<T = unknown> {
  /** krátký název do hlášek v konzoli */
  name: string;
  /** prvek nastavení, kterým jde doplněk vypnout i v Ultra (settings/graphicsParts.ts) */
  part?: UltraPart;
  /** dočasná potřeba podle scény, např. rozpracovaná stavba v dosahu kamery */
  needed?: () => boolean;
  /** stáhne data nebo modul (dynamickým importem); volá se nejdřív při prvním zapnutí Ultra */
  load: () => Promise<T>;
  /** nasadí data; volá se po každém zapnutí Ultra. Vrácený slib znamená, že se doplněk ukáže až po něm (nahrává se na grafickou kartu) */
  apply: (data: T, current: () => boolean) => unknown;
  /** vrátí běžný vzhled; volá se při vypnutí Ultra. Data zůstanou v paměti pro další zapnutí. */
  remove?: (data: T) => void;
  /** uvolní velká data, která jde znovu postavit; volá se `KEEP_MS` po vypnutí. Další zapnutí pak začne zase od `load`. */
  unload?: (data: T) => void;
}

interface Entry { feature: UltraFeature; data: unknown; loaded: boolean; loading: Promise<void> | null; /** nasazený, ale ještě se připravuje */ showing: Promise<unknown> | null; applied: boolean; application: number; fails: number; retryAt: number; since: number; removedAt: number }

/** odložené stahování delší než tohle (ms) už nezdržuje další doplňky; spojení se mohlo zaseknout bez chyby */
export const STALL_MS = 60_000;
/** vypnutý doplněk s `unload` drží data ještě takhle dlouho (ms): kdo úrovně jen porovnává, nečeká při návratu na novou stavbu */
export const KEEP_MS = 120_000;

/**
 * Pořadí a přibližná velikost (MB) dat při odloženém stahování: nejdřív to, co je kolem hráče vidět nejvíc.
 * Doplněk, který tu chybí, přijde na řadu poslední.
 */
export const DEFER_ORDER: Readonly<Record<string, number>> = {
  'země': 3, 'fasády': 3.5, 'postavy': 3, 'památky': 2.5, 'mobiliář ulic': 0.7, 'vánoční trh': 0.6, 'auta': 0.1, 'mhd': 0.1,
  'stromy': 0.8, 'nábřeží': 0.4, 'Vltava': 0.1, 'stopy': 0.05, 'tráva': 0.05, 'metro': 0.05, 'místnosti': 0.01,
  // poslední: nic viditelného nepřidá, jen předejde cuknutí, a na pomalé lince by zdržela památky i stromy
  'příprava postav': 7,
};
const ORDER = Object.keys(DEFER_ORDER);
const rank = (name: string): number => { const i = ORDER.indexOf(name); return i < 0 ? ORDER.length : i; };
const size = (name: string): number => DEFER_ORDER[name] ?? 0.1;

export class UltraMode {
  /** pomalé připojení: `waiting` = zatím nic nestahovat, `queued` = potom po jednom podle pořadí, ne všechno naráz */
  private waiting = false;
  private queued = false;
  private on = false;
  private off: readonly UltraPart[] = [];
  private entries = new Set<Entry>();
  private idle = false;
  private unloadTimer?: ReturnType<typeof setTimeout>;
  get suspended(): boolean { return this.idle; }

  /** Na titulní obrazovce běží pouze patřičné uvolnění dlouho vypnutých dat. */
  setIdle(idle: boolean): void {
    this.idle = idle;
    clearTimeout(this.unloadTimer);
    this.unloadTimer = undefined;
    if (idle) {
      // Hotové doplňky drží scénu. Rozpracované nasazení se zastaví stejnou cestou jako při vypnutí.
      for (const e of this.entries) if (e.showing) this.remove(e);
      this.scheduleUnload();
    } else for (const e of this.entries) this.sync(e);
  }

  private scheduleUnload(): void {
    if (!this.idle) return;
    clearTimeout(this.unloadTimer);
    const delay = this.unloadInactive();
    this.unloadTimer = Number.isFinite(delay) ? setTimeout(() => this.scheduleUnload(), Math.ceil(delay)) : undefined;
  }

  private unloadInactive(): number {
    const now = this.now();
    let next = Infinity;
    for (const e of this.entries) {
      if (!e.loaded || e.applied || !e.feature.unload || this.wanted(e)) continue;
      const delay = e.removedAt + KEEP_MS - now;
      if (delay <= 0) this.unload(e);
      else next = Math.min(next, delay);
    }
    return next;
  }

  constructor(private now: () => number = () => performance.now()) {}

  /** je teď zapnutá úroveň Ultra (nebo vlastní nastavení s efekty Ultra) */
  get active(): boolean { return this.on; }

  /** stahují se právě data některého doplňku, nebo se připravují ke kreslení? */
  get loading(): boolean { return this.queued || [...this.entries].some((e) => e.loading || e.showing); }

  /** stahování je odložené: do `release()` nemá smysl na data čekat */
  get held(): boolean { return this.waiting; }

  /** odloží stahování, dokud není hotový základ; volá se před prvním zapnutím Ultra */
  hold(): void { this.waiting = this.queued = true; }

  /** základ je hotový, odložená data se začnou stahovat jedno po druhém */
  release(): void {
    if (!this.waiting) return;
    this.waiting = false;
    this.pump();
  }

  /** podíl stažených odložených dat 0–1; null = nic se neodkládá */
  get progress(): number | null {
    if (!this.queued || !this.on) return null;
    let done = 0, all = 0;
    for (const e of this.entries) if (this.wanted(e)) { const n = size(e.feature.name); all += n; if (e.loaded) done += n; }
    return all ? done / all : null;
  }

  /** další odložený doplněk; po posledním se stahuje zase běžně */
  private pump(): void {
    if (!this.queued || this.waiting || this.idle) return;
    const left = [...this.entries].filter((e) => this.wanted(e) && !e.loaded);
    if (!left.length) { this.queued = false; return; }
    if (left.some((e) => e.loading && this.now() - e.since < STALL_MS)) return;
    // selhané stahování počká na svou prodlevu a ostatní nezdržuje
    const next = left.filter((e) => !e.loading && (!e.fails || this.now() >= e.retryAt)).sort((a, b) => rank(a.feature.name) - rank(b.feature.name))[0];
    if (next) next.loading = this.load(next);
  }

  /** je zapnutá Ultra i její prvek `part`? */
  has(part: UltraPart): boolean { return this.on && !this.off.includes(part); }

  /** přihlásí doplněk; vrácená funkce ho odebere */
  register<T>(feature: UltraFeature<T>) {
    const e: Entry = { feature: feature as UltraFeature, data: undefined, loaded: false, loading: null, showing: null, applied: false, application: 0, fails: 0, retryAt: 0, since: 0, removedAt: 0 };
    this.entries.add(e);
    this.sync(e);
    const unregister = () => { this.entries.delete(e); this.remove(e); if (e.loaded) this.unload(e); };
    return Object.assign(unregister, { refresh: () => { if (this.entries.has(e)) this.sync(e); } });
  }

  set(on: boolean, off: readonly UltraPart[] = []): void {
    if (on === this.on && sameParts(off, this.off)) return;
    this.on = on;
    this.off = off;
    for (const e of this.entries) this.sync(e);
    this.scheduleUnload();
  }

  /** ze smyčky hry: uvolní data dlouho vypnutých doplňků a zopakuje stahování, které selhalo */
  update(): void {
    this.unloadInactive();
    if (!this.on) return;
    if (this.queued) { this.pump(); return; }
    for (const e of this.entries) if (e.fails && !e.loading && this.now() >= e.retryAt) this.sync(e);
  }

  /** počká na právě běžící i odložené stahování a přípravu (testy a snímky) */
  async settled(): Promise<void> {
    this.release();
    while ([...this.entries].some((e) => e.loading || e.showing)) await Promise.all([...this.entries].flatMap((e) => [e.loading, e.showing]));
  }

  private wanted({ feature: { part, needed } }: Entry): boolean {
    return this.on && (!part || !this.off.includes(part)) && (needed?.() ?? true);
  }

  private sync(e: Entry): void {
    if (!this.wanted(e)) { this.remove(e); return; }
    if (this.idle) return;
    if (e.loaded) { this.apply(e); return; }
    if (this.queued) { this.pump(); return; }
    if (!e.fails || this.now() >= e.retryAt) e.loading ??= this.load(e);
  }

  private async load(e: Entry): Promise<void> {
    e.since = this.now();
    try {
      e.data = await e.feature.load();
      e.loaded = true;
      e.removedAt = this.now();
      e.fails = 0;
    } catch (error) {
      e.fails++;
      e.retryAt = this.now() + retryDelay(e.fails);
      console.warn(`Ultra: ${e.feature.name} se nepodařilo načíst, zkusím to znovu.`, error);
    } finally {
      e.loading = null;
    }
    // Ultra mohla mezitím skončit nebo se doplněk odhlásil
    if (e.loaded) {
      if (!this.entries.has(e)) this.unload(e);
      else if (this.wanted(e) && !this.idle) this.apply(e);
    }
    this.pump();
    this.scheduleUnload();
  }

  private apply(e: Entry): void {
    if (e.applied) return;
    e.applied = true;
    const application = ++e.application;
    const current = () => e.applied && e.application === application && !this.idle;
    const failed = (error: unknown) => console.error(`Ultra: ${e.feature.name}`, error);
    try {
      const shown = e.feature.apply(e.data, current);
      if (!(shown instanceof Promise)) return;
      // vypnutí `showing` zruší hned; opožděný konec staré přípravy nesmí ukončit novou
      const showing: Promise<unknown> = shown.catch(failed).then(() => { if (e.showing === showing) e.showing = null; });
      e.showing = showing;
    } catch (error) { failed(error); }
  }

  private unload(e: Entry): void {
    const { data } = e;
    e.data = undefined; e.loaded = false;
    if (!e.feature.unload) return;
    try { e.feature.unload(data); } catch (error) { console.error(`Ultra: ${e.feature.name}`, error); }
  }

  private remove(e: Entry): void {
    if (!e.applied) return;
    e.applied = false;
    e.showing = null;
    e.removedAt = this.now();
    try { e.feature.remove?.(e.data); } catch (error) { console.error(`Ultra: ${e.feature.name}`, error); }
  }
}

/** jediná instance hry; stav řídí `Game.applySettings` */
export const ultraMode = new UltraMode();
