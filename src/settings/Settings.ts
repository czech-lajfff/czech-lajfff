// Nastavení hry: verzované, v localStorage odděleně od uložené hry.
// Čistá logika (bez DOM na úrovni modulu), aby šla testovat ve Vitestu.
import { parseColorVision, type ColorVision } from './colorVision';
import { sanitizeLook, type PlayerLook } from '../player/playerLook';
import { sanitizeOutfits, type Outfits } from '../player/outfits';

import { readBindings, type Bindings } from './bindings';
import { ROOF_DETAILS, type RoofDetail } from '../world/roofDetail';
import { readParts, sameParts, type UltraPart } from './graphicsParts';

export const SETTINGS_KEY = 'prague-life-settings';
export const SETTINGS_VERSION = 4;

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];
export type QualityChoice = Quality | 'custom';
export type Language = 'cs' | 'en';
export type TrafficRules = 'free' | 'fines';
/** skutečné pražské počasí z Open-Meteo, nebo náhodné podle klimatu (bez dotazů na síť) */
export type WeatherMode = 'real' | 'climate';
export const SHADOW_SIZES = [512, 1024, 2048, 4096] as const;
/** detail střech z 3D modelu IPR (#886): kolik střech IPR se kreslí v dálce */
export { ROOF_DETAILS, type RoofDetail };
/** nejvyšší anizotropní filtr textur: ostrost dlažby a fasád pod malým úhlem (render/textureSharpness.ts) */
export const SHARPNESS = [1, 2, 4, 8, 16] as const;
export type Sharpness = (typeof SHARPNESS)[number];
export const LAMP_DETAILS = ['low', 'medium', 'high'] as const;
export type LampDetail = (typeof LAMP_DETAILS)[number];
export const FPS_LIMITS = [0, 30, 60, 90, 120] as const;
export type FpsLimit = (typeof FPS_LIMITS)[number];
export type ShadowSize = (typeof SHADOW_SIZES)[number];

/** Grafické položky, které nastavuje předvolba kvality. */
export interface GraphicsSettings {
  shadows: boolean;
  shadowMapSize: ShadowSize;
  /** do kolika metrů od hráče sahá stínová mapa */
  shadowRange: number;
  textureSharpness: Sharpness;
  /** dohled sloupů, záře a odlesků pouličních lamp */
  lampDetail: LampDetail;
  /** horní mez devicePixelRatio */
  pixelRatio: number;
  /** dohled budov v metrech (stromy a detaily se odvozují) */
  drawDistance: number;
  /** podíl vykreslených stromů 0–1 */
  treeDensity: number;
  /** podíl chodců 0–1 */
  pedDensity: number;
  /** nejvýš jedoucích aut v okolí */
  trafficCars: number;
  /** dohled mobiliáře ulic a zaparkovaných aut, násobek běžné vzdálenosti */
  streetRange: number;
  /** podíl kapek deště a běžných sněhových vloček 0–1 */
  particles: number;
  /** při nízkém FPS dočasně zmenší vnitřní rozlišení (core/framePacing.ts) */
  autoResolution: boolean;
  /** detail střech IPR (world/roofDetail.ts) */
  roofDetail: RoofDetail;
  /** HDR obraz se zastíněním koutů a září a data jen pro Ultra (src/render, docs/ULTRA.md) */
  ultraEffects: boolean;
  /** prvky Ultra, které si člověk vypnul (graphicsParts.ts); bez `ultraEffects` nic neznamená */
  ultraOff: readonly UltraPart[];
  /** strana přehledové textury města a textury okolí; 2048 šetří 128 MB na kartě a zem v dálce je nepatrně měkčí (Nízká a režim Výkon) */
  farTexturePx: FarTexturePx;
  /** zjednodušené domy v dálce; nastavuje jen režim Auto, neukládá se a žádná předvolba ho nemá */
  houseEconomy?: boolean;
}

export const FAR_TEXTURE_SIZES = [2048, 4096] as const;
export type FarTexturePx = typeof FAR_TEXTURE_SIZES[number];

export interface Volumes {
  master: number;
  effects: number;
  ambient: number;
  /** syntetická hlášení v MHD */
  voice: number;
}

export interface Settings extends GraphicsSettings {
  v: number;
  quality: QualityChoice;
  /** úroveň si člověk vybral sám; jinak je výchozí a pojistka startu ji smí trvale snížit (settings/startGuard.ts) */
  qualityChosen: boolean;
  /** malé číslo FPS vedle hodin */
  showFps: boolean;
  /** nejvýš snímků za sekundu, 0 = bez omezení; nepatří k předvolbám kvality */
  fpsLimit: FpsLimit;
  /** režim „Auto (30 FPS)“: za běhu ubírá a vrací detaily (core/autoQuality.ts), uložená grafika se tím nemění */
  autoQuality: boolean;
  /** opt-in, non-lethal fist fights in the streets; never enabled by default */
  streetFights: boolean;
  fov: number;
  mouseSensitivity: number;
  invertY: boolean;
  bindings: Bindings;
  reducedMotion: boolean;
  /** poloha kamery při chůzi; s omezeným pohybem je uprostřed vždy */
  cameraSide: 'shoulder' | 'center';
  /** krátké záběry při nástupu, výstupu a splněném kroku; s omezeným pohybem nejsou nikdy */
  cameraShots: boolean;
  reduceFatigueEffects: boolean;
  largeText: boolean;
  colorVision: ColorVision;
  highContrast: boolean;
  /** peníze, energie, jízdenka a datum na HUD stále; jinak jen když jsou potřeba */
  hudFull: boolean;
  streetAlways: boolean;
  miniZoom: import('./miniZoom').MiniZoom;
  muted: boolean;
  volume: Volumes;
  soundCaptions: boolean;
  /** rozhovory lidí v okolí: vypnuto, v původním jazyce, nebo i s překladem do jazyka rozhraní */
  ambientChat: 'off' | 'text' | 'translated';
  /** jazyk UI (src/i18n); bez uloženého nastavení podle navigator.language */
  language: Language;
  weather: WeatherMode;
  /** Volná jízda, nebo zjednodušené herní pokuty za dopravní přestupky. */
  trafficRules: TrafficRules;
  /**
   * vzhled hráče (C3b #68); ukládá se hned při změně (menu vzhledu i v úvodní obrazovce, tričko z obchodu
   * v interiéru, kde se hra neukládá). Bez volby hráče chybí (pak ze savu, jinak výchozí).
   */
  look?: PlayerLook;
  /** uložené sady oblečení (player/outfits.ts) */
  outfits?: Outfits;
}

export const QUALITY_PRESETS: Record<Quality, GraphicsSettings> = {
  low: { shadows: false, shadowMapSize: 1024, shadowRange: 90, textureSharpness: 16, lampDetail: 'low', pixelRatio: 1, drawDistance: 1000, treeDensity: 0.4, pedDensity: 0.35, trafficCars: 18, streetRange: 1, particles: 0.4, autoResolution: false, roofDetail: 'low', ultraEffects: false, ultraOff: [], farTexturePx: 2048 },
  medium: { shadows: true, shadowMapSize: 1024, shadowRange: 90, textureSharpness: 16, lampDetail: 'medium', pixelRatio: 1, drawDistance: 1400, treeDensity: 0.75, pedDensity: 0.7, trafficCars: 32, streetRange: 1, particles: 0.7, autoResolution: false, roofDetail: 'medium', ultraEffects: false, ultraOff: [], farTexturePx: 4096 },
  high: { shadows: true, shadowMapSize: 2048, shadowRange: 90, textureSharpness: 16, lampDetail: 'high', pixelRatio: 1.5, drawDistance: 1800, treeDensity: 1, pedDensity: 1, trafficCars: 44, streetRange: 1, particles: 1, autoResolution: false, roofDetail: 'high', ultraEffects: false, ultraOff: [], farTexturePx: 4096 },
  // jen pro samostatné grafické karty, rozpočty z CLAUDE.md se na ni nevztahují
  ultra: { shadows: true, shadowMapSize: 4096, shadowRange: 90, textureSharpness: 16, lampDetail: 'high', pixelRatio: 1.5, drawDistance: 2200, treeDensity: 1, pedDensity: 1, trafficCars: 44, streetRange: 1, particles: 1, autoResolution: true, roofDetail: 'high', ultraEffects: true, ultraOff: [], farTexturePx: 4096 },
};

/** Kreslí se s efekty a daty Ultra? Platí i pro vlastní nastavení odvozené z Ultra. */
export const isUltra = (s: Pick<GraphicsSettings, 'ultraEffects'>): boolean => s.ultraEffects;

export const LIMITS = {
  fov: [50, 90],
  mouseSensitivity: [0.2, 3],
  pixelRatio: [0.5, 2],
  drawDistance: [500, 4000],
  shadowRange: [40, 200],
  density: [0, 1],
  trafficCars: [0, 44],
  streetRange: [0.4, 1],
  volume: [0, 1],
} as const;

export function defaultSettings(quality: Quality = 'high', language: Language = 'cs'): Settings {
  return {
    v: SETTINGS_VERSION,
    quality,
    qualityChosen: false,
    showFps: true,
    fpsLimit: 0,
    autoQuality: false,
    streetFights: false,
    ...QUALITY_PRESETS[quality],
    fov: 62,
    mouseSensitivity: 1,
    invertY: false,
    bindings: {},
    reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    cameraSide: 'shoulder',
    cameraShots: true,
    reduceFatigueEffects: false,
    largeText: false,
    colorVision: 'off',
    highContrast: false,
    hudFull: false,
    streetAlways: true,
    miniZoom: 0,
    muted: false,
    volume: { master: 0.8, effects: 1, ambient: 1, voice: 1 },
    soundCaptions: false,
    ambientChat: 'text',
    language,
    weather: 'real',
    trafficRules: 'fines',
  };
}

/** Použije předvolbu kvality na grafické položky. */
export function applyPreset(s: Settings, q: Quality): Settings {
  return { ...s, ...QUALITY_PRESETS[q], quality: q };
}

/**
 * Tlačítko výchozích hodnot: jazyk a všechno, co výchozí hodnotu nemá, protože si to hráč vytvořil sám (vzhled, sady
 * oblečení), zůstává. Nové nepovinné pole se tak zachová samo.
 */
export function resetSettings(cur: Settings, quality: Quality): Settings {
  const def = defaultSettings(quality, cur.language);
  return { ...Object.fromEntries(Object.entries(cur).filter(([k, v]) => !(k in def) && v !== undefined)), ...def };
}

/** Jen volba kvality a grafické položky, aby šla změna vrátit bez zásahu do zbytku nastavení. */
export function graphicsOf(s: Settings): GraphicsSettings & Pick<Settings, 'quality' | 'qualityChosen'> {
  const { shadows, shadowMapSize, shadowRange, textureSharpness, lampDetail, pixelRatio, drawDistance, treeDensity, pedDensity, trafficCars, streetRange, particles, autoResolution, roofDetail, ultraEffects, ultraOff, farTexturePx, quality, qualityChosen } = s;
  return { shadows, shadowMapSize, shadowRange, textureSharpness, lampDetail, pixelRatio, drawDistance, treeDensity, pedDensity, trafficCars, streetRange, particles, autoResolution, roofDetail, ultraEffects, ultraOff, farTexturePx, quality, qualityChosen };
}

/** Odpovídá grafika přesně některé předvolbě? */
export function matchPreset(s: GraphicsSettings): Quality | 'custom' {
  for (const q of QUALITIES) {
    const p = QUALITY_PRESETS[q];
    if ((Object.keys(p) as (keyof GraphicsSettings)[]).every((k) => (k === 'ultraOff' ? sameParts(p[k], s[k]) : p[k] === s[k]))) return q;
  }
  return 'custom';
}

// ---------- detekce výkonu ----------

export interface DeviceInfo {
  /** řetězec GPU z WEBGL_debug_renderer_info (může být prázdný) */
  gpu?: string;
  touch?: boolean;
  cores?: number;
  /** GB (navigator.deviceMemory) */
  memory?: number;
}

/**
 * Jasně rozpoznané samostatné karty s výkonem na Ultra. Raději méně: slabší, starší a neznámé karty dostanou vysokou
 * a Ultra si hráč může zapnout sám. Firefox název karty zaokrouhluje („GeForce GTX 980, or similar“), takže v něm se
 * Ultra sama nezvolí.
 */
const DISCRETE_GPU = [
  /geforce rtx \d{4}/, /geforce gtx (1070|1080|1660)/, /nvidia rtx a?\d{4}/,
  /radeon (\(tm\) )?rx (5[67]\d\d|6[6-9]\d\d|[79]\d{3})/,
  /arc(\(tm\))? (a7\d\d|b5\d\d)/,
];
export const isDiscreteGpu = (gpu: string): boolean => !/or similar/i.test(gpu) && DISCRETE_GPU.some((r) => r.test(gpu.toLowerCase()));

const isSoftwareGpu = (gpu: string): boolean => /swiftshader|llvmpipe|softpipe|software|microsoft basic/i.test(gpu);

/**
 * Úroveň, se kterou začíná nový návštěvník: Ultra se vším zapnutým, i na mobilu (rozhodnutí vlastníka 23. 12. 2026).
 * Bez grafické karty nízká. Automatický prohlížeč bez `?quality=` dostane odhad podle zařízení, aby testy a měření
 * zůstaly srovnatelné.
 */
export function initialQuality(d: DeviceInfo, automated: boolean): Quality {
  if (isSoftwareGpu(d.gpu ?? '')) return 'low';
  return automated ? detectQuality(d) : 'ultra';
}

/** Odhad vhodné kvality podle zařízení: softwarový WebGL a mobily nízká, integrovaná GPU střední, herní karta Ultra. */
export function detectQuality(d: DeviceInfo): Quality {
  const gpu = (d.gpu ?? '').toLowerCase();
  if (isSoftwareGpu(gpu)) return 'low';
  if (d.touch) return 'low';
  if (/mali|adreno|powervr|videocore/.test(gpu)) return 'low';
  if ((d.memory !== undefined && d.memory <= 2) || (d.cores !== undefined && d.cores <= 2)) return 'low';
  if (isDiscreteGpu(gpu) && (d.memory === undefined || d.memory >= 8) && (d.cores === undefined || d.cores >= 6)) return 'ultra';
  // Safari hlásí na každém Macu jen „Apple GPU“; iPhone a iPad vyřadil už dotyk
  if (gpu.includes('apple gpu')) return 'medium';
  if (/intel|uhd|iris|hd graphics|radeon\(tm\) graphics|vega \d+ graphics/.test(gpu)) return 'medium';
  if (d.memory !== undefined && d.memory <= 4) return 'medium';
  return 'high';
}

// ---------- migrace a validace ----------

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown, def: number, [lo, hi]: readonly [number, number]): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : def;
const bool = (x: unknown, def: boolean): boolean => (typeof x === 'boolean' ? x : def);

/**
 * Migrace mezi verzemi: klíč = verze, ze které se migruje.
 * Verze 0 = neverzovaný zápis (prototyp) s položkami `shadows`, `mouse` a `volume` jako číslo.
 */
const MIGRATIONS: Record<number, (r: Raw) => Raw> = {
  3: r => ({ ...r, v: 4 }),
  2: r => ({ ...r, v: 3, trafficRules: r.trafficRules === 'free' ? 'free' : 'fines' }),
  1: r => ({ ...r, v: 2 }),
  0: (r) => {
    const out: Raw = { ...r, v: 1 };
    if (typeof r.mouse === 'number' && r.mouseSensitivity === undefined) out.mouseSensitivity = r.mouse;
    if (typeof r.volume === 'number') out.volume = { master: r.volume };
    delete out.mouse;
    return out;
  },
};

/**
 * Z libovolného uloženého obsahu udělá platné nastavení: migruje starší verze,
 * neznámé a poškozené hodnoty nahradí výchozími a čísla ořízne do povoleného rozsahu.
 */
export function migrateSettings(raw: unknown, fallback: Quality = 'high'): Settings {
  const def = defaultSettings(fallback);
  if (!isObj(raw)) return def;
  let r: Raw = raw;
  let v = typeof r.v === 'number' && Number.isInteger(r.v) ? r.v : 0;
  // novější verze z budoucího klienta neumíme číst
  if (v > SETTINGS_VERSION) return def;
  while (v < SETTINGS_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) return def;
    r = m(r);
    v++;
  }
  const quality: QualityChoice = ([...QUALITIES, 'custom'] as readonly unknown[]).includes(r.quality) ? (r.quality as QualityChoice) : def.quality;
  // grafika: základ je předvolba (nebo výchozí), přes ni uložené hodnoty
  const base: GraphicsSettings = quality === 'custom' ? def : QUALITY_PRESETS[quality];
  const vol = isObj(r.volume) ? r.volume : {};
  const s: Settings = {
    v: SETTINGS_VERSION,
    quality,
    // starší záznam vznikl před výchozí Ultra: jeho úroveň platí jako volba člověka
    qualityChosen: bool(r.qualityChosen, r.quality !== undefined && quality === r.quality),
    showFps: bool(r.showFps, true),
    fpsLimit: (FPS_LIMITS as readonly unknown[]).includes(r.fpsLimit) ? (r.fpsLimit as FpsLimit) : 0,
    autoQuality: bool(r.autoQuality, false),
    streetFights: bool(r.streetFights, false),
    shadows: bool(r.shadows, base.shadows),
    shadowMapSize: (SHADOW_SIZES as readonly number[]).includes(r.shadowMapSize as number) ? (r.shadowMapSize as ShadowSize) : base.shadowMapSize,
    shadowRange: num(r.shadowRange, base.shadowRange, LIMITS.shadowRange),
    textureSharpness: (SHARPNESS as readonly unknown[]).includes(r.textureSharpness) ? (r.textureSharpness as Sharpness) : base.textureSharpness,
    // starší vlastní nastavení mělo lampy podle stínů
    lampDetail: (LAMP_DETAILS as readonly unknown[]).includes(r.lampDetail) ? (r.lampDetail as LampDetail)
      : quality === 'custom' ? (bool(r.shadows, base.shadows) ? 'high' : 'medium') : base.lampDetail,
    pixelRatio: num(r.pixelRatio, base.pixelRatio, LIMITS.pixelRatio),
    drawDistance: num(r.drawDistance, base.drawDistance, LIMITS.drawDistance),
    treeDensity: num(r.treeDensity, base.treeDensity, LIMITS.density),
    pedDensity: num(r.pedDensity, base.pedDensity, LIMITS.density),
    // starší vlastní nastavení mělo provoz jako střední úroveň
    trafficCars: Math.round(num(r.trafficCars, quality === 'custom' ? QUALITY_PRESETS.medium.trafficCars : base.trafficCars, LIMITS.trafficCars)),
    streetRange: num(r.streetRange, 1, LIMITS.streetRange),
    particles: num(r.particles, base.particles, LIMITS.density),
    autoResolution: bool(r.autoResolution, quality === 'ultra'),
    roofDetail: (ROOF_DETAILS as readonly unknown[]).includes(r.roofDetail) ? (r.roofDetail as RoofDetail) : base.roofDetail,
    // starší vlastní nastavení položku nemá a nesmí ji dostat jen proto, že počítač má herní kartu
    ultraEffects: bool(r.ultraEffects, quality === 'ultra'),
    ultraOff: readParts(r.ultraOff),
    farTexturePx: (FAR_TEXTURE_SIZES as readonly unknown[]).includes(r.farTexturePx) ? (r.farTexturePx as FarTexturePx) : base.farTexturePx,
    fov: num(r.fov, def.fov, LIMITS.fov),
    mouseSensitivity: num(r.mouseSensitivity, def.mouseSensitivity, LIMITS.mouseSensitivity),
    bindings: readBindings(r.bindings),
    reducedMotion: bool(r.reducedMotion, def.reducedMotion),
    cameraSide: r.cameraSide === 'center' ? 'center' : 'shoulder',
    cameraShots: bool(r.cameraShots, true),
    reduceFatigueEffects: bool(r.reduceFatigueEffects, false),
    largeText: bool(r.largeText, false),
    colorVision: parseColorVision(r.colorVision),
    highContrast: bool(r.highContrast, def.highContrast),
    hudFull: bool(r.hudFull, false),
    streetAlways: bool(r.streetAlways, true),
    miniZoom: r.miniZoom === -1 || r.miniZoom === 1 ? r.miniZoom : 0,
    muted: bool(r.muted, false),
    invertY: bool(r.invertY, def.invertY),
    volume: {
      master: num(vol.master, def.volume.master, LIMITS.volume),
      effects: num(vol.effects, def.volume.effects, LIMITS.volume),
      ambient: num(vol.ambient, def.volume.ambient, LIMITS.volume),
      voice: num(vol.voice, def.volume.voice, LIMITS.volume),
    },
    soundCaptions: bool(r.soundCaptions, def.soundCaptions),
    ambientChat: r.ambientChat === 'off' || r.ambientChat === 'translated' ? r.ambientChat : 'text',
    language: r.language === 'en' ? 'en' : 'cs',
    weather: r.weather === 'climate' ? 'climate' : 'real',
    trafficRules: r.trafficRules === 'free' ? 'free' : 'fines',
  };
  if (r.look !== undefined) s.look = sanitizeLook(r.look);
  const outfits = sanitizeOutfits(r.outfits);
  if (outfits) s.outfits = outfits;
  // ruční úprava grafiky mimo předvolbu → vlastní
  if (s.quality !== 'custom' && matchPreset(s) !== s.quality) s.quality = 'custom';
  return s;
}

/** Úložiště (localStorage nebo náhrada v testech). */
export interface KeyValueStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** Je v úložišti čitelné nastavení s platnou verzí a volbou kvality? Poškozený JSON, neznámá verze i chybějící kvalita → false. */
export function hasSavedSettings(store: KeyValueStore | null): boolean {
  if (!store) return false;
  try {
    const text = store.getItem(SETTINGS_KEY);
    if (!text) return false;
    const parsed: unknown = JSON.parse(text);
    if (!isObj(parsed)) return false;
    let r: Raw = parsed;
    let v = typeof r.v === 'number' && Number.isInteger(r.v) ? r.v : 0;
    if (v < 0 || v > SETTINGS_VERSION) return false;
    while (v < SETTINGS_VERSION) {
      const m = MIGRATIONS[v];
      if (!m) return false;
      r = m(r);
      v++;
    }
    return ([...QUALITIES, 'custom'] as readonly unknown[]).includes(r.quality);
  } catch {
    return false;
  }
}

/**
 * Načte nastavení. Bez uloženého záznamu použije kvalitu z detekce a jazyk prohlížeče (`browserLanguage`).
 * `override` (např. z URL `?quality=low`) se jen aplikuje, neukládá se.
 */
export function loadSettings(store: KeyValueStore | null, detected: Quality, override?: Quality | null, browserLanguage: Language = 'cs'): Settings {
  let s: Settings;
  try {
    const raw = store?.getItem(SETTINGS_KEY);
    s = raw ? migrateSettings(JSON.parse(raw), detected) : defaultSettings(detected, browserLanguage);
  } catch {
    s = defaultSettings(detected, browserLanguage);
  }
  return override ? applyPreset(s, override) : s;
}

/** `false` = prohlížeč nic neuložil (plné nebo zakázané úložiště) */
export function saveSettings(store: KeyValueStore | null, s: Settings): boolean {
  if (!store) return false;
  try { store.setItem(SETTINGS_KEY, JSON.stringify(s)); return true; } catch { return false; }
}

export function parseQualityParam(search: string): Quality | null {
  const q = new URLSearchParams(search).get('quality');
  return QUALITIES.includes(q as Quality) ? (q as Quality) : null;
}

/** Efektivní hlasitost kategorie (master × kategorie). */
export function effectiveVolume(v: Volumes, kind: Exclude<keyof Volumes, 'master'>): number {
  return v.master * v[kind];
}
