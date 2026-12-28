// Pojistka startu: když se spuštění ve zvolené úrovni nedokončí, prohlížeč přijde o grafiku nebo běh v Ultra náhle
// skončí, příští start použije nižší. Značky jednotlivých karet: startRuns.ts. Čistá logika nad úložištěm, testy v tests/unit/startGuard.test.ts.
import { applyPreset, graphicsOf, isUltra, type KeyValueStore, type Quality, type Settings } from './Settings';

export const START_KEY = 'prague-life-start';
/** Tolik sekund běhu v dané úrovni stačí, aby se start počítal za povedený. */
export const START_PROOF_MS = 10_000;

/** Kreslí se už to, co se má ověřit? Ultra až s efekty i daty doplňků: teprve textury a postavy zaplní paměť karty. */
export const levelReady = (ultra: boolean, effects: boolean, loading: boolean): boolean => !ultra || (effects && !loading);

const ORDER: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];
export interface StartRecord {
  level: Quality;
  /**
   * `running` = ověřená úroveň běží; po náhlém konci stránky zůstane. `lost` = grafika se ztratila až po ověření, třeba
   * po uspání počítače: o úrovni to moc neříká
   */
  state: 'pending' | 'running' | 'failed' | 'lost';
  /** úroveň v uloženém nastavení, když se spustila jen jednorázová náhrada za ni */
  own?: Quality;
}
const STATES = ['pending', 'running', 'failed', 'lost'];
const isLevel = (x: unknown): x is Quality => ORDER.includes(x as Quality);

export function parseStartRecord(text: string | null): StartRecord | null {
  try {
    const r = JSON.parse(text ?? 'null') as Partial<StartRecord> | null;
    if (!r || !isLevel(r.level) || !STATES.includes(r.state as string)) return null;
    return { level: r.level, state: r.state!, ...(isLevel(r.own) ? { own: r.own } : {}) };
  } catch { return null; }
}

/** Z Ultra, která se ani nerozběhla, rovnou na úroveň odhadnutou pro zařízení (nejvýš vysokou), jinak o stupeň níž. */
export function saferLevel(level: Quality, recommended: Quality): Quality | null {
  if (level === 'ultra') return recommended === 'ultra' ? 'high' : recommended;
  return ORDER[ORDER.indexOf(level) - 1] ?? null;
}

/** Úroveň, kterou pojistka hlídá; null = vlastní nastavení bez Ultra. */
export const guardedLevel = (s: Settings): Quality | null => isUltra(s) ? 'ultra' : s.quality === 'custom' ? null : s.quality;

type Graphics = ReturnType<typeof graphicsOf>;
const sameGraphics = (a: Graphics, b: Graphics): boolean => (Object.keys(b) as (keyof Graphics)[]).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

export interface Lowering {
  /** grafika pro toto spuštění; `qualityChosen` je false, aby se poznala od stejné úrovně zvolené člověkem */
  settings: Settings;
  from: Quality;
  to: Quality;
  /** jednorázové snížení: uložená grafika, ke které se příště vrátí; null = snížení natrvalo */
  own: Graphics | null;
}

/** Nastavení po nepovedeném startu; null = nesnižovat (vše v pořádku, změněná volba nebo už není kam). */
export function lowerAfterFailure(s: Settings, failure: StartRecord | null, recommended: Quality): Lowering | null {
  const current = guardedLevel(s);
  if (!failure || !current || (failure.own ?? failure.level) !== current) return null;
  const ultra = current === 'ultra', proven = failure.state === 'running' || failure.state === 'lost';
  // náhlý konec po ověření se počítá jen u Ultra a její náhrady: u lehčích úrovní za něj grafika nejspíš nemůže
  if (failure.state === 'running' && !ultra) return null;
  // spadla i náhrada: o stupeň níž, z nízké už zůstat na nízké a nevracet se k úrovni, která padá. Ověřená Ultra jen o stupeň.
  const to = saferLevel(failure.level, ultra && proven ? 'ultra' : recommended) ?? (failure.own ? failure.level : null);
  if (!to) return null;
  // Ultra zůstává výchozí i zvolená, opakované pády hlídá `nextStart`
  const once = ultra || s.qualityChosen || failure.state === 'lost';
  return { settings: { ...applyPreset(s, to), qualityChosen: false }, from: failure.level === to ? current : failure.level, to, own: once ? graphicsOf(s) : null };
}

/**
 * Nový hráč si grafiku ještě nevybral a nic se neukládá, takže snížení je vždy jen náhrada za předvolbu: záznam startu si
 * ji ponese v `own` a spadne-li i náhrada, příště se jde ještě níž místo zpátky na předvolbu.
 */
export const unsavedLowering = (l: Lowering, preset: Settings): Lowering => ({ ...l, own: l.own ?? graphicsOf(preset) });

/** náhlé konce v Ultra a úroveň, která místo ní zůstává, dokud ji člověk znovu nezapne */
export interface Falls { times: readonly number[]; hold: Quality | null }
export const NO_FALLS: Falls = { times: [], hold: null };
export const FALL_DAYS = 7, FALL_LIMIT = 2;

/** Nastavení pro tento start a záznam pádů, který se má uložit; při druhém pádu Ultra za týden nižší úroveň zůstane. */
export function nextStart(s: Settings, failure: StartRecord | null, falls: Falls, recommended: Quality, now: number): { lowering: Lowering | null; falls: Falls } {
  const lowering = lowerAfterFailure(s, failure, recommended), times = falls.times.filter((t) => t <= now && now - t < FALL_DAYS * 86_400_000);
  if (guardedLevel(s) !== 'ultra') return { lowering, falls: { times, hold: null } };
  if (lowering) {
    if (failure!.level === 'ultra') times.push(now);
    return { lowering, falls: { times, hold: falls.hold || times.length >= FALL_LIMIT ? lowering.to : null } };
  }
  const to = falls.hold;
  return { lowering: to && { settings: { ...applyPreset(s, to), qualityChosen: false }, from: 'ultra', to, own: graphicsOf(s) }, falls: { times, hold: to } };
}

/** Platí ještě jednorázová náhrada, nebo si člověk mezitím grafiku změnil? */
export const isTemporary = (s: Settings, l: Lowering | null): l is Lowering & { own: Graphics } =>
  !!l?.own && sameGraphics(graphicsOf(s), graphicsOf(l.settings));

/** Co se má uložit: jednorázová náhrada nikdy nepřepíše vlastní grafiku člověka. */
export const settingsToSave = (s: Settings, l: Lowering | null): Settings => isTemporary(s, l) ? { ...s, ...l.own } : s;

export class StartGuard {
  private level: Quality | null = null;
  private own: Quality | null = null;
  private provenMs = 0;
  private proven = false;
  private failed = false;
  private stopped = false;

  /** `key`: každá karta má vlastní záznam (startRuns.ts); `mark` hlásí, že značka běhu platí */
  constructor(private store: KeyValueStore | null, private key = START_KEY, private mark: (on: boolean) => void = () => {}) {}

  /** Záznam o minulém startu, který selhal; null = v pořádku. */
  previousFailure(): StartRecord | null {
    try { return parseStartRecord(this.store?.getItem(this.key) ?? null); } catch { return null; }
  }

  /** Začíná se kreslit v této úrovni (start nebo přepnutí za běhu); null = vlastní nastavení, to se nehlídá. `own` = uložená úroveň, za kterou je tahle jen náhradou. */
  begin(level: Quality | null, own: Quality | null = null): void {
    if ((level === this.level && own === this.own) || this.failed || this.stopped) return;
    this.level = level;
    this.own = own;
    this.provenMs = 0;
    this.proven = level === null;
    this.write(this.record('pending'));
  }

  /** Doba snímku, kdy město opravdu běží; po `START_PROOF_MS` je úroveň ověřená. Značka zůstává, náhlý konec se pozná i později. */
  frame(ms: number): void {
    if (this.proven || this.failed || this.stopped || !(ms > 0)) return;
    this.provenMs += Math.min(ms, 1000);
    if (this.provenMs < START_PROOF_MS) return;
    this.proven = true;
    this.write(this.record('running'));
  }

  /** Ztráta grafiky se počítá vždy, chyba v kódu jen před ověřením (`startOnly`): později s úrovní nejspíš nesouvisí. */
  fail(startOnly = false): void {
    if (!this.level || this.failed || this.stopped || (startOnly && this.proven)) return;
    this.failed = true;
    this.write(this.record(this.proven ? 'lost' : 'failed'));
  }

  /** Simulace skončila obrazovkou pádu: co se mělo zapsat, je zapsané a další konec stránky už nic neznamená. */
  stop(): void {
    if (this.failed || this.stopped) return;
    this.stopped = true;
    this.write(null);
  }

  /** Návštěvník stránku sám opustil nebo skryl: konec pak není chyba. Po návratu se hlídá dál. */
  away(on: boolean): void {
    if (this.failed || this.stopped || !this.level) return;
    this.write(on ? null : this.record(this.proven ? 'running' : 'pending'));
  }

  private record(state: StartRecord['state']): StartRecord | null {
    return this.level && { level: this.level, state, ...(this.own ? { own: this.own } : {}) };
  }

  private write(r: StartRecord | null): void {
    this.mark(r?.state === 'pending' || r?.state === 'running');
    try { this.store?.setItem(this.key, r ? JSON.stringify(r) : ''); } catch { /* soukromé okno */ }
  }
}
