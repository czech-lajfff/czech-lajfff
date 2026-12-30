import { dataPath } from './dataPath';
import { decodeFetchJson, fetchIdleBytes } from './idleFetch';

const GROCERIES_IDLE_MS = 10_000;

/** Potraviny z OSM bez názvů (`tools/build-groceries.mjs`): jen prodejny, které mají v simulaci vchod. */
export interface GroceriesData {
  version: 2;
  /** datum snímku OSM */ snapshot: string;
  /** zápisy opening_hours z OSM; čte je `activities/groceryHours.ts` */
  hours: string[];
  /** [ID OSM, x, z vchodu v metrech, 0 večerka / 1 supermarket / 2 supermarket s výjimkou ze svátečního zákazu, pořadí v `hours` nebo -1] */
  shops: [id: number, x: number, z: number, kind: 0 | 1 | 2, hours: number][];
}
export interface Grocery { hours: string | null; /** platí pro ni sváteční zákaz prodeje */ holidayBan: boolean; /** bez údaje PH platí o svátcích nedělní hodiny, stejně jako u výloh */ sundayHolidays?: true }

let loading: Promise<GroceriesData> | null = null, retryAt = 0;
let byId: ReadonlyMap<number, Grocery> | null = null;

/** Stáhne se jednou, s prvním otevřením velké mapy nebo u prvních dveří obchodu; po výpadku to další volání zkusí znovu. */
export function loadGroceries(idleMs = GROCERIES_IDLE_MS, fetchImpl?: typeof fetch): Promise<GroceriesData> {
  return loading ??= (async () => {
    const res = await fetchIdleBytes(dataPath + 'groceries.json', { idleMs, label: 'groceries.json', fetchImpl });
    if (!res.ok || !res.bytes) throw new Error('Potraviny: HTTP ' + res.status);
    const data = decodeFetchJson<GroceriesData>(res.bytes);
    if (data.version !== 2 || !Array.isArray(data.shops)) throw new Error('Neznámý formát potravin');
    byId = new Map(data.shops.map(([id, , , kind, hours]) => [id, { hours: data.hours[hours] ?? null, holidayBan: kind === 1 }]));
    return data;
  })().catch(e => { loading = null; throw e; });
}

/** Volá se každý snímek u dveří obchodu; po výpadku zkouší stahování nejvýš jednou za minutu. */
export function preloadGroceries(now = performance.now()): void {
  if (byId || loading || now < retryAt) return;
  retryAt = now + 60_000;
  loadGroceries().catch(() => { /* dveře se zatím řídí odhadem */ });
}

/** null = údaje ještě nejsou stažené. */
export const groceries = (): ReadonlyMap<number, Grocery> | null => byId;
