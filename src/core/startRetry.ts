import { NetworkTimeoutError } from '../data/networkDeadline';
import { MapDownloadError } from './startError';
import { StartHttpError } from './startResources';

/** Selhal start na síti? Po návratu připojení má smysl ho zopakovat sám. */
export function networkFailure(error: unknown, online: boolean): boolean {
  return !online || error instanceof MapDownloadError || error instanceof NetworkTimeoutError;
}

/**
 * Co udělat po „Zkusit znovu“. Bez připojení se čeká: obnovení stránky by skončilo chybovou stránkou prohlížeče.
 * Data mapy jde stáhnout znovu na téže stránce, dokud simulace nevznikla; nepovedený import modulu si prohlížeč
 * pamatuje, proto jinak stránku obnovíme.
 */
export function retryPlan(error: unknown, gameCreated: boolean, online: boolean): 'wait' | 'restart' | 'reload' {
  if (!online) return 'wait';
  if (!(error instanceof MapDownloadError) || gameCreated) return 'reload';
  // Po vydání může být starý otisk dat pryč. Novou adresu zná až nová stránka.
  const cause = error.cause;
  if (cause instanceof StartHttpError && (cause.status === 404 || cause.status === 410)) return 'reload';
  return 'restart';
}
