import { liveText } from '../i18n';

/** Uspořádání domovské obrazovky telefonu (#1348): skupiny podle účelu a lišta nejpoužívanějších aplikací. */
export const PHONE_GROUPS = ['free', 'travel', 'work', 'system'] as const;
export type PhoneGroup = typeof PHONE_GROUPS[number];

const GROUP: Record<string, PhoneGroup> = {
  map: 'travel', tickets: 'travel', taxi: 'travel', airport: 'travel', ownCar: 'travel', lodging: 'travel', flats: 'travel', drone: 'travel',
  'tow-service': 'travel', 'driver-points': 'travel',
  jobs: 'work', 'mission-work': 'work', courier: 'work', tramdriver: 'work', police: 'work', guide: 'work', waste: 'work', fireCall: 'work',
  technicalHelp: 'work', maintenance: 'work', career: 'work', 'urna-briefing': 'work',
  settings: 'system', sound: 'system', save: 'system', help: 'system', credits: 'system', notices: 'system', terminal: 'system',
};
/** neznámá aplikace z jiného systému patří do volného času */
export const phoneGroup = (id: string): PhoneGroup => GROUP[id] ?? 'free';

/** Než si hráč zvyky vytvoří, má v liště to, co potřebuje první den. */
const DOCK_DEFAULT = ['map', 'tickets', 'photos', 'taxi'];
export const DOCK_SIZE = 4;

export class PhoneUsage {
  private counts: Record<string, number> = {};
  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null, private key = 'prague-life-phone-apps') {
    try {
      const raw: unknown = JSON.parse(store?.getItem(key) ?? '{}');
      if (raw && typeof raw === 'object') for (const [id, n] of Object.entries(raw)) if (typeof n === 'number' && n > 0 && Number.isFinite(n)) this.counts[id] = n;
    } catch { /* poškozený nebo nedostupný záznam: výchozí lišta */ }
  }
  opened(id: string): void {
    this.counts[id] = (this.counts[id] ?? 0) + 1;
    // starší zvyky slábnou, jinak by lišta po týdnech přestala reagovat
    if (this.counts[id] > 40) for (const k of Object.keys(this.counts)) this.counts[k] = Math.floor(this.counts[k] / 2);
    try { this.store?.setItem(this.key, JSON.stringify(this.counts)); } catch { /* plné úložiště */ }
  }
  /** Čtyři nejpoužívanější z nabízených; aplikace nahradí výchozí až od třetího otevření. */
  dock(available: readonly string[], pinned: ReadonlySet<string> = new Set()): string[] {
    const score = (id: string) => (this.counts[id] ?? 0) + (DOCK_DEFAULT.includes(id) ? 2.5 - DOCK_DEFAULT.indexOf(id) / 10 : 0);
    const ids = available.filter(id => !pinned.has(id) && score(id) > 0);
    return ids.map((id, i) => ({ id, i, s: score(id) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, DOCK_SIZE).map(x => x.id);
  }
}

export interface Notice { readonly text: string; kind: 'info' | 'good' | 'bad'; time: string; seen: boolean }
/** Poslední oznámení hry; telefon je ukáže i poté, co zmizí z obrazovky. */
export class NoticeLog {
  readonly list: Notice[] = [];
  /** roste s každou změnou, aby otevřený telefon poznal, že má seznam překreslit */
  version = 0;
  constructor(private max = 30) {}
  add(text: string, kind: Notice['kind'], time: string): void {
    const last = this.list[0];
    this.version++;
    if (last?.text === text) { last.time = time; return; }
    const live = liveText(text);
    this.list.unshift({ get text() { return live(); }, kind, time, seen: false });
    this.list.length = Math.min(this.list.length, this.max);
  }
  get unseen(): number { return this.list.reduce((n, x) => n + (x.seen ? 0 : 1), 0); }
  markSeen(): void { this.version++; for (const n of this.list) n.seen = true; }
}

export const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
