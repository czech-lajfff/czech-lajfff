import type { Rating } from '../missions/MissionRunner';
import { addImpact, cleanDrive, settleRating, type DrivingLoss } from '../missions/rating';
import * as THREE from 'three';
import { helpKeys } from '../ui/keyLabels';
import type { GameCtx } from '../core/ctx';
import { clamp, formatKc } from '../core/util';
import type { Line, Transit } from './Transit';
import { TRAM_TYPES, vcMat } from './models';
import { TRAM_SEATS } from './tramSeat';
import { seatOf } from './tramSections';
import { SWITCH_LIMIT, curveLimit, driverLines, driverPay, fmtTime, radius3, stopScore } from './schedule';
import { wageLine } from '../activities/wage';
import { BUS_HOURLY, busTimes, busDelay, busPay, paidSeconds, DUTY_SECONDS } from './driverJobLogic';
import { closedAt, shiftEnd } from './eventClosure';
import { finesLine, panelRows, whole } from './driverPanel';
import { brakeNow, stopAtWall } from './transitMotion';
import type { Traffic } from '../roads/Traffic';
import { switchArrow, tramSignals } from './tramSignals';
import { DriverDisplay, shownDistance } from './driverDisplay';
import { cabFrame, deskRig, displayMatrix, drivenInside, driverEye, DRIVER_ROOT } from './driverView';
import { fmtDist, t } from '../i18n';
import { vehicleExit } from '../vehicles/vehicleExit';

/** krok vzorkování omezení rychlosti podél koleje (m) */
const STEP = 5;
const MAX_V = 60 / 3.6;

interface Shift {
  loss: DrivingLoss;
  missedStop: boolean;
  line: Line;
  mesh: THREE.Mesh;
  s: number;
  speed: number;
  doors: boolean;
  /** index další zastávky */
  next: number;
  startIdx: number;
  startPos: { x: number; y: number; z: number; heading: number };
  timetable: number[];
  full: boolean;
  legStart: number;
  clock: number;
  credited: number;
  previous: number;
  signals: ReturnType<typeof tramSignals>;
  signalIndex: number;
  /** reálné sekundy od výjezdu */
  t: number;
  /** odpracovaný čas podle hodin (mzda); `t` jde krokem simulace jako jízda podle řádu */
  worked: number;
  doorsOpenFor: number;
  served: number;
  scoreSum: number;
  penalties: number;
  /** za co pokuty jsou (Kč podle důvodu), pro souhrn na konci */
  fines: Map<string, number>;
  /** poslední zastávka před uzavírkou, kterou už řidič zná */
  toldEnd: number;
  /** omezení rychlosti po STEP metrech (m/s) a příznak výhybky */
  limit: Float32Array;
  isSwitch: Uint8Array;
  overspeed: number;
  /** na vůz před sebou už byl řidič upozorněn */
  alerted: boolean;
  warned: number;
  y: number;
  /** jízdní páka: 1 = plný tah, −1 = plná brzda */
  lever: number;
  cabView?: boolean;
}

/** Minihra řidič tramvaje: jízda po lince podle jízdního řádu, zastávky, dveře, rychlost v obloucích a výhybkách. */
export class TramDriver {
  shift: Shift | null = null;
  /** posledně dokončená směna (pro testy a telefon) */
  last: { served: number; avg: number; penalties: number; pay: number } | null = null;

  onCompleted?: (rating: Rating) => void;
  rank = () => 1;

  constructor(private ctx: GameCtx, private transit: Transit, private traffic: () => Pick<Traffic, 'signalStops' | 'colorOf'>,
    /** běží mise nebo služba; důvod hráči oznámí sama */ private refuse: () => boolean) {}

  get active(): boolean { return !!this.shift; }

  /** linky, které lze řídit */
  lines(): Line[] { return driverLines(this.transit.lines.filter((l) => this.usable(l) && l.stopS.length >= 6))
    .sort((a, b) => a.variant.stops.length - b.variant.stops.length).slice(0, 2 * this.rank()); }

  private usable(line: Line): boolean {
    return line.route.mode === 'tram' && !line.historic && !!busTimes(line.variant.stops) &&
      line.stopS.every((s, i, a) => i === 0 || s >= a[i - 1]);
  }

  private reverse(line: Line): Line | undefined {
    if (line.variant.stops.at(-1)?.name !== line.variant.headsign) return undefined;
    return this.transit.lines.find(l => l.variant.stops.at(-1)?.name === l.variant.headsign && l !== line && l.route === line.route && this.usable(l) &&
      l.variant.stops[0].name === line.variant.stops.at(-1)?.name &&
      l.variant.stops.at(-1)?.name === line.variant.stops[0].name);
  }

  /** výběr linky (telefon nebo vozovna) */
  openMenu(atStop?: string, onClose?: (dismissed: boolean) => void): void {
    if (!this.ctx.canTravel) { this.ctx.hud.notify(t('phone.outsideOnly'), 'bad'); return; }
    if (this.refuse()) return;
    const lines = this.lines();
    const opts = lines.map((l) => {
      const idx = atStop ? l.variant.stops.findIndex((s) => s.name === atStop) : -1;
      return { label: t('tram.lineOption', { line: l.route.short, headsign: l.variant.headsign, count: l.variant.stops.length - Math.max(0, idx) }), action: () => this.start(l, Math.max(0, Math.min(idx, l.variant.stops.length - 3))) };
    });
    for (const line of lines) if (this.reverse(line)) opts.push({
      label: t('tram.full', { line: line.route.short }), action: () => this.start(line, 0, true)
    });
    this.ctx.hud.dialog(t('tram.title'), t('tram.intro', helpKeys(this.ctx.input.bindings)), opts, onClose);
  }

  start(line: Line, fromIdx = 0, full = false): void {
    const { player, rig, hud } = this.ctx;
    if (this.shift || this.transit.riding || !this.ctx.canTravel || !this.lines().includes(line)) return;
    const timetable = busTimes(line.variant.stops.slice(fromIdx));
    const shut = this.transit.closure.ranges(line.track), cut = shiftEnd(shut, line.stopS, line.stopS[fromIdx]);
    if (closedAt(shut, line.stopS[fromIdx]) || (cut && cut.last <= fromIdx)) { hud.notify(t('tram.closureStart', { line: line.route.short }), 'info', 5000); return; }
    if (!timetable || (full && !this.reverse(line)) || this.refuse() || this.ctx.refuseUnfit?.()) return;
    const mesh = new THREE.Mesh(this.transit.tramGeo, vcMat);
    mesh.name = 'tram:driver';
    mesh.castShadow = true;
    const { limit, isSwitch } = this.limits(line);
    const sh: Shift = {
      loss: cleanDrive(), missedStop: false,
      line, mesh, s: line.stopS[fromIdx], speed: 0, doors: false, next: fromIdx, startIdx: fromIdx,
      startPos: { x: player.pos.x, y: player.pos.y, z: player.pos.z, heading: player.heading },
      timetable, full, legStart: 0, clock: this.ctx.time.seconds, credited: 0, previous: -1,
      signals: tramSignals(line.track, this.traffic().signalStops), signalIndex: 0, t: 0, worked: 0, doorsOpenFor: 0, served: 0, scoreSum: 0, penalties: 0, fines: new Map(), toldEnd: -1,
      limit, isSwitch, overspeed: 0, alerted: false, warned: -1, y: 0, lever: 0,
    };
    void this.ctx.fade(() => {
      this.transit.dropTram();
      this.transit.group.add(mesh);
      this.shift = sh;
      this.transit.ghost = sh;
      player.mode = 'transit';
      player.setVisible(false);
      this.footView = rig.firstPerson;
      this.inside = this.seated = false;
      rig.firstPerson = false;
      rig.setMode(36, 7, true);
      this.place(sh);
      rig.target.copy(mesh.position);
      rig.snap();
      hud.notify(t('tram.shiftStart', { ...helpKeys(this.ctx.input.bindings), line: line.route.short, headsign: line.variant.headsign }), 'info', 7000);
    });
  }

  /** omezení rychlosti: oblouky podle poloměru, výhybky (rozbíhání s jinou linkou) 15 km/h, jinak 50 km/h */
  private limits(line: Line): { limit: Float32Array; isSwitch: Uint8Array } {
    const tr = line.track;
    const n = Math.ceil(tr.length / STEP) + 1;
    const limit = new Float32Array(n), isSwitch = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * STEP;
      const [ax, az] = tr.sample(s - 12), [bx, bz] = tr.sample(s), [cx, cz] = tr.sample(s + 12);
      limit[i] = curveLimit(radius3(ax, az, bx, bz, cx, cz));
    }
    // sdílená kolej s jinou linkou: mřížka bodů ostatních tramvajových kolejí po 2 m
    const CELL = 10;
    const grid = new Map<string, number[]>();
    for (const l of this.transit.lines) {
      if (l.route.mode !== 'tram' || l.route === line.route) continue;
      for (let s = 0; s <= l.track.length; s += 2) {
        const [x, z] = l.track.sample(s);
        const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
        let a = grid.get(k);
        if (!a) grid.set(k, (a = []));
        a.push(x, z);
      }
    }
    const shared = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const [x, z] = tr.sample(i * STEP);
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      let best = Infinity;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const a = grid.get(`${cx + dx},${cz + dz}`);
        if (a) for (let j = 0; j < a.length; j += 2) best = Math.min(best, Math.hypot(a[j] - x, a[j + 1] - z));
      }
      shared[i] = best < 1.3 ? 1 : 0;
    }
    for (let i = 1; i < n; i++) if (shared[i] !== shared[i - 1]) {
      // výhybka (nebo křížení) v místě rozbíhání: ±10 m
      for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) { isSwitch[k] = 1; limit[k] = Math.min(limit[k], SWITCH_LIMIT); }
    }
    return { limit, isSwitch };
  }

  private limitAt(sh: Shift, s: number): number {
    const i = clamp(Math.round(s / STEP), 0, sh.limit.length - 1);
    return Math.min(sh.limit[i], 50 / 3.6);
  }

  /** nejbližší nižší omezení před tramvají (do 120 m) */
  private upcoming(sh: Shift): { dist: number; v: number; sw: boolean } | null {
    const cur = this.limitAt(sh, sh.s);
    for (let d = STEP; d <= 120; d += STEP) {
      const v = this.limitAt(sh, sh.s + d);
      if (v < cur - 0.5) return { dist: d, v, sw: !!sh.isSwitch[clamp(Math.round((sh.s + d) / STEP), 0, sh.isSwitch.length - 1)] };
    }
    return null;
  }

  update(dt: number, work = dt): void {
    const sh = this.shift;
    if (!sh) { this.offerDepot(); return; }
    const { input, hud } = this.ctx;
    const line = sh.line, stops = line.variant.stops;
    sh.t += dt;
    sh.worked += work;
    // ovládání
    const throttle = input.isDown('KeyW') && !sh.doors ? 1 : 0;
    const brake = input.isDown('KeyS') ? 1 : 0;
    const emergency = input.isDown('Space');
    let a = throttle * 1.3 - brake * 1.6 - (throttle ? 0 : 0.08);
    if (emergency) a = -3.2;
    sh.lever += ((emergency ? -1 : throttle ? 0.75 : brake ? -0.7 : 0) - sh.lever) * Math.min(1, dt * 9);
    if (emergency && sh.speed > 5 && !this.emergencyNoted) { this.emergencyNoted = true; sh.loss.roughEvents++; this.penalize(sh, 20, t('tram.emergency')); }
    if (!emergency) this.emergencyNoted = false;
    sh.speed = clamp(sh.speed + a * dt, 0, MAX_V);
    if (sh.doors && sh.speed > 0.3) { this.penalize(sh, 100, t('tram.doorsOpen')); sh.doors = false; }
    const oldS = sh.s;
    sh.s = Math.min(line.track.length, sh.s + sh.speed * dt);
    const wall = this.transit.wallAhead(), hit = stopAtWall(sh, oldS, wall);
    if (hit > 1) {
      addImpact(sh.loss, hit, 1);
      this.ctx.audio.crash();
      this.penalize(sh, 250, t('tram.collision'));
    } else if (!brakeNow('tram', sh.speed, wall.at - sh.s, wall.pace)) sh.alerted = false;
    else if (!sh.alerted) { sh.alerted = true; this.ctx.audio.tramBell(); hud.notify(t('tram.brakeNow'), 'bad', 2500); }
    while (sh.signalIndex < sh.signals.length && sh.signals[sh.signalIndex].s <= sh.s) {
      const hit = sh.signals[sh.signalIndex++];
      if (hit.s > oldS && this.traffic().colorOf(hit.stop) === 'red') {
        sh.loss.redLights++;
        this.penalize(sh, 100, t('tram.red'));
      }
    }
    // uzavírka kvůli závodu: řidič o ní ví předem a směna končí na poslední zastávce před tratí
    const cut = shiftEnd(this.transit.closure.ranges(line.track), line.stopS, Math.min(oldS, line.stopS[sh.next] ?? Infinity));
    if (cut) {
      if (cut.last >= sh.next && sh.toldEnd !== cut.last) { sh.toldEnd = cut.last; hud.notify(t('tram.closureAhead', { name: stops[cut.last].name }), 'info', 9000); }
      if (sh.s >= cut.at && !sh.doors) {
        sh.s = Math.max(oldS, cut.at); sh.speed = 0;
        // u poslední zastávky ještě může otevřít dveře, jinak směna končí hned
        if (sh.next > cut.last || sh.s - line.stopS[cut.last] > 8) { this.end(t('tram.closureDone'), true, true); return; }
      }
    }
    // rychlost v oblouku / výhybce
    const lim = this.limitAt(sh, sh.s);
    if (sh.speed > lim + 0.6) {
      sh.overspeed += dt;
      this.fine(sh, (sh.speed - lim) * 3.6 * dt * 0.8, t('tram.fineSpeed'));
      if (sh.speed > lim * 1.9 && lim <= 20 / 3.6) {
        sh.loss.impacts++; sh.loss.vehicleDamage += 250;
        this.penalize(sh, 250, t('tram.derail'));
        sh.speed = 0;
      } else if (sh.overspeed > 0.6 && sh.warned !== Math.round(sh.s / 50)) {
        sh.warned = Math.round(sh.s / 50);
        hud.notify(t('tram.overspeed', { v: Math.round(sh.speed * 3.6), lim: Math.round(lim * 3.6) }), 'bad', 2500);
      }
    } else sh.overspeed = 0;
    // zastávky
    if (sh.next < stops.length) {
      const stopS = line.stopS[sh.next];
      const off = sh.s - stopS;
      if (off > 15 && !sh.doors) {
        sh.missedStop = true;
        this.penalize(sh, 80, t('tram.missedStop', { name: stops[sh.next].name }));
        sh.next++;
      } else if (Math.abs(off) < 10 && sh.speed < 0.3) {
        if (!sh.doors) this.ctx.offerInteraction({ key: 'KeyE', label: t('tram.openDoors', { name: stops[sh.next].name }), dist: 0, action: () => this.openDoors(sh) });
      }
    }
    if (sh.doors) {
      sh.doorsOpenFor += work;
      const ready = sh.doorsOpenFor > 5;
      this.ctx.offerInteraction({ key: 'KeyE', label: t(ready ? 'tram.closeDoors' : 'tram.boarding'), dist: 0, action: () => { if (ready) this.closeDoors(sh); } });
    }
    if (sh.speed < 0.3) this.ctx.offerInteraction({ key: 'KeyF', label: t('tram.endShift'), dist: 0, action: () => this.end(t('tram.endedEarly')) });
    // konec trasy ve výřezu
    if (sh.s >= line.track.length - 1 && sh.next >= stops.length) this.end(t('tram.terminus'), true);
    if (!this.shift) return;
    this.place(sh);
    const { player, rig } = this.ctx;
    player.pos.copy(sh.mesh.position);
    player.speed = sh.speed;
    rig.target.copy(sh.mesh.position);
    rig.followYaw = sh.mesh.rotation.y;
    if (input.pressed('KeyV') && !input.uiOpen) this.inside = !this.inside;
    this.view(sh, dt);
    this.ctx.audio.engine('tram', throttle, sh.speed > 0.5 || throttle > 0);
    hud.setMission(this.status(sh));
  }
  private emergencyNoted = false;

  /** hráč se dívá z místa řidiče (V přepíná pohled zvenku) */
  private inside = false;
  private seated = false;
  private footView = false;
  private readonly eye = { pos: new THREE.Vector3(), heading: 0, pitch: 0 };
  private readonly frame = new THREE.Matrix4();
  private display: DriverDisplay | null = null;
  /** hráč vidí vlastní ruce na páce a pultu; jen v kabině Ultra, jednoduchý vůz je nemá kam položit */
  ownHands = false;
  private view(sh: Shift, dt: number): void {
    const { rig, player } = this.ctx, sits = this.inside;
    // v Ultra vůz kreslí podrobná dávka, jinak má z kabiny vůz s vnitřkem; stále jediné volání kreslení
    const body = sits && !sh.mesh.userData.ultraCabin ? drivenInside() : this.transit.tramGeo;
    if (sh.mesh.geometry !== body) sh.mesh.geometry = body;
    // jednoduchý vůz je z kabiny vcelku: v oblouku se srovná podle předního článku, aby řidič seděl nad kolejí
    if (sits && !sh.mesh.userData.ultraCabin) seatOf(sh.mesh)?.alignFront(sh.mesh);
    if (sits) {
      const eye = driverEye(cabFrame(sh.mesh, this.frame), this.eye);
      rig.followYaw = eye.heading;
      rig.firstPersonSeat = true;
      rig.firstPersonHeading = 0;
      rig.firstPersonOffset.copy(this.eye.pos).sub(rig.target);
    } else rig.firstPersonSeat = false;
    rig.firstPerson = sits;
    rig.followPitch = sits ? this.eye.pitch : 0.22;
    this.showDisplay(sh, sits);
    this.ownHands = sits && !!sh.mesh.userData.ultraCabin;
    sh.cabView = sits;
    player.setVisible(this.ownHands);
    if (this.ownHands) {
      const body = player.avatar;
      body.root.quaternion.setFromRotationMatrix(this.frame);
      body.root.position.set(...DRIVER_ROOT).applyMatrix4(this.frame);
      body.animate(dt, 0, 'sit', deskRig(sh.lever));
    }
    if (sits !== this.seated) { this.seated = sits; rig.yaw = rig.followYaw; rig.pitch = rig.followPitch; rig.snap(); }
  }

  /** zpoždění (s) vůči jízdnímu řádu, čas odjezdu a vzdálenost příští zastávky; null za poslední zastávkou */
  private nextCall(sh: Shift): { name: string; d: number; delay: number; at: number } | null {
    const stop = sh.line.variant.stops[sh.next];
    if (!stop) return null;
    const { stopS } = sh.line, d = Math.round(stopS[sh.next] - sh.s), i = sh.next - sh.startIdx, at = sh.timetable[i];
    const delay = Math.round(busDelay(sh.t - sh.legStart, at, sh.timetable[Math.max(0, i - 1)], d, i ? stopS[sh.next] - stopS[sh.next - 1] : 0));
    return { name: stop.name, d, delay, at: sh.clock + at };
  }

  private showDisplay(sh: Shift, on: boolean): void {
    if (!on) { if (this.display) this.display.mesh.visible = false; return; }
    if (!this.display) this.transit.group.add((this.display = new DriverDisplay()).mesh);
    const { mesh } = this.display, call = this.nextCall(sh), step = call ? Math.round(call.delay / 10) * 10 : 0;
    mesh.visible = true;
    displayMatrix(this.frame, mesh.matrix, !sh.mesh.userData.ultraCabin); mesh.matrixWorldNeedsUpdate = true;
    this.display.update({
      line: sh.line.route.short, headsign: sh.line.variant.headsign, stop: call?.name ?? '', distance: call ? fmtDist(shownDistance(call.d)) : '',
      departure: call ? fmtTime(call.at) : '', delay: call ? step ? t(step > 0 ? 'tram.late' : 'tram.early', { s: Math.abs(step) }) : t('tram.onTime') : '', late: step > 0,
      speed: Math.round(sh.speed * 3.6), limit: Math.round(this.limitAt(sh, sh.s) * 3.6),
    });
  }

  /** panel jízdy v HUD: linka a směr, rychlost a omezení, příští zastávka */
  status(sh: Shift): string {
    const lim = Math.round(this.limitAt(sh, sh.s) * 3.6);
    const head = [`🚋 ${sh.line.route.short} → ${sh.line.variant.headsign}`, whole(t('tram.score', { n: sh.served ? Math.round(sh.scoreSum / sh.served) : 100 }))];
    const parts = [`${Math.round(sh.speed * 3.6)}/${lim} km/h`], stop: string[] = [];
    const up = this.upcoming(sh);
    if (up) parts.push(t(up.sw ? 'tram.switch' : 'tram.curve', { v: Math.round(up.v * 3.6), d: up.dist }));
    if (up?.sw) {
      const track = sh.line.track, s = sh.s + up.dist;
      parts[parts.length - 1] += ' ' + switchArrow(track.sample(s-14)[2], track.sample(s+28)[2]);
    }
    const ahead = Math.round(this.transit.wallAhead().at - sh.s);
    if (ahead <= 100) parts.push(t('tram.ahead', { d: Math.max(0, ahead) }));
    const hit = sh.signals[sh.signalIndex];
    if (hit && hit.s-sh.s <= 120) {
      const lamp = this.traffic().colorOf(hit.stop);
      parts.push(t(lamp === 'off' ? 'tram.signal.police' : `tram.signal.${lamp}`, {d: Math.round(hit.s-sh.s)}));
    }
    const call = this.nextCall(sh);
    if (call) {
      const { name, d, delay, at } = call;
      stop.push(t('tram.stopDist', { name, d }), fmtTime(at), whole(t(delay >= 0 ? 'tram.late' : 'tram.early', { s: Math.abs(delay) })));
    }
    return panelRows(head, parts.map(whole), stop);
  }

  private fine(sh: Shift, n: number, why: string): void {
    sh.penalties += n;
    sh.fines.set(why, (sh.fines.get(why) ?? 0) + n);
  }

  private penalize(sh: Shift, n: number, msg: string): void {
    this.fine(sh, n, msg);
    this.ctx.hud.notify(t('tram.penalty', { msg, amount: formatKc(n) }), 'bad', 3500);
  }

  openDoors(sh: Shift): void {
    const st = sh.line.variant.stops[sh.next];
    const delay = sh.t - sh.legStart - sh.timetable[sh.next - sh.startIdx];
    const score = stopScore(delay, sh.s - sh.line.stopS[sh.next]);
    sh.doors = true;
    sh.doorsOpenFor = 0;
    sh.served++;
    sh.scoreSum += score;
    const late = Math.round(delay);
    this.ctx.audio.announce(st.name, 'transit.stop.other', { name: st.name });
    const timing = late > 0 ? t('tram.late', { s: late }) : late < 0 ? t('tram.early', { s: -late }) : t('tram.onTime');
    this.ctx.hud.notify(t('tram.stopResult', { name: st.name, timing, count: score }), score >= 70 ? 'good' : 'info', 3000);
  }

  closeDoors(sh: Shift): void {
    sh.doors = false;
    const i = sh.next - sh.startIdx;
    if (i > 0 && sh.previous === sh.next-1) sh.credited += sh.timetable[i]-sh.timetable[i-1];
    sh.previous = sh.next++;
    this.ctx.audio.tramBell();
    const cut = shiftEnd(this.transit.closure.ranges(sh.line.track), sh.line.stopS, Math.min(sh.s, sh.line.stopS[sh.next - 1]));
    if (cut && sh.next > cut.last) { this.end(t('tram.closureDone'), true, true); return; }
    if (sh.next === sh.line.stopS.length) {
      const back = sh.full && sh.worked < DUTY_SECONDS ? this.reverse(sh.line) : undefined;
      if (!back) { this.end(t('tram.terminusDone'), true, true); return; }
      sh.clock += sh.t-sh.legStart;
      Object.assign(sh, this.limits(back), { line: back, timetable: busTimes(back.variant.stops)!,
        s: back.stopS[0], speed: 0, next: 0, startIdx: 0, legStart: sh.t, previous: -1, toldEnd: -1,
        signals: tramSignals(back.track, this.traffic().signalStops), signalIndex: 0 });
    }
    const name = sh.line.variant.stops[sh.next].name;
    this.ctx.audio.announce(name, 'transit.stop.other', { name });
  }

  /** konec směny: výplata podle přesnosti a pokut */
  end(reason: string, terminus = false, completed = false): void {
    const sh = this.shift;
    if (!sh) return;
    const { player, rig, hud, collision } = this.ctx;
    const h = sh.mesh.rotation.y;
    const exit = vehicleExit(collision, sh.mesh.position, h + Math.PI, 1.8, false);
    if (!exit && !terminus) { hud.notify(t('veh.noExit'), 'bad'); return; }
    // Konec trati může být bez přístupného chodníku, např. uříznutá trasa na hranici mapy.
    const spot = exit ? { ...exit, heading: h } : { ...sh.startPos, yHint: sh.startPos.y };
    const avg = sh.served ? sh.scoreSum / sh.served : 0;
    const penalties = Math.round(sh.penalties);
    // samotné otevření dveří na výchozí zastávce není odjetá směna
    const gross = busPay(sh.worked, sh.credited), wage = sh.full && gross ? wageLine(paidSeconds(sh.worked, sh.credited), BUS_HOURLY, gross) : null;
    const pay = sh.full ? Math.max(0, gross - penalties) : sh.s > sh.line.stopS[sh.startIdx] + 50 ? driverPay(sh.served, avg, penalties) : 0;
    // Pokuty už jsou ve výplatě; z hodnocení převezmeme jen hvězdy.
    // Dílčí výplata patří i za přerušenou jízdu, záznam jen za celou službu od nástupu.
    if (completed && !sh.missedStop) {
      const stars = settleRating({ stars: Math.max(1, Math.round(avg / 20)), pay: 0, tip: 0 }, sh.loss).stars;
      this.onCompleted?.({ stars, pay, tip: 0 });
    }
    this.last = { served: sh.served, avg: Math.round(avg), penalties, pay };
    if (pay > 0) this.ctx.economy.earn(pay, t('tram.payLog', { line: sh.line.route.short }));
    this.shift = null;
    this.ownHands = false;
    this.transit.ghost = null;
    // odstavený vůz je zase vidět zvenku
    sh.cabView = false; sh.mesh.geometry = this.transit.tramGeo;
    this.transit.leaveTram(sh);
    player.mode = 'foot';
    player.setVisible(true);
    player.spawn(spot.x, spot.z, spot.heading, spot.yHint);
    rig.setMode(6, 1.7, false);
    rig.firstPersonSeat = false;
    rig.followPitch = 0.22;
    rig.firstPerson = this.footView;
    this.display?.dispose(); this.display = null;
    this.ctx.audio.stopEngine();
    hud.setMission('');
    // jízda opravdu nebyla: jen otevřené dveře na výchozí zastávce, nic nevynechal a nic nedostane; pokutu ale musí vidět
    const noRide = !sh.credited && sh.served <= 1 && !sh.missedStop && !penalties && !gross && !pay;
    hud.dialog(t('tram.endTitle'), noRide ? `${reason}<br>${t('transit.dutyNoRide')}`
      : t('tram.endText', { reason, served: sh.served, avg: Math.round(avg), fines: finesLine(penalties, sh.fines, formatKc),
        pay: !wage ? formatKc(pay) : penalties ? t('tram.afterFines', { wage, pay: formatKc(pay) }) : wage }), []);
  }

  private place(sh: Shift): void {
    const tr = sh.line.track, L = tr.length;
    const len = TRAM_TYPES.articulated.length;
    const sMid = clamp(sh.s - len / 2, 0, L);
    const [x, z, h] = tr.sample(sMid);
    const [fx, fz] = tr.sample(clamp(sh.s, 0, L));
    const [bx, bz] = tr.sample(clamp(sh.s - len, 0, L));
    sh.y = this.ctx.collision.bridges.stefanikDeckAt(x, z)
      ?? this.ctx.collision.groundAt(x, z, sh.y ? sh.y + 3 : Infinity).y;
    sh.mesh.position.set(x, sh.y, z);
    this.transit.seatTram(sh.mesh, TRAM_SEATS.articulated, tr, sMid, Math.atan2(fx - bx, fz - bz) || h);
  }

  /** vozovna: zastávka „Vozovna …“ nabídne směnu */
  private offerDepot(): void {
    if (this.ctx.player.mode !== 'foot') return;
    const p = this.ctx.player.pos;
    for (const st of this.transit.stops) {
      if (st.mode !== 'tram' || !st.name.startsWith('Vozovna')) continue;
      const d = Math.hypot(st.x - p.x, st.z - p.z);
      if (d < 15) { this.ctx.offerInteraction({ key: 'KeyE', label: t('tram.depot', { name: st.name }), dist: d + 3, action: () => this.openMenu(st.name) }); return; }
    }
  }
}
