import { dataPath } from './dataPath';
import { decodeFetchJson, fetchIdleBytes } from './idleFetch';
import type { Grocery } from './groceries';

const SHOP_OPENINGS_IDLE_MS = 10_000;

/** Otevírací doba obchodů mimo potraviny, kaváren, restaurací a hospod z OSM (`tools/build-shop-openings.mjs`), jen čitelné údaje a bez názvů. */
export interface ShopOpeningsData {
  version: 1;
  /** datum snímku OSM */ snapshot: string;
  /** zápisy opening_hours z OSM; čte je `activities/groceryHours.ts` */
  hours: string[];
  /** rozdíly vzestupných ID OSM */ ids: number[];
  /** pořadí v `hours` */ at: number[];
  /** pořadí obchodních domů a pasáží, které mají sváteční zákaz prodeje */ ban: number[];
}

let loading: Promise<void> | null = null, retryAt = 0;
let byId: ReadonlyMap<number, Grocery> | null = null;

export function readShopOpenings(data: ShopOpeningsData): ReadonlyMap<number, Grocery> {
  if (data.version !== 1 || data.ids?.length !== data.at?.length) throw new Error('Neznámý formát otevírací doby obchodů');
  const ban = new Set(data.ban);
  let id = 0;
  return new Map(data.ids.map((step, i) => [id += step, { hours: data.hours[data.at[i]], holidayBan: ban.has(i), sundayHolidays: true }]));
}

/** Volá se každý snímek u dveří obchodu nebo podniku; stáhne se jednou, po výpadku zkouší nejvýš jednou za minutu. */
export function preloadShopOpenings(now = performance.now(), idleMs = SHOP_OPENINGS_IDLE_MS, fetchImpl?: typeof fetch): void {
  if (byId || loading || now < retryAt) return;
  retryAt = now + 60_000;
  loading = fetchIdleBytes(dataPath + 'shop-openings.json', { idleMs, label: 'shop-openings.json', fetchImpl }).then((res) => {
    if (!res.ok || !res.bytes) throw new Error('Otevírací doba obchodů: HTTP ' + res.status);
    byId = readShopOpenings(decodeFetchJson<ShopOpeningsData>(res.bytes));
  }).catch(() => { loading = null; /* dveře se zatím řídí odhadem */ });
}

/** null = údaje ještě nejsou stažené. */
export const shopOpenings = (): ReadonlyMap<number, Grocery> | null => byId;
