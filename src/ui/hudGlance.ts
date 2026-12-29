/** Kdy je údaj HUD vidět (#1348). Čistá logika bez DOM: o viditelnosti rozhodují hodnoty, změny a otevřené okno. */
export type HudMode = 'foot' | 'car' | 'transit' | 'flight' | 'indoor';

/** Po startu hry hráč na chvíli vidí všechno, aby věděl, co kde je. */
export const INTRO_MS = 14_000;
export const HELP_MS = 45_000;
const CHANGE_MS = 7_000;
const LOW_ENERGY = 35;
const TICKET_SOON = 10;

export interface GlanceInput {
  now: number;
  mode: HudMode;
  /** nastavení „Všechny údaje stále“ nebo otevřený telefon, mapa, dialog či pauza */
  all: boolean;
  money: number;
  energy: number;
  /** zbývající minuty jízdenky; null = neznámé (ukázat) */
  ticket: number | null;
  alcohol: number;
  date: string;
}
export interface GlanceOutput { money: boolean; energy: boolean; ticket: boolean; alcohol: boolean; date: boolean; help: boolean }

export class HudGlance {
  private start = -1;
  private until = { money: 0, energy: 0, ticket: 0, date: 0 };
  private money = NaN;
  private energy = NaN;
  private hadTicket: boolean | null = null;
  private date = '';

  update(i: GlanceInput): GlanceOutput {
    if (this.start < 0) {
      this.start = i.now;
      this.money = i.money; this.energy = i.energy; this.date = i.date;
      this.hadTicket = i.ticket === null ? null : i.ticket > 0;
    }
    if (i.money !== this.money) { this.money = i.money; this.until.money = i.now + CHANGE_MS; }
    // Běžná únava ubývá po procentech; ukázat má smysl až skok (jídlo, spánek) nebo nízký stav.
    if (Math.abs(i.energy - this.energy) >= 5) { this.energy = i.energy; this.until.energy = i.now + CHANGE_MS; }
    else if (i.energy < this.energy) this.energy = i.energy;
    const has = i.ticket === null ? null : i.ticket > 0;
    if (has !== this.hadTicket) { this.hadTicket = has; this.until.ticket = i.now + CHANGE_MS; }
    if (i.date !== this.date) { this.date = i.date; this.until.date = i.now + CHANGE_MS; }
    const all = i.all || i.now - this.start < INTRO_MS;
    return {
      money: all || i.money < 0 || i.now < this.until.money,
      energy: all || i.energy <= LOW_ENERGY || i.now < this.until.energy,
      ticket: all || i.ticket === null || i.mode === 'transit' || (i.ticket > 0 && i.ticket <= TICKET_SOON) || i.now < this.until.ticket,
      alcohol: i.alcohol >= 0.005,
      date: all || i.now < this.until.date,
      // ve voze MHD a v letadle klávesy chůze neplatí a lišta by ležela přes panel jízdy nebo letu
      help: i.mode !== 'transit' && i.mode !== 'flight' && (i.all || i.now - this.start < HELP_MS),
    };
  }
}

/** Uliční tabulka: ukáže se po ustálení na nové ulici, ne na každé křižovatce, a stejnou ulici hned neopakuje. */
export class PlaceSign {
  private candidate = '';
  private since = 0;
  private current = '';
  private seen = new Map<string, number>();
  private until = 0;

  update(name: string | undefined, now: number, always = false): string | null {
    if (!name) {
      this.candidate = this.current = '';
      this.until = 0;
      return null;
    }
    const n = name;
    if (n !== this.candidate) { this.candidate = n; this.since = now; }
    if (n !== this.current && now - this.since >= 1_800) {
      this.current = n;
      this.until = now - (this.seen.get(n) ?? -Infinity) > 120_000 ? now + 5_000 : 0;
      this.seen.set(n, now);
      if (this.seen.size > 40) this.seen.delete(this.seen.keys().next().value!);
    }
    return this.current && (always || now < this.until) ? this.current : null;
  }
}

/** Příští zastávky jízdy: první je ta, kam vůz jede (nebo kde stojí), končí cílem hráče či konečnou. */
export function upcomingStops(names: readonly string[], next: number, exitAt: number | undefined, count = 3): string[] {
  const end = exitAt === undefined ? names.length : Math.min(names.length, exitAt + 1);
  return names.slice(Math.max(0, next), Math.min(end, Math.max(0, next) + count));
}

/** Tmavý text na světlé barvě linky (žlutá B), jinak bílý; vyšší z obou kontrastů. */
export function lightLine(color: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lin = [n >> 16, (n >> 8) & 255, n & 255].map(v => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  const l = .2126 * lin[0] + .7152 * lin[1] + .0722 * lin[2];
  return (l + .05) / .058 > 1.05 / (l + .05);
}

/** Co se od posledního oznámení o pátrání změnilo: stupeň (i jeho začátek), nebo jen to, zda je hráč na očích. */
export function wantedNews(told: { level: number; watched: boolean } | null, now: { level: number; watched: boolean }): 'level' | 'status' | null {
  if (!now.level) return null;
  if (told?.level !== now.level) return 'level';
  return told.watched !== now.watched ? 'status' : null;
}
