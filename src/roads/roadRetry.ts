import { retryDelay } from '../world/tileRetry';

/** Dočasně nezdařené stažení grafu silnic (síť, timeout, 408/429/5xx): má smysl ho zkusit znovu. */
export class RoadsDownloadError extends Error {}

/**
 * Zkouší `load`, dokud neuspěje, s rostoucí prodlevou. Jiná chyba než RoadsDownloadError projde ven hned.
 * `failed` se splní prvním neúspěšným stažením: kdo nesmí čekat na obnovu sítě (uložení, lampy, policie),
 * pokračuje po něm bez grafu.
 */
export function retryRoads<T>(load: () => Promise<T>, onFail: (fails: number) => void): { done: Promise<T>; failed: Promise<null> } {
  let fail!: () => void;
  const failed = new Promise<null>((resolve) => { fail = () => resolve(null); });
  const done = (async () => {
    for (let fails = 0; ;) {
      try {
        return await load();
      } catch (error) {
        if (!(error instanceof RoadsDownloadError)) throw error;
        fail();
        onFail(++fails);
        await new Promise<void>((resolve) => setTimeout(resolve, retryDelay(fails)));
      }
    }
  })();
  return { done, failed };
}
