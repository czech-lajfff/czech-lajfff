import { scoreStars } from '../missions/rating';
import type { Rating } from '../missions/MissionRunner';
import { helpKeys } from '../ui/keyLabels';
import { boatBob } from '../city/wind';
import type { GameCtx } from '../core/ctx';
import { angleDiff } from '../core/util';
import { fmtDist, fmtMoney, fmtNum, t, tIn } from '../i18n';
import { MissionRunner, type Mission, type Mode } from '../missions/MissionRunner';
import { readFerryStats } from '../save/ferryStats';
import { FerryPassengers } from './FerryPassengers';
import { HOURLY_GROSS, BOOK_LATE, DOCK_RADIUS, FERRY_CLEARANCE, MAX_LATE, SERVICE_SECONDS, canDock, dockScore, ferryDeparture, ferryPay, ferryScore, ferryTimes, helm, navigable, ferryHullBlocked, type Point } from './ferryDuty';
import { wageLine } from '../activities/wage';
import { fmtTime, routeStatus } from './schedule';
import type { Car, Line, Transit } from './Transit';

const PIER_RANGE = 18;
const WAYPOINT_RADIUS = 2.5;
interface Pier {
  x: number; z: number; name: string;
  berth: Point;
}
interface Route { line: Line; piers: Pier[]; via: Point[][] }
type Shore = Point & { y: number; heading: number };
interface Run {
  car: Car; route: Route; from: number; depart: number[]; wall: number[];
  phase: 'moored' | 'sailing' | 'service';
  next: number; docked: number;
  waypoint: number;
  lastShore: Shore;
  earliestArrival: number;
  sailing: number; speedOverGround: number;
  rough: number; impactCooldown: number; scores: number[]; alighted: number;
  dwell: number; age: number; mission: Mission;
}

export class FerryDriver {
  readonly routes: Route[];
  stats = readFerryStats();
  onCompleted?: (rating: Rating) => void;
  shift: Run | null = null;
  private sequence = 0;
  get active(): boolean { return this.shift !== null; }

  constructor(private ctx: GameCtx, private transit: Transit, private passengers: FerryPassengers,
    private wind: () => { x: number; z: number; speed: number }, private busy: () => boolean) {
    this.routes = transit.lines.filter(l => l.route.mode === 'ferry').flatMap(line => {
      const piers = line.variant.stops.map((st, i) => {
        // GTFS označník může být na břehu nebo v mokré buňce. Střed trupu hledej 2–14 m
        // po stejné trase směrem do řeky, aby se dalo přistát i v Zámcích.
        const s0 = line.stopS[i];
        const away = i === line.stopS.length - 1 ? -1 : 1;
        for (let d = 2; d <= 14; d += 2) {
          const [x, z] = line.track.sample(s0 + away * d);
          if (ctx.terrain.isWater(x, z)) return { ...st, berth: { x, z } };
        }
        return null;
      });
      if (!piers.every(p => p !== null) || piers.length < 2) return [];
      // Vložené body skutečné trasy (zejména ohyb P5 u Císařské louky).
      const via = line.stopS.slice(1).map((end, i) => line.track.pts.flatMap((x, j, pts) => {
        if (j % 2 !== 0) return [];
        const z = pts[j + 1], s = line.track.cum[j / 2];
        return s > line.stopS[i] + 15 && s < end - 15 ? [{ x, z }] : [];
      }));
      return [{ line, piers, via }];
    });
  }

  get saveShore(): Shore | undefined { return this.shift?.lastShore; }

  load(data: unknown): void { this.stats = readFerryStats(data); }

  private near(p: Pier): boolean {
    const { x, y, z } = this.ctx.player.pos;
    const level = this.ctx.terrain.waterLevelAt(p.berth.x, p.berth.z);
    return this.ctx.canTravel && !this.ctx.player.swimming && !this.ctx.player.skating && Math.abs(y - level) < 12 && Math.hypot(x - p.x, z - p.z) <= PIER_RANGE;
  }

  private offer(): void {
    if (!this.ctx.canTravel) return;
    const p = this.ctx.player.pos;
    for (const route of this.routes) for (let i = 0; i < route.piers.length - 1; i++) {
      const st = route.piers[i];
      if (!this.near(st)) continue;
      this.ctx.offerInteraction({
        key: 'KeyF', label: t('ferry.work', { line: route.line.route.short }),
        dist: Math.hypot(st.x - p.x, st.z - p.z), action: () => this.open(st.name),
      });
    }
  }

  private open(pier: string): void {
    const { time, hud } = this.ctx;
    if (this.busy()) { hud.notify(t('ferry.busy'), 'info'); return; }
    const day = time.day;
    const options = [];
    let reason: string | undefined;
    for (const route of this.routes) {
      const from = route.piers.findIndex(p => p.name === pier && this.near(p));
      if (from < 0 || from >= route.piers.length - 1) continue;
      const { line } = route;
      const times = ferryTimes(line.route, line.variant, time.date);
      const dep = times && ferryDeparture(times, from, time.seconds);
      if (dep == null || !times) { reason ??= routeStatus(line.route, time.date, time.seconds).reason; continue; }
      const when = dep + times.offsets[from];
      options.push({
        label: t('ferry.option', { line: line.route.short, to: line.variant.headsign, time: fmtTime(when) }),
        action: () => this.start(route, from, dep, day),
      });
    }
    if (options.length) hud.dialog(t('ferry.title'), this.ctx.input.touchMode ? t('ferry.intro.touch') : t('ferry.intro', helpKeys(this.ctx.input.bindings)), options);
    else hud.notify(reason ?? t('ferry.noDeparture'), 'info');
  }

  private start(route: Route, from: number, dep: number, day: number): void {
    const pier = route.piers[from], { line } = route;
    const { hud, player, time, rig } = this.ctx;
    if (this.active || this.busy() || !this.near(pier) || this.transit.riding || this.transit.workingFerry) return;
    const times = ferryTimes(line.route, line.variant, time.date);
    if (day !== time.day || !times?.deps.includes(dep) || time.seconds > dep + times.offsets[from] + BOOK_LATE) {
      hud.notify(t('ferry.noDeparture'), 'info'); return;
    }
    const car = this.transit.cars.find(c => c.kind === 'ferry' && c.line.route === line.route);
    if (!car) return;
    const shore = this.shoreAt(pier, player.heading);
    if (!shore) { hud.notify(t('ferry.noShore'), 'bad'); return; }
    if (this.ctx.refuseUnfit?.()) return;
    const depart = times.offsets.map(t => t + dep), wall = depart.map(d => time.abs + d - time.seconds);
    const id = `ferry:${++this.sequence}`;
    const mission = MissionRunner.accept(MissionRunner.offer({
      id, kind: 'ferry', vehicleId: id, limit: wall[wall.length - 1] - time.abs + MAX_LATE,
      base: 0, objectives: route.piers.slice(from + 1).map(p => ({
        kind: 'interactHold', at: { ...p.berth, radius: DOCK_RADIUS }, seconds: SERVICE_SECONDS,
      })),
    }), { kind: 'vehicle', id });
    this.transit.workingFerry = car;
    car.line = line; car.dwell = 0; car.stoppedAt = -1; car.speed = 0;
    const next = route.via[from][0] ?? route.piers[from + 1].berth;
    car.mesh.rotation.set(0, Math.atan2(next.x - pier.berth.x, next.z - pier.berth.z), 0);
    car.mesh.position.set(pier.berth.x, this.ctx.terrain.waterLevelAt(pier.berth.x, pier.berth.z), pier.berth.z);
    car.mesh.visible = true;
    const sh: Run = { car, route, from, depart, wall, phase: 'moored', next: from + 1, docked: from, waypoint: 0, lastShore: shore, earliestArrival: 0,
      sailing: 0, speedOverGround: 0, rough: 0, impactCooldown: 0, scores: [], alighted: 0, dwell: 0, age: 0, mission };
    this.shift = sh;
    player.mode = 'transit';
    player.setVisible(false);
    this.passengers.service(from, route.piers.length - 1, shore);
    this.follow(sh);
    rig.setMode(11, 3.8, true);
    rig.yaw = rig.followYaw;
    rig.snap();
  }

  update(dt: number, work = dt): void {
    const sh = this.shift;
    if (!sh) { this.offer(); return; }
    const { time, player, hud } = this.ctx;
    const { car, route } = sh;
    const { piers, line } = route;
    const last = piers.length - 1;
    const mode: Mode = this.ctx.outdoors && player.mode === 'transit' && this.transit.workingFerry === car
      ? { kind: 'vehicle', id: sh.mission.id } : { kind: 'foot' };
    if (mode.kind !== 'vehicle' || time.abs > sh.wall[last] + MAX_LATE) { this.end(sh, false); return; }
    sh.age += dt;
    sh.dwell += work;
    sh.impactCooldown -= dt;
    const berth = piers[sh.next].berth;
    if (sh.phase === 'sailing') this.sail(sh, dt, work);
    const distance = Math.hypot(car.mesh.position.x - berth.x, car.mesh.position.z - berth.z);
    sh.mission = MissionRunner.advance(sh.mission, { mode, dt, work, position: car.mesh.position, holding: sh.phase === 'service' });
    if (sh.mission.state === 'failed') { this.end(sh, false); return; }
    this.passengers.update(dt, car);
    if (sh.mission.state === 'done') { this.end(sh, true); return; }

    if (sh.phase === 'service' && sh.mission.step === sh.next - sh.from) {
      sh.phase = 'moored';
      sh.next++;
      sh.waypoint = 0;
    }
    const lineName = line.route.short;
    const name = piers[sh.next].name;
    if (sh.phase === 'moored') {
      const ready = time.abs >= sh.wall[sh.docked] && sh.dwell >= SERVICE_SECONDS;
      if (ready) this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t('ferry.depart'), action: () => this.depart(sh) });
      hud.setMission(t('ferry.wait', { line: lineName, to: name, time: fmtTime(sh.depart[sh.docked]), aboard: this.passengers.aboard }));
    } else if (sh.phase === 'sailing') {
      const dockable = canDock(distance, sh.speedOverGround);
      const wait = Math.ceil(sh.earliestArrival - time.abs);
      if (dockable && wait <= 0) this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t('ferry.dock', { name }), action: () => this.dock(sh) });
      const p = car.mesh.position;
      const via = route.via[sh.next - 1];
      while (via[sh.waypoint] && Math.hypot(via[sh.waypoint].x - p.x, via[sh.waypoint].z - p.z) < WAYPOINT_RADIUS) sh.waypoint++;
      const target = via[sh.waypoint] ?? berth;
      const bearing = angleDiff(car.mesh.rotation.y, Math.atan2(target.x - p.x, target.z - p.z)) * 180 / Math.PI;
      const turn = Math.abs(bearing) < 6 ? t('ferry.ahead') : t(bearing < 0 ? 'ferry.right' : 'ferry.left', { deg: Math.round(Math.abs(bearing)) });
      hud.setMission(dockable && wait > 0 ? t('ferry.early', { name, seconds: wait }) : t('ferry.sailing', { line: lineName, name, dist: fmtDist(distance), turn: target === berth ? turn : t('ferry.via', { turn }), speed: fmtNum(sh.speedOverGround * 3.6, 1), time: fmtTime(sh.depart[sh.next]), aboard: this.passengers.aboard }));
    } else {
      hud.setMission(t('ferry.service', { line: lineName, name, aboard: this.passengers.aboard }));
    }
    this.ctx.offerInteraction({ key: 'KeyF', dist: 0, label: t('ferry.cancel'), action: () => {
      hud.dialog(t('ferry.title'), t('ferry.cancelConfirm'), [{ label: t('ferry.cancel'), action: () => this.end(sh, false) }]);
    } });
    this.follow(sh);
  }

  private depart(sh: Run): void {
    if (this.shift !== sh || sh.phase !== 'moored' || this.ctx.time.abs < sh.wall[sh.docked] || sh.dwell < SERVICE_SECONDS) return;
    sh.scores.push(dockScore(this.ctx.time.abs - sh.wall[sh.docked], 0));
    // Stejná minutáž jako v rozpisu, i když hráč vyplul pozdě. Neurychlujeme pražské hodiny.
    sh.earliestArrival = this.ctx.time.abs + sh.depart[sh.next] - sh.depart[sh.docked];
    sh.phase = 'sailing';
    this.ctx.audio.say(tIn('cs', 'ferry.announceNext', { name: sh.route.piers[sh.next].name }));
  }

  private sail(sh: Run, dt: number, work: number): void {
    const { terrain, collision, input, hud } = this.ctx;
    const { car } = sh, p = car.mesh.position;
    const wind = this.wind(), emergency = input.isDown('Space');
    const before = car.speed;
    const v = helm(before, car.mesh.rotation.y, input.axis('KeyS', 'KeyW'), input.axis('KeyD', 'KeyA'), emergency, wind, dt);
    const level = terrain.waterLevelAt(p.x, p.z);
    const x = p.x + v.dx, z = p.z + v.dz;
    const nextLevel = terrain.waterLevelAt(x, z);
    const water = terrain.isWater(x, z), valid = navigable(water, level, nextLevel);
    const hit = valid && ferryHullBlocked(x, z, v.heading, (hx, hz, r) =>
      collision.resolve(hx, hz, r, level - 0.35, 1.4).hit || collision.hitsBridgeNavigation(hx, hz, r, level, FERRY_CLEARANCE));
    // Odmítnutí celého kroku včetně natočení trupu, nejen posunu středu.
    if (valid && !hit) car.mesh.rotation.set(0, v.heading, Math.sin(sh.age * 1.7) * 0.02);
    car.speed = valid && !hit ? v.speed : 0;
    sh.speedOverGround = v.speedOverGround;
    if (valid && !hit) p.set(x, nextLevel + Math.sin(sh.age * 2.1) * boatBob(wind.speed), z);
    if (sh.impactCooldown <= 0 && ((emergency && Math.abs(before) > 3) || ((!valid || hit) && v.speedOverGround > 1.2))) {
      sh.impactCooldown = 2;
      sh.rough++;
      hud.notify(t(water && !valid ? 'ferry.weir' : emergency ? 'ferry.rough' : 'ferry.bump'), 'bad', 2000);
    }
    sh.sailing += work;
  }

  private shoreAt(pier: Pier, heading: number): Shore | null {
    const { collision } = this.ctx;
    const free = collision.freeSpot(pier.x, pier.z, 0.5, 28);
    return free ? { ...free, y: collision.groundAt(free.x, free.z).y, heading } : null;
  }

  private dock(sh: Run): void {
    if (this.shift !== sh || sh.phase !== 'sailing') return;
    const st = sh.route.piers[sh.next], { terrain, time, audio } = this.ctx;
    const { position, rotation } = sh.car.mesh;
    const distance = Math.hypot(position.x - st.berth.x, position.z - st.berth.z);
    if (time.abs < sh.earliestArrival || !canDock(distance, sh.speedOverGround)) return;
    const shore = this.shoreAt(st, rotation.y);
    if (!shore) { this.ctx.hud.notify(t('ferry.noShore'), 'bad'); return; }
    sh.lastShore = shore;
    sh.docked = sh.next;
    sh.dwell = 0;
    sh.phase = 'service';
    sh.scores.push(dockScore(time.abs - sh.wall[sh.next], distance));
    sh.car.speed = 0;
    sh.car.mesh.position.y = terrain.waterLevelAt(sh.car.mesh.position.x, sh.car.mesh.position.z);
    sh.car.mesh.rotation.z = 0;
    sh.alighted += this.passengers.service(sh.next, sh.route.piers.length - 1, shore);
    audio.chime();
    audio.say(tIn('cs', 'ferry.announceHere', { name: st.name }));
  }

  private follow(sh: Run): void {
    const { player, rig } = this.ctx;
    const { position, rotation } = sh.car.mesh;
    player.pos.copy(position);
    player.speed = sh.speedOverGround;
    rig.target.copy(position);
    rig.followYaw = rotation.y;
  }

  private end(sh: Run, done: boolean): void {
    if (this.shift !== sh) return;
    this.shift = null;
    this.transit.workingFerry = null;
    this.passengers.clear();
    const { car, route, docked } = sh;
    const { player, rig, hud, economy } = this.ctx;
    const last = route.piers.length - 1;
    // Návrat stejné instance do simulace na posledním obslouženém molu.
    car.s = route.line.stopS[docked];
    car.speed = 0; car.next = docked + 1; car.stoppedAt = docked; car.dwell = 8;
    if (this.ctx.outdoors && player.mode === 'transit' && !this.transit.riding) {
      player.mode = 'foot';
      player.setVisible(true);
      const { x, y, z, heading } = sh.lastShore;
      player.spawn(x, z, heading, y);
      player.speed = 0;
      rig.setMode(6, 1.7, false);
      rig.target.copy(player.pos);
      rig.snap();
    }
    hud.setMission('');
    if (!done) { hud.notify(t('ferry.cancelled'), 'info'); return; }
    const score = ferryScore(sh.scores, sh.rough);
    const planned = sh.depart[last] - sh.depart[sh.from], pay = ferryPay(true, planned, sh.sailing);
    this.stats = readFerryStats({ trips: this.stats.trips + 1, best: Math.max(this.stats.best, score),
      passengers: this.stats.passengers + sh.alighted, earned: this.stats.earned + pay });
    this.onCompleted?.({ stars: scoreStars(score), pay, tip: 0 });
    if (pay > 0) economy.earn(pay, t('ferry.payLog', { line: route.line.route.short }));
    hud.dialog(t('ferry.title'), t('ferry.result', { score, rough: sh.rough, count: sh.alighted, pay: wageLine(Math.min(planned, sh.sailing), HOURLY_GROSS, pay), best: this.stats.best }), []);
  }
}
