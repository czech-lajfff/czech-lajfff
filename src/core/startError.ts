import { NetworkTimeoutError, networkLabel } from '../data/networkDeadline';
import { t } from '../i18n';
import { StartHttpError } from './startResources';

function memoryError(error: unknown): boolean {
  return error instanceof Error && /out of memory|allocation failed|failed to allocate|could not allocate/i.test(error.message);
}

export class MapDownloadError extends Error {}

export function mapDownloadFailed(error: unknown): never {
  if (memoryError(error)) throw error;
  throw new MapDownloadError('Map download failed', { cause: error });
}

export function startErrorText(error: unknown): string {
  if (error instanceof MapDownloadError) return t('ui.load.mapFailed');
  if (memoryError(error)) {
    return t('ui.load.memory');
  }
  let msg: string;
  if (error instanceof StartHttpError) {
    msg = `${networkLabel(error.label)}: HTTP ${error.status}`;
  } else if (error instanceof NetworkTimeoutError) {
    const params = { file: networkLabel(error.label), ms: error.ms };
    msg = error.idle ? t('ui.load.idleTimeout', params) : t('ui.load.timeout', params);
  } else {
    msg = error instanceof Error ? error.message : String(error);
  }
  return t('ui.load.error', { msg });
}
