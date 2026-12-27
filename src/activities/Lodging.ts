import { pragueClock, pragueOffset } from '../core/GameTime';
import { hash01 } from '../core/util';
import type { GameCtx } from '../core/ctx';
import type { PhoneApp } from '../ui/Phone';
import type { Interiors } from '../interiors/Interiors';
import { buildLodgingRoom, buildTent, lodgingRoom, ROOM_KINDS } from '../interiors/lodgingRooms';
import { buildHotelRoom } from '../interiors/hotelRoom';
import type { Door, Places } from './Places';
import type { Waypoint } from './Activities';
import { fmtDate, fmtDist, fmtMoney, t } from '../i18n';
import { localApartmentOffers } from './lodgingDistricts';
import {
  apartmentCodes, arrivalDay, breakfastAvailable, calendarDay, campingSeason, canEnterApartment, checkout, checkoutReminder, DAY,
  extension, FLOOR_HEIGHT, GUEST_HOUSE_BREAKFAST,
  hours, lateCheckout, LODGING_KINDS, MAX_NIGHTS, nightlyRate, outlook, quote, readStay, receptionOpen, roomFloor, stars, stayActive,
  type LodgingKind, type Property, type Stay,
} from './lodgingLogic';

export class Lodging implements PhoneApp {
  readonly id = 'lodging';
  readonly icon = '🛏️';
  get label() { return t('phone.app.lodging'); }
  private nights = 1;
  private stay?: Stay;
  private tent?: ReturnType<typeof buildTent>;

  constructor(private ctx: GameCtx, private places: Places, private rooms: Interiors, private navigate: (w: Waypoint) => void,
    private onBreakfast: () => void) {
    places.reception = d => this.receive(d);
    // i pobyt z dřív uložené hry má vchod tam, kde teď dveře stojí (navigace, samostatný život, odchod)
    places.onDoorMoved?.push((_from, d) => { if (d.lodging && this.stay?.id === d.lodging.id) this.stay.entrance = { x: d.x, z: d.z }; });
    ctx.time.onHour.push(hour => {
      const s = this.stay;
      if (s && checkoutReminder(s, this.day, hour)) ctx.hud.notify(t(this.extension(s)?.state === 'offer' ? 'lodging.checkoutSoon' : 'lodging.checkoutToday', { hour: hours(s.kind).out }));
    });
    for (const kind of ROOM_KINDS) rooms.custom.set(lodgingRoom(kind), (_name, exit) =>
      buildLodgingRoom(kind, () => rooms.onSleep?.(), kind === 'guest_house' ? () => this.breakfast() : undefined, () => void exit(), () => rooms.onDress?.()));
    for (const rating of [2, 3, 4, 5] as const) rooms.custom.set(lodgingRoom('hotel', rating), (_name, exit) =>
      buildHotelRoom(rating, () => rooms.onSleep?.(), () => void exit(), () => rooms.onDress?.()));
  }

  private get day() {
    const { y, m, d } = this.ctx.time.today;
    return calendarDay(y, m, d);
  }

  private arrival(kind: LodgingKind) { return arrivalDay(this.day, this.ctx.time.seconds, kind); }

  private get active() {
    const s = this.stay;
    return s && stayActive(s, this.day, this.ctx.time.seconds) ? s : undefined;
  }

  /** Pobyt po zmeškaném odjezdu, dokud jde doplatit další noc. */
  private get late() {
    const s = this.stay;
    return s && lateCheckout(s, this.day, this.ctx.time.seconds) ? s : undefined;
  }

  /** Hláška při propadlém klíči; když to jde, poradí doplatit další noc. */
  get expiredText() {
    const s = this.late;
    return s && this.extension(s)?.state === 'offer' ? t('lodging.expiredLate', { hour: hours(s.kind).from }) : t('lodging.expired');
  }

  get inRoom() {
    const type = this.rooms.current?.type;
    return type === 'hotel' || type?.startsWith('lodging:hotel:') === true || ROOM_KINDS.some(k => type === lodgingRoom(k));
  }

  serialize() {
    const s = this.active;
    return s && { ...s, v: 2, inside: this.inRoom };
  }

  /** Kalendářní odjezd v Praze převedený na okamžik včetně letního času. */
  get checkoutMs() {
    const s = this.stay;
    if (!s?.paid) return undefined;
    const local = checkout(s.day, s.nights, s.kind) * 1000;
    return local - pragueOffset(local);
  }

  restoreRoom(raw: unknown) {
    const s = this.active;
    if (!s?.paid || !readStay(raw)?.inside) return;
    const d = this.places.doors.find(d => d.lodging?.id === s.id);
    const kind = s.kind ?? d?.lodging?.kind;
    const entrance = d ?? s.entrance;
    if (!kind || !entrance || kind === 'camp_site' || (kind === 'apartment' && !canEnterApartment(s, this.day, this.ctx.time.seconds))) return;
    this.enter({ id: s.id, kind, ...(kind === 'hotel' && { stars: d?.lodging?.stars ?? s.hotelStars ?? stars(s.id) }) }, entrance);
  }

  /** Samostatný život došel k zaplacenému noclehu a jde dovnitř. */
  enterHome() { this.restoreRoom({ ...this.serialize(), inside: true }); }

  load(raw: unknown) {
    const s = readStay(raw);
    if (!s) { this.stay = undefined; return; }
    const d = this.places.doors.find(d => d.lodging?.id === s.id);
    const kind = s.kind ?? d?.lodging?.kind;
    this.stay = { id: s.id, day: s.day, nights: s.nights, paid: s.paid, breakfastDay: s.breakfastDay,
      kind, entrance: d ? { x: d.x, z: d.z } : s.entrance,
      hotelStars: s.hotelStars ?? (kind === 'hotel' ? d?.lodging?.stars ?? stars(s.id) : undefined) };
  }

  private enter(p: Property, at: Pick<Door, 'x' | 'z' | 'seed' | 'footprint'> | { x: number; z: number }) {
    const seed = 'seed' in at ? at.seed : 1 + Math.floor(hash01(p.id) * 1e6);
    // Značka pro navigaci může být ve zdi. Při obnově už Game.start postavil hráče
    // na poslední venkovní místo ze save, i když dveře nejsou načtené.
    const { pos: { x, y, z }, heading } = this.ctx.player;
    const from = { x, z, heightHint: y, heading: heading + Math.PI };
    const rating = p.stars ?? stars(p.id);
    const out = outlook(from.heading, h => this.ctx.collision.rayDistance(x, z, x + Math.sin(h) * 60, z + Math.cos(h) * 60, y + 2));
    const roof = p.kind === 'hotel' ? this.ctx.collision.buildingSurfaceNear(at.x, at.z, 4) : undefined;
    const lift = roof === undefined ? 0 : roomFloor(rating, roof - this.ctx.terrain.heightAt(at.x, at.z)) * FLOOR_HEIGHT;
    this.rooms.enter(lodgingRoom(p.kind, rating), this.name(p), at.x, at.z, seed, 'footprint' in at ? at.footprint : undefined,
      { visit: { from }, cityView: { x, z, y, heading: out, lift } });
  }

  private name(p: Property) {
    if (p.kind !== 'hotel') return t(`lodging.${p.kind}`);
    const category = t('lodging.hotel', { stars: '★'.repeat(p.stars ?? stars(p.id)) });
    return p.starsSource === 'estimate' ? `${category} · ${t('lodging.ratingEstimate')}` : category;
  }
  private departure(day: number, nights: number) {
    return fmtDate(new Date((day + nights) * DAY * 1000), { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  }
  private hoursText(kind?: LodgingKind) {
    return t(kind === 'apartment' ? 'lodging.apartmentHours' : kind === 'camp_site' ? 'lodging.campHours'
      : kind === 'guest_house' ? 'lodging.guestHours' : 'lodging.hours');
  }
  private keyText(s: Stay) {
    const date = this.departure(s.day, s.nights);
    return s.kind === 'apartment' ? t('lodging.code', { code: apartmentCodes(s)[0], date }) :
      t(s.kind === 'camp_site' ? 'lodging.pitchUntil' : 'lodging.key', { date });
  }

  /** Ubytování zaplaceného pobytu i bez načtených dveří. */
  private stayProperty(s: Stay): Property | undefined {
    const loaded = this.places.doors.find(d => d.lodging?.id === s.id)?.lodging;
    if (loaded || !s.kind) return loaded;
    return { id: s.id, kind: s.kind, ...(s.kind === 'hotel' && { stars: s.hotelStars ?? stars(s.id) }) };
  }

  private extension(s: Stay) {
    const p = this.stayProperty(s);
    return p && extension(p, s, this.day, this.ctx.time.seconds);
  }

  /** Další noc se platí hned v telefonu; kód apartmánu i klíč zůstávají stejné. */
  private extend(id: number) {
    const s = this.active ?? this.late, p = s && this.stayProperty(s), more = s && this.extension(s);
    if (!s || !p || s.id !== id || more?.state !== 'offer') return;
    if (!this.ctx.economy.spend(more.total, this.name(p))) { this.ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
    s.nights = more.nights;
    this.ctx.hud.notify(t('lodging.extended', { key: this.keyText(s) }), 'good');
  }

  open(): [string, string] {
    const { x, z } = this.ctx.cityPos, s = this.active;
    const offers = this.places.doors.flatMap(d => {
      const p = d.lodging;
      if (!p || (p.kind === 'camp_site' && p.id !== s?.id && !campingSeason(this.day))) return [];
      return [{ p, x: d.x, z: d.z, dist: Math.hypot(d.x - x, d.z - z) }];
    }).sort((a, b) => a.dist - b.dist || a.p.id - b.p.id);
    const btn = (a: string, v: number, text: string) => `<button data-a="lodging-${a}" data-v="${v}">${text}</button>`;
    const available = (p: Property) => quote(p, this.arrival(p.kind), this.nights).available;
    const supply = localApartmentOffers(offers, x, z, available);
    const rows = supply.source === 'default' ? offers.slice(0, 12) : [
      ...supply.apartments,
      ...offers.filter(({ p }) => p.kind !== 'apartment').slice(0, 12 - supply.apartments.length),
    ];
    // I mezi hotely v centru nabídni nejbližší levné lůžko a další druhy.
    for (const kind of LODGING_KINDS) {
      if (kind === 'apartment' && supply.source !== 'default') continue;
      const o = offers.find(o => o.p.kind === kind && available(o.p)) ?? offers.find(o => o.p.kind === kind);
      if (o && !rows.includes(o)) rows.push(o);
    }
    const selected = offers.find(o => o.p.id === s?.id);
    if (selected && !rows.includes(selected)) rows.unshift(selected);
    let html = '';
    const late = this.late, lateOffer = late && this.extension(late);
    if (late && lateOffer?.state === 'offer') html += `<p data-lodging-extend="late">${t('lodging.expiredLate', { hour: hours(late.kind).from })}<br>${
      t('lodging.extendPrice', { total: fmtMoney(lateOffer.total), fee: fmtMoney(lateOffer.fee) })}<br>${btn('extend', late.id, t('lodging.extend'))}</p>`;
    if (s) {
      html += `<p>${s.paid ? this.keyText(s) : t('lodging.reserved', { arrival: this.departure(s.day, 0), date: this.departure(s.day, s.nights) })}`;
      const d = s.entrance;
      if (!selected && d) html += ` ${btn('map', s.id, t('lodging.map'))}`;
      html += '</p>';
      const more = this.extension(s);
      if (more) html += `<p data-lodging-extend="${more.state}">${more.state === 'offer'
        ? `${t('lodging.extendPrice', { total: fmtMoney(more.total), fee: fmtMoney(more.fee) })}<br>${btn('extend', s.id, t('lodging.extend'))}`
        : t(more.state === 'limit' ? 'lodging.extendLimit' : more.state === 'full' ? 'lodging.extendFull' : 'lodging.season', { n: MAX_NIGHTS })}</p>`;
    }
    html += `<p>${t('lodging.nights', { n: this.nights })} ${btn('nights', Math.max(1, this.nights - 1), '−')} ${btn('nights', Math.min(MAX_NIGHTS, this.nights + 1), '+')}</p>`;
    if (rows.length) {
      const note = supply.source === 'default' ? t('lodging.standardSupply')
        : t('lodging.districtSupply', { district: t(supply.district.label) });
      html += `<p data-lodging-supply="${supply.source}"><small>${note}</small></p>`;
    }
    for (const { p, dist } of rows) {
      const day = s?.id === p.id ? s.day : this.arrival(p.kind);
      const q = quote(p, day, s?.id === p.id ? s.nights : this.nights);
      html += `<p data-lodging-kind="${p.kind}"><b>${this.name(p)}</b> · ${fmtDist(dist)}<br>${this.hoursText(p.kind)} ${t('lodging.arrivalDate', { date: this.departure(day, 0) })}<br>
        ${t('lodging.night', { price: fmtMoney(nightlyRate(p.kind, p.stars ?? stars(p.id), day)) })}<br>${t('lodging.price', { total: fmtMoney(q.total), fee: fmtMoney(q.fee) })}<br>
        ${btn('map', p.id, t('lodging.map'))} ${s?.id === p.id ? t(s.paid ? 'lodging.paid' : 'lodging.held') :
          !q.available ? t(q.inSeason ? 'lodging.full' : 'lodging.season') :
            !s?.paid ? btn('book', p.id, t(p.kind === 'apartment' ? 'lodging.bookCode' : 'lodging.book')) : ''}</p>`;
    }
    return [this.label, html + (rows.length ? '' : t('lodging.empty'))];
  }

  act(a: string, value?: string): [string, string] | void {
    if (!a.startsWith('lodging-')) return;
    const n = Number(value);
    if (a === 'lodging-nights' && Number.isInteger(n) && n >= 1 && n <= MAX_NIGHTS) this.nights = n;
    const d = this.places.doors.find(d => d.lodging?.id === n);
    if (a === 'lodging-book' && d?.lodging) {
      const p = d.lodging, day = this.arrival(p.kind), q = quote(p, day, this.nights);
      if (this.active?.paid || !q.available) return this.open();
      const paid = p.kind === 'apartment';
      if (paid && !this.ctx.economy.spend(q.total, this.name(p))) {
        this.ctx.hud.notify(t('places.noMoney'), 'bad');
        return this.open();
      }
      this.stay = { id: n, kind: p.kind, entrance: { x: d.x, z: d.z }, day, nights: this.nights, paid,
        hotelStars: p.kind === 'hotel' ? p.stars ?? stars(p.id) : undefined };
      this.navigate({ x: d.x, z: d.z, label: this.name(p) });
    } else if (a === 'lodging-extend') {
      this.extend(n);
    } else if (a === 'lodging-map') {
      const s = this.active;
      const at = d ?? (s?.id === n ? s.entrance : undefined);
      if (at) this.navigate({ x: at.x, z: at.z, label: d?.lodging ? this.name(d.lodging) : t('lodging.title') });
    }
    return this.open();
  }

  get hasKey() {
    const s = this.active;
    return !!s?.paid && (s.kind !== 'apartment' || canEnterApartment(s, this.day, this.ctx.time.seconds));
  }

  private atDoor(d: Door) {
    const { player, canTravel } = this.ctx;
    return canTravel && !player.swimming && Math.hypot(player.pos.x - d.x, player.pos.z - d.z) < 2.2;
  }

  receive(d: Door) {
    const p = d.lodging, ctx = this.ctx;
    if (!p || !this.atDoor(d)) return;
    const name = this.name(p), s = this.active;
    if (p.kind === 'apartment') {
      if (!s || s.id !== p.id) { ctx.hud.notify(t('lodging.bookByPhone')); return; }
      if (!canEnterApartment(s, this.day, ctx.time.seconds)) { ctx.hud.notify(this.hoursText(p.kind)); return; }
      const codes = apartmentCodes(s);
      // Nabídka funkcí HUD funguje stejně myší, klávesnicí i dotykem.
      codes.sort((a, b) => a.localeCompare(b));
      const pin = apartmentCodes(s)[0];
      ctx.hud.dialog(name, t('lodging.chooseCode'), codes.map(code => ({ label: code, action: () => {
        if (!this.atDoor(d) || this.active !== s || !this.hasKey) return;
        if (code === pin) this.enter(p, d);
        else ctx.hud.notify(t('lodging.wrongCode'), 'bad');
      } })));
      return;
    }
    if (s?.paid && s.id === p.id) {
      if (p.kind === 'camp_site') this.rooms.onSleep?.();
      else this.enter(p, d);
      return;
    }
    const day = this.day;
    const nights = s?.id === p.id && s.day === day ? s.nights : 1;
    const q = quote(p, day, nights);
    if (s?.paid || (s?.id === p.id && s.day > day) || !q.available || !receptionOpen(ctx.time.seconds, p.kind)) {
      ctx.hud.notify(t(s?.paid ? 'lodging.other' : s?.id === p.id && s.day > day ? 'lodging.tomorrow'
        : !q.inSeason ? 'lodging.season' : !q.available ? 'lodging.full' : 'lodging.checkTime'));
      return;
    }
    const paid: Stay = { id: p.id, kind: p.kind, entrance: { x: d.x, z: d.z }, day, nights, paid: true,
      hotelStars: p.kind === 'hotel' ? p.stars ?? stars(p.id) : undefined };
    ctx.hud.dialog(name, t('lodging.price', { total: fmtMoney(q.total), fee: fmtMoney(q.fee) }) + '<br>' +
      this.keyText(paid), [{ label: t(p.kind === 'camp_site' ? 'lodging.payPitch' : 'lodging.pay'), action: () => {
      if (!this.atDoor(d) || day !== this.day || !receptionOpen(ctx.time.seconds, p.kind) || this.active !== s) return;
      if (!ctx.economy.spend(q.total, name)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
      // za otevřeného dialogu se vstup mohl posunout
      const door = this.places.doors.find(q => q.lodging?.id === p.id) ?? d;
      this.stay = { ...paid, entrance: { x: door.x, z: door.z } };
      if (p.kind === 'camp_site') ctx.hud.notify(t('lodging.pitchReady'));
      else this.enter(p, d);
    } }]);
  }

  private breakfast() {
    const s = this.active;
    if (!s || !breakfastAvailable(s, this.day, this.ctx.time.seconds)) {
      this.ctx.hud.notify(t('lodging.breakfastHours'));
      return;
    }
    s.breakfastDay = this.day;
    this.onBreakfast();
    this.ctx.hud.notify(t('lodging.breakfastDone'), 'good');
  }

  /** Jediný sloučený stan v nejbližším načteném kempu, bez stínového průchodu. */
  updateOutdoor() {
    const { x, z } = this.ctx.cityPos;
    let site: Door | undefined, nearest = 90 * 90;
    for (const d of this.places.campDoors) {
      const dist = (d.x - x) ** 2 + (d.z - z) ** 2;
      if (dist < nearest) { site = d; nearest = dist; }
    }
    if (!site || this.ctx.camera.position.y - this.ctx.terrain.heightAt(x, z) > 90 ||
      (!campingSeason(this.day) && !(this.active?.paid && this.active.id === site.lodging?.id))) {
      if (this.tent) this.tent.visible = false;
      return;
    }
    if (!this.tent) { this.tent = buildTent(); this.ctx.scene.add(this.tent); }
    const tz = site.z - 1.65;
    this.tent.position.set(site.x, this.ctx.terrain.heightAt(site.x, tz) - .04, tz);
    this.tent.visible = true;
  }
}
