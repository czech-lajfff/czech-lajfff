import type { Jobs } from '../save/jobs';
import type { GameCtx } from '../core/ctx';
import type { Weather } from '../city/Weather';
import { fmtDist, fmtMoney, fmtPct, t } from '../i18n';
import { MissionRunner, type Mission } from '../missions/MissionRunner';
import type { RoadGraph } from '../roads/RoadGraph';
import type { MaintenanceResult, MaintenanceSave, MaintenanceShift } from '../save/maintenanceSave';
import type { Maps } from '../ui/Maps';
import type { Phone } from '../ui/Phone';
import { BLADE_AHEAD, MAINTENANCE_COLOR } from '../vehicles/maintenanceModel';
import { carriageLift } from '../roads/surfaceLevels';
import { AwaySnow, MIN_SNOW, PloughTrack } from '../world/ploughTrack';
import { vehicleExit } from '../vehicles/vehicleExit';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { bladeHeight, coverMovement, maintenanceKind, moveBlade, workAhead, MIN_COVERAGE, rateCoverage, shiftBase, shiftLimit, spanLength, type MaintenanceKind, type Span } from './maintenanceLogic';
import { planWorkRoute, prepareWorkRoute, type WorkRoute } from './maintenanceRoute';
import { formatClock } from './courierLogic';

const ID = 'road-maintenance';
const SUBMIT_SPEED = 0.5;
/** radlice s menší mezerou už sníh hrne (m) */
const CUTTING = 0.03;
const modeFor = (truck: Vehicle) => ({ kind: 'vehicle', id: truck.model.root.uuid }) as const;

export class RoadMaintenance {
  onCompleted?: () => void;
  private work: { route: WorkRoute; spans: Span[][]; covered: number; mission: Mission; truck: Vehicle } | null = null;
  private pending?: MaintenanceShift;
  private retired?: Vehicle;
  private readonly track = new PloughTrack();
  /** uložený pruh čeká na historii sněžení: `time.abs` uložení a načtení */
  private away: AwaySnow | null = null;
  private last?: MaintenanceResult;
  private previous: { x: number; z: number } | null = null;
  private offer: { kind: MaintenanceKind; route: WorkRoute; truck: MaintenanceShift['truck'] } | null = null;

  constructor(private ctx: GameCtx, private vehicles: VehicleManager, phone: Phone, private maps: Maps,
    private graph: () => RoadGraph | null, private weather: () => Weather, private busy: () => boolean) {
    phone.extraApps.push({
      id: 'maintenance', icon: '🚧', get label() { return t('maintenance.title'); },
      open: () => { this.offer = this.plan(); return this.screen(); },
      act: (action) => {
        if (!action.startsWith('ap:maintenance:')) return;
        if (action === 'ap:maintenance:accept') this.start();
        if (action === 'ap:maintenance:cancel') this.finish('cancelled');
        if (action === 'ap:maintenance:locate') this.locate();
        if (action === 'ap:maintenance:submit') this.submit();
        return this.screen();
      },
    });
    maps.overlays.push((g, toScreen, scale) => this.drawMap(g, toScreen, scale));
    vehicles.onEnter.push(v => {
      if (v !== this.work?.truck) return;
      this.clearPickup();
      this.previous = { x: v.pos.x, z: v.pos.z };
    });
    vehicles.onExit.push(v => {
      if (v === this.retired) { this.vehicles.removeVehicle(v); this.retired = undefined; }
      if (v !== this.work?.truck) return;
      this.previous = null;
    });
  }

  get active(): boolean { return !!(this.work || this.pending); }
  get driving(): boolean { return !!this.work && this.vehicles.current === this.work.truck; }
  private get coverage(): number { return this.work ? Math.min(1, this.work.covered / this.work.route.meters) : 0; }

  private kind(): MaintenanceKind {
    const w = this.weather();
    return maintenanceKind(this.ctx.time.today.m, w.p.snow, w.snowCover, w.temp, Math.max(w.wet, w.p.rain));
  }

  private plan(): RoadMaintenance['offer'] {
    const g = this.graph(), p = this.ctx.cityPos;
    if (!g || this.work || this.pending || !this.ctx.canTravel || this.busy()) return null;
    const kind = this.kind(), route = planWorkRoute(g, p.x, p.z, kind === 'salt' || kind === 'plough');
    if (!route) return null;
    const { x, z, dx, dz, radius } = route.segments[0];
    const h = Math.atan2(dx, dz), side = Math.min(2, Math.max(0, radius / 2));
    const tx = x - dz * side, tz = z + dx * side;
    if (!this.ctx.world.isAreaLoaded(tx, tz, 0) || this.vehicles.vehicles.some(v => Math.hypot(tx - v.pos.x, tz - v.pos.z) < 3)) return null;
    const ground = this.ctx.collision.groundAt(tx, tz, this.ctx.player.pos.y);
    const free = this.ctx.collision.resolve(tx, tz, 1.1, ground.y, 1.65);
    if (ground.water || free.hit || Math.abs(ground.y - this.ctx.player.pos.y) > 5) return null;
    return { kind, route, truck: { x: tx, z: tz, h, y: ground.y } };
  }

  private start(): void {
    // Stav hry a počasí se od otevření nabídky mohou změnit.
    const plan = this.offer;
    this.offer = null;
    if (!plan || this.work || this.pending || !this.ctx.canTravel || this.busy() ||
        plan.kind !== this.kind() || Math.hypot(plan.truck.x - this.ctx.cityPos.x, plan.truck.z - this.ctx.cityPos.z) > 54 ||
        this.vehicles.vehicles.some(v => Math.hypot(plan.truck.x - v.pos.x, plan.truck.z - v.pos.z) < 3)) {
      this.ctx.hud.notify(t('maintenance.noOffer'), 'info'); return;
    }
    this.activate(plan.kind, plan.route, plan.truck, plan.route.steps.map(() => []), 0);
    this.locate();
  }

  private activate(kind: MaintenanceKind, route: WorkRoute, pos: MaintenanceShift['truck'], spans: Span[][], clock: number): void {
    const limit = shiftLimit(route.meters, route.roadTime);
    const truck = new Vehicle('van', pos.x, pos.z, pos.h, MAINTENANCE_COLOR, true, undefined, kind);
    this.vehicles.addVehicle(truck);
    // Při obnově ještě nemusí být načtený povrch u vozu (hráč může být jinde).
    if (pos.tunnelId !== undefined) this.vehicles.restoreParkedBore(truck, pos.tunnelId);
    else truck.pos.y = pos.y;
    const mode = modeFor(truck);
    const mission = MissionRunner.accept(MissionRunner.offer({
      id: ID, kind: 'maintenance', objectives: [{ kind: 'coverage', minimum: MIN_COVERAGE, maxSpeed: SUBMIT_SPEED }],
      vehicleId: mode.id, limit, base: shiftBase(kind, limit * 0.8),
    }), mode);
    this.work = { route, truck, spans, covered: spans.reduce((m, s) => m + spanLength(s), 0), mission: { ...mission, clock } };
  }

  saveJob(): Pick<Jobs, 'maintenance'> { return { maintenance: this.serialize() }; }

  loadJob(jobs?: Jobs): void {
    this.pending = jobs?.maintenance?.shift;
    this.last = jobs?.maintenance?.last;
    const plough = jobs?.maintenance?.plough;
    if (plough) { this.track.load(plough.swaths); this.away = new AwaySnow(plough.at, this.ctx.time.abs); }
  }

  serialize(): MaintenanceSave | undefined {
    const w = this.work, swaths = this.track.save(), plough = swaths.length ? { plough: { at: this.away?.savedAt(this.ctx.time.abs) ?? this.ctx.time.abs, swaths } } : {};
    if (!w) return this.pending || this.last || swaths.length ? { shift: this.pending, last: this.last, ...plough } : undefined;
    const { x, y, z } = w.truck.pos;
    const h = Math.atan2(Math.sin(w.truck.heading), Math.cos(w.truck.heading));
    return { last: this.last, ...plough, shift: { kind: w.truck.maintenance!, steps: w.route.steps,
      fingerprint: w.route.fingerprint, spans: w.spans, clock: w.mission.clock, truck: { x, y, z, h, tunnelId: w.truck.bore?.id } } };
  }

  /** Uložení během jízdy i před vystoupením po odevzdání směny vrátí hráče pěšky k vozu. */
  saveSpot() {
    const v = this.vehicles.current;
    if (!v || (v !== this.work?.truck && v !== this.retired) || !this.ctx.outdoors) return null;
    const p = vehicleExit(this.ctx.collision, v.pos, v.heading, v.spec.radius, false, v.bore);
    return p ? { x: p.x, z: p.z, y: v.bore ? p.yHint : this.ctx.collision.groundAt(p.x, p.z, p.yHint).y, heading: v.heading } : null;
  }

  private restore(g: RoadGraph, data: MaintenanceShift): void {
    const route = prepareWorkRoute(g, data.steps);
    if (!route || route.fingerprint !== data.fingerprint || data.clock > shiftLimit(route.meters, route.roadTime) ||
        data.spans.some((spans, i) => spans.some(([, hi]) => hi > route.lengths[i] + 1e-6))) {
      this.ctx.hud.notify(t('maintenance.restoreFailed'), 'bad'); return;
    }
    this.activate(data.kind, route, data.truck, data.spans, data.clock);
  }

  update(dt: number): void {
    if (this.pending) {
      const g = this.graph();
      if (g) { const data = this.pending; this.pending = undefined; this.restore(g, data); }
    }
    this.plough(dt);
    const w = this.work;
    if (!w) return;
    if (!this.vehicles.vehicles.includes(w.truck)) { this.finish('lost'); return; }
    if (!this.driving) return;
    const p = w.truck.pos;
    if (this.previous && w.truck.speed > 0) w.covered += coverMovement(w.route.segments, w.spans, this.previous, p, dt);
    if (!this.previous) this.previous = { x: p.x, z: p.z };
    else { this.previous.x = p.x; this.previous.z = p.z; }
    w.mission = MissionRunner.advance(w.mission, { mode: modeFor(w.truck), dt, position: p });
    if (w.mission.state === 'failed') { this.finish('timeout'); return; }
    if (this.coverage >= MIN_COVERAGE && Math.abs(w.truck.speed) < SUBMIT_SPEED) {
      this.ctx.offerInteraction({ key: 'KeyE', dist: -1, label: t('maintenance.submit'), action: () => this.submit() });
    }
  }

  /** Radlice jde sama dolů před neodhrnutým úsekem a nahoru při přejezdu, couvání, v tunelu a bez sněhu; dole nechává odhrnutý pruh. */
  private plough(dt: number): void {
    const w = this.work, v = w?.truck ?? this.retired, weather = this.weather(), snowy = weather.snowCover >= MIN_SNOW;
    if (v?.blade) {
      const { x, z } = v.pos, s = Math.sin(v.heading), c = Math.cos(v.heading);
      const step = w && v === w.truck && this.driving && snowy && !v.bore && v.speed > -0.1
        ? workAhead(w.route.segments, w.spans, v.pos, s, c, Math.max(6, v.speed * 2)) : -1, g = this.graph();
      if (step >= 0 && g) v.blade.lift = carriageLift(g.className(w!.route.steps[step].edge));
      v.blade.up = moveBlade(v.blade.up, step >= 0, dt);
      if (snowy && v.speed > 0.1 && bladeHeight(v.blade.up) < CUTTING) this.track.add(x + s * BLADE_AHEAD, z + c * BLADE_AHEAD);
      else if (bladeHeight(v.blade.up) >= CUTTING) this.track.lift();
    } else this.track.lift();
    if (this.away) {
      const { abs, live } = this.ctx.time, state = this.away.settle(this.track, weather.snowHistory(live), abs, snowy, weather.winterCover(live));
      if (state === 'hide') { this.track.hide(); return; }
      if (state === 'done') this.away = null;
    }
    this.track.update(dt, weather.p.snow, snowy, this.ctx.rig.camera.position);
  }

  private submit(): void {
    const w = this.work;
    if (!w || !this.driving || !this.ctx.outdoors) return;
    const before = w.mission, coverage = this.coverage;
    const after = MissionRunner.advance(before, {
      mode: modeFor(w.truck), dt: 0, position: w.truck.pos, speed: Math.abs(w.truck.speed), coverage, submitCoverage: true,
    }, m => rateCoverage(coverage, m.clock, m.limit, m.base));
    if (!after.rating) return;
    const pay = MissionRunner.payout(before, after), stars = after.rating.stars;
    this.last = { pay, stars, fraction: coverage, seconds: after.clock };
    this.release();
    this.ctx.economy.earn(pay, t('maintenance.title'));
    this.onCompleted?.();
    this.ctx.hud.notify(this.resultText(this.last), 'good', 7000);
  }

  private finish(reason: 'cancelled' | 'timeout' | 'lost'): void {
    if (!this.work && !this.pending) return;
    this.pending = undefined;
    if (this.work) this.work.mission = MissionRunner.cancel(this.work.mission);
    this.release();
    this.ctx.hud.notify(t(`maintenance.${reason}`), reason === 'cancelled' ? 'info' : 'bad');
  }

  private release(): void {
    const v = this.work?.truck;
    this.work = null; this.previous = null; this.clearPickup();
    if (v && this.vehicles.current === v) this.retired = v;
    else if (v) this.vehicles.removeVehicle(v);
  }

  private clearPickup(): void {
    this.maps.setMissionPoint(ID, null);
  }

  private locate(): void {
    const v = this.work?.truck;
    if (!v || this.driving) return;
    this.maps.setMissionPoint(ID, { x: v.pos.x, z: v.pos.z, keep: true, get label() { return t('maintenance.pickup'); } });
  }

  panel(): string | null {
    if (!this.ctx.outdoors) return null;
    if (this.pending) return t('maintenance.loading');
    return this.work ? this.progressText() : null;
  }

  private progressText(): string {
    const w = this.work!;
    return t('maintenance.progress', { kind: w.truck.label, coverage: fmtPct(this.coverage), time: formatClock(w.mission.limit - w.mission.clock) });
  }

  private resultText(r: MaintenanceResult): string {
    return t('maintenance.result', { stars: '★'.repeat(r.stars) + '☆'.repeat(5 - r.stars),
      coverage: fmtPct(r.fraction), time: formatClock(r.seconds), pay: fmtMoney(r.pay) });
  }

  private screen(): [string, string] {
    const button = (action: 'accept' | 'cancel' | 'locate' | 'submit') =>
      `<button data-a="ap:maintenance:${action}">${t(`maintenance.${action}`)}</button>`;
    let body: string;
    if (this.work || this.pending) {
      body = this.work ? `<p>${this.progressText()}</p>` : `<p>${t('maintenance.loading')}</p>`;
      body += `<p>${t(this.driving ? 'maintenance.drive' : 'maintenance.board')}</p>`;
      if (this.work && !this.driving) body += button('locate');
      if (this.driving && this.coverage >= MIN_COVERAGE) body += button('submit');
      body += button('cancel');
    } else if (this.offer) {
      const { route: r, kind } = this.offer, limit = shiftLimit(r.meters, r.roadTime);
      body = `<p>${t('maintenance.offer', { kind: t(`maintenance.${kind}`), length: fmtDist(r.meters),
        time: formatClock(limit), pay: fmtMoney(Math.round(shiftBase(kind, limit * 0.8))) })}</p>${button('accept')}`;
    } else body = `<p>${t(this.graph() ? 'maintenance.noOffer' : 'maintenance.loading')}</p>`;
    if (this.last) body += `<p>${t('maintenance.last', { result: this.resultText(this.last) })}</p>`;
    return [t('maintenance.title'), body];
  }

  private drawMap(g: CanvasRenderingContext2D, toScreen: (x: number, z: number) => [number, number], scale: number): void {
    const w = this.work;
    if (!w) return;
    g.save();
    g.lineWidth = 3; g.lineCap = 'round';
    g.strokeStyle = '#e88324';
    g.beginPath();
    for (const line of w.route.lines) {
      g.moveTo(...toScreen(line[0], line[1]));
      for (let i = 2; i < line.length; i += 2) g.lineTo(...toScreen(line[i], line[i + 1]));
    }
    g.stroke();
    g.strokeStyle = '#60d890';
    g.beginPath();
    for (const s of w.route.segments) for (const [a, b] of w.spans[s.step]) {
      const lo = Math.max(0, a - s.offset), hi = Math.min(s.length, b - s.offset);
      if (hi <= lo) continue;
      g.moveTo(...toScreen(s.x + s.dx * lo, s.z + s.dz * lo));
      g.lineTo(...toScreen(s.x + s.dx * hi, s.z + s.dz * hi));
    }
    g.stroke();
    if (scale > 0.3) {
      // Bílá šipka na každých 45 m naznačuje orientaci i na odbočkách.
      g.strokeStyle = '#fff';
      g.lineWidth = 1.4;
      g.beginPath();
      for (const { x, z, dx, dz } of w.route.arrows) {
        const [px, pz] = toScreen(x, z);
        g.moveTo(px - dx * 3 - dz * 3, pz - dz * 3 + dx * 3);
        g.lineTo(px + dx * 3, pz + dz * 3);
        g.lineTo(px - dx * 3 + dz * 3, pz - dz * 3 - dx * 3);
      }
      g.stroke();
    }
    const last = w.route.lines.at(-1)!;
    const ex = last[last.length - 2], ez = last[last.length - 1];
    for (const [x, z, color] of [[w.truck.pos.x, w.truck.pos.z, '#fff3ba'], [ex, ez, '#e88324']] as const) {
      g.fillStyle = color;
      g.beginPath(); g.arc(...toScreen(x, z), 4, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
}
