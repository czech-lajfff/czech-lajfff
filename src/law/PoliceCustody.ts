import * as THREE from 'three';
import { formatKc } from '../core/util';
import type { GameCtx } from '../core/ctx';
import { toLocal } from '../geo/proj';
import { t } from '../i18n';
import type { ServicesData, ServiceSite } from '../data/services';
import type { RoadGraph, Route } from '../roads/RoadGraph';
import { BODY_SPECS } from '../vehicles/carSpecs';
import { carModel, type VehicleModel } from '../vehicles/models';
import type { Jobs } from '../activities/jobs/Jobs';
import type { Interiors } from '../interiors/Interiors';
import { policeStationInterior, POLICE_CELL_SPAWN, POLICE_CLEAN_SPOTS, POLICE_RECEPTION_SPAWN } from '../interiors/policeStation';
import { PRISON_WORK_SPOTS, prisonInterior } from '../interiors/prison';
import { mastery } from '../player/skills';
import type { CellPlace } from './CellPastimes';
import { escortRoute } from './escortRoute';
import { safeStorage } from '../settings/device';
import { readCustodyLedger, writeCustodyLedger } from '../save/custodyLedger';
import { retryDelay } from '../world/tileRetry';
import {
  apologyAccepted, courtVerdict, createCustodyCase, decideCustodyCase, expireCustodyState, isClean, postalFine, shortenTerm, mergeCustodyStates, nearestPoliceSite,
  EMPTY_CUSTODY_STATE, markCommunityServiceDone, readCustodyState, type CaseDecision, type CaseStage, type CustodyCase, type CustodyState, type StreetFightReport,
} from './custodyLogic';

interface ServiceCar {
  model: VehicleModel;
  red: THREE.Mesh;
  blue: THREE.Mesh;
  route: Route;
  site: ServiceSite & { kind: 'police' };
  elapsed: number;
  duration: number;
}

/** Průčelí věznice v Soudní ulici: bod před zdí u pamětních desek z OSM, dveře jsou odhad. */
const [PRISON_X, PRISON_Z] = toLocal(50.05774, 14.43776);
/** Příplatek za neuposlechnutí výzvy hlídky. */
const FLED_FINE = 3_000;
/** Pokuta na základě záznamu, když se pachatele nepodařilo dopadnout. */
const POSTAL_FINE = 5_000;

function hash(id: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) value = Math.imul(value ^ id.charCodeAt(i), 0x01000193);
  return value >>> 0;
}

function routePoint(route: Route, progress: number): { x: number; z: number; heading: number } {
  const distance = route.length * Math.min(1, Math.max(0, progress));
  let lo = 0, hi = route.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (route.cum[mid] < distance) lo = mid + 1; else hi = mid;
  }
  const i = Math.max(1, Math.min(route.cum.length - 1, lo));
  const start = route.cum[i - 1], end = route.cum[i];
  const f = end > start ? (distance - start) / (end - start) : 0;
  const x0 = route.points[(i - 1) * 2], z0 = route.points[(i - 1) * 2 + 1];
  const x1 = route.points[i * 2], z1 = route.points[i * 2 + 1];
  return { x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, heading: Math.atan2(x1 - x0, z1 - z0) };
}

/**
 * Consequence boundary for the upcoming street-fight system (#978). It owns only the disposition,
 * custody, station interior and durable record; the caller supplies the wanted level and severity.
 */
export class PoliceCustody {
  private state: CustodyState = { v: 1, revision: 0, recordUntil: null, active: null, communityServiceDue: false };
  private sites: (ServiceSite & { kind: 'police' })[] | null = null;
  private sitesLoading: Promise<(ServiceSite & { kind: 'police' })[] | null> | null = null;
  /** Po výpadku se seznam stanic stáhne znovu; načtený záznam, který čeká na stanici, se do té doby neruší. */
  private sitesFails = 0;
  private sitesRetryAt = 0;
  private awaitingStation: CustodyCase | null = null;
  private transport: ServiceCar | null = null;
  /** relace bez ukládání drží záznam jen v paměti */
  private detached = false;

  constructor(
    private ctx: GameCtx,
    private interiors: Interiors,
    private jobs: Jobs,
    private loadServices: () => Promise<ServicesData | null>,
    private roadsReady: () => Promise<unknown>,
    private graph: () => RoadGraph | null,
    private saveGame: () => boolean,
    /** silnice uzavřená kvůli akci (maraton) */
    private roadClosed: (edge: number) => boolean = () => false,
    /** hráč má rozdělanou jinou práci nebo službu */
    private working: () => boolean = () => false,
  ) {
    interiors.custom.set('police-station', (_name, leave) => policeStationInterior({
      detained: () => this.isDetained,
      releasedForDecision: () => this.state.active?.stage === 'decision',
      remainingMinutes: () => {
        const c = this.state.active;
        return c ? Math.max(0, (Math.min(c.releaseAt, c.legalDeadline) - Date.now()) / 60_000) : 0;
      },
      canLeave: () => !this.state.active,
      leave: () => { if (!this.state.active) void leave(); },
      counter: () => this.stationCounter(),
      cell: () => this.cellDialog(),
    }));
    interiors.custom.set('prison', (_name, leave) => prisonInterior({
      serving: () => this.isImprisoned,
      remainingMinutes: () => this.remainingMs / 60_000,
      leave: () => { if (!this.isImprisoned) void leave(); },
      info: () => this.ctx.hud.dialog(t('law.prison.title'), t('law.prison.waiting', { minutes: Math.ceil(this.remainingMs / 60_000) }), []),
    }));
    jobs.onCommunityServiceComplete = () => this.communityServiceComplete();
    void this.policeSites();
  }

  get currentState(): CustodyState { return this.state; }
  get hasPendingCase(): boolean { return this.state.active !== null; }
  get isDetained(): boolean { return this.state.active?.stage === 'transporting' || this.state.active?.stage === 'detained' || this.isImprisoned; }
  get isImprisoned(): boolean { return this.state.active?.stage === 'prison'; }
  /** Řízení na ulici: hlídka stojí u hráče a čeká na jeho rozhodnutí. */
  get isStreetHearing(): boolean { const c = this.state.active; return !!c && (c.stage === 'street' || c.stage === 'decision' && c.releaseAt <= c.startedAt); }
  /** Bezúhonnost pro nábor a další systémy: `ctx.law.record.clean`. */
  get record(): { readonly clean: boolean } { return { clean: isClean(this.state, Date.now()) }; }
  private get remainingMs(): number {
    const c = this.state.active;
    return c ? Math.max(0, Math.min(c.releaseAt, c.legalDeadline) - Date.now()) : 0;
  }

  /** Místo, kde si hráč může krátit čas; mimo celu null. */
  get cellPlace(): CellPlace | null {
    const type = this.interiors.current?.type;
    if (this.isImprisoned && type === 'prison') return { spots: PRISON_WORK_SPOTS, work: true };
    return this.state.active?.stage === 'detained' && type === 'police-station' ? { spots: POLICE_CLEAN_SPOTS, work: false } : null;
  }

  /** Úklid nebo práce zkrátí dobu o podíl; vrací, zda se něco změnilo. */
  shorten(share: number): boolean {
    const active = this.state.active;
    if (!active) return false;
    const next = shortenTerm(this.state, (active.releaseAt + (active.worked ?? 0) - active.startedAt) * share, Date.now());
    return next !== this.state && this.commit(next);
  }

  /** Pátrání vyprchalo, ale skutek někdo natočil: rozhodnutí o pokutě přijde poštou. */
  identifyFromFootage(offence: 'brawl' | 'evade' | 'race'): void {
    if (this.state.active) return;
    if (!this.commit(postalFine(this.state, offence, POSTAL_FINE, Date.now()))) return;
    this.ctx.economy.spend(POSTAL_FINE, t(`law.offence.${offence}`), true);
    this.ctx.hud.notify(t('law.postalFine', { amount: formatKc(POSTAL_FINE) }), 'bad', 9000);
  }

  /** Merge the replaceable save with the monotonic local record before the player can resume. */
  load(saved: unknown, newGame = false, detached = false): void {
    this.detached = detached;
    if (detached) { this.state = expireCustodyState(readCustodyState(saved) ?? { ...EMPTY_CUSTODY_STATE }, Date.now()); return; }
    if (newGame) {
      this.state = { v: 1, revision: 0, recordUntil: null, active: null, communityServiceDue: false };
      writeCustodyLedger(safeStorage(), this.state);
      return;
    }
    const saveState = readCustodyState(saved);
    const durable = readCustodyLedger(safeStorage());
    const merged = mergeCustodyStates(saveState, durable);
    // Starý slot nesmí po již vyřízeném případu znovu obnovit dřívější pozornost.
    if (durable && durable.revision > (saveState?.revision ?? 0) && !merged.active) this.ctx.wanted.clear();
    this.state = expireCustodyState(merged, Date.now());
    if (durable === null || this.state.revision !== merged.revision) writeCustodyLedger(safeStorage(), this.state);
  }

  /**
   * Single integration point for #978: call after its police response catches the player.
   * Level 4 transports without a fight animation, weapon or hit reaction; lower levels resolve by case severity.
   */
  reportStreetFight(report: StreetFightReport): boolean {
    if (this.state.active || !Number.isFinite(report?.wantedLevel) ||
        !['minor', 'ordinary', 'serious'].includes(report?.severity)) return false;
    const now = Date.now();
    const clean = expireCustodyState(this.state, now);
    const incident = createCustodyCase(report, clean, now);
    const next = { ...clean, revision: clean.revision + 1, active: incident };
    if (!this.commit(next, true)) return false;
    if (incident.stage === 'transporting') {
      // Stop movement immediately; loading the OSM site list or road graph must not leave
      // a short window in which the player can walk away from an already accepted arrest.
      this.ctx.player.mode = 'cutscene';
      this.ctx.player.vel.set(0, 0, 0);
      this.ctx.input.unlock();
      this.ctx.hud.notify(t('law.arrestNotice'), 'bad', 6500);
      void this.dispatch(incident, { x: this.ctx.cityPos.x, z: this.ctx.cityPos.z });
    } else {
      this.showStreetOutcome();
    }
    return true;
  }

  /** Resume an active case after Game.start; never restore the pre-arrest position over it. */
  restoreAfterLoad(): boolean {
    const active = this.state.active;
    if (!active) return false;
    if (active.stage === 'prison') { this.enterPrison(); return true; }
    if (active.releaseAt <= active.startedAt) {
      if (active.stage === 'street') this.showStreetOutcome();
      else if (active.stage === 'decision') this.showDecision();
      return true;
    }
    if (active.stage === 'street') {
      this.showStreetOutcome();
      return true;
    }
    void this.restoreAtStation(active);
    return true;
  }

  update(dt: number): void {
    const now = Date.now();
    const clean = expireCustodyState(this.state, now);
    const served = this.isImprisoned && !clean.active;
    if (clean !== this.state) this.commit(clean);
    if (served) this.ctx.hud.notify(t('law.prison.released'), 'good', 9000);

    if (this.transport) {
      this.updateTransport(Math.max(0, dt));
      return;
    }

    if (this.sitesFails && !this.sitesLoading && now >= this.sitesRetryAt) {
      const waiting = this.awaitingStation;
      this.awaitingStation = null;
      if (waiting && this.state.active?.id === waiting.id) void this.restoreAtStation(waiting);
      else void this.policeSites();
    }

    const active = this.state.active;
    if (active?.stage === 'street' && !this.ctx.hud.dialogOpen) this.showStreetOutcome();
    if (active?.stage === 'decision' && (this.isStreetHearing || this.interiors.current?.type === 'police-station') && !this.ctx.hud.dialogOpen) this.showDecision();

    if (this.state.communityServiceDue && this.ctx.canTravel && !this.jobs.shift && !this.working()) {
      if (this.jobs.startCommunityService()) this.ctx.hud.notify(t('law.communityServiceStart'), 'info', 7000);
    }

    if (!active && this.ctx.canTravel && this.ctx.outdoors && !this.ctx.hud.dialogOpen) this.offerStationEntry();
  }

  private commit(next: CustodyState, requireDurable = false): boolean {
    const durable = this.detached || writeCustodyLedger(safeStorage(), next);
    if (requireDurable && !durable) {
      this.ctx.hud.notify(t('law.saveFailed'), 'bad', 8000);
      return false;
    }
    this.state = next;
    this.saveGame();
    if (!durable) this.ctx.hud.notify(t('law.saveFailed'), 'bad', 8000);
    return true;
  }

  /** `null` = stažení selhalo; prázdný seznam = data jsou, ale stanice v nich není. */
  private async policeSites(): Promise<(ServiceSite & { kind: 'police' })[] | null> {
    if (this.sites) return this.sites;
    if (!this.sitesLoading) {
      this.sitesLoading = this.loadServices().then(data => {
        // null = soubor nepřišel (404 nebo náhradní HTML), ne seznam bez stanic.
        if (!data) throw new Error('Seznam služeben chybí');
        return data.sites.filter((site): site is ServiceSite & { kind: 'police' } =>
          site.kind === 'police' && Array.isArray(site.door) && site.door.length >= 2 &&
          Number.isFinite(site.door[0]) && Number.isFinite(site.door[1]) &&
          !!site.drive && Number.isFinite(site.drive.x) && Number.isFinite(site.drive.z));
      }).then(sites => {
        this.sites = sites;
        this.sitesFails = 0;
        return sites;
      }, error => {
        console.warn('Seznam služeben se nenačetl, zkusím to znovu.', error);
        this.sitesRetryAt = Date.now() + retryDelay(++this.sitesFails);
        return null;
      }).finally(() => { this.sitesLoading = null; });
    }
    return this.sitesLoading;
  }

  private async dispatch(incident: CustodyCase, start: { x: number; z: number }): Promise<void> {
    try {
      const sites = await this.policeSites() ?? [];
      if (this.state.active?.id !== incident.id) return;
      const site = nearestPoliceSite(sites, start);
      if (!site) { this.cancelUnavailableStation(incident.id); return; }
      const linked = { ...this.state, revision: this.state.revision + 1,
        active: { ...incident, stationId: site.id, stage: 'transporting' as const } };
      this.commit(linked);

      await this.roadsReady().catch(() => undefined);
      if (this.state.active?.id !== incident.id) return;
      const graph = this.graph();
      const route = graph ? escortRoute(graph, start, site.drive, this.roadClosed) : null;
      if (!route || route.points.length < 4 || route.length < 8) {
        this.arriveAtStation(site);
        return;
      }
      this.startTransport(site, route);
    } catch {
      this.cancelUnavailableStation(incident.id);
    }
  }

  private cancelUnavailableStation(id: string): void {
    if (this.state.active?.id !== id) return;
    this.commit({ ...this.state, revision: this.state.revision + 1, active: null });
    this.ctx.player.mode = 'foot';
    this.ctx.player.setVisible(true);
    this.ctx.hud.notify(t('law.stationUnavailable'), 'bad', 7000);
  }

  private startTransport(site: ServiceSite & { kind: 'police' }, route: Route): void {
    const model = carModel('#c0c6cb', BODY_SPECS.police);
    model.root.name = 'police-custody-vehicle';
    const lightbar = BODY_SPECS.police.beacon!;
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), new THREE.MeshBasicMaterial({ color: '#d62636', toneMapped: false }));
    const blue = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), new THREE.MeshBasicMaterial({ color: '#245bd3', toneMapped: false }));
    red.position.set(-0.22, lightbar.y, lightbar.z);
    blue.position.set(0.22, lightbar.y, lightbar.z);
    red.name = 'police-light-red'; blue.name = 'police-light-blue';
    model.root.add(red, blue);
    this.ctx.scene.add(model.root);
    const duration = Math.min(35, Math.max(7, (route.time || 10) * 0.35));
    this.transport = { model, red, blue, route, site, elapsed: 0, duration };
    this.ctx.player.mode = 'cutscene';
    this.ctx.player.vel.set(0, 0, 0);
    this.ctx.player.setVisible(false);
    this.ctx.rig.firstPerson = false;
    this.ctx.rig.setMode(8, 2.8, false);
    this.ctx.hud.notify(t('law.transport'), 'info', 5000);
    this.placeTransport(0);
  }

  private placeTransport(progress: number): void {
    const r = this.transport;
    if (!r) return;
    const p = routePoint(r.route, progress);
    const y = this.ctx.collision.groundAt(p.x, p.z).y + 0.04;
    r.model.root.position.set(p.x, y, p.z);
    r.model.root.rotation.set(0, p.heading, 0, 'YXZ');
    r.model.wheels.forEach(wheel => { wheel.rotation.x = -r.route.length * progress / (BODY_SPECS.police.wheelRadius || 0.33); });
    const pulse = Math.floor(r.elapsed * 4) % 2 === 0;
    r.red.visible = pulse;
    r.blue.visible = !pulse;
    this.ctx.rig.target.set(p.x, y + 1.0, p.z);
    this.ctx.rig.yaw = p.heading + 0.12;
    this.ctx.rig.followYaw = p.heading;
  }

  private updateTransport(dt: number): void {
    const r = this.transport;
    if (!r) return;
    r.elapsed += dt;
    const progress = Math.min(1, r.elapsed / r.duration);
    this.placeTransport(progress);
    if (progress >= 1) this.arriveAtStation(r.site);
  }

  private clearTransport(): void {
    const r = this.transport;
    if (!r) return;
    this.ctx.scene.remove(r.model.root);
    r.model.root.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.name === 'car-body') mesh.geometry.dispose();
      if (mesh === r.red || mesh === r.blue) {
        mesh.geometry.dispose();
        const material = mesh.material as THREE.Material;
        material.dispose();
      }
    });
    this.transport = null;
  }

  private arriveAtStation(site: ServiceSite & { kind: 'police' }): void {
    this.clearTransport();
    const active = this.state.active;
    if (!active) return;
    const now = Date.now();
    const stage: CaseStage = now >= Math.min(active.releaseAt, active.legalDeadline) ? 'decision' : 'detained';
    this.commit({ ...this.state, revision: this.state.revision + 1, active: { ...active, stationId: site.id, stage } });
    this.ctx.player.mode = 'foot';
    this.ctx.player.setVisible(true);
    this.enterStation(site, true, stage === 'decision');
  }

  /** Před obnovením převozu se uvolní interiér, do kterého hráč mezitím vešel. */
  private async leaveOtherInterior(): Promise<void> {
    while (this.interiors.busy && this.interiors.current?.type !== 'police-station') {
      if (this.interiors.scene) await this.interiors.exitForTransfer();
      else await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  private async restoreAtStation(active: CustodyCase): Promise<void> {
    const sites = await this.policeSites();
    if (!sites) {
      // Výpadek sítě nesmí uložený případ smazat; zkusí se to znovu z update().
      if (this.state.active?.id === active.id) {
        if (this.sitesFails === 1) this.ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
        this.awaitingStation = active;
      }
      return;
    }
    const site = sites.find(candidate => candidate.id === active.stationId) ?? nearestPoliceSite(sites, this.ctx.cityPos);
    if (this.state.active?.id !== active.id) return;
    if (!site) { this.cancelUnavailableStation(active.id); return; }
    await this.leaveOtherInterior();
    if (this.state.active?.id !== active.id) return;
    const now = Date.now();
    const current = expireCustodyState(this.state, now);
    const currentCase = current.active;
    if (!currentCase) { this.commit(current); return; }
    const stage: CaseStage = currentCase.stage === 'street' ? 'street'
      : (now >= Math.min(currentCase.releaseAt, currentCase.legalDeadline) ? 'decision' : 'detained');
    this.commit({ ...current, revision: current.revision + (currentCase.stage !== stage ? 1 : 0),
      active: { ...currentCase, stationId: site.id, stage } });
    this.ctx.player.mode = 'foot';
    this.ctx.player.setVisible(true);
    this.enterStation(site, true, stage === 'decision');
  }

  private enterStation(site: ServiceSite & { kind: 'police' }, custody: boolean, decision: boolean): void {
    const spawn = custody && !decision ? POLICE_CELL_SPAWN : POLICE_RECEPTION_SPAWN;
    const afterEnter = decision ? () => this.showDecision() : undefined;
    this.interiors.enter('police-station', t('law.stationName'), site.door[0], site.door[1], hash(site.id), undefined, {
      resume: { x: spawn.x, z: spawn.z, heading: Math.PI },
      afterEnter,
    });
  }

  private offerStationEntry(): void {
    const p = this.ctx.player.pos;
    let best: (ServiceSite & { kind: 'police' }) | null = null;
    let dBest = 2.5;
    for (const site of this.sites ?? []) {
      const d = Math.hypot(p.x - site.door[0], p.z - site.door[1]);
      if (d < dBest) { best = site; dBest = d; }
    }
    if (!best) return;
    const site = best;
    // E u stejných dveří patří nástupu do placené služby (ServiceDuty); přednost, aby F místo vstupu nenapadlo chodce vedle
    this.ctx.offerInteraction({ key: 'KeyF', dist: dBest, priority: true, label: t('law.enterStation'), action: () => {
      if (!this.ctx.canTravel || this.state.active) return;
      this.enterStation(site, false, false);
    } });
  }

  private stationCounter(): void {
    const active = this.state.active;
    if (active?.stage === 'decision') { this.showDecision(); return; }
    if (active && this.isDetained) {
      this.cellDialog();
      return;
    }
    this.ctx.hud.dialog(t('law.stationName'), t('law.stationInfo'), [{ label: t('law.ok'), action: () => {} }]);
  }

  private cellDialog(): void {
    const active = this.state.active;
    if (active?.stage === 'decision') { this.showDecision(); return; }
    if (!active || !this.isDetained) {
      this.ctx.hud.dialog(t('law.cell.title'), t('law.cell.info'), [{ label: t('law.ok'), action: () => {} }]);
      return;
    }
    const minutes = Math.max(0, Math.ceil((Math.min(active.releaseAt, active.legalDeadline) - Date.now()) / 60_000));
    this.ctx.hud.dialog(t('law.cell.title'), t('law.cell.waiting', { minutes }), [{ label: t('law.cell.wait'), action: () => {} }]);
  }

  private showStreetOutcome(): void {
    const active = this.state.active;
    if (!active || active.stage !== 'street') return;
    if (active.disposition === 'explanation') {
      this.ctx.hud.dialog(t('law.explanation.title'), t('law.explanation.body'), [{
        label: t('law.ok'), action: () => this.resolve('explanation'),
      }]);
    } else if (active.disposition === 'fine') {
      const amount = this.fineAmount(active, true);
      this.ctx.hud.dialog(t('law.fine.title'), t('law.fine.body', { amount: formatKc(amount) }), [
        { label: t('law.fine.accept', { amount: formatKc(amount) }), action: () => this.resolve('fine', amount) },
        ...(active.talked || active.repeated || active.fled ? [] : [{ label: t('law.apology.offer'), action: () => this.apologise(active) }]),
        { label: t('law.fine.hearing'), action: () => {
          if (this.state.active?.id !== active.id) return;
          this.commit({ ...this.state, revision: this.state.revision + 1,
            active: { ...active, stage: 'decision', disposition: 'hearing' } });
          this.showDecision();
        } },
      ]);
    } else {
      this.commit({ ...this.state, revision: this.state.revision + 1, active: { ...active, stage: 'decision' } });
      this.showDecision();
    }
  }

  private showDecision(): void {
    const active = this.state.active;
    if (!active || active.stage !== 'decision' || this.ctx.hud.dialogOpen) return;
    if (active.disposition === 'explanation') {
      this.ctx.hud.dialog(t('law.explanation.title'), t('law.explanation.release'), [{
        label: t('law.release'), action: () => this.resolve('explanation'),
      }]);
      return;
    }
    if (active.disposition === 'fine') {
      const amount = this.fineAmount(active, true);
      this.ctx.hud.dialog(t('law.fine.title'), t('law.fine.body', { amount: formatKc(amount) }), [
        { label: t('law.fine.accept', { amount: formatKc(amount) }), action: () => this.resolve('fine', amount) },
        { label: t('law.fine.hearing'), action: () => this.openHearing(active) },
      ]);
      return;
    }
    this.openHearing(active);
  }

  /** Omluva se zkouší jednou; výmluvnost zvyšuje naději na domluvu a sama se tím cvičí. */
  private apologise(active: CustodyCase): void {
    if (this.state.active?.id !== active.id) return;
    const player = this.ctx.player, accepted = apologyAccepted(active, mastery(player.skills.speech ?? 0));
    player.practise('speech', 150);
    this.commit({ ...this.state, revision: this.state.revision + 1,
      active: { ...active, talked: true, disposition: accepted ? 'explanation' : 'fine' } });
    this.ctx.hud.notify(t(accepted ? 'law.apology.accepted' : 'law.apology.refused'), accepted ? 'good' : 'bad', 6000);
    this.showStreetOutcome();
  }

  /** Zkrácené řízení před samosoudcem. */
  private openCourt(): void {
    if (courtVerdict(this.state, Date.now()) === 'prison') {
      this.ctx.hud.dialog(t('law.court.title'), t('law.court.prison'), [{ label: t('law.court.acceptPrison'), action: () => {
        this.resolve('prison');
        void this.interiors.exitForTransfer().then(() => this.enterPrison());
      } }]);
      return;
    }
    this.ctx.hud.dialog(t('law.court.title'), t('law.court.body'), [
      { label: t('law.court.service'), action: () => this.resolve('community-service') },
      { label: t('law.court.probation'), action: () => this.resolve('probation') },
    ]);
  }

  private enterPrison(): void {
    if (!this.isImprisoned) return;
    this.ctx.player.mode = 'foot';
    this.ctx.player.setVisible(true);
    this.interiors.enter('prison', t('law.prison.name'), PRISON_X, PRISON_Z, 1);
    this.ctx.hud.notify(t('law.prison.entered', { minutes: Math.ceil(this.remainingMs / 60_000) }), 'info', 8000);
  }

  private openHearing(active: CustodyCase): void {
    if (active.disposition === 'court') { this.openCourt(); return; }
    const amount = this.fineAmount(active, false);
    this.ctx.hud.dialog(t('law.hearing.title'), t(active.repeated ? 'law.hearing.repeat' : 'law.hearing.body', { amount: formatKc(amount) }), [
      { label: t('law.hearing.fine', { amount: formatKc(amount) }), action: () => this.resolve('fine', amount) },
    ]);
  }

  private fineAmount(active: CustodyCase, onSpot: boolean): number {
    const fled = active.fled ? FLED_FINE : 0;
    // Příkaz na místě smí uložit nejvýš 10 000 Kč (§ 91 zákona č. 250/2016 Sb.).
    if (onSpot) return Math.min(10_000, (active.repeated ? 10_000 : 2_500) + fled);
    return (active.repeated ? 12_000 : 7_000) + fled;
  }

  private resolve(decision: CaseDecision, fine = 0): void {
    if (!this.state.active) return;
    if (decision === 'fine' && fine > 0) this.ctx.economy.spend(fine, t(`law.offence.${this.state.active.offence ?? 'brawl'}`), true);
    const next = decideCustodyCase(this.state, decision, Date.now(), fine);
    this.ctx.wanted.clear();
    this.commit(next);
    this.ctx.hud.closeDialog();
    if (decision === 'community-service') this.ctx.hud.notify(t('law.communityServiceDue'), 'info', 7000);
    else if (decision === 'probation') this.ctx.hud.notify(t('law.probationStart'), 'info', 8000);
    else if (decision === 'explanation') this.ctx.hud.notify(t('law.released'), 'good', 6000);
  }

  private communityServiceComplete(): void {
    this.commit(markCommunityServiceDone(this.state));
    this.ctx.hud.notify(t('law.communityServiceDone'), 'good', 7000);
  }
}
