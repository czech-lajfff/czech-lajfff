import { CatmullRomCurve3, Vector3 } from 'three';
import type { GameCtx } from '../core/ctx';
import { angleDiff, clamp, formatKc, Polyline } from '../core/util';
import { viewMove } from '../core/viewMove';
import { hhmm } from '../attractions/calendar';
import { t } from '../i18n';
import { advanceVoyage, boardingOpen, nextSailing, type Sailing, type Voyage } from './sightseeingSchedule';

// Vstup na souši u nástupiště. Trasa na jediné hladině: od Čechova mostu kolem
// Rudolfina, pod Mánesovým a Karlovým mostem, obrat před Staroměstským jezem.
export const SIGHTSEEING_PIER = { x: -340, z: -480 };
// Úseky x = −585 a −631 m vedou středy dvou vnitřních polí Mánesova mostu.
const CHART = [
  [-372, -487], [-405, -440], [-463, -383], [-550, -326], [-585, -282],
  [-585, -246], [-585, -205], [-585, -162], [-620, -85], [-655, -10],
  [-686, 60], [-686, 100], [-686, 148], [-690, 183], [-717, 207],
  [-741, 183], [-746, 148], [-746, 103], [-746, 63], [-723, -10], [-687, -86],
  [-631, -166], [-631, -200], [-631, -244], [-631, -282], [-610, -350],
  [-547, -415], [-461, -494], [-405, -537], [-373, -547], [-351, -527],
];
const curve = new CatmullRomCurve3(CHART.map(([x, z]) => new Vector3(x, 0, z)), true);
export const sightseeingRoute = new Polyline(curve.getPoints(CHART.length * 12).flatMap(p => [p.x, p.z]));

export function sightseeingPose(progress: number): [x: number, z: number, heading: number] {
  const { length } = sightseeingRoute, s = progress * length;
  const sample = (at: number) => sightseeingRoute.sample((at + length) % length);
  const [x, z] = sample(s), [ax, az] = sample(s - 8), [bx, bz] = sample(s + 8);
  return [x, z, Math.atan2(bx - ax, bz - az)];
}

const PIER_REACH = 8;
// Pod mosty kontrolujeme volný profil do 5,15 m nad hladinou. Nízká výletní varianta
// používá stejnou geometrii jako loď na pozadí, jen stlačenou na výšku.
export const SIGHTSEEING_HEIGHT_SCALE = .84;
const DECK_Y = 3.84 * SIGHTSEEING_HEIGHT_SCALE; // střecha salonu z cruiseModels.ts
const WALK_SPEED = 1.8;
type Dock = { x: number; y: number; z: number; heading: number };

export class Sightseeing {
  voyage: Voyage | null = null;
  private dock: Dock | null = null;
  private firstPerson = false;
  private shorePitch = 0;
  private fare = 0;
  private dockedFor = 0;
  private deckX = 0;
  private deckZ = 0;
  private shipHeading = 0;
  /** 0 = loď u mola; null = zůstává původní vyhlídková loď v provozu na pozadí. */
  progress: number | null = null;

  constructor(private ctx: GameCtx) {}

  get saveSpot(): Dock | null { return this.dock; }

  private distance(): number {
    const { x, z } = SIGHTSEEING_PIER, { player, collision } = this.ctx;
    return Math.hypot(player.pos.x - x, player.pos.z - z, player.pos.y - collision.groundAt(x, z).y);
  }

  private canBoard(): boolean {
    const { player, input, canTravel } = this.ctx;
    return canTravel && !input.uiOpen && !player.godMode && player.onGround && !player.swimming && this.distance() <= PIER_REACH;
  }

  /** pád simulace během plavby: jízdné zpět (jen jednou); molo pro uložení zůstává */
  refund(): void {
    if (!this.voyage || !this.fare) return;
    this.ctx.economy.earn(this.fare, t('ui.crashRefund'));
    this.fare = 0;
  }

  private board(sailing: Sailing): void {
    const { time, player, rig, economy, hud, audio, collision } = this.ctx;
    if (this.voyage || !this.canBoard()) return;
    const now = nextSailing(time.today, time.seconds);
    if (!now || now.departure !== sailing.departure || now.kind !== sailing.kind || !boardingOpen(now, time.seconds)) return;
    if (!economy.spend(now.price, t(now.kind === 'advent' ? 'cruise.advent' : 'cruise.name'))) {
      hud.notify(t('attr.noMoney'), 'bad');
      return;
    }
    const { x, z } = SIGHTSEEING_PIER;
    this.dock = { x, y: collision.groundAt(x, z).y + .05, z, heading: player.heading };
    this.firstPerson = rig.firstPerson;
    this.shorePitch = rig.pitch;
    this.deckX = 0; this.deckZ = 0;
    this.shipHeading = sightseeingPose(0)[2];
    this.fare = now.price;
    this.voyage = { phase: 'boarding', departureAt: time.abs + now.departure - time.seconds, duration: now.duration };
    player.mode = 'cutscene';
    player.vel.set(0, 0, 0);
    rig.firstPerson = true;
    rig.yaw = this.shipHeading + Math.PI / 2;
    rig.pitch = .08;
    this.placePassenger(0, 0);
    audio.coin();
    hud.notify(t('cruise.photoHint'), 'info', 8500);
  }

  private leave(): void {
    const { player, rig, hud } = this.ctx;
    const { x, y, z, heading } = this.dock!;
    this.voyage = null;
    this.dock = null;
    this.dockedFor = 30; // po výstupu loď ještě zůstane u mola
    player.mode = 'foot';
    player.spawn(x, z, heading, y);
    rig.firstPerson = this.firstPerson;
    rig.yaw = heading;
    rig.pitch = this.shorePitch;
    rig.target.copy(player.pos);
    rig.snap();
    hud.notify(t('cruise.arrived'), 'good');
  }

  private placePassenger(progress: number, dt: number): void {
    const { player, rig, input, terrain } = this.ctx;
    const [x, z, h] = sightseeingPose(progress);
    rig.yaw += angleDiff(this.shipHeading, h);
    this.shipHeading = h;
    const forward = input.axis('KeyS', 'KeyW'), side = input.axis('KeyA', 'KeyD');
    const y = rig.yaw - h, move = WALK_SPEED * dt / Math.max(1, Math.hypot(forward, side));
    const [dx, dz] = viewMove(y, forward * move, side * move);
    // Volná část otevřené paluby: mezi lavicemi a můstkem, s odstupem od zábradlí.
    this.deckX = clamp(this.deckX + dx, -2.65, 2.65);
    this.deckZ = clamp(this.deckZ + dz, -7, 6.8);
    const c = Math.cos(h), s = Math.sin(h);
    player.pos.set(x + c * this.deckX + s * this.deckZ, terrain.waterLevelAt(x, z) + DECK_Y,
      z - s * this.deckX + c * this.deckZ);
    player.heading = rig.yaw;
    player.speed = move > 0 && (forward || side) ? WALK_SPEED : 0;
    player.avatar.animate(dt, player.speed, 'ground');
    player.sync();
    rig.target.copy(player.pos);
    rig.snap();
  }

  update(dt: number): void {
    const { time, player } = this.ctx;
    this.dockedFor = Math.max(0, this.dockedFor - dt);
    this.progress = this.dockedFor > 0 ? 0 : null;
    if (this.voyage) {
      this.voyage = advanceVoyage(this.voyage, time.abs);
      if (this.voyage.phase === 'arrived') {
        this.progress = 0;
        this.leave();
        return;
      }
      this.progress = this.voyage.phase === 'boarding' ? 0 : this.voyage.elapsed / this.voyage.duration;
      this.placePassenger(this.progress, dt);
      return;
    }
    const { x, z } = SIGHTSEEING_PIER;
    if (Math.hypot(player.pos.x - x, player.pos.z - z) > 160) return;
    const sailing = nextSailing(time.today, time.seconds);
    const boarding = sailing && boardingOpen(sailing, time.seconds);
    if (boarding) this.progress = 0;
    if (!this.canBoard()) return;
    const dist = this.distance();
    const label = !sailing ? t('cruise.closed') : t(sailing.kind === 'advent' ? 'cruise.advent' : 'cruise.name');
    this.ctx.offerInteraction({
      key: 'KeyE', dist,
      label: !sailing ? label : boarding
        ? t('cruise.buy', { name: label, time: hhmm(sailing.departure / 3600), price: formatKc(sailing.price), minutes: sailing.duration / 60 })
        : t('cruise.next', { name: label, time: hhmm(sailing.departure / 3600) }),
      action: () => {
        if (boarding) this.board(sailing);
        else this.ctx.hud.notify(sailing ? t('cruise.boardingWindow') : t('cruise.closed'));
      },
    });
  }

  panel(): string | null {
    if (!this.voyage) return null;
    if (this.voyage.phase === 'boarding') {
      return t('cruise.waiting', { minutes: Math.max(1, Math.ceil((this.voyage.departureAt - this.ctx.time.abs) / 60)) });
    }
    if (this.voyage.phase === 'sailing') {
      return t('cruise.remaining', { minutes: Math.ceil((this.voyage.duration - this.voyage.elapsed) / 60) });
    }
    return null;
  }
}
