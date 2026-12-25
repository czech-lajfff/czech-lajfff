import type { Game } from '../core/Game';
import { onLanguageChange, t } from '../i18n';
import { helpKeys } from './keyLabels';

export function bindTitleHelp(help: Pick<HTMLElement, 'innerHTML'>, game: Pick<Game, 'settings' | 'settingsChanged'>) {
  const render = () => {
    help.innerHTML = t('phone.help.body', helpKeys(game.settings.bindings));
  };
  render();
  // Slovník může dorazit až po změně nastavení.
  onLanguageChange.push(render);
  game.settingsChanged.push(render);
  return () => {
    const lang = onLanguageChange.indexOf(render);
    if (lang >= 0) onLanguageChange.splice(lang, 1);
    const settings = game.settingsChanged.indexOf(render);
    if (settings >= 0) game.settingsChanged.splice(settings, 1);
  };
}
