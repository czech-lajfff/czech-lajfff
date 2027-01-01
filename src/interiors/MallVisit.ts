import { isOpenAt, hhmm, type Hours } from '../attractions/calendar';
import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { toLocal } from '../geo/proj';
import { t } from '../i18n';
import type { PlacedPerson } from '../people/PlacePeople';
import type { InteriorSpot, Interiors } from './Interiors';
import { ESC_X, EXIT, LANDING, LIFT, MALL, MALL_ENTRANCE, RAMP_NORTH, RAMP_SOUTH, SHOPS, UPPER_Y, yOf,
  type MallFloor, type MallShop } from './mallLayout';
import { buildMallModel } from './mallModel';
import { mallChristmas, mallVisitors } from './mallSchedule';
import { passageHours } from './mallOpening';

const [doorX, doorZ] = toLocal(...MALL_ENTRANCE);
const DOOR_RADIUS = 3.6;
const RIDE_SECONDS = 8.5;
const STEP_RATE = (LANDING[0] - LANDING[1]) / ((RAMP_SOUTH - RAMP_NORTH) * RIDE_SECONDS);
type Exit = (to?: { x: number; z: number; heading: number }) => Promise<void>;
type Visit = {
  doorway: { x: number; z: number };
  model: ReturnType<typeof buildMallModel>;
  exit: Exit;
  visitors: PlacedPerson[];
  closing: boolean;
  ride: { from: MallFloor; elapsed: number } | null;
  phase: number;
  lastDate?: Date;
  lastHour?: number;
  hours: Hours | null;
  warned: boolean;
};

export class MallVisit {
  private visit: Visit | null = null;
  private doorway = { x: doorX, z: doorZ };
  private doorDate?: Date;
  private doorHours: Hours | null = null;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private ctx: GameCtx, private rooms: Interiors, private busy: () => boolean,
    private realLife: () => boolean, private save: () => void, private onPurchase: () => void, private reducedMotionSetting: () => boolean) {
    rooms.custom.set(MALL, (_name, exit) => this.build(exit));
  }

  update(dt: number): void {
    const { ctx } = this, visit = this.visit;
    if (visit && this.rooms.scene === visit.model.scene) {
      this.updateInside(visit, dt);
      return;
    }
    // Po odchodu Interiors uvolní geometrie a postavy; atlas a instanční atribut patří této návštěvě.
    // Mezi přípravou scény a zatmívačkou ještě rooms.scene není nastavená.
    if (visit && !this.busy()) {
      visit.model.dispose();
      this.visit = null;
    }
    if (!ctx.canTravel) return;
    const dist = Math.hypot(ctx.player.pos.x - doorX, ctx.player.pos.z - doorZ);
    if (dist >= DOOR_RADIUS || !ctx.world.isAreaLoaded(doorX, doorZ, 5)) return;
    if (this.doorDate !== ctx.time.date) {
      this.doorDate = ctx.time.date;
      this.doorHours = passageHours(ctx.time.today);
    }
    const name = t('mall.name');
    const closed = () => this.realLife() && !isOpenAt(this.doorHours, ctx.time.hours);
    const closedLabel = () => this.doorHours
      ? t('mall.closedHours', { from: hhmm(this.doorHours.open), to: hhmm(this.doorHours.close) })
      : t('mall.closedHoliday');
    ctx.offerInteraction({
      key: 'KeyE', dist, label: closed() ? closedLabel() : t('places.enter', { name }),
      action: () => {
        if (!ctx.canTravel || Math.hypot(ctx.player.pos.x - doorX, ctx.player.pos.z - doorZ) >= DOOR_RADIUS) return;
        if (closed()) { ctx.hud.notify(closedLabel()); return; }
        const doorway = ctx.collision.freeSpot(doorX, doorZ, .45, DOOR_RADIUS);
        if (!doorway) { ctx.hud.notify(t('mall.noAccess')); return; }
        this.doorway = doorway;
        this.rooms.enter(MALL, name, doorway.x, doorway.z, 203);
      },
    });
  }

  private build(exit: Exit) {
    const model = buildMallModel();
    model.setChristmas(mallChristmas(this.ctx.time.today));
    const visit: Visit = {
      model, exit, doorway: this.doorway, visitors: [], closing: false, ride: null, phase: 0,
      hours: passageHours(this.ctx.time.today), warned: false,
    };
    this.visit = visit;
    const crowd = this.rooms.crowd;
    if (crowd) {
      crowd.clear();
      model.scene.add(crowd.people.mesh);
      for (const [i, shop] of SHOPS.entries()) {
        if (!shop.product) continue;
        crowd.group.spawn({ seed: 647 + i, y: yOf(shop.floor), x: shop.side * 13.55, z: shop.z,
          heading: -shop.side * Math.PI / 2, uniform: 0x3c656a });
      }
      this.updateVisitors(visit);
    }
    const spots: InteriorSpot[] = [];
    const spot = (floor: MallFloor, x: number, z: number, label: () => string, act: () => void, radius = 1.65) => {
      const available = () => this.rooms.scene === model.scene && model.collision.floor === floor
        && !this.busy() && !visit.closing && !visit.ride && this.ctx.player.mode === 'foot';
      spots.push({
        x, z, radius, label, available,
        action: () => {
          if (available() && Math.hypot(x - this.ctx.player.pos.x, z - this.ctx.player.pos.z) < radius) act();
        },
      });
    };
    spot(0, EXIT.x, EXIT.z, () => t('interior.leave'), () => this.leave(visit));
    for (const f of [0, 1] as const) {
      const next = f === 0 ? 1 : 0;
      spot(f, LIFT.x, LIFT.z, () => t(f === 0 ? 'mall.liftUp' : 'mall.liftDown'), () => {
        void this.ctx.fade(() => {
          if (this.rooms.scene === model.scene) this.arrive(visit, next, LIFT.x, LIFT.z, 0);
        });
      });
      spot(f, ESC_X[f], LANDING[f], () => t(f === 0 ? 'mall.escalatorUp' : 'mall.escalatorDown'), () => this.takeEscalator(visit, f));
    }
    for (const shop of SHOPS) {
      if (shop.product) spot(shop.floor, shop.side * 11.35, shop.z, () => t('mall.order', { shop: t(shop.key) }), () => this.counter(visit, shop));
    }
    return {
      scene: model.scene, collision: model.collision, spots, spawn: { x: 0, z: 10.1 },
      dispose: () => {
        if (this.visit !== visit) return;
        visit.model.dispose();
        this.visit = null;
      },
    };
  }

  private updateInside(visit: Visit, dt: number): void {
    const { ctx } = this, model = visit.model;
    if (visit.closing) return;
    if (visit.lastDate !== ctx.time.date) {
      visit.hours = passageHours(ctx.time.today);
      visit.warned = false;
      model.setChristmas(mallChristmas(ctx.time.today));
    }
    if (!this.busy() && this.realLife()) {
      if (!isOpenAt(visit.hours, ctx.time.hours)) {
        ctx.hud.closeDialog();
        ctx.hud.notify(t('mall.closingExit'), 'info', 6000);
        this.leave(visit, true);
        return;
      }
      if (!visit.warned && visit.hours!.close - ctx.time.hours <= 5 / 60) {
        visit.warned = true;
        ctx.hud.notify(t('mall.closingSoon'), 'info', 6000);
      }
    }
    if (visit.lastDate !== ctx.time.date || visit.lastHour !== ctx.time.hour) this.updateVisitors(visit);
    model.updateSigns();
    if (!(this.reducedMotionSetting() || this.reduceMotion.matches)) {
      visit.phase = (visit.phase + dt * STEP_RATE) % 1;
      model.animateSteps(visit.phase);
    }
    const ride = visit.ride;
    if (!ride) return;
    ride.elapsed += dt;
    const u = Math.min(1, ride.elapsed / RIDE_SECONDS);
    const f = ride.from, next = f === 0 ? 1 : 0;
    const z = LANDING[f] + (LANDING[next] - LANDING[f]) * u;
    const y = UPPER_Y * Math.max(0, Math.min(1, (RAMP_SOUTH - z) / (RAMP_SOUTH - RAMP_NORTH)));
    model.collision.rideY = y;
    ctx.player.pos.set(ESC_X[f], y, z);
    ctx.player.sync();
    ctx.rig.target.copy(ctx.player.pos);
    if (u === 1) this.arrive(visit, next, ESC_X[f], LANDING[next], f === 0 ? Math.PI : 0);
  }

  private updateVisitors(visit: Visit): void {
    const { time } = this.ctx, group = this.rooms.crowd?.group;
    visit.lastDate = time.date;
    visit.lastHour = time.hour;
    if (!group) return;
    const count = mallVisitors(time.today, time.hours, visit.hours);
    while (visit.visitors.length > count) group.remove(visit.visitors.pop()!);
    while (visit.visitors.length < count) {
      const i = visit.visitors.length, floor = (i % 2) as MallFloor;
      const side = i % 4 < 2 ? -1 : 1;
      const z = 10.2 - Math.floor(i / 4) * 4.65;
      const p = i === 1 || i === 3 || i === 7 || i === 11
        ? group.spawn({ seed: 83 + i * 961, x: i < 7 ? 9.05 : 11.15, y: yOf(floor),
            z: i === 1 || i === 7 ? -7.8 : -10.8, seat: .46, heading: i < 7 ? Math.PI / 2 : -Math.PI / 2 })
        : group.spawn({ seed: 83 + i * 961, x: side * 6.05, y: yOf(floor), z, heading: side * Math.PI / 2 });
      if (i === 0 || i === 6 || i === 10 || i === 16) {
        group.setRoute(p, [{ x: side * 5.85, z: -11.2 }, { x: side * 6.6, z: 8.25 }, { x: side * 5.85, z: 10.0 }], 1.05, 2.5);
      }
      visit.visitors.push(p);
    }
  }

  private takeEscalator(visit: Visit, floor: MallFloor): void {
    const { player, rig } = this.ctx;
    if ((this.reducedMotionSetting() || this.reduceMotion.matches)) {
      void this.ctx.fade(() => {
        if (this.rooms.scene !== visit.model.scene) return;
        const to = floor === 0 ? 1 : 0;
        this.arrive(visit, to, ESC_X[floor], LANDING[to], floor === 0 ? Math.PI : 0);
      });
      return;
    }
    player.mode = 'cutscene';
    player.speed = 0;
    player.vel.set(0, 0, 0);
    player.heading = floor === 0 ? Math.PI : 0;
    player.pos.set(ESC_X[floor], yOf(floor), LANDING[floor]);
    player.avatar.animate(.05, 0, 'ground');
    player.sync();
    rig.yaw = player.heading;
    rig.target.copy(player.pos);
    rig.snap();
    visit.ride = { from: floor, elapsed: 0 };
  }

  private arrive(visit: Visit, floor: MallFloor, x: number, z: number, heading: number): void {
    visit.ride = null;
    const { collision } = visit.model;
    collision.floor = floor;
    collision.rideY = null;
    const { player, rig } = this.ctx;
    player.mode = 'foot';
    player.spawn(x, z, heading);
    rig.yaw = heading;
    rig.target.copy(player.pos);
    rig.snap();
  }

  private leave(visit: Visit, saveAfter = false): void {
    visit.closing = true;
    visit.ride = null;
    this.ctx.player.mode = 'foot';
    // Pokrytí daty se mohlo během zatmívání po vstupu ještě změnit.
    const { x, z } = visit.doorway;
    this.ctx.world?.prepareSite?.(x, z);
    const doorway = this.ctx.collision.freeSpot(x, z, .45, 6) ?? visit.doorway;
    void visit.exit({ ...doorway, heading: 0 }).then(() => {
      if (saveAfter && this.ctx.canTravel) this.save();
    });
  }

  private counter(visit: Visit, shop: MallShop): void {
    const { ctx } = this, product = shop.product!;
    const label = t(product.key), price = formatKc(product.price);
    ctx.hud.dialog(t(shop.key), t('mall.priceEstimate'), [{
      label: t('interior.item', { label, price }),
      action: () => {
        if (this.rooms.scene !== visit.model.scene || visit.closing || this.busy() || visit.ride
          || ctx.player.mode !== 'foot' || visit.model.collision.floor !== shop.floor || Math.hypot(shop.side * 11.35 - ctx.player.pos.x, shop.z - ctx.player.pos.z) >= 1.65
          || (this.realLife() && !isOpenAt(visit.hours, ctx.time.hours))) return;
        if (!ctx.economy.spend(product.price, label)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
        ctx.audio.coin();
        ctx.hud.notify(t('interior.bought', { label, price }), 'good');
        // Samotný nákup plní krok Výletu, ale není okamžitá konzumace.
        this.onPurchase();
      },
    }]);
  }
}
