import type { Game } from '../core/Game';
import { modeEntry, modeHref, sessionMode } from '../core/gameMode';
import { ask } from '../core/trail';
import { applyI18n, t, type TKey } from '../i18n';
import { checkSlot, deleteSlot, type Slot } from '../save/saveGuard';
import { showTitle, type TitleScreenHandle } from './TitleScreen';

function caption(element: HTMLElement, key: TKey): void {
  element.dataset.i18n = key;
  element.textContent = t(key);
}

/** Vstup z pauzy má vlastní položku historie, takže Zpět naváže na stejnou relaci. */
export function bindPausedTitle(game: Game, loading: HTMLElement,
  bindLanguage: (root: ParentNode) => void): void {
  const template = loading.cloneNode(true) as HTMLElement;
  const mode = sessionMode(location.search);
  let title: TitleScreenHandle | undefined;
  let snapshot: Slot | undefined;
  let confirmation: HTMLDialogElement | undefined;
  let refreshSlot: (() => void) | undefined;

  const canContinue = (current = checkSlot()) => game.temporary
    || (!!snapshot?.raw && !current.problem && current.raw === snapshot.raw && current.courier === snapshot.courier);

  function renderModeNotice(detail: HTMLElement): void {
    const saved = !game.temporary && !!snapshot?.raw && canContinue();
    caption(detail, saved ? 'title.changeModeSaved' : 'title.changeModeDetail');
  }

  function confirmModeChange(proceed: () => void): void {
    if (confirmation?.open) return;
    const dialog = confirmation = document.createElement('dialog');
    dialog.className = 'title-switch';
    dialog.setAttribute('aria-labelledby', 'title-switch-heading');
    dialog.setAttribute('aria-describedby', 'title-switch-detail');
    const heading = dialog.appendChild(document.createElement('h2'));
    heading.id = 'title-switch-heading';
    caption(heading, 'title.changeMode');
    const detail = dialog.appendChild(document.createElement('p'));
    detail.id = 'title-switch-detail';
    renderModeNotice(detail);
    const actions = dialog.appendChild(document.createElement('div'));
    const stay = actions.appendChild(document.createElement('button'));
    stay.className = 'secondary';
    caption(stay, 'title.changeModeCancel');
    stay.onclick = () => dialog.close();
    const change = actions.appendChild(document.createElement('button'));
    change.className = 'primary';
    caption(change, 'title.changeModeConfirm');
    change.onclick = () => { dialog.close(); proceed(); };
    dialog.onclose = () => {
      dialog.remove();
      if (confirmation === dialog) confirmation = undefined;
    };
    document.body.append(dialog);
    dialog.showModal();
    stay.focus();
  }

  function show(): void {
    snapshot = game.temporary ? undefined : checkSlot();
    const root = template.cloneNode(true) as HTMLElement;
    root.classList.add('title-parked');
    for (const id of ['loading-text', 'loading-bar', 'retry-btn', 'browser-support', 'weather-note']) root.querySelector('#' + id)?.remove();
    const start = root.querySelector<HTMLButtonElement>('#start-btn')!;
    const settings = root.querySelector<HTMLButtonElement>('#settings-btn')!;
    const look = root.querySelector<HTMLButtonElement>('#look-btn')!;
    for (const b of [start, settings, look]) b.classList.remove('hidden');
    settings.onclick = () => game.openSettings();
    look.onclick = () => game.openLook();

    const reset = document.createElement('button');
    reset.id = 'title-reset-btn';
    caption(reset, 'title.reset');
    const fresh = document.createElement('button');
    fresh.id = 'new-btn';
    caption(fresh, 'ui.newGame');
    const status = document.createElement('p');
    status.className = 'menu-hint';
    status.setAttribute('role', 'status');
    start.after(fresh, reset, status);

    const begin = () => location.replace(modeHref(location.href, modeEntry(mode)));
    const discard = (): boolean => {
      if (deleteSlot()) return true;
      caption(status, 'ui.deleteFailed');
      return false;
    };
    reset.onclick = () => {
      if (!ask(t('ui.confirmDiscard')) || !discard()) return;
      refreshSlot?.();
      caption(status, 'ui.deleteDone');
      start.focus();
    };
    fresh.onclick = () => {
      if (ask(t('title.overwrite')) && discard()) begin();
    };
    start.onclick = () => {
      const current = checkSlot();
      if (canContinue(current)) history.back();
      else if (!current.problem && current.raw === null && current.courier === null) begin();
      else location.reload();
    };
    refreshSlot = () => {
      const current = checkSlot();
      const resume = canContinue(current);
      caption(start, resume ? 'ui.continue' : current.problem ? 'ui.saveRetry' : 'ui.play');
      fresh.hidden = game.temporary || !resume || current.raw === null;
      reset.hidden = game.temporary || !resume || (current.raw === null && current.courier === null);
    };
    refreshSlot();
    document.body.append(root);
    title = showTitle(game, mode, { confirmModeChange });
    applyI18n(root);
    bindLanguage(root);
    start.focus();
  }

  function resume(): void {
    if (!title) return;
    if (!canContinue()) {
      // Smazaný slot ani cizí zápis se nesmí znovu přepsat starou relací.
      const address = new URL(location.href);
      address.searchParams.set('title', '1');
      location.replace(address);
      return;
    }
    confirmation?.close();
    if (game.resumeFromTitle()) {
      title.close();
      title = undefined;
      snapshot = undefined;
      refreshSlot = undefined;
    }
  }

  game.confirmTitleModeChange = confirmModeChange;
  game.onTitleCrash = () => {
    confirmation?.close();
    title?.close();
    title = undefined;
    refreshSlot = undefined;
  };
  game.onReturnToTitle = url => {
    if (title || !game.suspendAtTitle()) return;
    history.pushState({ pausedTitle: true }, '', url);
    show();
  };
  window.addEventListener('popstate', e => {
    if (e.state?.pausedTitle) {
      if (!title && game.suspendAtTitle()) show();
      else if (!title) history.back();
    } else resume();
  });
  window.addEventListener('storage', () => {
    refreshSlot?.();
    const detail = confirmation?.querySelector<HTMLElement>('#title-switch-detail');
    if (detail) renderModeNotice(detail);
  });
}
