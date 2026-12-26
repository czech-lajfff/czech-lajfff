import { NetworkTimeoutError, networkLabel } from '../data/networkDeadline';
import { t } from '../i18n';

export function startErrorText(error: unknown): string {
  if (error instanceof Error && /out of memory|allocation failed|failed to allocate|could not allocate/i.test(error.message)) {
    return t('ui.load.memory');
  }
  let msg: string;
  if (error instanceof NetworkTimeoutError) {
    const params = { file: networkLabel(error.label), ms: error.ms };
    msg = error.idle ? t('ui.load.idleTimeout', params) : t('ui.load.timeout', params);
  } else {
    msg = error instanceof Error ? error.message : String(error);
  }
  return t('ui.load.error', { msg });
}
