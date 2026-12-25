// Výchozí (dev / Vitest) zavaděč slovníků: oba jazyky jsou k dispozici synchronně.
// Produkční build (vite.config.ts, i18nSplitPlugin) tento modul nahradí líným importem jednotlivých jazyků.
import type { Dict, Lang } from './core';
import { cs, en } from './dict';

export const initialDicts: Partial<Record<Lang, Dict>> = { cs, en };

export async function loadLangDict(lang: Lang): Promise<Dict> {
  return lang === 'cs' ? cs : en;
}
