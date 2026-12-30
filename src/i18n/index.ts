// Lokalizace CZ/EN. Čeština je výchozí a zdrojový jazyk.
//
// Pravidla:
// - Každý text viditelný hráči jde přes t('oblast.klic', { param }) s klíčem v obou slovnících (src/i18n/strings/*.ts).
// - Plurál: položka { one, few, many, other } a parametr `count`.
// - Katalogová data (památky, zvířata, akce…) mají anglický text přímo u položky a vybírá se přes loc(cs, en).
// - Vlastní jména (ulice, zastávky, památky, linky) a hlášení v MHD zůstávají česky.
// - Systémy s vlastním DOM, který se nepřekresluje každý snímek, se přihlásí do onLanguageChange.
import {
  type Dict, type Lang, type Params, translate, formatMoney, formatNumber, formatPercent, formatDistance, formatDate, LOCALE,
} from './core';
import type { TKey } from './dict';
import { bootCs, bootEn } from './bootStrings';
import { initialDicts, loadLangDict } from './dictLoader';
import { recall, remember } from './recall';

export type { Lang, Params } from './core';
export type { TKey } from './dict';

const DICTS: Partial<Record<Lang, Dict>> = {};
const loaded = new Set<Lang>();
const pending = new Map<Lang, Promise<void>>();
let current: Lang = 'cs';

function isLoaded(l: Lang): boolean {
  return loaded.has(l) || initialDicts[l] !== undefined;
}
function getDict(l: Lang): Dict {
  return DICTS[l] ?? initialDicts[l] ?? (l === 'cs' ? bootCs : bootEn);
}

/** posluchači přepnutí jazyka (překreslení UI bez reloadu) */
export const onLanguageChange: ((l: Lang) => void)[] = [];

export function getLanguage(): Lang { return current; }

function notifyLanguageChange(l: Lang): void {
  if (typeof document !== 'undefined') applyI18n(document);
  for (const f of onLanguageChange) {
    try { f(l); } catch (e) { console.error(e); }
  }
}

/** Zajistí stažení celého slovníku zvoleného jazyka (v produkci jen aktivní jazyk). */
export function ensureLanguage(l: Lang): Promise<void> {
  if (isLoaded(l)) return Promise.resolve();
  let job = pending.get(l);
  if (!job) {
    job = loadLangDict(l).then((dict) => {
      DICTS[l] = { ...(l === 'cs' ? bootCs : bootEn), ...dict };
      loaded.add(l);
      pending.delete(l);
      if (current === l) notifyLanguageChange(l);
    }).catch((e) => {
      pending.delete(l);
      throw e;
    });
    pending.set(l, job);
  }
  return job;
}

/** Volba jazyka při startu. Vestavěné texty jsou k dispozici i během stahování. */
export function setLanguage(l: Lang): void {
  if (l === current) {
    if (!isLoaded(l)) void ensureLanguage(l).catch((e) => console.error(e));
    return;
  }
  current = l;
  notifyLanguageChange(l);
  if (!isLoaded(l)) void ensureLanguage(l).catch((e) => console.error(e));
}

let languageRequest = 0;

/** Za běhu zveřejní celý slovník najednou. Platí jen poslední požadavek. */
export function requestLanguage(l: Lang, ready?: () => void): Promise<boolean> {
  const request = ++languageRequest;
  const apply = () => {
    if (request !== languageRequest) return false;
    const changed = current !== l;
    current = l;
    ready?.();
    if (changed) notifyLanguageChange(l);
    return true;
  };
  if (isLoaded(l)) return Promise.resolve(apply());
  return ensureLanguage(l).then(apply, error => {
    if (request === languageRequest) console.error(error);
    return false;
  });
}

let touchUi = false;
/**
 * Dotykové ovládání: texty s klávesami mají variantu `klic.touch` (tlačítka místo kláves), t() ji pak vybere.
 * Zapne TouchControls před startem hry.
 */
export function setTouchUi(on: boolean): void { touchUi = on; }

/** přeloží klíč do aktuálního jazyka (na dotyku přednostně variantu `klic.touch`, je-li ve slovníku) */
export function t(key: TKey, params?: Params): string {
  const d = getDict(current);
  const k = touchUi && `${key}.touch` in d ? `${key}.touch` : key;
  const text = translate(d, k, params, current);
  remember(text, { key, params });
  return text;
}

/** Už složený text (oznámení) jako funkce, která ho vrátí v právě zvoleném jazyce. */
export const liveText = (text: string): (() => string) => recall(text, (key, params) => t(key as TKey, params));

/** stejně jako t(), ale pro konkrétní jazyk (testy, hlasová navigace) */
export function tIn(lang: Lang, key: TKey, params?: Params): string {
  const d = getDict(lang);
  if (!isLoaded(lang) && !(key in d)) {
    void ensureLanguage(lang).catch((e) => console.error(e));
    return translate(getDict(current), key, params, current);
  }
  return translate(d, key, params, lang);
}

/** text katalogové položky: česky zdroj, anglicky překlad uložený u položky */
export function loc(csText: string, enText: string | undefined): string {
  const text = current === 'en' && enText ? enText : csText;
  if (enText) remember(text, { make: () => loc(csText, enText) });
  return text;
}

export const locale = (): string => LOCALE[current];
/** jazyk pro speechSynthesis hlasové navigace (hlášení v MHD jsou vždy cs-CZ) */
export const speechLang = locale;

const live = (make: () => string): string => { const text = make(); remember(text, { make }); return text; };
export const fmtMoney = (n: number): string => live(() => formatMoney(n, current));
export const fmtNum = (n: number, maxFrac = 0, minFrac = 0): string => live(() => formatNumber(n, current, maxFrac, minFrac));
export const fmtPct = (fraction: number): string => live(() => formatPercent(fraction, current));
export const fmtDist = (m: number): string => live(() => formatDistance(m, current));
export const fmtDate = (d: Date, opts: Intl.DateTimeFormatOptions): string => live(() => formatDate(d, current, opts));

/**
 * Přeloží statické HTML: `data-i18n` (textContent), `data-i18n-html` (innerHTML),
 * `data-i18n-title`, `data-i18n-aria` (aria-label). Nastaví i <html lang>.
 */
export function applyI18n(root: ParentNode): void {
  if (typeof document !== 'undefined') document.documentElement.lang = current;
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n as TKey); });
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml as TKey); });
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle as TKey); });
  root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria as TKey)); });
}
