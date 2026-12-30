import { parkingDirection } from './parkingDirection';
import { QUALITY_PRESETS, type Settings } from '../settings/Settings';
import { LETNA_LEAD } from './letnaPortal';
import { applyPortalCoverProfiles, Bore, LETNA_COVER, letnaCoverFaces, portalFloorAt, portalRoofAt, setPortalLead } from './tunnels';
import { fitRingTunnels, inRampArea, rampFloorAt, RING_RAMP_CUTS } from './ringPortals';
import { letnaCuts, portalCuts, tunnelMesh } from './tunnelMesh';
import { dataPath } from '../data/dataPath';
import type * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { modeRules } from '../core/gameMode';
import type { Maps } from '../ui/Maps';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import type { Transit } from '../transit/Transit';
import { Offences, type OffenceRecord } from './Offences';
import { accountTrafficOffence } from './trafficFines';
import { RentalDamage } from './rentalDamage';
import { DriverPointsAccount } from './driverPoints';
import { RoadGraph } from './RoadGraph';
import { StefanikSurface } from '../world/stefanikSurface';
import { RoadMeshes } from './RoadMeshes';
import { drawnSurface } from './drawnSurface';
import { Navigation } from './Navigation';
import { Traffic, type TramSource } from './Traffic';
import { NightTraffic } from './NightTraffic';
import type { WeatherType } from '../city/weatherModel';
import type { Phone } from '../ui/Phone';
import type { Weather } from '../city/Weather';
import { RoadMaintenance } from '../activities/RoadMaintenance';
import { Courier } from '../activities/Courier';
import { ultraGround } from '../world/ultra/groundPatch';
import { prepareRoads, unpackRoadsPrep, type RoadsPrep, type RoadsPrepMsg } from './roadsPrep';
import { fetchRoadFiles, isTemporaryRoadError, ROAD_WORKER_MS } from './roadTimeout';
import { RoadsDownloadError, retryRoads } from './roadRetry';
import { retryDelay } from '../world/tileRetry';
import type { RoadsWorkerProgress, RoadsWorkerReply } from './roadsWorker';
import { fmtDate, fmtMoney, t, type TKey } from '../i18n';
import type { Offence } from './trafficOffences';

const FINE_LABEL: Record<Offence, TKey> = {
  speed: 'offence.fineLog.speed', red: 'offence.fineLog.red', wrongWay: 'offence.fineLog.wrongWay',
  sidewalk: 'offence.fineLog.sidewalk', pedestrian: 'offence.fineLog.pedestrian',
};

/** systémy hry, které silnice potřebují (předává Game) */
export interface RoadDeps {
  people: import('../people/PeopleRenderer').PeopleRenderer;
  places: import('../activities/Places').Places;
  missions: import('../missions/RoadMissions').RoadMissions;
  maps: Maps;
  vehicles: VehicleManager;
  transit: Transit;
  /** vozidla MHD na silnici (vyhýbání aut) */
  trams: TramSource;
  weather: () => WeatherType;
  maintenanceWeather: () => Weather;
  /** míra noci 0–1 (světla aut) */
  night?: () => number;
  phone: Phone;
  /** doplní materiál o mokrý lesk a sníh (Weather.applyGroundWeather) */
  groundWeather?: (m: THREE.MeshStandardMaterial, snow?: boolean) => void;
}

/**
 * Silnice (agent D): meshe silnic po dlaždicích, silniční graf (public/data/roads.bin), GPS navigace,
 * dopravní AI a kurýr. Game volá update(dt) každý snímek venku a updateCull() s cullingem.
 */
export class RoadSystem {
  readonly offences = new Offences((x, z, y) => this.ctx.collision.groundAt(x, z, y),
    (stop, time) => this.traffic.signalColorAt(stop, time));
  readonly driverPoints = new DriverPointsAccount();
  readonly meshes: RoadMeshes;
  readonly nav: Navigation;
  readonly traffic: Traffic;
  readonly courier: Courier;
  readonly maintenance: RoadMaintenance;
  /** vzdálený provoz v noci: proudy světel aut na hlavních silnicích mimo dosah simulace (F5 A4) */
  readonly nightTraffic: NightTraffic;
  private tunnelModels: {bores:Bore[]; mesh:THREE.Mesh}[] = [];
  private readonly daylight = { value: 1 };
  graph: RoadGraph | null = null;
  /** splní se po načtení grafu (null, když roads.bin chybí) */
  readonly ready: Promise<RoadGraph | null>;

  constructor(private ctx: GameCtx, readonly deps: RoadDeps) {
    deps.vehicles.licenseBanActive = () => this.finesEnabled() && this.driverPoints.isBanned(ctx.time.abs);
    const { stefanik } = ctx.collision.bridges;
    let cover: StefanikSurface | undefined;
    if (stefanik) {
      // Kryt není kvadrant s atributy vozovky. Stejně jako zábradlí
      // zůstává na mostě i po uvolnění dlaždice se značením.
      cover = new StefanikSurface(stefanik, ctx.world.base);
      ctx.collision.bridges.group.add(cover.mesh);
      ctx.collision.setRaisedRoads('stefanik:stairs', stefanik.stairs.raised, { minX: 401, minZ: -867, maxX: 410, maxZ: -857 });
      ctx.collision.addSegs('stefanik:guards', stefanik.guards.map(({ ax, az, bx, bz, ha, hb }) => ({
        ax, az, bx, bz, id: -1, base: ha, endBase: hb, top: ha + 1.1, topB: hb + 1.1, slopedGuard: true,
      })));
    }
    drawnSurface.terrain = (x, z, ground) => ctx.terrain.drawnAt(x, z, ground);
    this.meshes = new RoadMeshes(ctx.world, cover, ctx.collision.bridges.roadBands,
      (t, faces) => ctx.collision.setRaisedRoads(t.key, faces, t.rect),
      (key, rect) => ctx.collision.holdRaised(key, rect));
    ctx.terrain.setRoadTiles(ctx.world.manifest.tileSize, (key) => this.meshes.hasRoads(key), (key) => this.meshes.lacksRoads(key));
    ctx.scene.add(this.meshes.group);
    ctx.terrain.shadeRoads(this.meshes.material);
    deps.groundWeather?.(this.meshes.material);
    if (cover) deps.groundWeather?.(cover.mesh.material, false); // mokrý kryt mostu jako ulice vedle
    this.nav = new Navigation(ctx, deps.maps, deps.vehicles, deps.transit, () => this.graph,
      () => ({ edges: this.traffic.incidentClosures, version: this.traffic.incidentVersion }));
    this.traffic = new Traffic(ctx, deps.vehicles, deps.trams, deps.weather, deps.night, () => deps.transit.stops);
    deps.missions.redCrossing = (a, b) => this.traffic.crossedRed(a, b);
    this.nightTraffic = new NightTraffic(ctx, deps.weather, deps.night);
    ctx.scene.add(this.nightTraffic.points);
    this.courier = new Courier(ctx, deps.vehicles, deps.phone, (w) => { deps.maps.waypoint = w; }, deps.missions, () => this.graph, deps.people, deps.places);
    this.maintenance = new RoadMaintenance(ctx, deps.vehicles, deps.phone, deps.maps,
      () => this.graph, deps.maintenanceWeather, () => deps.missions.busy());
    deps.missions.registerResumable(this.maintenance);
    deps.vehicles.onEnter.push(v => this.rentalDamage.hire(v));
    deps.vehicles.onExit.push(v => this.settleRental(v));
    deps.missions.registerResumable(this.courier);
    const query = new URLSearchParams(location.search);
    const file = query.has('okruh-preview') ? 'roads-okruh.bin' : 'roads.bin';
    const url = new URL(`${dataPath}${file}`, location.href).href;
    const roadsFailed = () => this.ctx.hud.notify(t('ui.roadsFailed'), 'bad', 8000);
    const download = retryRoads(() => loadRoads(url, this.loadPerf), (fails) => {
      console.warn(`silniční graf se nestáhl, další pokus za ${retryDelay(fails)} ms`);
      // hned, po čtvrtém (asi 15 s, hráč už bývá ve městě) a pak po každém pátém: hláška z načítání by jinak utekla
      if (fails === 4 || fails % 5 === 1) roadsFailed();
    });
    this.downloadFailed = download.failed;
    this.ready = download.done
      .then(async (m) => {
        // na hlavním vlákně jen obalení hotových polí, rozdělené do úloh v různých snímcích (#89)
        const lp = this.loadPerf;
        lp.prep = m.ms;
        const step = <T>(fn: () => T): T => {
          const t0 = performance.now();
          const r = fn();
          const ms = performance.now() - t0;
          lp.mainMs += ms; lp.mainMaxMs = Math.max(lp.mainMaxMs, ms); lp.steps.push(ms);
          return r;
        };
        // 1) stopčáry z pole na objekty, 2) graf nad hotovým indexem, 3) dopravní AI (stopčáry po hranách, index
        // přechodů); každý krok v jiném snímku
        const p = step(() => (isPacked(m) ? unpackRoadsPrep(m) : m));
        await nextFrame();
        const g = step(() => new RoadGraph(p.d, p.index));
        const tunnelSpans = g.d.tunnels;
        let portalInsets = new Map<number, [number, number]>();
        if (tunnelSpans?.size) step(() => {
          fitRingTunnels(g);
          const ids = new Set([...tunnelSpans.values()].map((span) => span.tube));
          // Severní příjezd klesá už před portálem, aby se klenba vešla pod ulici Nad Štolou.
          if (ids.has(LETNA_COVER.id)) setPortalLead(g, LETNA_COVER.id, 0, LETNA_LEAD.length, LETNA_LEAD.from);
          const drafts = [...ids].map((id) => new Bore(id, g));
          portalInsets = applyPortalCoverProfiles(g.d, drafts, (x, z) => this.ctx.terrain.heightAt(x, z), g);
        });
        await nextFrame();
        step(() => this.traffic.setGraph(g, p.traffic, false));
        this.offences.setStops(p.traffic.stops);
        // 4) přechody už načtených dlaždic (při pomalém načtení grafu jich je i přes dvacet, ~1 ms na dlaždici)
        // po snímcích s rozpočtem ~1 ms; nové dlaždice index přidá sám. Chodci čtou přechody až po ready.
        const world = this.ctx.world, keys = [...world.tiles.keys()];
        while (keys.length) {
          await nextFrame();
          lp.tileFrames++;
          step(() => {
            const t0 = performance.now();
            do {
              const k = keys.pop()!;
              if (world.tiles.has(k)) this.traffic.crossings!.ensureTile(k);
            } while (keys.length && performance.now() - t0 < 1);
          });
        }
        if (g.d.tunnels?.size) {
          const cuts: number[][] = [], roadCuts: number[][] = [], bridgeCuts: number[][] = [];
          const terrainHeight = (x: number, z: number) => ctx.terrain.heightAt(x, z);
          const groups = new Map<string,Bore[]>();
          for (const id of new Set([...g.d.tunnels.values()].map(s=>s.tube))) {
            const bore = new Bore(id,g);
            bore.portalInsets = portalInsets.get(id) ?? [0, 0];
            deps.vehicles.bores.push(bore);
            // Blanka má na hranách jména jednotlivých staveb; obě průběžné
            // trouby mají ale společný mesh a nemají portály na změnách názvu.
            const name = id === 179857263 || id === 448973499 ? 'Blanka' : bore.name;
            if (!groups.has(name)) groups.set(name, []);
            groups.get(name)!.push(bore);
            if (id === LETNA_COVER.id) {
              // Dolní ústí má vlastní zásyp. Běžný zářez potřebuje jen horní příjezd.
              roadCuts.push(...portalCuts(bore, terrainHeight));
              cuts.push(...letnaCuts(bore, terrainHeight));
              ctx.terrain.setPortalCover(letnaCoverFaces(bore));
            } else {
              roadCuts.push(...portalCuts(bore, terrainHeight));
              bridgeCuts.push(...portalCuts(bore, terrainHeight, true));
            }
          }
          for (const [name, bores] of groups) {
            const mesh = tunnelMesh(bores, (x, z) => ctx.terrain.heightAt(x, z), this.daylight,
              {
                onGuards: (segments) => ctx.collision.addSegs('letna:guards', segments),
                wet: deps.groundWeather && ((m) => deps.groundWeather!(m, false)),
              });
            ultraGround(mesh.material as THREE.MeshStandardMaterial, () => mesh.geometry, () => mesh.parent);
            mesh.name = name; ctx.scene.add(mesh); this.tunnelModels.push({bores,mesh});
          }
          ctx.collision.portalRoof = portalRoofAt(deps.vehicles.bores);
          const cutFloor = portalFloorAt(deps.vehicles.bores), ramps = deps.vehicles.bores.some((b) => b.leads[0]);
          ctx.collision.portalFloor = (x, z) => cutFloor(x, z) ?? (ramps && inRampArea(x, z) ? rampFloorAt(x, z, ctx.terrain.heightAt(x, z)) : undefined);
          ctx.terrain.setPortalCuts([...cuts, ...roadCuts, ...ramps ? RING_RAMP_CUTS : []]);
          this.meshes.setPortalCuts(roadCuts);
          ctx.collision.bridges.setTunnelPortalCuts(bridgeCuts, terrainHeight);
          ctx.rig.activeBore = () => ctx.player.bore;
        }
        // úseky proudů světel (připravené ve workeru); výšky dopočítá NightTraffic.update po částech,
        // proto až po zářezech před tunely (collision.portalFloor)
        step(() => this.nightTraffic.setGraph(p.far));
        this.graph = g;
        deps.vehicles.setParkingHeading((x, z, h) => parkingDirection(g, x, z, h));
        return g;
      })
      .catch((e) => { console.warn('silniční graf:', (e as Error).message); this.ctx.hud.notify(t('ui.roadsBroken'), 'bad', 8000); return null; });
  }

  private readonly downloadFailed: Promise<null>;

  /** Graf, nebo null hned po prvním neúspěchu (`ready` čeká i na obnovu sítě). */
  settled(): Promise<RoadGraph | null> {
    return Promise.race([this.ready, this.downloadFailed]);
  }

  /**
   * Načtení grafu pro měření: kde se připravil, doby fází přípravy, práce na hlavním vlákně po příchodu dat
   * celkem, nejdelší úloha a jednotlivé úlohy (ms), počet snímků s přechody načtených dlaždic.
   */
  readonly loadPerf: { via: 'worker' | 'main' | null; prep: RoadsPrep['ms'] | null; mainMs: number; mainMaxMs: number; steps: number[]; tileFrames: number } = { via: null, prep: null, mainMs: 0, mainMaxMs: 0, steps: [], tileFrames: 0 };

  /** CPU čas update() v ms (klouzavý průměr a maximum za posledních ~2 s) pro měření */
  readonly perf = { avgMs: 0, maxMs: 0, frames: 0 };

  /** Jeden callback odpovídá jednomu novému záznamu; opakované vzorky potlačí Offences.active. */
  private notifyOffence = (record: OffenceRecord) => {
    // Nebezpečnou jízdu před kamerou zaznamená i společná hledanost; pokutu řeší jen kód níže.
    if (this.finesEnabled() && record.cameraObserved && (record.kind === 'red' || record.kind === 'wrongWay' || record.band >= 3)) {
      this.ctx.wanted.report({ id: `traffic:${record.kind}:${Math.round(this.ctx.time.abs)}`, role: 'initiator', kind: 'traffic',
        observers: [{ id: 'street', kind: 'camera' }] }, this.ctx.time.abs);
    }
    const description = t(`offence.${record.kind}`, { limit: record.limit, kmh: Math.round(record.kmh) });
    const notify = (text: string) => this.ctx.hud.notify(record.cameraObserved ? `${text} · ${t('camera.offenceObserved')}` : text, 'bad');
    if (!this.finesEnabled()) { notify(description); return; }
    const decision = accountTrafficOffence(this.trafficFineWarningUsed, record.kind, record.band);
    this.trafficFineWarningUsed = decision.firstWarningUsed;
    if (decision.firstWarning) {
      notify(t('offence.firstWarning', { description }));
      return;
    }
    let message = description;
    if (decision.fineKc > 0 && this.ctx.economy.spend(decision.fineKc, t(FINE_LABEL[record.kind]), true)) {
      message = t('offence.fined', { description, amount: fmtMoney(decision.fineKc) });
    }
    const awarded = this.driverPoints.record(record.kind, record.band, record.roadClass, record.limit, this.ctx.time.abs);
    if (awarded.awarded) {
      message += ` ${t('driverPoints.awarded', { count: awarded.awarded, points: awarded.awarded, total: awarded.reachedLimit ? 12 : awarded.state.points })}`;
      if (awarded.reachedLimit && awarded.state.banUntil !== null) {
        message += ` ${t('driverPoints.banNotice', { date: fmtDate(new Date(awarded.state.banUntil * 1000), { day: 'numeric', month: 'long', year: 'numeric' }) })}`;
      }
      this.deps.phone.refresh();
    }
    notify(message);
  };

  private readonly rentalDamage = new RentalDamage();

  /** Rozbité sdílené auto: při vrácení se doplatí spoluúčast, i do záporného zůstatku. */
  private settleRental(v: Vehicle): void {
    const due = this.rentalDamage.giveBack(v);
    if (!due || !this.finesEnabled()) return;
    if (this.ctx.economy.spend(due, t('rental.damageLog'), true, 'rental.damageLog')) this.ctx.hud.notify(t('rental.damage', { amount: fmtMoney(due) }), 'bad', 7000);
  }

  /** Bodový účet i zákaz jsou aktivní jen v Real life mode při volbě „S pokutami“. */
  finesEnabled(): boolean {
    return modeRules[this.ctx.gameMode].trafficFines && !this.ctx.economy.isSandbox && this.ctx.settings.trafficRules === 'fines';
  }

  /** Vlastní body starého uložení zůstávají neaktivní, pokud hráč zvolil volnou jízdu. */
  restoreDriverPoints(value: unknown): void {
    if (!this.finesEnabled()) { this.driverPoints.load(value); return; }
    const result = this.driverPoints.restore(value, this.ctx.time.abs);
    this.notifyPointUpdate(result);
  }

  private notifyPointUpdate(result: { removedPoints: number; banEnded: boolean; state: { points: number } }): void {
    if (result.removedPoints) {
      this.ctx.hud.notify(t('driverPoints.deducted', { count: result.removedPoints, points: result.removedPoints, total: result.state.points }), 'good');
      this.deps.phone.refresh();
    }
    if (result.banEnded) {
      this.ctx.hud.notify(t('driverPoints.banEnded'), 'good');
      this.deps.phone.refresh();
    }
  }

  /** Zda už byl v tomto uložení využit úvodní odpouštěcí přestupek. */
  trafficFineWarningUsed = false;

  update(dt: number): void {
    const t0 = performance.now();
    if (this.finesEnabled()) this.notifyPointUpdate(this.driverPoints.update(this.ctx.time.abs));
    this.maintenance.update(dt);
    this.nav.update(dt);
    this.traffic.update(dt);
    this.offences.update(dt, this.traffic.t, this.graph, this.deps.vehicles.current, this.notifyOffence);
    this.nightTraffic.update(dt);
    const ms = performance.now() - t0;
    const p = this.perf;
    p.avgMs += (ms - p.avgMs) * 0.05;
    p.maxMs = ++p.frames % 120 === 0 ? ms : Math.max(p.maxMs, ms);
  }

  /**
   * kvalita grafiky → počet aut; auta vznikají hlavně na hlavních třídách (spawnWeight), takže víc aut zahustí
   * třídy a nábřeží, ne boční ulice (#213)
   */
  applyQuality(s: Pick<Settings, 'quality' | 'drawDistance' | 'shadows' | 'trafficCars'>): void {
    // vlastní nastavení odvozené z vysoké nebo Ultra (třeba bez záře) nesmí ztratit silnice v dálce ani stíny aut
    const q = s.quality === 'custom' ? (s.drawDistance >= QUALITY_PRESETS.high.drawDistance ? 'high' : 'medium') : s.quality === 'ultra' ? 'high' : s.quality;
    this.traffic.maxCars = s.trafficCars;
    this.meshes.drawDistance = q === 'low' ? 220 : q === 'high' ? 360 : 300;
    this.traffic.shadows = q === 'high' && s.shadows;
  }

  updateCull(cam: THREE.Vector3): void { this.ctx.terrain.cutUnderRoads(cam, this.meshes.updateVisibility(cam));
    if (this.tunnelModels.length) this.daylight.value = 1 - (this.deps.night?.() ?? 0);
    let cut=false;
    for(const {bores,mesh} of this.tunnelModels) {
      mesh.visible = bores.some(bore => this.ctx.player.bore===bore || [bore.axis[0],bore.axis.at(-1)!].some(
        p=>Math.hypot(cam.x-p.x,cam.z-p.z,cam.y-p.y)<145));
      cut ||= mesh.visible;
    }
    if (this.tunnelModels.length) {
      this.ctx.terrain.setPortalView(cut);
      this.meshes.setPortalView(cut);
      this.ctx.collision.bridges.setPortalView(cut);
    }
  }
}

/** úloha po vykreslení dalšího snímku */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const isPacked = (m: RoadsPrep | RoadsPrepMsg): m is RoadsPrepMsg => m.traffic.stops instanceof Float64Array;

/** Jednorázový worker může i beze zprávy skončit nebo se vůbec nespustit. */
async function runWorker(url: string): Promise<RoadsWorkerReply> {
  const worker = new Worker(new URL('./roadsWorker.ts', import.meta.url), { type: 'module' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<RoadsWorkerReply>((resolve, reject) => {
      // Lhůta se obnovuje po hlavičkách a každém kusu těla (zpráva progress z workeru).
      const arm = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => reject(new Error('Worker silnic neodpovídá.')), ROAD_WORKER_MS);
      };
      arm();
      worker.onmessage = ev => {
        const data = ev.data as RoadsWorkerReply | RoadsWorkerProgress;
        if ('progress' in data) { arm(); return; }
        clearTimeout(timer);
        timer = undefined;
        resolve(data);
      };
      worker.onerror = ev => { ev.preventDefault(); reject(new Error(ev.message || 'Chyba workeru silnic.')); };
      worker.onmessageerror = () => reject(new Error('Nelze přečíst zprávu workeru silnic.'));
      worker.postMessage({ url });
    });
  } finally {
    clearTimeout(timer);
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
  }
}

/** Příprava grafu a semaforů mimo hlavní vlákno (#89). Jen při selhání workeru záložně na hlavním vlákně. */
async function loadRoads(url: string, perf: RoadSystem['loadPerf']): Promise<RoadsPrep | RoadsPrepMsg> {
  const m = await runWorker(url).catch((error): RoadsWorkerReply => ({
    ok: false, error: String(error), fallback: true,
  }));
  if (m.ok) {
    perf.via = 'worker';
    return m.prep;
  }
  if (!m.fallback) throw m.temporary ? new RoadsDownloadError(m.error) : new Error(m.error);
  console.warn('worker silnic:', m.error, '(příprava na hlavním vlákně)');
  const files = await fetchRoadFiles(url).catch((error: unknown) => {
    throw isTemporaryRoadError(error) ? new RoadsDownloadError(String(error)) : error;
  });
  perf.via = 'main';
  return prepareRoads(files);
}
