import { waitForTravel } from '../world/waitForTravel';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Waypoint } from '../activities/Activities';
import { Region } from '../world/Region';
import { inOwnFrame } from './ownFrame';
import { RB_BUILD_MS } from '../core/workBudget';
import { loadLate } from '../core/loadLate';
import type { RegionBuildings } from '../world/RegionBuildings';
import type { Buildings } from '../world/Buildings';
import type { Interiors } from '../interiors/Interiors';
import type { TerrainData } from '../data/types';
import { viewFraction } from '../world/viewLod';
import type { Airport } from './Airport';
import type { AirportParts } from './airportGeometry';
import { lightMaterial, regionFarMaterial } from './regionMaterials';
import type { WarmupMaterial } from '../core/shaderWarmup';
import { FlightHud } from '../ui/FlightHud';
import { helpKeys } from '../ui/keyLabels';
import { AIRPORT_ARRIVAL, CITY_STOPS, travelPrice, travelLabel, type TravelMode } from './travel';
import { toLocal } from '../geo/proj';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import { atSeat, CABIN_NEAR, NEAR, OPEN_NEAR, openView } from './viewNear';
import { BalloonRide, type BalloonWeather } from './BalloonRide';

/** výška kamery nad hladinou, od které se načte okolí (pohled z letadla, vyhlídky ho nespustí) */
const REGION_TRIGGER_Y = 260;

// Three r188 používá přítomnost normál jako součást klíče programu.
// Tyto dvě vykreslované geometrie normály nemají.
const farWarmupGeometry = new THREE.BufferGeometry()
  .setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3))
  .setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1], 3));
const lightWarmupGeometry = farWarmupGeometry.clone()
  .setAttribute('aSize', new THREE.Float32BufferAttribute([1], 1))
  .setAttribute('aPapi', new THREE.Float32BufferAttribute([0], 1));

/**
 * Okolí Prahy, letiště a let nad okolím pohromadě: líné načtení okolí (letadlo, výška kamery, cesta na
 * letiště), stavba letiště, hranice letu, kontrola zpevněných ploch, HUD přístrojů a cesty město ↔ letiště.
 */
export class AirportSystem {
  readonly region: Region;
  /** 3D zástavba okolí (low detail, načte se s okolím) */
  buildings: RegionBuildings | null = null;
  airport: Airport | null = null;
  readonly hud: FlightHud;
  /** Playable sightseeing balloon based in the Strahov area. */
  readonly balloon: BalloonRide;
  private busy = false;
  /** rozestavěná geometrie letiště: jeden krok na snímek (#39), pak vznikne Airport */
  private build: { steps: (() => void)[]; i: number; parts: AirportParts } | null = null;
  private readonly lightMat = lightMaterial();
  private readonly farMat: THREE.MeshStandardMaterial;
  private graphics: {
    Airport: typeof Airport;
    airportPartSteps: typeof import('./airportGeometry').airportPartSteps;
  } | null = null;

  constructor(private ctx: GameCtx, private vehicles: VehicleManager, private dataUrl: string, private cityTerrain: TerrainData, cityBuildings: Buildings, private interiors: Interiors, private setWaypoint: (w: Waypoint | null) => void, getBalloonWeather: () => BalloonWeather, regionTexturePx?: number, preallocTexture?: () => void) {
    const waterLevelAsl = cityTerrain.waterLevelAsl;
    this.farMat = regionFarMaterial(cityBuildings.night);
    this.region = new Region(ctx.terrain, dataUrl, async () => {
      // až před stavbou okolí a mimo snímek, ve kterém si hráč o okolí řekl (nástup do letadla, cesta v zatmavení)
      if (preallocTexture) await inOwnFrame(preallocTexture);
      if (this.graphics) return;
      const { Airport, airportPartSteps, RegionBuildings } =
        await loadLate(() => import('./regionGraphics'));
      const buildings = new RegionBuildings(cityBuildings.material, this.farMat);
      ctx.scene.add(buildings.group);
      this.buildings = buildings;
      this.graphics = { Airport, airportPartSteps };
    }, regionTexturePx);
    this.hud = new FlightHud(waterLevelAsl, () => helpKeys(ctx.input.bindings));
    this.balloon = new BalloonRide(ctx, vehicles, getBalloonWeather);
    this.region.onReady.push(() => this.onRegion());
  }

  /** Připraví dva programy na zástupné geometrii bez stahování grafiky okolí. */
  get warmupMaterials(): WarmupMaterial[] {
    return [
      { material: this.farMat, kind: 'batched', geometry: farWarmupGeometry },
      { material: this.lightMat, kind: 'points', geometry: lightWarmupGeometry },
    ];
  }

  /** bod je v herní oblasti města (tam platí detailní data a streaming dlaždic) */
  inCity(x: number, z: number): boolean { return this.ctx.world.has(x, z); }

  private onRegion(): void {
    const r = this.region;
    if (r.heights) this.buildings?.load(`${this.dataUrl}region/buildings.bin`, this.cityTerrain, r.heights);
    if (!r.airport || !this.graphics) return;
    // let nad celým okolím (1 km rezerva od okraje dat), strop 3 km
    this.vehicles.flightBounds = { minX: r.rect.minX + 1000, maxX: r.rect.maxX - 1000, minZ: r.rect.minZ + 1000, maxZ: r.rect.maxZ - 1000 };
    this.vehicles.flightCeiling = 3000;
    // letiště po krocích přes několik snímků (načtení okolí za letu)
    this.build = { ...this.graphics.airportPartSteps(r.airport), i: 0 };
    // hráč načtený z uložené hry mimo město: letiště (kolize budov) hned a postavit na skutečný terén okolí
    const p = this.ctx.player;
    if (p.mode === 'foot' && !this.inCity(p.pos.x, p.pos.z)) { this.finishAirport(); p.spawn(p.pos.x, p.pos.z, p.heading); }
  }

  /** jeden krok stavby letiště; po posledním vznikne Airport (`all` = dostavět naráz, např. během prolínačky) */
  private stepAirport(all = false): void {
    const b = this.build;
    if (!b || !this.graphics) return;
    if (b.i < b.steps.length) {
      do b.steps[b.i++](); while (all && b.i < b.steps.length);
      if (!all) return;
    }
    this.build = null;
    const data = this.region.airport!;
    const ap = new this.graphics.Airport(this.ctx, data, this.vehicles, (m, d) => this.travel(m, d), this.interiors, this.setWaypoint, b.parts, this.lightMat);
    this.airport = ap;
    this.vehicles.pavedAt = (x, z) => ap.paved(x, z);
  }

  /** letiště hned (dostaví zbylé kroky) */
  private finishAirport(): void { this.stepAirport(true); }

  /**
   * Načte okolí, když ho je potřeba vidět nebo po něm chodit. Game volá až po umístění kamery: v prvním snímku
   * po startu bez průletu je kamera ještě v úvodním panoramatu (nad `REGION_TRIGGER_Y`) a okolí by se
   * načetlo i hráči na náměstí.
   */
  requestRegion(): void {
    const { camera, player } = this.ctx;
    if (this.region.state === 'idle' && (camera.position.y > REGION_TRIGGER_Y || this.vehicles.current?.kind === 'plane' || !this.inCity(player.pos.x, player.pos.z))) void this.ensureRegion();
  }

  /**
   * heavyOk = ve snímku je rezerva na nedělitelný krok stavby letiště, buildMs = rozpočet stavby zástavby okolí
   * (Game, core/workBudget.ts)
   */
  update(dt: number, night: number, heavyOk = true, buildMs = RB_BUILD_MS): void {
    const { camera } = this.ctx;
    this.balloon.update(dt);
    const v = this.vehicles.current;
    if (this.region.state === 'ready') {
      if (heavyOk) this.stepAirport();
      this.ctx.terrain.setNight(night);
      // dohled zástavby okolí podle kvality (jako budovy města z výšky)
      const cp = camera.position;
      const q = viewFraction(this.ctx.settings.drawDistance, cp.y - this.ctx.terrain.heightAt(cp.x, cp.z));
      this.buildings?.update(camera, (this.ctx.scene.fog as THREE.Fog).far * q, q, buildMs);
    }
    this.airport?.update(dt, night, camera, window.innerHeight);
    const gy = v ? this.ctx.collision.groundAt(v.pos.x, v.pos.z, v.pos.y).y : 0;
    this.hud.update(v && v.kind === 'plane' ? v : null, gy, this.airport?.ils ?? null);
  }

  /**
   * Dohled: s načteným okolím sahá mlha z výšky až na ~30 km (celé okolí), blízká rovina kamery se při letu
   * a při volném pohledu z výšky oddálí kvůli přesnosti hloubky a ve voze z očí hráče přiblíží, aby neřezala sousedy a sloupky.
   * Volá Game po svém nastavení mlhy, počasí dohled zkrátí až potom.
   */
  adjustView(fog: THREE.Fog, camera: THREE.PerspectiveCamera): void {
    const ready = this.region.state === 'ready';
    const alt = Math.max(0, camera.position.y - 40 - (ready ? Math.max(0, this.ctx.terrain.heightAt(camera.position.x, camera.position.z)) : 0));
    if (ready && (alt > 150 || !this.inCity(camera.position.x, camera.position.z))) {
      fog.far = Math.min(30000, Math.max(fog.far, 3200 + alt * 22));
      fog.near = Math.max(fog.near, Math.min(4000, 300 + alt * 4));
    }
    const { rig, player } = this.ctx, close = (player.avatar.firstPersonArms || (player.mode === 'transit' && rig.firstPersonSeat && rig.fromEyes)) && atSeat(camera.position, rig);
    const near = this.vehicles.pilotNear(camera.position) ?? (close ? CABIN_NEAR : this.vehicles.current?.kind === 'plane' || alt > 300
      || openView(camera.position, player.pos, this.ctx.collision, camera.near === OPEN_NEAR) ? OPEN_NEAR : NEAR);
    const far = fog.far + 1000;
    if (camera.near !== near || Math.abs(camera.far - far) > 50) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); }
  }

  // ---------- cesty ----------
  /** menu Letiště (z telefonu): cesta tam, nebo zpět do města; v letadle navigace na dráhu */
  menu(onClose?: (dismissed: boolean) => void): void {
    const { hud, player, economy } = this.ctx;
    const atAirport = !this.inCity(player.pos.x, player.pos.z);
    const opts: { label: string; action: () => void }[] = [];
    if (this.vehicles.current?.kind === 'plane') {
      opts.push({ label: t('air.nav24'), action: () => this.navigate('24') });
      opts.push({ label: t('air.nav06'), action: () => this.navigate('06') });
    } else {
      if (!this.ctx.canTravel) { hud.notify(t('phone.outsideOnly'), 'bad'); return; }
      const dir = atAirport ? 'city' : 'airport';
      const [ax, az] = toLocal(AIRPORT_ARRIVAL.lat, AIRPORT_ARRIVAL.lon);
      for (const m of ['bus', 'ae', 'taxi'] as TravelMode[]) {
        const to = dir === 'airport' ? { x: ax, z: az } : undefined;
        const price = travelPrice(m, player.pos, dir, economy.hasValidTicket(), to);
        opts.push({ label: t('air.option', { label: dir === 'airport' ? travelLabel(m) : t('air.toCity', { stop: CITY_STOPS[m].label }), price: formatKc(price) }), action: () => this.travel(m, dir) });
      }
      if (atAirport && this.airport) opts.push({ label: t('air.rent', { price: formatKc(1500) }), action: () => this.airport?.rentPlane() });
    }
    hud.dialog(t('air.title'), t(atAirport ? 'air.atAirport' : 'air.inCity'), opts, onClose);
  }

  /** cílový bod 8 km před prahem dráhy (navigace letadla) */
  navigate(id: string): void {
    const a = this.airport?.data;
    if (!a) { this.ctx.hud.notify(t('air.loading'), 'info'); void this.ensureRegion(); return; }
    for (const r of a.runways) for (const e of r.ends) if (e.id === id) {
      const ux = Math.sin(e.course), uz = -Math.cos(e.course);
      this.setWaypoint({ x: e.x - ux * 8000, z: e.z - uz * 8000, get label() { return t('air.approach', { id }); } });
      this.ctx.hud.notify(t('air.approachHint', { id }), 'info', 8000);
    }
  }

  private async ensureRegion(): Promise<void> {
    await this.region.ensure();
    if (this.region.state === 'error') this.ctx.hud.notify(t('air.failed'), 'bad');
  }

  /** Připraví terén a kolize pro příjezd i pro pokračování z uložení mimo město. */
  async prepareArrival(): Promise<boolean> {
    await this.region.ensure();
    if (this.region.state !== 'ready') return false;
    this.finishAirport();
    return this.airport !== null;
  }

  /** Přesun město ↔ letiště s prolínačkou; jízdné se strhne až při přesunu. */
  async travel(mode: TravelMode, dir: 'airport' | 'city'): Promise<void> {
    const { player, economy, hud, world } = this.ctx;
    if (this.busy) return;
    if (!this.ctx.canTravel) { hud.notify(t('phone.outsideOnly'), 'bad'); return; }
    const [ax, az] = toLocal(AIRPORT_ARRIVAL.lat, AIRPORT_ARRIVAL.lon);
    const stop = CITY_STOPS[mode];
    const [cx, cz] = toLocal(stop.lat, stop.lon);
    const price = travelPrice(mode, player.pos, dir, economy.hasValidTicket(), dir === 'airport' ? { x: ax, z: az } : undefined);
    if (price > 0 && !economy.canSpend(price)) { hud.notify(t(mode === 'bus' ? 'ticket.noMoney' : 'air.noMoney'), 'bad'); return; }
    this.busy = true;
    try {
      await this.ctx.fade(async () => {
        if (dir === 'airport' && !await this.prepareArrival()) { hud.notify(t('air.failed'), 'bad'); return; }
        if (dir === 'city') {
          // Na výstupu musí být skutečné kolizní dlaždice, ne jen nouzová prázdná náhrada.
          const releaseFocus = world.pinFocus(cx, cz);
          try {
            await waitForTravel(world, cx, cz, 45);
          } finally {
            releaseFocus();
          }
          if (!world.travelReady(cx, cz)) { hud.notify(t('air.failed'), 'bad'); return; }
        }
        if (!this.ctx.outdoors || player.mode !== 'foot') return;
        // Peněženku i jízdenku změníme až po úspěšném spawn; mezi přesunem a platbou už není await.
        const departure = { x: player.pos.x, y: player.pos.y, z: player.pos.z, heading: player.heading, bore: player.bore };
        const restoreDeparture = () => {
          player.spawn(departure.x, departure.z, departure.heading, departure.y, departure.bore);
          this.ctx.rig.target.copy(player.pos);
          this.ctx.rig.snap();
        };
        try {
          if (dir === 'airport') player.spawn(ax, az, -Math.PI / 2);
          else player.spawn(cx, cz, 0);
        } catch (e) {
          restoreDeparture();
          throw e;
        }
        const paid = mode === 'bus'
          ? economy.hasValidTicket() || economy.buyTicket('90')
          : economy.spend(price, t(mode === 'ae' ? 'air.aeLog' : 'air.taxiLog'));
        if (!paid) {
          restoreDeparture();
          if (mode !== 'bus') hud.notify(t('air.noMoney'), 'bad');
          return;
        }
        if (dir === 'airport') hud.notify(t(mode === 'taxi' ? 'air.arrTaxi' : mode === 'ae' ? 'air.arrAe' : 'air.arrBus'), 'good', 6000);
        else hud.notify(t('air.backInCity', { stop: stop.label }), 'good', 5000);
        this.ctx.rig.target.copy(player.pos);
        this.ctx.rig.snap();
      });
    } catch (e) {
      console.error(e);
      hud.notify(t('air.failed'), 'bad');
    } finally {
      this.busy = false;
    }
  }
}
