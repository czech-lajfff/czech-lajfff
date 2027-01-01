import type { TKey } from '../i18n';

/** Pravidla a příznaky jednoho režimu; nový režim se přidá jen do registru níže. */
export interface ModeRules {
  /** Doložené otevírací doby a jízdní řády (Real life). */
  readonly documentedActivities: boolean;
  /** Letenský tandem a sólový seskok (Sporty). */
  readonly letnaChallenge: boolean;
  /** Skutečný úbytek energie (Real life). */
  readonly energyDrain: boolean;
  /** Fiktivní Terminál (#245). */
  readonly terminal: boolean;
  /** Cvičné zadání URNA (#195). */
  readonly urna: boolean;
  /** Historický povodňový scénář 2002. */
  readonly flood: boolean;
  /** Dočasný Pérákův prototyp (#244, dřív `?heroTrial=1`). */
  readonly heroTrial: boolean;
  /** Zadržení a cela (#242) jako příznak režimu. */
  readonly detentionCell: boolean;
  /** Bungee z mobilního jeřábu na Výstavišti (Sporty). */
  readonly bungee: boolean;
  /** Dopravní pokuty, body a zákaz řízení (Real life). */
  readonly trafficFines: boolean;
  /** Koupaliště Štvanice (Real life). */
  readonly lido: boolean;
  /** Auto-mode: dopočet života mezi spuštěními (Real life). */
  readonly autoLife: boolean;
  /** Průvodce prvním spuštěním (Real life). */
  readonly onboarding: boolean;
  /** Skutečné čekací doby taxíků a jejich zobrazení v minutách (Real life a God). */
  readonly realTime: boolean;
  /** Průkaz řidiče taxislužby, mzda a náklady vlastního vozu (Real life). */
  readonly taxiLicence: boolean;
  /** Božské schopnosti, ruční čas a sandbox ekonomiky (God). */
  readonly godMode: boolean;
  /** Režim se v této větvi skutečně spouští hrou (nikoli jen připravený slot či plán). */
  readonly launchable: boolean;
}

export type ModeId =
  | 'real-life' | 'god' | 'sports' | 'flood' | 'hero'
  | 'simulation' | 'multiplayer' | 'mmo' | 'tour' | 'free-camera' | 'bird-view' | 'ride';

export type ModeMenuState = 'title.available' | 'title.soon' | 'title.v2' | 'title.v3';

export interface ModeEntry {
  readonly id: ModeId;
  readonly title: {
    readonly labelKey: TKey;
    readonly detailKey: TKey;
    readonly state: ModeMenuState;
    /** false = režim není karta úvodní nabídky (povodeň se spouští vlastní relací). */
    readonly menu?: boolean;
  };
  readonly url: {
    readonly param: 'mode';
    readonly value: ModeId;
    /** Starší parametr adresy, který se mapuje na tentýž režim. */
    readonly aliases?: readonly { readonly param: string; readonly value: string }[];
  };
  /** Vlastní klíč slotu v localStorage; prázdný řetězec by byl chyba registru. */
  readonly saveKey: string;
  readonly rules: ModeRules;
}

const rules = (overrides: Partial<ModeRules> = {}): ModeRules => ({
  documentedActivities: false, letnaChallenge: false, energyDrain: false,
  terminal: false, urna: false, flood: false, heroTrial: false, detentionCell: false,
  bungee: false, trafficFines: false, lido: false, autoLife: false, onboarding: false,
  realTime: false, taxiLicence: false, godMode: false, launchable: false,
  ...overrides,
});

/**
 * Jeden seznam režimů: pravidla pro hru, položka úvodní nabídky (#248), parametr adresy
 * a vlastní slot uložení. Dnešní dva klíče (`prague-life-save` a `prague-life-god-save`)
 * zůstávají sloty Real life a God, takže stará uložení se načtou beze změny.
 * Pořadí prvních osmi odpovídá mřížce karet v úvodní nabídce; povodeň kartu nemá.
 */
export const modeRegistry: readonly ModeEntry[] = [
  {
    id: 'real-life',
    title: { labelKey: 'title.real', detailKey: 'title.realInfo', state: 'title.available' },
    url: { param: 'mode', value: 'real-life' },
    saveKey: 'prague-life-save',
    rules: rules({ documentedActivities: true, energyDrain: true, detentionCell: true, trafficFines: true, lido: true, autoLife: true, onboarding: true, realTime: true, taxiLicence: true, launchable: true }),
  },
  {
    id: 'multiplayer',
    title: { labelKey: 'title.multi', detailKey: 'title.multiInfo', state: 'title.v2' },
    url: { param: 'mode', value: 'multiplayer' },
    saveKey: 'prague-life-multiplayer-save',
    rules: rules(),
  },
  {
    id: 'mmo',
    title: { labelKey: 'title.mmo', detailKey: 'title.mmoInfo', state: 'title.v3' },
    url: { param: 'mode', value: 'mmo' },
    saveKey: 'prague-life-mmo-save',
    rules: rules(),
  },
  {
    id: 'god',
    title: { labelKey: 'title.god', detailKey: 'title.godInfo', state: 'title.available' },
    url: { param: 'mode', value: 'god' },
    saveKey: 'prague-life-god-save',
    rules: rules({ documentedActivities: true, realTime: true, godMode: true, launchable: true }),
  },
  {
    id: 'simulation',
    title: { labelKey: 'title.sim', detailKey: 'title.simInfo', state: 'title.soon' },
    url: { param: 'mode', value: 'simulation' },
    saveKey: 'prague-life-simulation-save',
    rules: rules(),
  },
  {
    id: 'hero',
    title: { labelKey: 'title.hero', detailKey: 'title.heroInfo', state: 'title.soon' },
    url: { param: 'mode', value: 'hero', aliases: [{ param: 'heroTrial', value: '1' }] },
    saveKey: 'prague-life-hero-save',
    rules: rules({ heroTrial: true }),
  },
  {
    id: 'sports',
    title: { labelKey: 'title.sports', detailKey: 'title.sportsInfo', state: 'title.available' },
    url: { param: 'mode', value: 'sports' },
    saveKey: 'prague-life-sports-save',
    rules: rules({ letnaChallenge: true, terminal: true, urna: true, detentionCell: true, bungee: true, launchable: true }),
  },
  {
    id: 'tour',
    title: { labelKey: 'title.tour', detailKey: 'title.tourInfo', state: 'title.soon' },
    url: { param: 'mode', value: 'tour' },
    saveKey: 'prague-life-tour-save',
    rules: rules(),
  },
  {
    id: 'free-camera',
    title: { labelKey: 'title.freeCamera', detailKey: 'title.freeCameraInfo', state: 'title.available' },
    url: { param: 'mode', value: 'free-camera' },
    saveKey: 'prague-life-free-camera-save',
    rules: rules({ launchable: true }),
  },
  {
    id: 'bird-view',
    title: { labelKey: 'title.birdView', detailKey: 'title.birdViewInfo', state: 'title.available' },
    url: { param: 'mode', value: 'bird-view' },
    saveKey: 'prague-life-bird-view-save',
    rules: rules({ launchable: true }),
  },
  {
    id: 'ride',
    title: { labelKey: 'title.ride', detailKey: 'title.rideInfo', state: 'title.available' },
    url: { param: 'mode', value: 'ride', aliases: [{ param: 'rideTrial', value: '1' }] },
    saveKey: 'prague-life-ride-save',
    rules: rules({ launchable: true }),
  },
  {
    id: 'flood',
    title: { labelKey: 'flood2002.app', detailKey: 'flood2002.title', state: 'title.available', menu: false },
    url: { param: 'mode', value: 'flood' },
    saveKey: 'prague-life-flood-save',
    rules: rules({ flood: true }),
  },
];

export type GameMode = ModeId;

const byId = new Map<ModeId, ModeEntry>(modeRegistry.map((entry) => [entry.id, entry]));

/** Pravidla podle id režimu (pro herní systémy, které čtou jen `modeRules[mode]`). */
export const modeRules: Readonly<Record<ModeId, ModeRules>> = Object.fromEntries(
  modeRegistry.map((entry) => [entry.id, entry.rules]),
) as Record<ModeId, ModeRules>;

export function modeEntry(id: ModeId): ModeEntry {
  return byId.get(id)!;
}

/** Režim vybraný starším parametrem adresy (např. `?heroTrial=1`), i když už není dostupnou kartou. */
export function aliasMode(search: string): ModeEntry | null {
  const params = new URLSearchParams(search);
  for (const entry of modeRegistry) {
    for (const alias of entry.url.aliases ?? []) {
      if (params.get(alias.param) === alias.value) return entry;
    }
  }
  return null;
}

/** Explicitně vybraný dostupný režim z adresy podle `ModeEntry.url`, včetně starších aliasů. */
export function resolveMode(search: string): ModeEntry | null {
  const params = new URLSearchParams(search);
  for (const entry of modeRegistry) {
    if (params.get(entry.url.param) === entry.url.value && entry.title.state === 'title.available') return entry;
  }
  return aliasMode(search);
}

/** Sestaví adresu s výběrem režimu podle stejného `ModeEntry.url`, z něhož se adresa čte. */
export function modeHref(href: string, mode: ModeEntry): string {
  const url = new URL(href);
  url.searchParams.set(mode.url.param, mode.url.value);
  url.searchParams.delete('title');
  // zkušební parametr Jízdy nesmí přebít jiný režim
  if (mode.id !== 'ride') url.searchParams.delete('rideTrial');
  return url.href;
}

/** Adresa nabídky po přepnutí do Božského režimu nebo z něj; zkušební parametr Jízdy výběr nepřebije. */
export function godSwitchHref(href: string, toGod: boolean): string {
  const url = new URL(href), god = modeEntry('god').url;
  if (toGod) url.searchParams.set(god.param, god.value);
  else url.searchParams.delete(god.param);
  url.searchParams.delete('rideTrial');
  url.searchParams.set('title', '1');
  return url.href;
}

/** Sestaví adresu s aliasem režimu (např. `?heroTrial=1`) a bez výslovného parametru režimu. */
export function modeAliasHref(href: string, mode: ModeEntry): string {
  const url = new URL(href);
  const alias = mode.url.aliases?.[0];
  if (!alias) throw new Error(`Režim ${mode.id} nemá alias adresy.`);
  url.searchParams.delete(mode.url.param);
  url.searchParams.delete('title');
  url.searchParams.set(alias.param, alias.value);
  return url.href;
}

/** Odstraní z adresy výslovnou volbu i aliasy režimu; volitelně přidá `title=1`. */
export function clearModeHref(href: string, mode: ModeEntry, title = false): string {
  const url = new URL(href);
  url.searchParams.delete(mode.url.param);
  for (const alias of mode.url.aliases ?? []) url.searchParams.delete(alias.param);
  if (title) url.searchParams.set('title', '1');
  return url.href;
}

/** Obnova uložení: ponechá ostatní parametry, vybraný režim nastaví podle registru (Real life zůstává výchozí bez parametru). */
export function recoveryModeHref(href: string, mode: ModeEntry): string {
  const url = new URL(href);
  if (mode.id === 'real-life') url.searchParams.delete(mode.url.param);
  else url.searchParams.set(mode.url.param, mode.url.value);
  url.searchParams.set('title', '1');
  return url.href;
}

/** Aktivní režim relace pro uložení; neznámá nebo nehotová volba nezmění výchozí hru. */
export function activeMode(search = typeof location !== 'undefined' ? location.search : ''): ModeId {
  return resolveMode(search)?.id ?? 'real-life';
}

/** Explicitně volená karta úvodní nabídky; skryté a nehotové režimy nevyberou přímý start. */
export function selectedMode(search: string): ModeId | null {
  const entry = resolveMode(search);
  return entry && entry.title.menu !== false && entry.title.state === 'title.available' ? entry.id : null;
}

/** Režim relace pro úvodní obrazovku a její titulek. */
export function sessionMode(search: string): 'real-life' | 'god' | 'sports' | 'free-camera' | 'bird-view' | 'ride' {
  const id = selectedMode(search);
  return id === 'god' || id === 'sports' || id === 'free-camera' || id === 'bird-view' || id === 'ride' ? id : 'real-life';
}

// Režim se mění načtením nové stránky. Všechny přístupy ke slotu musí použít tutéž relaci.
export const godSession = typeof location !== 'undefined' && sessionMode(location.search) === 'god';

/** Přímý vstup z adresy: alias (`?heroTrial=1`) má přednost před `title`, výslovná karta před nabídkou. */
export function titleEntry(search: string, automated: boolean) {
  const p = new URLSearchParams(search);
  // zkušební adresa Jízdy s ?title=1 patří do nabídky, jako ?mode=ride
  const alias = aliasMode(search);
  if (alias && !(alias.id === 'ride' && p.get('title') === '1')) return 'direct';
  if (p.get('title') === '1') return 'title';
  if (selectedMode(search)) return 'direct';
  return (p.get('title') ?? (automated ? '0' : '1')) === '0' ? 'legacy' : 'title';
}

/** Původní vstup pro kompatibilitu; rozšířené režimy čte `resolveMode`/`activeMode`. */
export function requestedMode(search: string): 'real-life' | 'sports' | null {
  const mode = resolveMode(search)?.id;
  return mode === 'real-life' || mode === 'sports' ? mode : null;
}

/** Energy changes are part of Real life mode, not a global character penalty. */
export function energyDrainEnabled(mode: GameMode, godMode = false): boolean {
  return !godMode && modeRules[mode].energyDrain;
}

/** Dopočet Auto Life po načtení: God má základní gameMode real-life, Pérák a Sporty ne. */
export function autoCatchUpAllowed(mode: GameMode, heroTrial = false): boolean {
  return !heroTrial && modeRules[mode].autoLife;
}

/** Povodeň spuštěná z telefonu dočasně přebírá pravidla, původní slot zůstává stejný. */
export function sessionRules(base: GameMode, god: boolean, hero: boolean, flood: boolean): ModeRules {
  return modeRules[sessionModeId(base, god, hero, flood)];
}

/** Režim, který relace skutečně hraje: God, Pérák a povodeň mají vlastní příznak, ne jen základní režim. */
export function sessionModeId(base: GameMode, god: boolean, hero: boolean, flood: boolean): GameMode {
  return flood ? 'flood' : god ? 'god' : hero ? 'hero' : base;
}
