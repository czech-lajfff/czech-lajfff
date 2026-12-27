import type { Unseen } from '../vehicles/eventParking';
import type { GameCtx } from '../core/ctx';
import { t, fmtDist, fmtMoney } from '../i18n';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { isOwnBody, PRICES, type OwnBody, type OwnCarSave } from '../vehicles/ownCar';
import { parkingZone, type Zone, parkingDue, HOUR_PRICE, NOTICE, ensureParkingZones, parkingZonesReady } from '../vehicles/ownParking';
import { slotKey } from '../vehicles/StreetParking';
import type { PhoneApp } from './Phone';
import type { Maps } from './Maps';

export class OwnCarApp implements PhoneApp {
  readonly id = 'ownCar';
  readonly icon = '🚘';
  get label() { return t('own.title'); }
  private selected?: OwnBody;
  private vehicle?: Vehicle;
  private listed = false;
  private zone?: Zone;
  private since?: number;
  private ticket = false;
  private freeParking?: 'relocated' | 'stranded';
  /** Původní uložený záznam, dokud se zóny nenačtou a nepoužijí; chrání sinceAbs a ticket při autosave. */
  private loadedParking?: OwnCarSave;
  /** Začátek parkování čekající na zóny; zachová se i v meziuložení před dokončením načtení. */
  private pendingSince?: number;
  /** Generace parkovací operace; každý vstup, výstup nebo jiný vůz zneplatní starší sliby zón. */
  private parkingStep = 0;
  private pendingZones?: { step: number; run: () => void };
  private get now() { return this.ctx.time.abs; }

  get car(): Vehicle | undefined { return this.vehicle; }
  /** vůz je zapsaný v evidenci vozidel taxislužby a nese nálepku; platí jen pro tenhle vůz */
  get taxi(): boolean { return this.listed && !!this.vehicle; }
  set taxi(on: boolean) {
    this.listed = on;
    if (this.vehicle) this.vehicle.taxiSticker = on;
  }

  constructor(private ctx: GameCtx, private fleet: VehicleManager, private maps: Maps, private save: () => void) {
    fleet.onExit.push(v => {
      if (v !== this.vehicle) return;
      this.freeParking = undefined;
      const step = ++this.parkingStep;
      this.pendingZones = undefined;
      this.loadedParking = undefined;
      this.pendingSince = undefined;
      if (v.occupied) {
        this.vehicle = undefined; this.zone = undefined; this.since = undefined; this.ticket = false;
        this.save();
        return;
      } // potopený vůz
      v.slot = slotKey(v.pos.x, v.pos.z);
      this.fleet.version++; // StreetParking uvolní původní místo.
      const at = this.now, x = v.pos.x, z = v.pos.z;
      this.zone = undefined; this.since = undefined; this.ticket = false;
      if (parkingZonesReady()) {
        this.park(v, at, x, z);
        if (this.since !== undefined) ctx.hud.notify(this.zoneLabel());
        this.save();
        return;
      }
      this.pendingSince = at;
      this.save();
      this.afterZones(step, () => {
        if (this.vehicle !== v || this.fleet.current === v) return;
        this.pendingSince = undefined;
        this.park(v, at, x, z);
        if (this.since !== undefined) ctx.hud.notify(this.zoneLabel());
        this.save();
      });
    });
    fleet.onEnter.push(v => {
      if (v !== this.vehicle) return;
      this.freeParking = undefined;
      if (this.since !== undefined && this.zone && parkingDue(this.since, this.now, this.ticket, this.zone)) {
        ctx.economy.spend(NOTICE, t('own.notice'), true);
        ctx.hud.notify(t('own.fined', { fine: fmtMoney(NOTICE) }), 'bad');
      }
      this.parkingStep++;
      this.pendingZones = undefined;
      this.loadedParking = undefined;
      this.pendingSince = undefined;
      this.zone = undefined; this.since = undefined; this.ticket = false;
      this.save();
    });
  }
  /** Stání v uzavírce i po přesunu je bezplatné až do dalšího vyjetí, včetně načtení uložené polohy. */
  relocate(unseen: Unseen): void {
    if (!this.vehicle) return;
    const moved = this.fleet.relocateParked(this.vehicle, unseen);
    if (!moved && (this.freeParking === 'stranded' || this.fleet.strandedCar !== this.vehicle)) return;
    this.parkingStep++;
    this.pendingZones = undefined;
    this.pendingSince = undefined;
    this.loadedParking = undefined;
    this.zone = undefined; this.since = undefined; this.ticket = false;
    this.freeParking = moved ? 'relocated' : 'stranded';
    if (moved) this.ctx.hud.notify(t('own.relocated'));
    this.save();
  }

  private park(v: Vehicle, at = this.now, x = v.pos.x, z = v.pos.z) {
    this.zone = parkingZone(x, z);
    this.since = this.zone ? at : undefined;
    this.ticket = false;
  }
  private applySaved(s: OwnCarSave) {
    if (this.since !== undefined && s.sinceAbs !== undefined) {
      this.since = Math.min(this.now, s.sinceAbs);
      this.ticket = s.ticket;
    }
  }
  private afterZones(step: number, run: () => void) {
    const pending = { step, run };
    this.pendingZones = pending;
    const flush = () => {
      if (this.pendingZones !== pending || step !== this.parkingStep) return;
      this.pendingZones = undefined;
      run();
    };
    void ensureParkingZones().then(flush).catch(() => {});
  }
  private flushZones() {
    const pending = this.pendingZones;
    if (!pending || !parkingZonesReady() || pending.step !== this.parkingStep) return;
    this.pendingZones = undefined;
    pending.run();
  }
  private zoneLabel() {
    const zone = this.zone!;
    return t(zone === 'blue' ? 'own.zone' : 'own.mixed', { price: fmtMoney(HOUR_PRICE[zone]), fine: fmtMoney(NOTICE) });
  }
  serialize(): OwnCarSave | undefined {
    const taxi = this.taxi ? { taxi: true as const } : {};
    if (this.loadedParking) return { ...this.loadedParking, ...taxi };
    const v = this.vehicle, body = v?.carSpec?.body;
    if (!v || !isOwnBody(body)) return;
    return { body, x: v.pos.x, z: v.pos.z, y: v.pos.y, h: v.heading, tunnelId: v.bore?.id,
      sinceAbs: this.since ?? this.pendingSince, ticket: this.ticket, ...(this.freeParking ? { [this.freeParking]: true } : {}), ...taxi };
  }
  private addOwnVehicle(body: OwnBody, x: number, z: number, h: number, y?: number): Vehicle {
    const v = new Vehicle(body === 'van' ? 'van' : 'car', x, z, h, '#307ba0', true, body);
    v.owned = v.paid = true;
    v.slot = slotKey(x, z);
    this.fleet.addVehicle(v, y);
    return v;
  }
  private spawn(body: OwnBody, x: number, z: number, h: number, y?: number) {
    const step = ++this.parkingStep;
    this.pendingZones = undefined;
    this.loadedParking = undefined;
    this.pendingSince = undefined;
    this.zone = undefined; this.since = undefined; this.ticket = false;
    this.freeParking = undefined;
    const v = this.addOwnVehicle(body, x, z, h, y);
    this.vehicle = v;
    this.taxi = false;
    const at = this.now;
    if (parkingZonesReady()) {
      this.park(v, at);
      return;
    }
    this.afterZones(step, () => {
      if (this.vehicle !== v || this.fleet.current === v) return;
      this.park(v, at);
    });
  }
  load(s?: OwnCarSave) {
    if (!s || !this.ctx.world.has(s.x, s.z)) return; // mimo podrobné město nemá vůz kde stát
    const step = ++this.parkingStep;
    this.pendingZones = undefined;
    this.pendingSince = undefined;
    this.zone = undefined; this.since = undefined; this.ticket = false;
    const v = this.addOwnVehicle(s.body, s.x, s.z, s.h, s.tunnelId === undefined ? s.y : undefined);
    this.vehicle = v;
    this.taxi = s.taxi === true;
    this.freeParking = s.relocated ? 'relocated' : s.stranded ? 'stranded' : undefined;
    if (this.freeParking) { this.loadedParking = undefined; return v; }
    this.loadedParking = s;
    if (parkingZonesReady()) {
      this.park(v);
      this.applySaved(s);
      this.loadedParking = undefined;
    } else {
      this.afterZones(step, () => {
        if (this.vehicle !== v || this.fleet.current === v) return;
        this.park(v);
        this.applySaved(s);
        this.loadedParking = undefined;
      });
    }
    return this.vehicle;
  }
  private parkingInfo(): string {
    if (this.vehicle && this.fleet.strandedCar === this.vehicle) return `<p>${t('own.stranded')}</p>`;
    if (this.since === undefined || !this.zone) return '';
    const due = parkingDue(this.since, this.now, this.ticket, this.zone);
    const status = due ? t(this.ticket ? 'own.expired' : 'own.notice')
      : this.ticket ? t('own.ticket') : `<button data-a="ownPay">${t('own.pay')}</button>`;
    return `<p>${this.zoneLabel()}</p><p>${status}</p>`;
  }
  open(): [string, string] {
    this.selected = undefined;
    if (parkingZonesReady()) this.flushZones();
    else void ensureParkingZones().then(() => this.flushZones()).catch(() => {});
    return this.refresh();
  }
  refresh(): [string, string] {
    if (this.selected) {
      const body = this.selected;
      return [this.label, `<p>${t('own.confirm', { body: t(`own.${body}`), price: fmtMoney(PRICES[body]) })}</p>
        <button data-a="ownConfirm">${t('own.accept')}</button> <button data-a="ownCancel">${t('own.cancel')}</button>`];
    }
    const s = this.serialize();
    if (!s) return [this.label, '<p>' + t('own.shop') + '</p>' + Object.entries(PRICES).map(([body,price]) =>
      `<p><button data-a="ownBuy" data-v="${body}">${t('own.buy', { body: t(`own.${body as OwnBody}`), price: fmtMoney(price) })}</button></p>`).join('')];
    const p = this.ctx.cityPos;
    return [this.label, `<h3>${t(`own.${s.body}`)}</h3><p>${t('own.distance', { distance: fmtDist(Math.hypot(p.x-s.x,p.z-s.z)) })}</p>
      <button data-a="ownLocate">${t('own.locate')}</button><p>${t('own.papers')}</p>${this.parkingInfo()}`];
  }
  act(action: string, value?: string): [string,string] | undefined {
    if (action === 'ownBuy' && !this.vehicle && isOwnBody(value)) {
      this.selected = value;
      return this.refresh();
    }
    if (action === 'ownCancel') return this.open();
    if (!['ownConfirm','ownPay','ownLocate'].includes(action)) return;
    if (action === 'ownLocate' && this.vehicle) {
      const {x,z} = this.vehicle.pos;
      this.maps.waypoint = { x, z, get label() { return t('own.title'); } };
      this.ctx.hud.notify(t('own.marked'));
    } else if (action === 'ownConfirm' && !this.vehicle && this.selected) {
      const value = this.selected;
      this.selected = undefined;
      const spot = this.ctx.canTravel && !this.ctx.player.godMode && this.fleet.deliverySpot();
      if (!spot) this.ctx.hud.notify(t('own.noSpot'), 'bad');
      else if (!this.ctx.economy.spend(PRICES[value], this.label)) this.ctx.hud.notify(t('veh.noMoney'), 'bad');
      else { this.spawn(value, spot.x, spot.z, spot.h, spot.y); this.save(); }
    } else if (action === 'ownPay' && this.ctx.canTravel && this.since !== undefined && !this.ticket && !parkingDue(this.since, this.now, false, this.zone)) {
      if (this.ctx.economy.spend(HOUR_PRICE[this.zone!], t('own.pay'))) { this.ticket = true; this.save(); }
      else this.ctx.hud.notify(t('veh.noMoney'), 'bad');
    }
    return this.open();
  }
}
