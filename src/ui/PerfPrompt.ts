import type { Game } from '../core/Game';
import { PerfAdvisor, type QualityOffer } from '../core/perfAdvisor';
import { onLanguageChange, t } from '../i18n';
import { applyPreset, type Quality } from '../settings/Settings';

type Context = Pick<Game, 'input' | 'openBenchmark' | 'paused' | 'settings' | 'setSettings'>;

type Lower = Exclude<Quality, 'ultra'>;

export class PerfPrompt {
  private readonly advisor: PerfAdvisor | null;
  private readonly el = document.getElementById('perf-prompt')!;
  private offer: QualityOffer | null = null;
  private autoAsked = false;
  private autoOffer: QualityOffer | null = null;
  /** nabídka od režimu Auto se ukazuje i s ním */
  get fromAuto(): boolean { return !!this.offer && this.offer === this.autoOffer; }
  /** zpráva po náhlém konci v Ultra; má přednost před nabídkou nižší kvality */
  private fall: { text: () => string; restore: () => void; quality: Lower } | null = null;

  constructor(private readonly game: Context) {
    this.advisor = navigator.webdriver || new URLSearchParams(location.search).has('quality') ? null : new PerfAdvisor();
    if (!this.advisor) return;

    const lower = this.el.querySelector<HTMLButtonElement>('[data-perf="lower"]')!;
    const keep = this.el.querySelector<HTMLButtonElement>('[data-perf="keep"]')!;
    lower.onclick = () => this.close(true);
    keep.onclick = () => this.close(false);
    this.el.querySelector<HTMLButtonElement>('[data-perf="ultra"]')!.onclick = () => { const f = this.fall; this.close(false); f?.restore(); };
    this.el.querySelector<HTMLButtonElement>('[data-perf="benchmark"]')!.onclick = () => { this.close(false); game.openBenchmark(); };
    this.el.addEventListener('focusin', () => game.input.unlock());
    document.addEventListener('keydown', (event) => {
      if (this.el.hidden || game.paused || game.input.uiOpen) return;
      if (this.el.contains(document.activeElement)) {
        // Přednost má nativní navigace a aktivace tlačítek před herními zkratkami.
        if (['Tab', 'Space', 'Enter'].includes(event.code)) event.stopPropagation();
      } else if (event.code === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        const shown = [...this.el.querySelectorAll<HTMLButtonElement>('button:not([hidden])')];
        shown[event.shiftKey ? shown.length - 1 : 0].focus();
      }
    });
    // Na skryté kartě rAF nemusí přijít vůbec.
    document.addEventListener('visibilitychange', () => {
      this.advisor?.observe(0, { quality: game.settings.quality, hidden: true });
    });
    onLanguageChange.push(() => this.translate());
    this.measure();
  }

  /** Na telefonu stojí výzva pod údaji a pátráním a oznámení pod výzvou (style.css). Údaje posouvá i cíl, navigace a oznámení, proto se měří jejich spodní okraj. */
  private measure(): void {
    const above = ['hud-top-right', 'hud-wanted'].map((id) => document.getElementById(id)!), style = document.body.style;
    // stejná podmínka jako ve style.css; na šířku leží pátrání vlevo a ustoupí tečkám u peněz
    const tall = matchMedia('(max-width: 600px) and (min-height: 501px)');
    let queued = false;
    const place = (): void => {
      queued = false;
      const bottom = Math.max(...above.slice(0, tall.matches ? 2 : 1).map((el) => el.getBoundingClientRect().bottom));
      style.setProperty('--perf-above', `${Math.ceil(bottom) + 8}px`);
      style.setProperty('--perf-h', `${this.el.offsetHeight ? this.el.offsetHeight + 6 : 0}px`);
    };
    // polohu údajů přepisuje i Onboarding.ts podle stejných změn, měří se proto až v dalším snímku
    const queue = (): void => { if (!queued) { queued = true; requestAnimationFrame(place); } };
    const observer = new ResizeObserver(queue);
    for (const el of [this.el, ...above, document.getElementById('hud-mission')!, document.getElementById('hud-notify')!, document.body]) observer.observe(el);
    // panel navigace vzniká až po výzvě
    requestAnimationFrame(() => { const nav = document.getElementById('nav-panel'); if (nav) observer.observe(nav); });
  }

  /** `quality` = úroveň, ve které teď simulace běží; `restore` vrátí uložené nastavení s Ultra */
  tellFall(text: () => string, quality: Lower, restore: () => void): void {
    if (!this.advisor) return;
    this.fall = { text, restore, quality };
    this.translate();
  }

  /** Auto je na dně a pořád nestíhá: jednou za spuštění nabídne Vysokou, samo nepřepne */
  offerHigh(): void {
    if (!this.advisor || this.autoAsked) return;
    this.autoAsked = true;
    this.offer = this.autoOffer = { from: this.game.settings.quality, to: 'high' } as QualityOffer;
    this.translate();
  }

  observe(ms: number, loading: boolean): void {
    if (!this.advisor) return;
    const { settings, paused, input } = this.game;
    const inMenu = paused || input.uiOpen;
    // s vlastní mezí pod 60 FPS by výzva hlásila pomalý běh pořád
    const limited = settings.fpsLimit > 0 && settings.fpsLimit < 60;
    if (this.offer && this.offer.from !== settings.quality) this.close(false);
    // nabídka režimu Auto neplatí, když ho mezitím vypnul
    if (this.fromAuto && !settings.autoQuality) this.close(false);
    if (this.fall && this.fall.quality !== settings.quality) this.close(false);
    const offer = this.advisor.observe(ms, { quality: settings.quality, loading, paused: inMenu || limited, hidden: document.hidden });
    if (offer && !this.fall) {
      this.offer = offer;
      this.translate();
    }
    const hide = !(this.offer || this.fall) || loading || inMenu || document.hidden;
    if (this.el.hidden !== hide) this.el.hidden = hide;
  }

  private translate(): void {
    const { offer, fall } = this;
    if (!offer && !fall) return;
    this.el.querySelector('p')!.textContent = fall ? fall.text() : t('ui.perf.slowFrames', { target: t(`set.q.${offer!.to}`) });
    this.el.querySelector<HTMLElement>('[data-perf="lower"]')!.hidden = !!fall;
    this.el.querySelector<HTMLElement>('[data-perf="ultra"]')!.hidden = !fall;
    this.el.querySelector('[data-perf="keep"]')!.textContent = t(fall ? `fps.fell.keep.${fall.quality}` : 'ui.perf.keepQuality');
  }

  private close(lower: boolean): void {
    const offer = this.offer;
    this.offer = this.fall = null;
    this.el.hidden = true;
    if (lower && offer && offer.from === this.game.settings.quality) {
      this.game.setSettings({ ...applyPreset(this.game.settings, offer.to), qualityChosen: true, autoQuality: false });
    }
  }
}
