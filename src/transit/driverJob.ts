import type { GameCtx } from '../core/ctx';
import { clamp, formatKc } from '../core/util';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { vehicleExit } from '../vehicles/vehicleExit';
import { transitBoreAt } from './transitExit';
import type { Car, Line, Transit } from './Transit';
import { wageLine } from '../activities/wage';
import { BUS_HOURLY, busDelay, busPay, paidSeconds, busTimes, DUTY_SECONDS, isReverseRun, roadDriverKind, steerBus } from './driverJobLogic';
import { closedAt, shiftEnd } from './eventClosure';
import { panelRows, whole } from './driverPanel';
import { brakeNow, stopAtWall } from './transitMotion';
import { scoreStars } from '../missions/rating';
import type { Rating } from '../missions/MissionRunner';
import type { StopPeople } from './StopPeople';
import { fmtTime, stopScore } from './schedule';

interface Run { line: Line; times: number[]; x: number; z: number; kind: 'bus' | 'trolleybus' }
interface Shift {
  run: Run; car: Car; full: boolean;
  /** čas jízdy v krocích simulace (jízdní řád) a odpracovaný čas podle hodin (mzda) */
  elapsed: number; worked: number; legStart: number;
  credited: number; served: number; points: number; previous: number;
  legClock: number; request: boolean; doorTime: number; arrivalScore: number;
  /** vynechané zastávky, kde někdo čekal nebo chtěl vystoupit */
  missed: number;
  /** nárazy do vozu před sebou: každý ubere hvězdu */
  hits: number; alerted: boolean;
  /** poslední zastávka před uzavírkou, kterou už řidič zná */
  toldEnd: number;
}

/** Kompletní obousměrné městské linky, jejichž obě konečné leží v herním výřezu. */
export class BusDriver {
  readonly runs: Run[] = [];
  shift: Shift | null = null;
  onCompleted?: (kind: 'bus' | 'trolleybus', rating: Rating) => void;
  constructor(private ctx: GameCtx, private transit: Transit, private people: StopPeople,
    /** běží mise nebo služba; důvod hráči oznámí sama */ private refuse: () => boolean) {
    for (const line of transit.lines) {
      const kind = roadDriverKind(line.route.mode, line.route.short);
      if (!kind) continue;
      const stops = line.variant.stops;
      const times = busTimes(stops);
      if (!times || stops.at(-1)?.name !== line.variant.headsign ||
        line.stopS.some((s, i, a) => i > 0 && s < a[i - 1])) continue;
      const [x, z] = line.track.sample(line.stopS[0]);
      this.runs.push({ line, times, x, z, kind });
    }
    this.runs = this.runs.filter(r => this.reverse(r));
  }

  private reverse(r: Run): Run | undefined {
    const from = r.line.variant.stops[0].name, to = r.line.variant.headsign;
    return this.runs.find(q => q.kind === r.kind && q.line !== r.line && isReverseRun(
      { routeId: r.line.route.id, from, to },
      { routeId: q.line.route.id, from: q.line.variant.stops[0].name, to: q.line.variant.headsign },
    ));
  }

  private distance(r: Run): number { return Math.hypot(this.ctx.player.pos.x - r.x, this.ctx.player.pos.z - r.z); }

  start(r: Run, full: boolean): void {
    if (this.shift || !this.ctx.canTravel || !this.runs.includes(r) || this.distance(r) > 16 || this.transit.riding || this.refuse() || this.ctx.refuseUnfit?.()) return;
    const shut = this.transit.closure.ranges(r.line.track), cut = shiftEnd(shut, r.line.stopS, r.line.stopS[0]);
    if (closedAt(shut, r.line.stopS[0]) || (cut && cut.last <= 0)) { this.ctx.hud.notify(t('tram.closureStart', { line: r.line.route.short }), 'info', 5000); return; }
    const car = this.transit.startRoadVehicle(r.line);
    this.shift = {
      car, run: r, full, elapsed: 0, worked: 0, legStart: 0, credited: 0, served: 0, points: 0,
      previous: -1, legClock: this.ctx.time.seconds, request: true, doorTime: 0, arrivalScore: 0, missed: 0, hits: 0, alerted: false, toldEnd: -1,
    };
    this.ctx.player.mode = 'transit';
    this.ctx.player.setVisible(false);
    this.ctx.rig.setMode(22, 5, true);
    this.follow(car);
    this.ctx.rig.snap();
  }

  private follow(car: Car): void {
    const { player, rig } = this.ctx;
    player.pos.copy(car.mesh.position);
    player.speed = car.speed;
    rig.target.copy(player.pos);
    rig.followYaw = car.mesh.rotation.y;
  }

  update(dt: number, work = dt): void {
    const sh = this.shift;
    const { hud, input } = this.ctx;
    if (!sh) {
      if (!this.ctx.canTravel) return;
      for (const r of this.runs) {
        const d = this.distance(r);
        if (d > 16) continue;
        const label = t(r.kind === 'trolleybus' ? 'trolleyJob.offer' : 'busJob.offer', { line: r.line.route.short, end: r.line.variant.headsign });
        this.ctx.offerInteraction({
          key: 'KeyF', label, dist: d, action: () =>
            hud.dialog(label, t(r.kind === 'trolleybus' ? 'trolleyJob.intro' : 'busJob.intro', helpKeys(input.bindings)), [false, true].map(full => ({
              label: t(full ? 'busJob.full' : 'busJob.trip'), action: () => this.start(r, full)
            })))
        });
      }
      return;
    }
    const { car, run } = sh;
    const i = car.next, name = run.line.variant.stops[i].name;
    sh.elapsed += dt;
    sh.worked += work;
    const delay = sh.elapsed - sh.legStart - run.times[i];
    const end = run.line.stopS.at(-1)!;
    // Požadavek na výstup se určí při odjezdu; viditelný čekající může zastavení vyžádat i později.
    sh.request ||= this.people.waitingFor(run.line, i);
    const brake = input.isDown('Space') || input.isDown('KeyS');
    car.speed = car.dwell ? 0 : clamp(car.speed + dt * (brake ? -3.4 : input.isDown('KeyW') ? 1.5 : -0.18), 0, 50 / 3.6);
    const wall = this.transit.wallAhead(), to = { s: Math.min(end, car.s + car.speed * dt), speed: car.speed }, hit = stopAtWall(to, car.s, wall), advance = to.s - car.s;
    car.speed = to.speed;
    if (hit > 1) { sh.hits++; this.ctx.audio.crash(); hud.notify(t('tram.collision'), 'bad'); }
    else if (!brakeNow(run.kind, car.speed, wall.at - to.s, wall.pace)) sh.alerted = false;
    else if (!sh.alerted) { sh.alerted = true; hud.notify(t('tram.brakeNow'), 'bad', 2500); }
    const steer = Number(input.isDown('KeyD')) - Number(input.isDown('KeyA'));
    car.lateral = run.kind === 'trolleybus' ? 0 : steerBus(car.lateral ?? 0, steer, advance);
    car.s += advance;
    if (car.s >= end) {
      // Otočiště končí u nástupní hrany; nenechat vůz uváznout vlevo bez možnosti popojet.
      car.speed = 0; car.lateral = Math.max(0, car.lateral);
    }
    // uzavírka kvůli závodu: řidič o ní ví předem a směna končí na poslední zastávce před tratí
    const cut = shiftEnd(this.transit.closure.ranges(run.line.track), run.line.stopS, Math.min(car.s - advance, run.line.stopS[i]));
    if (cut) {
      if (cut.last >= i && sh.toldEnd !== cut.last) { sh.toldEnd = cut.last; hud.notify(t('tram.closureAhead', { name: run.line.variant.stops[cut.last].name }), 'info', 9000); }
      if (car.s >= cut.at && !car.dwell) {
        car.s = Math.max(car.s - advance, cut.at); car.speed = 0;
        // u poslední zastávky ještě může otevřít dveře, jinak směna končí hned (bez místa k výstupu to zkusí znovu)
        if ((i > cut.last || car.s - run.line.stopS[cut.last] > 8) && this.exitSpot(sh)) { this.end(true, t('tram.closureDone')); return; }
      }
    }
    const offset = car.s - run.line.stopS[i];
    if (car.dwell) {
      sh.doorTime += work;
      const ready = sh.doorTime >= 6;
      this.ctx.offerInteraction({
        key: 'KeyE', dist: 0, label: t(ready ? 'tram.closeDoors' : 'tram.boarding'), action: () => {
          if (!ready || this.shift !== sh || !car.dwell) return;
          const closed = !!cut && i >= cut.last;
          const finished = closed || (i === run.times.length - 1 && (!sh.full || sh.worked >= DUTY_SECONDS));
          // Bez místa k výstupu zůstane vůz na konečné s otevřenými dveřmi a řidič to zkusí znovu.
          if (finished && !this.exitSpot(sh)) { hud.notify(t('veh.noExit'), 'bad'); return; }
          car.dwell = 0; car.stoppedAt = -1;
          sh.served++; sh.points += sh.arrivalScore;
          if (sh.previous === i - 1 && i > 0) sh.credited += run.times[i] - run.times[i - 1];
          sh.previous = i;
          car.next++;
          if (finished) { this.end(true, closed ? t('tram.closureDone') : ''); return; }
          if (car.next === run.times.length) {
            const reverse = this.reverse(run)!;
            this.transit.releaseRoadVehicle();
            sh.run = reverse; sh.car = this.transit.startRoadVehicle(reverse.line);
            sh.toldEnd = -1; sh.legStart = sh.elapsed; sh.legClock = this.ctx.time.seconds; sh.previous = -1; sh.request = true;
          } else this.nextStop(sh);
        }
      });
    } else if (Math.abs(offset) <= 8 && car.lateral >= -0.5 && car.speed < 0.25) {
      this.ctx.offerInteraction({
        key: 'KeyE', dist: 0, label: t('tram.openDoors', { name }), action: () => {
          car.speed = 0; car.dwell = 6; car.stoppedAt = i; sh.doorTime = 0;
          const score = stopScore(delay, offset);
          sh.arrivalScore = score;
          this.ctx.audio.say(name);
          hud.notify(t('tram.score', { n: score }), 'info');
        }
      });
    } else if (offset > 8) {
      if (sh.request) { sh.missed++; hud.notify(t('tram.missedStop', { name }), 'bad'); }
      else {
        if (sh.previous === i - 1 && i > 0) sh.credited += run.times[i] - run.times[i - 1];
        sh.previous = i;
      }
      car.next++; this.nextStop(sh);
    }
    if (!car.speed) this.ctx.offerInteraction({ key: 'KeyF', dist: 0, label: t('tram.endShift'), action: () => this.end() });
    this.follow(car);
    const leg = i > 0 ? run.line.stopS[i] - run.line.stopS[i - 1] : 0;
    const etaDelay = busDelay(sh.elapsed - sh.legStart, run.times[i], run.times[Math.max(0, i - 1)], -offset, leg);
    const timing = t(etaDelay >= 0 ? 'tram.late' : 'tram.early', { s: Math.abs(Math.round(etaDelay)) });
    hud.setMission(panelRows([`${run.kind === 'trolleybus' ? '🚎' : '🚌'} ${run.line.route.short} → ${run.line.variant.headsign}`],
      [whole(`${Math.round(car.speed * 3.6)} km/h`)],
      [t('tram.stopDist', { name, d: Math.max(0, Math.round(-offset)) }), whole(t(sh.request ? 'busJob.stop' : 'busJob.request')), fmtTime(sh.legClock + run.times[i]), whole(timing)]));
  }

  private nextStop(sh: Shift): void {
    const i = sh.car.next;
    sh.request = i === sh.run.times.length - 1 || Math.random() < 0.6;
    this.ctx.audio.say('Příští zastávka: ' + sh.run.line.variant.stops[i].name);
  }

  /** Místo k výstupu vedle vozu na jeho výškové vrstvě; null, když žádné volné není. */
  private exitSpot(sh: Shift) {
    const { collision } = this.ctx, { position: p, rotation } = sh.car.mesh;
    const y = Number.isFinite(p.y) ? p.y : collision.groundAt(p.x, p.z).y;
    const bore = transitBoreAt(this.ctx.vehicles?.bores, p.x, p.z);
    const spot = vehicleExit(collision, { x: p.x, y, z: p.z }, rotation.y + Math.PI, 1.8, false, bore);
    return spot && { spot, bore };
  }

  end(completed = false, reason = ''): void {
    const sh = this.shift;
    if (!sh) return;
    const { player, rig, hud } = this.ctx, h = sh.car.mesh.rotation.y;
    const found = this.exitSpot(sh);
    if (!found) { hud.notify(t('veh.noExit'), 'bad'); return; }
    const { spot, bore } = found;
    const pay = busPay(sh.worked, sh.credited);
    this.transit.releaseRoadVehicle(true);
    this.shift = null;
    player.mode = 'foot'; player.setVisible(true);
    player.spawn(spot.x, spot.z, h, spot.yHint, bore);
    player.speed = 0;
    rig.setMode(6, 1.7, false);
    if (pay) this.ctx.economy.earn(pay, t(sh.run.kind === 'trolleybus' ? 'trolleyJob.pay' : 'busJob.pay', { line: sh.run.line.route.short }));
    const score = sh.points / Math.max(1, sh.served + sh.missed);
    if (completed) this.onCompleted?.(sh.run.kind, { stars: Math.max(1, scoreStars(score, sh.missed) - sh.hits), pay, tip: 0 });
    hud.setMission('');
    const noRide = !sh.credited && sh.served <= 1 && !sh.missed && !pay;
    hud.dialog(t('tram.endTitle'), (reason && reason + '<br>') + (noRide ? t('transit.dutyNoRide')
      : t(sh.run.kind === 'trolleybus' ? 'trolleyJob.result' : 'busJob.result', { n: sh.served, score: Math.round(score), pay: pay ? wageLine(paidSeconds(sh.worked, sh.credited), BUS_HOURLY, pay) : formatKc(0) })), []);
  }
}
