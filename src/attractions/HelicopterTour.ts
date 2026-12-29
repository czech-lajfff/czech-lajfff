// Vyhlídkový let vrtulníkem (#1123): pasažér letí po okruhu nad Prahou, který se vyhýbá zakázanému prostoru Hradu.
// Model je obecný čtyřmístný vrtulník bez značky; stáhne se a vznikne při nástupu a po přistání se uvolní.
import { formatKc } from '../core/util';
import { fmtNum, t, type TKey } from '../i18n';
import { loadLate } from '../core/loadLate';
import { networkDeadline } from '../data/networkDeadline';
import { ultraMode } from '../render/ultraMode';
import type { HelicopterModel } from '../vehicles/helicopterModel';
import { waitForTravel } from '../world/waitForTravel';
import type { Attractions } from './Attractions';
import { venueStatus } from './calendar';
import {
  HELICOPTER_ALTITUDE, HELICOPTER_FARE, HELICOPTER_SECONDS, helicopterAttitude, helicopterRoutePoint, helicopterSpeed,
  helicopterUnavailable, type HelicopterUnavailable,
} from './helicopterLogic';

/** Vstupenka platí do přistání: po obnovení uložené simulace jde let téhož dne zopakovat bez placení. */
const TICKET = 'helicopter';
const RETURN_ATTEMPTS = 5;
export const HELI_MODEL_LOAD_MS = 15_000;
export function withModelDeadline<T>(load: () => Promise<T>, ms = HELI_MODEL_LOAD_MS): Promise<T> {
  const watch = networkDeadline(ms, () => new Error(`model vrtulníku: vypršela lhůta ${ms} ms`));
  return Promise.race([load(), watch.timeout]).finally(() => watch.stop());
}
const loadModel = () => withModelDeadline(() => loadLate(() => import('../vehicles/helicopterModel')));

/** Výklad pilota: podíl okruhu, od kterého zazní. */
const COMMENTARY: readonly (readonly [number, TKey])[] = [
  [0.02, 'heli.say.start'], [0.13, 'heli.say.vitkov'], [0.25, 'heli.say.vysehrad'], [0.42, 'heli.say.strahov'],
  [0.57, 'heli.say.castle'], [0.68, 'heli.say.oldTown'], [0.88, 'heli.say.back'],
];

interface Flight {
  elapsed: number;
  spoken: number;
  kit: Awaited<ReturnType<typeof loadModel>>;
  model: HelicopterModel;
  finishing: boolean;
  from: { x: number; z: number; heading: number };
  view: { firstPerson: boolean; yaw: number; pitch: number; distance: number; height: number; follow: boolean };
}

export class HelicopterTour {
  private flight: Flight | null = null;
  constructor(private readonly a: Attractions) {}

  get active(): boolean { return this.flight !== null; }
  get elapsed(): number { return this.flight?.elapsed ?? 0; }

  private unavailable(): HelicopterUnavailable | null {
    return helicopterUnavailable({ ...this.a.deps.flightWeather(), windMs: this.a.deps.vehicles.wind.z });
  }

  openDesk(x: number, z: number): void {
    const { a } = this, { ctx } = a;
    if (this.active || !ctx.canTravel) return;
    const status = venueStatus('helicopter', a.day, a.hour), weather = this.unavailable(), owned = a.hasTicket(TICKET);
    const near = () => ctx.canTravel && Math.hypot(x - ctx.player.pos.x, z - ctx.player.pos.z) < 2.4;
    const info = weather ? t(`heli.unavailable.${weather}`) : t('heli.description');
    ctx.hud.dialog(t('heli.name'), `<p>${status.text}</p><p>${info}</p><p><small>${t(owned ? 'heli.ticketOwned' : 'heli.fareNote')}</small></p>`,
      status.open && !weather ? [{
        label: owned ? t('heli.board') : t('heli.buy', { price: formatKc(HELICOPTER_FARE) }),
        action: () => {
          if (!near()) return;
          // Během otevřeného dialogu se mohl změnit čas i počasí.
          if (!a.isOpen('helicopter') || this.unavailable()) { this.openDesk(x, z); return; }
          if (!a.hasTicket(TICKET) && !a.buyTicket(TICKET, HELICOPTER_FARE, t('heli.ticket'))) return;
          this.board();
        },
      }] : []);
  }

  private board(): void {
    const { ctx } = this.a, { player, rig } = ctx;
    const from = { x: player.pos.x, z: player.pos.z, heading: player.heading };
    const view = { firstPerson: rig.firstPerson, yaw: rig.yaw, pitch: rig.pitch, distance: rig.targetDistance, height: rig.height, follow: rig.follow };
    const start = helicopterRoutePoint(0);
    ctx.hud.closeDialog();
    void ctx.fade(async () => {
      const release = ctx.world.pinFocus(start.x, start.z);
      try {
        // Letiště se nenačetlo: hráč zůstane stát u pokladny, vstupenka platí dál.
        if (!await waitForTravel(ctx.world, start.x, start.z, 45)) { ctx.hud.notify(t('ui.lateLoadFailed'), 'bad'); return; }
        let kit: Flight['kit'];
        try { kit = await loadModel(); } catch { ctx.hud.notify(t('ui.lateLoadFailed'), 'bad'); return; }
        const model = new kit.HelicopterModel(ultraMode.has('cars'));
        ctx.scene.add(model.group);
        this.flight = { elapsed: 0, spoken: 0, kit, model, finishing: false, from, view };
        player.mode = 'cutscene';
        player.vel.set(0, 0, 0);
        rig.firstPerson = false;
        rig.setMode(17, 2.2, true);
        rig.pitch = 0.22;
        this.place(0);
        rig.yaw = rig.followYaw;
        rig.snap();
      } finally { release(); }
    });
  }

  private place(dt: number): void {
    const flight = this.flight;
    if (!flight) return;
    // Změna grafiky za letu: podrobný a úsporný model se vymění na místě.
    if (flight.model.fine !== ultraMode.has('cars')) {
      flight.model.dispose();
      flight.model = new flight.kit.HelicopterModel(!flight.model.fine);
      this.a.ctx.scene.add(flight.model.group);
    }
    const { player, rig } = this.a.ctx, { group } = flight.model, { HELI_SEAT, HELI_GUEST } = flight.kit;
    const distance = flight.elapsed * helicopterSpeed(), { x, z } = helicopterRoutePoint(distance);
    const { heading, bank } = helicopterAttitude(distance);
    const y = HELICOPTER_ALTITUDE + Math.sin(flight.elapsed * 0.35) * 1.2;
    // Lokální +x míří při pohledu dopředu doleva; kladný obrat je doleva, stroj se kloní dovnitř.
    group.rotation.set(0.05, heading, -bank, 'YXZ');
    group.position.set(x, y, z);
    flight.model.update(dt, true, this.a.night, helicopterSpeed(), y);
    group.updateMatrixWorld();
    player.pos.set(HELI_SEAT.x, HELI_SEAT.y, HELI_SEAT.z).applyMatrix4(group.matrixWorld);
    player.heading = heading;
    player.speed = 0;
    player.onGround = true;
    player.swimming = false;
    player.bore = undefined;
    player.avatar.animate(dt, 0, 'sit', HELI_GUEST);
    player.sync();
    rig.target.copy(player.pos);
    rig.followYaw = heading;
    rig.followPitch = 0.22;
  }

  update(dt: number): void {
    const flight = this.flight;
    if (!flight || flight.finishing) return;
    const { ctx } = this.a;
    flight.elapsed = Math.min(HELICOPTER_SECONDS, flight.elapsed + dt);
    this.place(dt);
    ctx.audio.engine('plane', 0.45, true);
    const next = COMMENTARY[flight.spoken];
    if (next && flight.elapsed / HELICOPTER_SECONDS >= next[0]) {
      flight.spoken++;
      ctx.hud.notify(t(next[1]), 'info', 9000);
    }
    const minutes = Math.ceil((HELICOPTER_SECONDS - flight.elapsed) / 60);
    ctx.offerInteraction({ key: 'KeyE', dist: -1000, label: t('heli.return', { min: fmtNum(minutes) }), action: () => this.finish() });
    if (flight.elapsed >= HELICOPTER_SECONDS) this.finish();
  }

  private finish(): void {
    const flight = this.flight;
    if (!flight || flight.finishing) return;
    flight.finishing = true;
    const { ctx } = this.a, { player, rig } = ctx, { from, view } = flight;
    void ctx.fade(async () => {
      const release = ctx.world.pinFocus(from.x, from.z);
      try {
        // Bez načtených kolizí by hráč mohl skončit v domě; po výpadku zkus dlaždice ještě několikrát.
        for (let attempt = 0; attempt < RETURN_ATTEMPTS && !await waitForTravel(ctx.world, from.x, from.z, 45); attempt++)
          await new Promise(resolve => setTimeout(resolve, 2000));
      } finally {
        this.flight = null;
        flight.model.dispose();
        ctx.audio.engine('plane', 0, false);
        this.a.tickets.delete(TICKET);
        player.mode = 'foot';
        player.spawn(from.x, from.z, from.heading);
        rig.firstPerson = view.firstPerson;
        rig.setMode(view.distance, view.height, view.follow);
        rig.yaw = view.yaw;
        rig.pitch = view.pitch;
        rig.target.copy(player.pos);
        rig.snap();
        release();
      }
      ctx.hud.notify(t('heli.returned'), 'good', 7000);
    });
  }
}
