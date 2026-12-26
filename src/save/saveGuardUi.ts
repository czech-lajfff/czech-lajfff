import { ask } from '../core/trail';
import { t, type TKey } from '../i18n';
import { modeEntry, recoveryModeHref, type ModeId } from '../core/gameMode';
import { type Slot, deleteSlot } from './saveGuard';
import { activeSaveSlot } from './saveSlots';

/** Kopie načteného řetězce, bez parsování, migrace či opravy poškozeného JSON. */
function download(raw: string, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

/** Obnova zůstane ve stejném režimu a tedy i slotu; Real life je výchozí bez parametru. */
export function recoveryUrl(href: string, mode: ModeId): string {
  return recoveryModeHref(href, modeEntry(mode));
}

/** Společná nabídka pro start a pauzu. Data ze slotu nikdy nevkládáme do HTML. */
export function saveRecovery(slot: Slot, title: boolean): HTMLElement {
  const box = document.createElement('div');
  if (title) box.className = 'title-controls';
  const button = (key: TKey, action: () => void) => {
    const b = document.createElement('button');
    b.className = 'secondary';
    b.dataset.i18n = key;
    b.textContent = t(key);
    b.onclick = action;
    box.append(b);
    return b;
  };
  const { raw, courier } = slot;
  const active = activeSaveSlot();
  if (raw !== null) button('ui.saveExport', () => download(raw, `${active.key}.json`));
  if (courier !== null) button('ui.courierExport', () => download(courier, 'prague-life-courier.json'));
  button('ui.saveRetry', () => {
    if (!title && !ask(t('ui.leaveUnsaved'))) return;
    location.assign(recoveryUrl(location.href, active.mode));
  });
  if (title && (slot.problem === 'newer' || slot.problem === 'damaged')) {
    button('ui.saveDiscard', () => {
      if (!ask(t('ui.confirmDiscard'))) return;
      if (deleteSlot(true)) location.reload();
      else alert(t('ui.deleteFailed'));
    }).id = 'new-btn';
  }
  return box;
}
