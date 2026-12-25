import { pragueOffset } from '../core/GameTime';
import type { GameCtx } from '../core/ctx';
import type { Interiors } from '../interiors/Interiors';
import type { Waypoint } from './Activities';
import type { PhoneApp } from '../ui/Phone';
import { t, fmtDate, fmtMoney } from '../i18n';
import { AREA, FLATS, monthsDue, nextAnniversary, PURCHASE, type FlatSave, type Flat } from './flatLogic';

export class Flats implements PhoneApp {
  readonly id = 'flats';
  readonly icon = '🏠';
  get label() { return t('flat.title'); }
  private home?: FlatSave;
  private pending?: { action: string; flat: Flat };
  private restoring = false;
  get property() { return FLATS.find(f => f.id === this.home?.id); }
  constructor(private ctx: GameCtx, private rooms: Interiors, private navigate: (w: Waypoint) => void,
    private reserve: (flat?: Flat) => void, private save: () => void, private dress: () => void, private manual: () => void) {}

  serialize(): FlatSave | undefined {
    return this.home && { ...this.home, inside: this.restoring || this.rooms.current?.type === 'flat' };
  }
  load(home?: FlatSave) { this.home = home && { ...home }; this.reserve(this.property); }
  private name(f: Flat) { return t(`flat.${f.id}`); }
  // Při obnově splatného nájmu zachová atomický zápis peněženky i informaci o pokoji.
  restoreRoom(wasInside: boolean) {
    this.restoring = wasInside;
    this.settle();
    if (wasInside) this.enter();
    this.restoring = false;
  }
  get checkoutMs() {
    const h = this.home, f = this.property;
    if (!h || !f || h.tenure !== 'rent' || !h.inside || this.ctx.player.godMode ||
        monthsDue(h, this.ctx.time.today) * AREA * f.rate <= this.ctx.economy.money) return;
    const local = nextAnniversary(h);
    return local - pragueOffset(local);
  }
  private enter() {
    const f = this.property;
    if (f && this.ctx.canTravel && (this.restoring || Math.hypot(f.x - this.ctx.player.pos.x, f.z - this.ctx.player.pos.z) < 2.2)) this.rooms.enter('flat', this.name(f), f.x, f.z, f.district);
  }
  offer() {
    const f = this.property;
    if (!f || !this.ctx.canTravel) return;
    const dist = Math.hypot(f.x - this.ctx.player.pos.x, f.z - this.ctx.player.pos.z);
    if (dist < 2.2) this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('places.enter', { name: this.name(f) }), action: () => this.enter() });
  }
  settle() {
    const h = this.home, f = this.property;
    if (!h || !f || h.tenure !== 'rent' || this.ctx.player.godMode) return;
    const n = monthsDue(h, this.ctx.time.today);
    if (!n) return;
    if (this.ctx.economy.spend(n * AREA * f.rate, this.name(f))) h.month += n;
    else { this.load(); this.ctx.hud.notify(t('flat.expired'), 'bad'); }
    this.save();
  }
  open(): [string, string] { this.pending = undefined; return this.refresh(); }
  refresh(): [string, string] {
    const btn = (a: string, f: Flat, label: string) => `<button data-a="flat-${a}" data-v="${f.id}">${label}</button>`;
    if (this.pending) {
      const { action, flat: f } = this.pending;
      const terms = action === 'flat-buy' ? t('flat.buy', { price: fmtMoney(PURCHASE) }) :
        action === 'flat-end' ? t('flat.end') : t('flat.terms', { price: fmtMoney(f.rate * AREA) });
      return [this.label, `<p><b>${this.name(f)}</b><br>${terms}</p>` +
        btn('confirm', f, t('flat.confirm')) + btn('cancel', f, t('phone.back'))];
    }
    return [this.label, FLATS.map(f => {
      const mine = this.home?.id === f.id;
      let html = `<p><b>${this.name(f)}</b><br>${t('flat.offer', { area: AREA, rent: fmtMoney(f.rate * AREA) })}<br>`;
      html += btn('map', f, t('lodging.map'));
      if (!this.home) html += btn('rent', f, t('flat.rent')) + btn('buy', f, t('flat.buy', { price: fmtMoney(PURCHASE) }));
      if (mine) {
        html += this.home!.tenure === 'owned' ? t('flat.owned') : t('flat.next', { date:
          fmtDate(new Date(nextAnniversary(this.home!)), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) });
        html += btn('park', f, t('flat.park'));
        if (this.rooms.current?.type === 'flat') html += btn('dress', f, t('ui.look')) + btn('save', f, t('menu.save'));
        else if (this.home?.tenure === 'rent') html += btn('end', f, t('flat.end'));
      }
      return html + '</p>';
    }).join('')];
  }
  act(a: string, id?: string): [string, string] | void {
    const f = FLATS.find(f => f.id === id);
    if (!a.startsWith('flat-') || !f) return;
    if (['flat-rent', 'flat-buy', 'flat-end'].includes(a)) {
      this.pending = { action: a, flat: f };
      return this.refresh();
    }
    if (a === 'flat-confirm') {
      if (this.pending?.flat !== f) return this.open();
      a = this.pending.action;
    }
    this.pending = undefined;
    const mine = this.home?.id === id;
    if (a === 'flat-map' || (mine && a === 'flat-park')) {
      this.navigate({ ...(a === 'flat-map' ? f : f.parking), get label() { return a === 'flat-map' ? t(`flat.${f.id}`) : t('flat.park'); } });
    } else if (mine && this.rooms.current?.type === 'flat') {
      if (a === 'flat-dress') this.dress();
      if (a === 'flat-save') this.manual();
    } else if (this.ctx.canTravel && !this.ctx.player.godMode) {
      if (mine && a === 'flat-end' && this.home?.tenure === 'rent') { this.load(); this.save(); }
      if (!this.home && (a === 'flat-buy' || a === 'flat-rent')) {
        const buy = a === 'flat-buy';
        if (this.ctx.economy.spend(buy ? PURCHASE : f.rate * AREA, this.name(f))) {
          const { y, m, d } = this.ctx.time.today;
          this.load({ id: f.id, tenure: buy ? 'owned' : 'rent', month: y * 12 + m - 1, day: d, inside: false });
          this.navigate({ ...f, get label() { return t(`flat.${f.id}`); } });
          this.save();
        } else this.ctx.hud.notify(t('places.noMoney'), 'bad');
      }
    }
    return this.open();
  }
}
