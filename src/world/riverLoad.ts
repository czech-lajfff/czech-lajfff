import { decodeFetchJson, fetchIdleBytes } from '../data/idleFetch';
import type { RiverData } from './river';
import { joinRiver, type RiverFile, type RiverLevels } from './riverPools.mjs';

// 3 s bez hlaviček nebo bez dalšího kusu těla; pomalý průběžný přenos může trvat déle.
const IDLE_MS = 3000;
const RETRY_MS = 400;
const RETRY = Symbol('retry');

async function attempt<T>(url: string): Promise<T | null | typeof RETRY> {
  let bytes: ArrayBuffer;
  try {
    const result = await fetchIdleBytes(url, { idleMs: IDLE_MS, label: 'úseky Vltavy' });
    if (!result.ok) return [408, 429, 500, 502, 503, 504].includes(result.status) ? RETRY : null;
    bytes = result.bytes!;
  } catch {
    // Výpadek sítě nebo vypršení nečinnosti (hlavičky i tělo) zkusí ještě jednou.
    return RETRY;
  }
  try {
    return decodeFetchJson<T>(bytes);
  } catch {
    // Neplatný JSON se neopakuje.
    return null;
  }
}

/** Nejvýše dva přenosy jednoho souboru. */
async function loadFile<T>(url: string): Promise<T | null> {
  const first = await attempt<T>(url);
  if (first !== RETRY) return first;
  await new Promise(resolve => setTimeout(resolve, RETRY_MS));
  const second = await attempt<T>(url);
  return second === RETRY ? null : second;
}

/** Volitelné úseky Vltavy: podklad z OSM a výšky z DMR 5G se stahují souběžně; když jeden chybí, původní jedna hladina. */
export async function loadRiver(url: string, levelsUrl: string): Promise<RiverData | null> {
  const [river, levels] = await Promise.all([loadFile<RiverFile>(url), loadFile<RiverLevels>(levelsUrl)]);
  return river && levels && joinRiver(river, levels);
}
