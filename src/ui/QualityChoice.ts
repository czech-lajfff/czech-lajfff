// První spuštění: jednou klepnout na grafiku a jde se dál. Kdykoli se dá změnit v nabídce.
import type { Game } from '../core/Game';
import { onLanguageChange, t } from '../i18n';
import { choiceSettings, START_CHOICES, type StartChoice } from '../settings/startChoice';
import { overlay } from './Menus';
import './qualityChoice.css';

/** `true` = hráč chce nejdřív průlet (vybere až po něm) */
export function chooseQuality(game: Game): Promise<boolean> {
  return new Promise((done) => {
    const el = overlay('quality-choice');
    const render = (): void => {
      el.innerHTML = `<div class="menu-panel choice-panel" role="dialog" aria-modal="true" aria-labelledby="choice-title">
        <h2 id="choice-title">${t('choice.title')}</h2>
        <div class="choice-list">${START_CHOICES.map((c) => `<button type="button" data-choice="${c}"><b>${t(`choice.${c}`)}</b><span>${t(`choice.${c}.note`)}</span></button>`).join('')}</div>
        <button type="button" class="choice-try" data-try>${t('flight.button')}</button>
        <p class="menu-hint">${t('choice.later')}</p>
        <div class="choice-lang">${(['cs', 'en'] as const).map((l) => `<button type="button" lang="${l}" data-lang="${l}" aria-pressed="${game.settings.language === l}">${l === 'cs' ? 'Čeština' : 'English'}</button>`).join('')}</div></div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) => { b.onclick = () => pick(b.dataset.choice as StartChoice); });
      el.querySelector<HTMLButtonElement>('[data-try]')!.onclick = () => {
        picked = true;
        // start simulace chvíli nic nekreslí; dialog zůstane s hláškou, odstraní ho až průlet (main.ts)
        el.innerHTML = `<div class="menu-panel choice-panel" role="status"><h2>${t('flight.title')}</h2><p>${t('flight.preparing')}</p></div>`;
        requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
      };
      // přepínač na úvodní obrazovce dialog překrývá
      el.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => {
        b.onclick = () => {
          game.setSettings({ ...game.settings, language: b.dataset.lang as 'cs' | 'en' });
          el.querySelector<HTMLButtonElement>(`[data-lang="${b.dataset.lang}"]`)!.focus({ preventScroll: true });
        };
      });
    };
    let picked = false;
    const pick = (choice: StartChoice): void => {
      picked = true;
      game.askQuality = false;
      game.setSettings(choiceSettings(game.settings, choice, game.performanceBase, true));
      el.remove();
      done(false);
    };
    // klávesy na kartách nepatří simulaci pod nimi; Tab a šipky ale musí dojít k ovládání dialogů (ui/a11y.ts)
    el.addEventListener('keydown', (e) => { if (e.key !== 'Tab' && !e.key.startsWith('Arrow')) e.stopPropagation(); });
    onLanguageChange.push(() => { if (!picked) render(); });
    render();
    el.classList.remove('hidden');
    el.querySelector<HTMLButtonElement>('[data-choice="performance"]')!.focus({ preventScroll: true });
  });
}
