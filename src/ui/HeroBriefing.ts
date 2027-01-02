import sketchUrl from '../../docs/visuals/perak-1-silueta.svg?url';
import { currentHeroWatch } from '../modes/heroSchedule';
import { modeAliasHref, modeEntry } from '../core/gameMode';
import { onLanguageChange, t } from '../i18n';
import './heroBriefing.css';

const SOURCES = {
  folklore: 'https://www.ff.cuni.cz/2022/12/vychazi-nova-kniha-doc-petra-janecka-ustavu-etnologie-ff-uk-mytickem-perakovi/',
  bridge: 'https://prague.eu/en/objevujte/charles-bridge-karluv-most',
} as const;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Původní, fakticky ukotvené představení budoucího režimu. Neotevírá ani nemění herní relaci. */
export class HeroBriefing {
  private readonly dialog = node('dialog', 'hero-briefing');
  private returnFocus: HTMLElement | null = null;

  constructor() {
    this.dialog.id = 'hero-briefing';
    this.dialog.addEventListener('cancel', this.onCancel);
    this.dialog.addEventListener('keydown', this.onKey);
    this.dialog.addEventListener('click', this.onBackdrop);
    onLanguageChange.push(this.onLanguage);
  }

  open(trigger: HTMLElement): void {
    if (this.dialog.open) return;
    this.returnFocus = trigger;
    this.render();
    document.body.append(this.dialog);
    this.dialog.showModal();
    this.dialog.querySelector<HTMLButtonElement>('[data-act="close"]')?.focus();
  }

  dispose(): void {
    this.close(false);
    const i = onLanguageChange.indexOf(this.onLanguage);
    if (i >= 0) onLanguageChange.splice(i, 1);
    this.dialog.removeEventListener('cancel', this.onCancel);
    this.dialog.removeEventListener('keydown', this.onKey);
    this.dialog.removeEventListener('click', this.onBackdrop);
    this.dialog.remove();
  }

  private close(restoreFocus = true): void {
    if (!this.dialog.open) return;
    this.dialog.close();
    const target = this.returnFocus;
    this.returnFocus = null;
    if (restoreFocus) target?.focus();
  }

  private onCancel = (event: Event): void => {
    event.preventDefault();
    this.close();
  };

  /** Ovladač posílá jen keydown, ten `cancel` nevyvolá; preventDefault brání druhému zavření skutečným Esc. */
  private onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };

  private onBackdrop = (event: MouseEvent): void => {
    if (event.target === this.dialog) this.close();
  };

  private onLanguage = (): void => {
    if (!this.dialog.open) return;
    this.render();
    this.dialog.querySelector<HTMLButtonElement>('[data-act="close"]')?.focus();
  };

  private link(url: string, text: string): HTMLAnchorElement {
    const a = node('a', 'hero-briefing-source', text);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }

  private fact(title: string, body: string, source: HTMLAnchorElement): HTMLElement {
    const section = node('section', 'hero-briefing-fact');
    section.append(node('h3', '', title), node('p', '', body), source);
    return section;
  }

  private render(): void {
    const window = currentHeroWatch();
    this.dialog.setAttribute('aria-labelledby', 'hero-briefing-title');
    const layout = node('div', 'hero-briefing-layout');
    const figure = node('figure', 'hero-briefing-figure');
    const image = node('img', 'hero-briefing-sketch');
    image.src = sketchUrl;
    image.alt = t('hero.briefing.imageAlt');
    figure.append(image, node('figcaption', '', t('hero.briefing.caption')));

    const content = node('div', 'hero-briefing-content');
    const title = node('h2', '', t('hero.briefing.title'));
    title.id = 'hero-briefing-title';
    content.append(
      node('p', 'hero-briefing-kicker', t('hero.briefing.kicker')),
      title,
      node('p', 'hero-briefing-intro', t('hero.briefing.intro')),
      this.fact(t('hero.briefing.legendHeading'), t('hero.briefing.legend'), this.link(SOURCES.folklore, t('hero.briefing.sourceFolk'))),
      this.fact(t('hero.briefing.bridgeHeading'), t('hero.briefing.bridge'), this.link(SOURCES.bridge, t('hero.briefing.sourceBridge'))),
    );

    const schedule = node('section', 'hero-briefing-schedule');
    schedule.append(
      node('h3', '', t('hero.briefing.watchHeading')),
      node('p', '', t(window.active ? 'hero.briefing.watchNight' : 'hero.briefing.watchDay', { start: window.start, end: window.end })),
    );
    const footer = node('div', 'hero-briefing-footer');
    footer.append(node('p', 'hero-briefing-status', t('hero.briefing.status')));
    const actions = node('div', 'hero-briefing-actions');
    const trial = node('button', 'hero-briefing-close', t('hero.briefing.try'));
    trial.type = 'button';
    trial.dataset.act = 'try';
    trial.onclick = () => location.assign(modeAliasHref(location.href, modeEntry('hero')));
    actions.append(trial);
    const close = node('button', 'hero-briefing-close', t('hero.briefing.close'));
    close.type = 'button';
    close.dataset.act = 'close';
    close.onclick = () => this.close();
    actions.append(close);
    footer.append(actions);
    content.append(schedule, footer);
    layout.append(figure, content);
    this.dialog.replaceChildren(layout);
  }
}
