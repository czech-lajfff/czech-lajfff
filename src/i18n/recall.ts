import type { Params } from './core';

/**
 * Zpětné dohledání, z čeho text vznikl. Systémy předávají oznámení jako hotové texty (`notify(t(…))`), historie v telefonu
 * je ale po přepnutí jazyka musí přeložit. `t()` a formátovací funkce si proto pamatují posledních pár set výsledků
 * a `liveText()` z nich při uložení oznámení sestaví předpis, který se vyhodnotí až při zobrazení.
 */
export type Source = { key: string; params?: Params } | { make: () => string };
const LIMIT = 400;
let fresh = new Map<string, Source>(), old = new Map<string, Source>();

export function remember(text: string, source: Source): void {
  if (text.length < 2) return;
  // šablona „{title}“ nesmí překrýt záznam o tom, jak vznikl sám parametr
  if ('key' in source && source.params) for (const k in source.params) if (source.params[k] === text) return;
  fresh.set(text, source);
  if (fresh.size >= LIMIT) { old = fresh; fresh = new Map(); }
}

const WORD = /[\p{L}\p{N}]/u, ONE_WORD = /^\p{L}+$/u;
/** Část textu se hledá jen po celých slovech; jediné slovo musí stát samo, aby se „Most“ nepřeložil uvnitř „Karlův Most“. */
function standsAlone(text: string, from: number, to: number): boolean {
  let a = from - 1, b = to;
  if (ONE_WORD.test(text.slice(from, to))) { while (text[a] === ' ') a--; while (text[b] === ' ') b++; }
  return !(a >= 0 && WORD.test(text[a])) && !(b < text.length && WORD.test(text[b]));
}

type Translate = (key: string, params?: Params) => string;

function build(text: string, translate: Translate, depth: number): (() => string) | null {
  const source = fresh.get(text) ?? old.get(text);
  if (source) {
    if ('make' in source) return source.make;
    const { key, params } = source;
    if (!params) return () => translate(key);
    const live = Object.entries(params).map(([k, v]) => [k, typeof v === 'string' && depth < 4 ? build(v, translate, depth + 1) ?? v : v] as const);
    return () => translate(key, Object.fromEntries(live.map(([k, v]) => [k, typeof v === 'function' ? v() : v])));
  }
  // složený text („+50 Kč · Výlet po Praze“): od nejdelších známých částí
  const known = [...new Set([...fresh.keys(), ...old.keys()])].filter(x => x.length < text.length && text.includes(x)).sort((a, b) => b.length - a.length);
  const split = (from: number, to: number): (string | (() => string))[] => {
    if (from >= to) return [];
    for (const x of known) for (let i = text.indexOf(x, from); i >= 0 && i + x.length <= to; i = text.indexOf(x, i + 1)) {
      if (!standsAlone(text, i, i + x.length)) continue;
      const part = build(x, translate, depth + 1);
      if (part) return [...split(from, i), part, ...split(i + x.length, to)];
    }
    return [text.slice(from, to)];
  };
  const parts = split(0, text.length);
  return parts.some(p => typeof p === 'function') ? () => parts.map(p => typeof p === 'function' ? p() : p).join('') : null;
}

/** Text, který se při každém čtení složí v aktuálním jazyce; co nevzniklo překladem, zůstane beze změny. */
export function recall(text: string, translate: Translate): () => string {
  const live = build(text, translate, 0);
  return live && live() === text ? live : () => text;
}
