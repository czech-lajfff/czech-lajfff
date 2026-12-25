// Čistá logika lokalizace (bez DOM a bez globálního stavu), aby šla testovat ve Vitestu.
// Stav (aktuální jazyk) a funkce t() jsou v src/i18n/index.ts.

export type Lang = 'cs' | 'en';

/**
 * Plurálové tvary podle Intl.PluralRules: čeština používá one (1), few (2–4), many (desetinná čísla)
 * a other (0, 5+); angličtina one a other. Chybějící tvar spadne na `other`.
 */
export interface PluralForms { one: string; few?: string; many?: string; other: string }
export type Entry = string | PluralForms;
export type Dict = Record<string, Entry>;
export type Params = Record<string, string | number>;

/** Anglický slovník musí mít přesně stejné klíče jako český (kontroluje TypeScript). */
export type Mirror<T> = { [K in keyof T]: Entry };

/** BCP 47 locale pro Intl (britská angličtina: Praha je v Evropě, metry a 24h čas). */
export const LOCALE: Record<Lang, string> = { cs: 'cs-CZ', en: 'en-GB' };

const pluralRules = new Map<Lang, Intl.PluralRules>();
function pluralCategory(n: number, lang: Lang): Intl.LDMLPluralRule {
  let r = pluralRules.get(lang);
  if (!r) { r = new Intl.PluralRules(LOCALE[lang]); pluralRules.set(lang, r); }
  return r.select(n);
}

export function pickPlural(forms: PluralForms, n: number, lang: Lang): string {
  const c = pluralCategory(n, lang);
  const byCategory: Partial<Record<Intl.LDMLPluralRule, string>> = forms;
  return byCategory[c] ?? forms.other;
}

/** `{name}` → hodnota z params; neznámé zástupné symboly zůstanou viditelné (snáz se najdou). */
export function interpolate(s: string, params?: Params): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/**
 * Přeloží klíč: najde položku, u plurálu vybere tvar podle `params.count`, dosadí parametry.
 * Chybějící klíč vrátí sám klíč (v testech se hlídá úplnost slovníků).
 */
export function translate(dict: Dict, key: string, params: Params | undefined, lang: Lang): string {
  const e = dict[key];
  if (e === undefined) return key;
  if (typeof e === 'string') return interpolate(e, params);
  const n = Number(params?.count ?? 0);
  return interpolate(pickPlural(e, n, lang), params);
}

// ---------- formáty čísel, měny, data ----------

const NBSP = ' ';

/** číslo podle jazyka (cs: 1 234,5; en: 1,234.5) */
export function formatNumber(n: number, lang: Lang, maxFrac = 0, minFrac = 0): string {
  return n.toLocaleString(LOCALE[lang], { maximumFractionDigits: maxFrac, minimumFractionDigits: minFrac });
}

/** koruny: cs „1 200 Kč“, en „CZK 1,200“ (celé koruny) */
export function formatMoney(n: number, lang: Lang): string {
  const v = Math.round(n);
  if (lang === 'en') return `${v < 0 ? '−' : ''}CZK${NBSP}${formatNumber(Math.abs(v), lang)}`;
  return `${v < 0 ? '−' : ''}${formatNumber(Math.abs(v), lang)}${NBSP}Kč`;
}

/** procenta: cs „50 %“ (s mezerou), en „50%“ */
export function formatPercent(fraction: number, lang: Lang): string {
  const v = Math.round(fraction * 100);
  return lang === 'cs' ? `${v}${NBSP}%` : `${v}%`;
}

/** vzdálenost: do 1 km v metrech, dál v km s jedním desetinným místem */
export function formatDistance(m: number, lang: Lang): string {
  if (m >= 1000) return `${formatNumber(m / 1000, lang, 1, m < 10000 ? 1 : 0)}${NBSP}km`;
  return `${Math.round(m)}${NBSP}m`;
}

/** datum a čas podle jazyka (Intl.DateTimeFormat) */
export function formatDate(d: Date, lang: Lang, opts: Intl.DateTimeFormatOptions): string {
  return d.toLocaleString(LOCALE[lang], opts);
}

/** Jazyk podle prohlížeče: čeština a slovenština → cs, jinak en. */
export function detectLanguage(langs: readonly string[] | undefined): Lang {
  const first = (langs ?? []).find((l) => !!l);
  if (!first) return 'cs';
  const p = first.toLowerCase().slice(0, 2);
  return p === 'cs' || p === 'sk' ? 'cs' : 'en';
}

/** `?lang=en` v URL (jen pro ladění a testy, neukládá se) */
export function parseLangParam(search: string): Lang | null {
  const l = new URLSearchParams(search).get('lang');
  return l === 'cs' || l === 'en' ? l : null;
}
