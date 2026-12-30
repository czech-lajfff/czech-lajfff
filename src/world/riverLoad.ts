import { loadStart } from '../core/startLoad';
import { START_IDLE_MS, StartHttpError, temporaryStatus } from '../core/startResources';
import { decodeFetchJson, fetchIdleBytes } from '../data/idleFetch';
import type { NetworkLabel } from '../data/networkDeadline';
import type { RiverData } from './river';
import { joinRiver, type RiverFile, type RiverLevels } from './riverPools.mjs';

/**
 * Jeden soubor s lhůtou a pokusy povinných dat startu. Síťové selhání skončí chybou, trvalé (404, vadný JSON)
 * vrátí null: opakování by nepomohlo a bez úseků řeky se dá hrát.
 */
function loadFile<T>(url: string, label: NetworkLabel): Promise<T | null> {
  return loadStart(label, async (signal) => {
    const result = await fetchIdleBytes(url, { idleMs: START_IDLE_MS, label, signal });
    if (!result.ok) {
      if (temporaryStatus(result.status)) throw new StartHttpError(label, result.status);
      console.warn(`Úseky Vltavy: ${url}, HTTP ${result.status}; hladina zůstane jedna.`);
      return null;
    }
    try {
      return decodeFetchJson<T>(result.bytes!);
    } catch (error) {
      console.warn(`Úseky Vltavy: ${url} není platný JSON; hladina zůstane jedna.`, error);
      return null;
    }
  }, { timeoutMs: null });
}

/** Úseky Vltavy: podklad z OSM a výšky z DMR 5G se stahují souběžně; když jeden trvale chybí, platí jedna hladina. */
export async function loadRiver(url: string, levelsUrl: string, label: NetworkLabel = 'úseky Vltavy'): Promise<RiverData | null> {
  const [river, levels] = await Promise.all([loadFile<RiverFile>(url, label), loadFile<RiverLevels>(levelsUrl, label)]);
  return river && levels && joinRiver(river, levels);
}
