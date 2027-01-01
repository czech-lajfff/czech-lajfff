import { helpContent, rememberHelp } from './helpContent';
import { helpKeys } from './keyLabels';
import { focusFirst, panelControls } from './a11y';
import { iconizeDom, iconSvg, setIconText } from './icons';
import type { GameCtx } from '../core/ctx';
import { modeRules } from '../core/gameMode';
import { safeStorage } from '../settings/device';
import { TICKETS } from '../activities/Economy';
import { LANDMARKS } from '../data/landmarks';
import type { PhotoPass, TaxiJob } from '../activities/Activities';
import { walletBalance } from '../activities/exchangeDesk';
import { formatKc } from '../core/util';
import type { CityLife } from '../city/CityLife';
import { weatherLabel } from '../city/weatherModel';
import { formatHour } from '../city/sun';
import { t, fmtNum, fmtDist, getLanguage } from '../i18n';
import { pragueClock } from '../core/GameTime';

import { canRefreshView } from './viewLogic';
import { escapeHtml, PHONE_GROUPS, phoneGroup, PhoneUsage, type Notice } from './phoneHome';
import { taxiDestination, taxiDistance, taxiOffers } from './phoneTaxi';
import { photoPassDone, photoPassLandmarks } from './phonePhotos';

/**
 * Aplikace telefonu dodaná jiným systémem (atrakce, kurýr); open/act vrací [nadpis, HTML].
 * `label` čti přes getter s t(), aby se po přepnutí jazyka přeložil. Po přepnutí jazyka telefon
 * zavolá `refresh()` (překreslí aktuální obrazovku aplikace bez vedlejších účinků), jinak `open()`.
 */
export interface PhoneApp {
  id: string; icon: string; readonly label: string;
  /** na domovské obrazovce před vestavěnými aplikacemi */
  first?: boolean;
  /** Volitelná podmínka zobrazení aplikace (např. režim jízdy). */
  visible?: () => boolean;
  open(): [string, string] | void;
  act?(a: string, v?: string, context?: { root: HTMLElement; live: boolean }): [string, string] | void;
  refresh?(): [string, string] | void;
  /** Aktuální obrazovka potřebuje nové údaje při změně hodin telefonu. */
  refreshOnClock?(): boolean;
  /** Called when the phone or app is closed, including returning to the home screen. */
  close?(): void;
}

/** Telefon (P): jízdenky, fotopas, taxi, peněženka, nápověda, uložení. */
export class Phone {
  private el = document.getElementById('phone')!;
  open = false;
  /** Prvek, na kterém byl fokus při otevření telefonu (mimo telefon samotný). */
  private opener: HTMLElement | null = null;
  /** Dočasně pozastavený telefon pod jiným oknem; nese fokus a jazyk obrazovky pro přesný návrat. */
  private suspended: { focus: HTMLElement | null; id: string; a: string | null; v: string | null; focusKey?: string; lang: string; appChanged?: boolean; scrollTop?: number } | null = null;
  /** další aplikace (atrakce a eventy); tlačítka v jejich HTML používají data-a / data-v */
  readonly extraApps: PhoneApp[] = [];
  private usage = new PhoneUsage(safeStorage());
  /** pořadí v liště se během jednoho otevření nemění, aby aplikace neutíkaly pod prstem */
  private dock: string[] | null = null;
  /** aktuální obrazovka (pro překreslení po přepnutí jazyka) */
  private view: { a: string; v?: string } | { app: string } = { a: 'home' };

  constructor(private ctx: GameCtx, private photo: PhotoPass, private taxi: TaxiJob, private actions: { sound: () => void; save: () => void; saveTask?: () => boolean; tripTicket?: () => boolean; map: (restore?: () => void) => void; drone: () => void; reset: () => void; settings?: () => void }, private city?: CityLife, public transientSession = false) {}

  /** Přepne vstup při otevření a zavření, i při akcích uvnitř telefonu. */
  onToggle: (() => void) | null = null;
  /** Je telefon dočasně skrytý pod vyšším oknem? */
  get isSuspended(): boolean { return this.suspended !== null; }

  toggle(force?: boolean): void {
    if (this.suspended) {
      if (force === true) { this.resume(); return; }
      this.discardSuspended();
      return;
    }
    const wasOpen = this.open;
    this.open = force ?? !this.open;
    this.el.classList.toggle('hidden', !this.open);
    if (this.open) {
      if (!wasOpen) {
        const active = document.activeElement;
        this.opener = active instanceof HTMLElement && active !== document.body
          && !this.el.contains(active) && active.getClientRects().length > 0 ? active : null;
      }
      if (!wasOpen) this.dock = null;
      this.home();
    } else {
      this.closeCurrentApp();
      if (wasOpen) {
        const opener = this.opener;
        this.opener = null;
        if (opener?.isConnected && opener.getClientRects().length > 0 && !opener.closest('.hidden')) opener.focus();
        else {
          const active = document.activeElement;
          if (active instanceof HTMLElement && this.el.contains(active)) active.blur();
        }
      }
    }
    this.onToggle?.();
  }

  /** Dočasně skryje telefon pod jiné okno; zachová obrazovku, stav aplikace, fokus i původní opener. */
  suspend(preferredFocus?: HTMLElement): boolean {
    if (!this.open || this.suspended) return false;
    const active = document.activeElement;
    const focus = preferredFocus ?? (active instanceof HTMLElement && this.el.contains(active) ? active : null);
    this.suspended = {
      focus,
      id: focus?.id ?? '',
      a: focus?.dataset.a ?? null,
      v: focus?.dataset.v ?? null,
      focusKey: focus?.dataset.focus,
      lang: getLanguage(),
      scrollTop: preferredFocus ? this.el.querySelector('.phone-body')?.scrollTop : undefined,
    };
    this.open = false;
    this.el.classList.add('hidden');
    focus?.blur();
    this.onToggle?.();
    return true;
  }

  /** Vrátí pozastavený telefon přesně na původní obrazovku a prvek; po změně jazyka ji nejdřív překreslí. */
  resume(): boolean {
    const state = this.suspended;
    if (!state) return false;
    this.suspended = null;
    this.open = true;
    this.el.classList.remove('hidden');
    if (state.lang !== getLanguage() || state.appChanged) this.refresh();
    this.restoreSuspendedFocus(state);
    if (state.scrollTop !== undefined) this.el.querySelector('.phone-body')!.scrollTop = state.scrollTop;
    this.onToggle?.();
    return true;
  }

  /** Zavře pozastavený telefon (volba v dialogu pokračuje hrou) a vrátí fokus na původní vnější opener. */
  discardSuspended(): boolean {
    if (!this.suspended) return false;
    this.suspended = null;
    this.closeCurrentApp();
    this.view = { a: 'home' };
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.el.contains(active)) active.blur();
    const opener = this.opener;
    this.opener = null;
    if (opener?.isConnected && opener.getClientRects().length > 0 && !opener.closest('.hidden')) opener.focus();
    this.onToggle?.();
    return true;
  }

  private restoreSuspendedFocus(state: NonNullable<Phone['suspended']>): void {
    const candidates = [...this.el.querySelectorAll<HTMLElement>('button, select, input, textarea, a[href], summary, [tabindex]')];
    let match: HTMLElement | null = null;
    if (state.focus?.isConnected && this.el.contains(state.focus) && state.focus.getClientRects().length > 0) match = state.focus;
    else if (state.id) match = candidates.find((el) => el.id === state.id) ?? null;
    else if (state.focusKey) match = candidates.find((el) => el.dataset.focus === state.focusKey) ?? null;
    if (!match && state.a !== null) {
      match = candidates.find((el) => (el.dataset.a ?? null) === state.a && (el.dataset.v ?? null) === state.v) ?? null;
    }
    if (match && match.getClientRects().length > 0) match.focus({ preventScroll: state.scrollTop !== undefined || state.appChanged });
    else if (state.appChanged) panelControls(this.el)[0]?.focus({ preventScroll: true });
    else focusFirst(this.el);
  }

  /** Poslední aplikace otevřená z domovské obrazovky: po návratu na ni padne fokus. */
  private from = '';
  /** Esc v aplikaci vrací o krok, na domovskou obrazovku; false = už tam telefon je (nebo je zavřený). */
  back(): boolean {
    if (!this.open || this.el.classList.contains('at-home')) return false;
    this.act('home');
    return true;
  }

  private closeCurrentApp(): void {
    if (!('app' in this.view)) return;
    const active = this.view.app;
    this.extraApps.find((app) => app.id === active)?.close?.();
  }

  /** Změna herního stavu překreslí jen aplikaci, které se týká. */
  refreshApp(id: string): void {
    if (!('app' in this.view) || this.view.app !== id) return;
    if (this.suspended) this.suspended.appChanged = true;
    if (!this.open) return;
    const app = this.extraApps.find((item) => item.id === id);
    const page = app?.refresh?.();
    if (page) this.render(...page, true, 'passive');
  }

  /** po přepnutí jazyka překreslí aktuální obrazovku (bez opakování akcí, např. nákupu) */
  refresh(): void {
    if (!this.open) return;
    const v = this.view;
    if ('app' in v) {
      const app = this.extraApps.find((x) => x.id === v.app && (x.visible?.() ?? true));
      const r = app ? (app.refresh ?? app.open).call(app) : undefined;
      if (r) this.render(...r); else if (this.open) this.home();
      return;
    }
    if (v.a === 'home' || !canRefreshView(v.a)) this.home();
    else this.act(v.a, v.v);
  }

  private shown = '';
  /** Hodiny a datum telefonu; volá se jen při změně minuty nebo data, po `HUD.setClock`. */
  setTime(time: string): void {
    const view = this.view;
    if ((this.open || this.suspended) && 'app' in view
      && this.extraApps.find((app) => app.id === view.app)?.refreshOnClock?.()) this.refreshApp(view.app);
    if (!this.open) return;
    this.homeDom = '';
    for (const el of this.el.querySelectorAll('.phone-time, .phone-clock')) el.textContent = time;
    for (const el of this.el.querySelectorAll('.phone-date')) el.textContent = this.ctx.hud.dateText;
  }

  private syncDevice(): void {
    const { touchMode, controlDevice } = this.ctx.input;
    if (touchMode && this.el.dataset.device !== controlDevice) this.el.dataset.device = controlDevice;
  }

  private noticeVersion = -1;
  private ticketReceipt?: (typeof TICKETS)[number];
  private ticketProblem?: Notice;
  /** Kopie posledního hlášení i mimo domovskou obrazovku. Čtečce ho oznamuje jen HUD. */
  private syncNotice(): void {
    const { notices } = this.ctx.hud;
    if (this.noticeVersion === notices.version) return;
    this.noticeVersion = notices.version;
    const strip = this.el.querySelector<HTMLElement>('.phone-latest')!;
    const receipt = this.ticketReceipt;
    const latest = this.ticketProblem ?? notices.list[0];
    strip.toggleAttribute('data-ticket-receipt', !!receipt);
    strip.toggleAttribute('data-ticket-failed', !!this.ticketProblem);
    strip.toggleAttribute('data-save-failed', this.el.classList.contains('at-home') && latest?.text === t('ui.saveFailed'));
    if (receipt) {
      strip.dataset.kind = 'good';
      strip.removeAttribute('data-home-only');
      setIconText(strip.querySelector('span')!, t('ticket.bought', { label: t(receipt.label), price: formatKc(receipt.price) }));
      return;
    }
    strip.dataset.kind = latest?.kind ?? 'info';
    // Sezónní upoutávka patří jen na domovskou obrazovku, v aplikacích by zabírala místo seznamu.
    strip.toggleAttribute('data-home-only', latest?.text === t('ui.xmasMarkets'));
    setIconText(strip.querySelector('span')!, latest?.text ?? t('phone.notices.none'));
  }

  private homeShown = '';
  private homeKey(): string {
    const w = this.city?.weather;
    return [this.ctx.economy.money, w?.icon, w?.label, w && Math.round(w.temp), this.ctx.hud.notices.version].join('|');
  }
  /** Otevřená domovská obrazovka: zůstatek, počasí a oznámení se přepíší na místě, takže fokus i posun zůstanou. */
  syncHome(): void {
    if (!this.open) return;
    this.syncDevice();
    this.syncNotice();
    if (!('a' in this.view) || this.view.a !== 'home') return;
    const key = this.homeKey();
    if (key === this.homeShown) return;
    this.homeShown = key;
    this.homeDom = '';
    for (const [selector, html] of [['[data-a=weather]', this.weatherTile()], ['[data-a=wallet]', this.walletTile()], ['.phone-news', this.news(2)]] as const) {
      const el = this.el.querySelector<HTMLElement>(selector)!;
      el.innerHTML = html;
      iconizeDom(el);
    }
    this.el.querySelector('[data-a=notices] .app-badge')!.textContent = this.badge();
  }
  private weatherTile(): string {
    const w = this.city?.weather;
    return `<span class="app-icon" aria-hidden="true">${w?.icon ?? '⛅'}</span><span><b>${w ? `${Math.round(w.temp)} °C` : ''}</b><small>${w?.label ?? t('phone.app.weather')}</small></span>`;
  }
  private walletTile(): string {
    const money = formatKc(this.ctx.economy.money);
    return `<span class="app-icon" aria-hidden="true">💳</span><span><b style="--n:${money.length}">${money}</b><small>${t('phone.app.wallet')}</small></span>`;
  }
  private news(max?: number): string {
    return this.ctx.hud.notices.list.slice(0, max).map(n => `<li class="${n.kind}"><time>${n.time}</time>${escapeHtml(n.text)}</li>`).join('');
  }
  private badge(): string { return String(this.ctx.hud.notices.unseen || ''); }

  /** Zdroj domovské obrazovky, která v prvku ještě stojí beze změn; prázdný = postavit znovu. */
  private homeDom = '';
  private render(title: string, body: string, back = true, update?: 'passive'): void {
    const active = this.el.querySelector<HTMLElement>('[data-a]:focus');
    const focusA = active?.dataset.a, focusV = active?.dataset.v, focusKey = active?.dataset.focus;
    this.el.setAttribute('aria-label', t('phone.title'));
    const scroll = this.el.querySelector('.phone-body')?.scrollTop ?? 0, same = this.shown === title;
    this.shown = title;
    this.el.classList.toggle('at-home', !back);
    const html = `<div class="phone-status" aria-hidden="true"><span class="phone-time">${this.ctx.time.format()}</span><span>${iconSvg('signal')}${iconSvg('battery')}</span></div>
      <div class="phone-screen"><h2>${back ? `<button data-a="home" class="phone-back" aria-label="${t('phone.back')}">${iconSvg('back')}</button> ` : ''}${title}</h2>
        <div class="phone-latest" aria-hidden="true"><span></span></div>
        <div class="phone-body">${body}</div></div>
      <div class="phone-bar" aria-hidden="true"></div>`;
    // Znovu otevřený telefon s nezměněnou domovskou obrazovkou ji nestaví znovu: na slabém telefonu to stálo
    // největší část odezvy.
    if (back || html !== this.homeDom) {
      this.homeDom = back ? '' : html;
      this.el.innerHTML = html;
      // Překreslení téže obrazovky (nákup, posuvník) nesmí odskočit na začátek seznamu.
      if (same) this.el.querySelector('.phone-body')!.scrollTop = scroll;
      iconizeDom(this.el);
      for (const b of this.el.querySelectorAll<HTMLElement>('[data-a="ride"], [data-a="buy"]')) {
        b.setAttribute('aria-label', [...b.parentElement!.children].map(el => el.textContent?.trim()).join(' · '));
      }
      this.el.querySelectorAll<HTMLElement>('[data-a]').forEach((el) => {
        if (el instanceof HTMLInputElement && el.type === 'range') {
          el.oninput = () => this.act(el.dataset.a!, el.value, true);
        } else {
          el.onclick = () => this.act(el.dataset.a!, el.dataset.v);
        }
      });
    }
    this.noticeVersion = -1;
    this.syncDevice();
    this.syncNotice();
    const nextFocus = focusA && [...this.el.querySelectorAll<HTMLElement>('[data-a]')]
      .find((el) => focusKey ? el.dataset.focus === focusKey : el.dataset.a === focusA && el.dataset.v === focusV);
    if (nextFocus) nextFocus.focus({ preventScroll: update === 'passive' });
    else if (update !== 'passive') focusFirst(this.el);
    else if (active) panelControls(this.el)[0]?.focus({ preventScroll: true });
  }

  private home(): void {
    this.closeCurrentApp();
    this.ticketReceipt = undefined;
    this.ticketProblem = undefined;
    this.view = { a: 'home' };
    const { time } = this.ctx;
    this.homeShown = this.homeKey();
    interface Tile { id: string; icon: string; label: string; pressed?: boolean }
    const extra = (first: boolean): Tile[] => this.extraApps.filter(x => !!x.first === first && (x.visible?.() ?? true));
    const builtIn = (id: string, icon: string, label = t(`phone.app.${id}` as 'phone.app.map')): Tile => ({ id, icon, label });
    // Při prvním ukládání nabídni akci hned, ne až pod všemi skupinami aplikací.
    const saveFirst = !this.transientSession && this.ctx.input.touchMode && this.actions.saveTask?.();
    const tiles: Tile[] = [
      ...extra(true), builtIn('map', '🗺️'), builtIn('tickets', '🎫'), builtIn('photos', '📸'), builtIn('taxi', '🚕'), builtIn('drone', '🚁'),
      ...extra(false), builtIn('notices', '🔔'), builtIn('settings', '⚙️'),
      { ...builtIn('sound', this.ctx.audio.muted ? '🔇' : '🔊'), pressed: !this.ctx.audio.muted },
      ...(this.transientSession || saveFirst ? [] : [builtIn('save', '💾')]), builtIn('help', '❓'), builtIn('credits', iconSvg('info')),
    ];
    const pinned = new Set(this.extraApps.filter(x => x.first).map(x => x.id).concat('notices', 'sound', 'save'));
    const dock = this.dock ??= this.usage.dock(tiles.map(x => x.id), pinned);
    const app = (x: Tile) => `<button class="app" data-a="${x.id}" data-group="${phoneGroup(x.id)}"${x.pressed === undefined ? '' : ` aria-pressed="${x.pressed}"`}><span class="app-icon" aria-hidden="true">${x.icon}</span><span class="app-label">${x.label}</span>${x.id === 'notices' ? `<b class="app-badge">${this.badge()}</b>` : ''}</button>`;
    const group = (id: typeof PHONE_GROUPS[number]) => {
      const list = tiles.filter(x => phoneGroup(x.id) === id && !dock.includes(x.id));
      return list.length ? `<h3>${t(`phone.group.${id}`)}</h3><div class="apps">${list.map(app).join('')}</div>` : '';
    };
    this.render(`<span class="phone-clock">${time.format()}</span><span class="phone-date">${this.ctx.hud.dateText}</span>`, `${saveFirst ? `<button class="trip-nav" data-a="save">${t('phone.app.save')}</button>` : ''}<div class="phone-widgets">
      <button class="app widget" data-a="weather">${this.weatherTile()}</button>
      <button class="app widget" data-a="wallet">${this.walletTile()}</button>
    </div><ul class="phone-news">${this.news(2)}</ul>
    <div class="phone-groups">${PHONE_GROUPS.map(group).join('')}</div>
    <p class="phone-hint">${t('phone.closeHint')}</p>
    <div class="phone-dock apps">${dock.map(id => tiles.find(x => x.id === id)).filter(x => x !== undefined).map(app).join('')}</div>`, false);
  }

  private act(a: string, v?: string, live = false): void {
    const { economy } = this.ctx;
    const openingTickets = a === 'tickets' && !('a' in this.view && this.view.a === 'tickets');
    if (a !== 'tickets' && a !== 'buy') {
      this.ticketReceipt = undefined;
      this.ticketProblem = undefined;
    }
    // počítá se jen otevření z domovské obrazovky, ne tlačítka uvnitř aplikací
    if (!live && 'a' in this.view && this.view.a === 'home' && a !== 'home') { this.usage.opened(a); this.from = a; }
    if (canRefreshView(a)) this.view = { a, v };
    switch (a) {
      case 'home': this.home(); this.el.querySelector<HTMLElement>(`[data-a="${this.from}"]`)?.focus(); return;
      case 'tickets': {
        const trip = economy.hasValidTicket() && this.extraApps.some(app => app.id === 'trip' && (app.visible?.() ?? true))
          ? `<button class="trip-nav" data-a="trip">${t('phone.tickets.trip')}</button>` : '';
        const needsTripTicket = this.actions.tripTicket?.() && !economy.hasValidTicket('funicular');
        const rows = TICKETS.map(tk => {
          const badge = needsTripTicket && tk.kind === '24h' ? ` <small class="trip-ticket">${t('phone.tickets.forTrip')}</small>` : '';
          return `<label class="row"><span>${t(tk.label)}${badge}</span><button data-a="buy" data-v="${tk.kind}">${formatKc(tk.price)}</button></label>`;
        });
        this.render(t('phone.tickets.title'), `<p class="ticket-validity" tabindex="-1">${economy.ticketLabel()}</p>${trip}${rows.join('')}` +
          `<p class="phone-note">${t('phone.tickets.note')}</p>`);
        if (openingTickets && needsTripTicket && this.ctx.input.touchMode) {
          const body = this.el.querySelector<HTMLElement>('.phone-body')!;
          const row = body.querySelector('.trip-ticket')!.closest('.row')!;
          body.scrollTop += Math.max(0, row.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom);
        }
        return;
      }
      case 'buy': {
        const ticket = TICKETS.find(tk => tk.kind === v);
        if (!ticket) return;
        const forTrip = ticket.kind === '24h' && this.actions.tripTicket?.() && !economy.hasValidTicket('funicular');
        const compact = this.ctx.input.touchMode && matchMedia('(orientation: landscape) and (max-height: 500px)').matches;
        const bought = economy.buyTicket(ticket.kind);
        this.ticketReceipt = bought && (forTrip || compact) ? ticket : undefined;
        this.ticketProblem = bought ? undefined : this.ctx.hud.notices.list[0];
        this.act('tickets');
        if (this.ticketReceipt) {
          const target = this.el.querySelector<HTMLElement>(forTrip ? '[data-a="trip"]' : '.ticket-validity');
          target?.focus({ preventScroll: true });
          this.el.querySelector<HTMLElement>('.phone-body')!.scrollTop = 0;
        }
        return;
      }
      case 'photos': {
        const targets = photoPassLandmarks();
        const rows = targets.map((l) => `<div class="row ${this.photo.taken.has(l.id) ? 'done' : ''}"><span>${this.photo.taken.has(l.id) ? '✅' : '⬜'} ${l.name}</span><span>${formatKc(l.photo ?? 100)}</span></div>`).join('');
        return this.render(t('phone.photos.title', { done: photoPassDone(targets, this.photo.taken), total: targets.length }), `<p class="phone-lead">${t('phone.photos.hint', helpKeys(this.ctx.input.bindings))}</p>${rows}`);
      }
      case 'taxi': {
        const p = this.ctx.cityPos;
        const rows = taxiOffers(p, LANDMARKS)
          .map((r) => `<div class="row"><span>${escapeHtml(taxiDestination(r.landmark, getLanguage()))}<br><small>${taxiDistance(r.km)}</small></span><button data-a="ride" data-v="${r.landmark.id}">${formatKc(r.fare)}</button></div>`).join('');
        return this.render(t('phone.taxi.title'), `<p class="phone-lead">${t(modeRules[this.ctx.gameMode].taxiLicence ? 'phone.taxi.hintReal' : 'phone.taxi.hint', helpKeys(this.ctx.input.bindings))}</p>${rows}`);
      }
      case 'ride': { const lm = LANDMARKS.find((l) => l.id === v); if (lm) { this.toggle(false); this.taxi.ride(lm); } return; }
      case 'drone': this.toggle(false); return this.actions.drone();
      case 'map': {
        const mapButton = this.el.querySelector<HTMLElement>('button[data-a=map]') ?? undefined;
        const suspended = this.suspend(mapButton);
        this.actions.map(suspended ? () => { this.resume(); } : undefined);
        return;
      }
      case 'wallet':
        return this.render(t('phone.wallet.title'), `<p><b>${walletBalance(economy)}</b></p>` + economy.log.slice(0, 30).map((l) => `<div class="row"><span>${escapeHtml(l.t)} ${escapeHtml(l.key ? t(l.key) : l.label)}</span><span style="color:${l.amount < 0 ? 'var(--a11y-mission,#ff7a6b)' : 'var(--a11y-done,#8fe39a)'}">${l.amount > 0 ? '+' : ''}${formatKc(l.amount)}</span></div>`).join(''));
      case 'weather': {
        const c = this.city;
        if (!c) return;
        const w = c.weather, h = c.absHour, sun = c.sunRiseSet;
        const fc = w.forecast(Math.ceil(h / 3) * 3, 8, 3).map((f) => `<div class="row"><span>${String(Math.floor(f.hour) % 24).padStart(2, '0')}:00</span><span>${f.icon} ${weatherLabel(f.type)}</span><span>${f.temp} °C</span></div>`).join('');
        const real = w.sample;
        const strength = t(w.p.wind > 0.7 ? 'phone.weather.wind.strong' : w.p.wind > 0.35 ? 'phone.weather.wind.moderate' : 'phone.weather.wind.light');
        const details = real ? [
          t('phone.weather.windReal', { speed: fmtNum(real.wind), dir: t('phone.weather.dirs').split(',')[Math.round(real.dir / 45) % 8], gust: fmtNum(real.gust) }),
          ...(real.rain >= 0.05 ? [t('phone.weather.rain', { mm: fmtNum(real.rain, 1) })] : []),
          ...(real.snow >= 0.05 ? [t('phone.weather.snow', { cm: fmtNum(real.snow, 1) })] : []),
          ...(real.vis < 10000 ? [t('phone.weather.vis', { dist: fmtDist(real.vis) })] : []),
        ] : [t('phone.weather.wind', { wind: strength })];
        if (w.wet > 0.3 || w.snowCover <= 0.2) details.push(t(w.wet > 0.3 ? 'phone.weather.wet' : 'phone.weather.dry'));
        if (real && real.depth >= 1) details.push(t('phone.weather.depth', { cm: fmtNum(real.depth) }));
        else if (w.snowCover > 0.2) details.push(t('phone.weather.snowCover'));
        const note = real && w.real ? t('phone.weather.source', { time: formatHour(pragueClock(w.real.fetchedAt * 1000).seconds / 3600) }) : t(c.realWeather ? 'phone.weather.offline' : 'phone.weather.note');
        return this.render(t('phone.weather.title'), `<div style="text-align:center;margin:6px 0 10px"><div style="font-size:2.75rem">${w.icon}</div>
          <div style="font-size:1.375rem;font-weight:700">${Math.round(w.temp)} °C · ${w.label}</div>
          <div style="font-size:0.8125rem;color:var(--a11y-muted,#8a96a6)">${details.join(' · ')}<br>${t('phone.weather.sun', { rise: formatHour(sun.rise), set: formatHour(sun.set) })}</div></div>
          <h3 style="font-size:0.875rem;margin:8px 0 2px">${t('phone.weather.forecast')}</h3>${fc}
          <p class="phone-note">${note}</p>`);
      }
      case 'notices': {
        const { notices } = this.ctx.hud;
        const rows = this.news();
        notices.markSeen();
        return this.render(t('phone.app.notices'), rows ? `<ul class="phone-news">${rows}</ul>` : `<p>${t('phone.notices.none')}</p>`);
      }
      case 'help': {
        const keys = helpKeys(this.ctx.input.bindings);
        const god = this.ctx.gameMode === 'god' ? `<p>${t('god.help', keys)}</p>` : '';
        const ride = this.ctx.gameMode === 'ride' ? t('ride.phoneHelp') : '';
        const restore = rememberHelp(this.el);
        this.render(t('phone.help.title'), `<div class="phone-text">${ride}${helpContent(keys, this.ctx.input.touchMode)}${god}</div>`);
        restore();
        return;
      }
      case 'save': this.actions.save(); return;
      case 'sound': this.actions.sound(); this.home(); this.el.querySelector<HTMLElement>('[data-a="sound"]')?.focus(); return;
      case 'credits':
        return this.render(t('phone.credits.title'), `<div class="phone-text">${t('phone.credits.body', { authors: t('credits.authors') })}${this.transientSession ? '' : `<br><br><button class="secondary" data-a="reset">${t('phone.credits.reset')}</button>`}</div>`);
      // Mazání se ptá na vlastní obrazovce (ne přes confirm), aby šlo odpovědět i gamepadem; fokus má „nechat“.
      case 'reset':
        this.render(t('phone.credits.reset'), `<p>${t('phone.reset.confirm')}</p><div class="row phone-confirm"><button data-a="credits">${t('phone.reset.keep')}</button><button class="danger" data-a="resetYes">${t('phone.reset.yes')}</button></div>`);
        this.el.querySelector<HTMLElement>('.phone-confirm [data-a="credits"]')!.focus();
        return;
      case 'resetYes': this.actions.reset(); return this.act('credits');
      case 'settings': this.actions.settings?.(); return;
      default: {
        const app = this.extraApps.find((x) => x.id === a);
        if (app) {
          this.closeCurrentApp();
          const r = app.open();
          if (r && this.open && !this.suspended) { this.view = { app: app.id }; this.render(...r); }
          return;
        }
        for (const x of this.extraApps) {
          const r = x.act?.(a, v, { root: this.el, live });
          if (r) {
            if (this.open && !this.suspended) { this.view = { app: x.id }; this.render(...r); }
            return;
          }
        }
      }
    }
  }
}
