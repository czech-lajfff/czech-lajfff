import type { Game } from '../core/Game';
import { onLanguageChange } from '../i18n';
import { helpContent, rememberHelp } from './helpContent';
import { helpKeys } from './keyLabels';

export function bindTitleHelp(help: Pick<HTMLElement, 'innerHTML' | 'querySelectorAll'>, game: Pick<Game, 'settings' | 'settingsChanged' | 'touch'>) {
  const render = () => {
    const restore = rememberHelp(help);
    help.innerHTML = helpContent(helpKeys(game.settings.bindings), !!game.touch);
    restore();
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
