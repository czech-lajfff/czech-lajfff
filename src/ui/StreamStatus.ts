import { t, onLanguageChange } from '../i18n';

/** Stav mimo frontu oznámení zůstane čitelný i během delšího výpadku. */
export function streamStatus(retry: () => void) {
  const panel = document.createElement('div');
  panel.id = 'stream-status';
  const message = document.createElement('span');
  message.setAttribute('role', 'status');
  const actions = document.createElement('div');
  actions.className = 'stream-actions';
  const again = document.createElement('button');
  again.type = 'button';
  const close = document.createElement('button');
  close.type = 'button';
  actions.append(again, close);
  panel.append(message);
  document.body.append(panel);

  let state: 'slow' | 'empty' | null = null;
  let failing = false;
  let outdoors = false;
  let dismissed = false;
  const render = () => {
    const problem = failing || state === 'empty';
    panel.hidden = !outdoors || (problem ? dismissed : !state);
    panel.toggleAttribute('data-problem', problem);
    if (problem && actions.parentElement !== panel) panel.append(actions);
    else if (!problem) actions.remove();
    message.textContent = state === 'empty' ? t('ui.emptyTiles')
      : failing ? t('ui.tilesFailed') : state ? t('ui.slowTiles') : '';
    again.textContent = t('ui.load.retry');
    close.textContent = t('hud.close.touch');
  };
  again.onclick = retry;
  close.onclick = () => { dismissed = true; render(); };
  onLanguageChange.push(render);
  render();
  return {
    update(next: typeof state, outside: boolean) {
      if (state === next && outdoors === outside) return;
      state = next;
      outdoors = outside;
      render();
    },
    trouble(next: boolean) {
      if (failing === next) return;
      failing = next;
      if (!next) dismissed = false;
      render();
    },
  };
}
