import { charlesPedestrianPaths } from '../world/charlesTerracePaths';
import { palackehoPedestrianPaths } from '../world/palackehoWalks';
import { lampNeighbourKeys } from './lampLayout';
import { EventParking } from '../vehicles/eventParking';
import { parkingKey } from '../vehicles/parkingObstacles';
import type { ShopFront } from '../world/lampLight';
import { MigratingGeese } from './migratingGeese';
import { SkyBirds } from './skyBirds';
import { moonPosition, type MoonPos } from './moon';
import * as THREE from 'three';
import type { RoadRec, PoiRec, AreaRec } from '../data/types';
import type { TreeArrays } from '../world/workerProtocol';
import type { GameCtx } from '../core/ctx';
import { deepWinter } from '../people/generator';
import type { Sky } from '../world/Environment';
import { smoothstep } from '../core/util';
import { StreetLamps } from './StreetLamps';
import { ARCADE_H } from '../world/arcades';
import { OVER, tileRoofs } from '../world/roofs';
import type { LoadedTile } from '../world/WorldStream';
import { Weather, applyGroundWeather, type WeatherSave } from './Weather';
import { Ambience } from './Ambience';
import { WeatherFeed } from './weatherFeed';
import { usable, type RealWeather } from './realWeather';
import { firstOwnWeatherAction } from './lateWeather';
import { safeStorage } from '../settings/device';
import { Insects } from './insects';
import { SmallAnimals } from './smallAnimals';
import { Waterfowl } from './waterfowl';
import { Pigeons } from './pigeons';
import { faunaCalendar } from './faunaCalendar';
import { Pedestrians, type PedestrianTravelSites } from './Pedestrians';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { PhysicsProps } from '../physics/PhysicsProps';
import { solarPosition, sunTimes, gameCalendar, type SolarPos } from './sun';
import { weatherCrowdFactor } from './weatherModel';
import { summerSurfaceAt } from './summerExposure';

const RAD = Math.PI / 180;
const NO_ANIMAL_THREATS: readonly { x: number; y: number; z: number }[] = [];

export interface CityDeps {
  boats: () => readonly { x: number; z: number }[];
  cars: () => readonly { x: number; y: number; z: number }[];
  sky: Sky;
  /** materiály země, které dostanou mokrý lesk a sníh */
  groundMaterials: THREE.MeshStandardMaterial[];
  /** další vodorovné materiály se sněhem řešeným samostatně (např. mostovky) */
  wetOnlyMaterials?: THREE.MeshStandardMaterial[];
  /** jedoucí tramvaje pro zvuk (poloha, rychlost) */
  trams: () => { x: number; z: number; speed: number }[];
  /** přilnavost vozidel podle počasí */
  setGrip: (grip: number) => void;
  /** Actual moisture and snow cover for the tire-friction model. */
  setRoadConditions: (wet: number, snowCover: number) => void;
  /** okamžitý vítr: směr (x, z) a rychlost v m/s */
  setWind: (dir: THREE.Vector2, speed: number) => void;
  /** vykreslovač postav (chodci) */
  people: PeopleRenderer;
  /** Mapped lodging and entrances to rail and metro stations. */
  touristSites: () => PedestrianTravelSites;
  /** sdílený Rapier svět pro omezený počet krátkodobých ragdollů chodců */
  physics: PhysicsProps;
}

export function parkingAfterExclusions(key: string, base: Float32Array | undefined, exclusions: ReadonlyMap<string, ReadonlySet<string>>, event?: ReadonlySet<string>): Float32Array | undefined {
  if (!base) return undefined;
  const all = new Set([key, ...lampNeighbourKeys(key)].flatMap(k => [...(exclusions.get(k) ?? [])]));
  event?.forEach(slot => all.add(slot));
  const kept: number[] = [];
  for (let i = 0; i + 2 < base.length; i += 3)
    if (!all.has(parkingKey(base[i], base[i + 1]))) kept.push(base[i], base[i + 1], base[i + 2]);
  return Float32Array.from(kept);
}

/**
 * Život města: pouliční lampy, počasí, ambientní zvuk a chodci.
 * Data světa se předávají po dlaždicích: addChunk(key, roads, pois, areas, shops, tree instances) a removeChunk(key).
 */
export class CityLife {
  /** jede hráč ve voze silničním tunelem? */
  sheltered: () => boolean = () => false;
  readonly waterfowl: Waterfowl;
  readonly pigeons: Pigeons;
  readonly geese = new MigratingGeese();
  readonly insects: Insects;
  readonly smallAnimals: SmallAnimals;
  private faunaAge = Infinity;
  private activity!: ReturnType<typeof faunaCalendar>;
  readonly lamps: StreetLamps;
  readonly eventParking: EventParking;
  private refreshParking!: (key: string) => void;
  readonly weather: Weather;
  readonly ambience: Ambience;
  readonly skyBirds: SkyBirds;
  readonly peds: Pedestrians;
  /** skutečné počasí z Open-Meteo (nastavení „Počasí“), null = jen klimatický model */
  private feed: WeatherFeed | null = null;
  /** společné počasí skupiny (#1226); má přednost, dokud je čerstvé */
  sharedWeather: RealWeather | null = null;
  /** aktuální poloha Slunce */
  sun: SolarPos = { elevation: 0, azimuth: Math.PI };

  constructor(private ctx: GameCtx, private deps: CityDeps) {
    this.eventParking = new EventParking(ctx, key => this.refreshParking(key));
    const exclusions = new Map<string, Set<string>>();
    const pendingParking = new Set<string>();
    let scheduled = false;
    this.refreshParking = key => {
      const tile = ctx.world.tiles.get(key);
      if (!tile) return;
      const data = tile.data;
      const filtered = parkingAfterExclusions(key, data.parkingBase, exclusions, this.eventParking.excluded(key));
      if (!filtered || (data.cars?.length === filtered.length && filtered.every((v, i) => v === data.cars![i]))) return;
      data.cars = filtered;
      for (const notify of ctx.world.onParkingChanged) notify(tile);
    };
    this.lamps = new StreetLamps(ctx.collision, key => ctx.world.tiles.get(key)?.data.parkingBase, (source, excluded) => {
      const previous = exclusions.get(source);
      if ((previous?.size ?? 0) === excluded.size && [...excluded].every(slot => previous?.has(slot))) return;
      if (excluded.size) exclusions.set(source, excluded); else exclusions.delete(source);
      for (const key of [source, ...lampNeighbourKeys(source)]) pendingParking.add(key);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(() => {
          scheduled = false;
          const keys = [...pendingParking]; pendingParking.clear();
          for (const key of keys) this.refreshParking(key);
        });
      }
    });
    this.lamps.tramClear = ctx.world.tramClear;
    this.lamps.darkPaths = ctx.world.unlitPaths;
    ctx.scene.add(this.lamps.group, this.geese.mesh);
    // ikony předpovědi: Slunce pod obzorem podle východu a západu v daný herní den
    this.weather = new Weather((h) => this.monthAt(h), undefined, (h) => {
      const c = this.calendarAt(h), st = sunTimes(c.year, c.month, c.day), hh = h % 24;
      return hh < st.rise || hh > st.set;
    }, (h) => {
      const c = this.calendarAt(h), hour = ((h % 24) + 24) % 24;
      return solarPosition(c.year, c.month, c.day, hour).elevation;
    });
    ctx.scene.add(this.weather.group);
    for (const m of deps.groundMaterials) applyGroundWeather(m, this.weather.groundUniforms);
    for (const m of deps.wetOnlyMaterials ?? []) applyGroundWeather(m, this.weather.groundUniforms, false);
    this.ambience = new Ambience(ctx.audio, ctx.terrain);
    this.insects = new Insects(ctx, this.lamps);
    this.smallAnimals = new SmallAnimals(ctx);
    this.waterfowl = new Waterfowl(ctx, deps.boats);
    this.pigeons = new Pigeons(ctx, deps.people.slots);
    this.skyBirds = new SkyBirds(ctx);
    this.peds = new Pedestrians(ctx, deps.people, (x,z) => this.lamps.nearby(x,z), deps.touristSites, deps.physics);
    const { roofs } = this.weather, roofed = (x: number, z: number, y: number) => roofs.covered(x, z, y) ?? false;
    const cover = (t: LoadedTile) => roofs.set(t.key, tileRoofs(t, (x, z) => ctx.terrain.heightAt(x, z)));
    ctx.world.forEachTile(cover);
    ctx.world.onTileLoaded.push(cover);
    ctx.world.onTileUnloaded.push((t) => roofs.remove(t.key));
    const { bridges } = ctx.collision;
    this.weather.decks = {
      // na předpolí leží mostovka na zemi nebo pod ní a nic nekryje
      at: (x, z) => { const d = bridges.deckAt(x, z); return d !== null && d - ctx.terrain.heightAt(x, z) > OVER ? d : null; },
      near: (x, z, size) => bridges.deckNear(x, z, size),
    };
    this.peds.roofed = this.peds.view.roofed = roofed;
    this.ambience.space = {
      ray: (x0, z0, x1, z1, y) => ctx.collision.rayDistance(x0, z0, x1, z1, y),
      ear: () => ctx.player.pos.y + 1.6,
      covered: (x, z) => this.weather.roofs.covered(x, z, ctx.player.pos.y) ?? this.peds.cover.arcadeAt(x, z),
      // podloubí leží pod celým domem, jeho strop je ale nízko
      roofHeight: (x, z) => {
        const ear = ctx.player.pos.y + 1.6, top = roofs.topAt(x, z) ?? -Infinity;
        return top <= ear ? 0 : this.peds.cover.arcadeAt(x, z) ? ARCADE_H - 1.6 : top - ear;
      },
    };
    this.weather.onStrike = (s) => {
      const p = ctx.camera.position;
      const source = ctx.audio.captions.enabled && ctx.outdoors
        ? { x: p.x + Math.cos(s.az) * s.dist, z: p.z + Math.sin(s.az) * s.dist } : undefined;
      this.ambience.thunder(s.dist, source);
    };
  }

  private weatherAllowed = false;
  private weatherSuspended = false;

  suspendWeather(suspended: boolean): void {
    this.weatherSuspended = suspended;
    if (suspended) this.feed?.cancel();
    else this.pullWeather();
  }
  /** start hry; první vlastní data do 10 s srovnají počasí, později jen teplotu */
  private weatherStartedAt = 0;
  private lateOwnApplied = false;
  /** Pustí dotazy na Open-Meteo; do té doby (než hráč uvidí oznámení) platí mezipaměť nebo klimatický model. */
  allowWeatherRequests(): void {
    if (this.weatherAllowed) return;
    this.weatherAllowed = true;
    this.pullWeather();
  }

  /** zapne nebo vypne skutečné počasí; dotaz odejde na pozadí, jakmile je povolený */
  set realWeather(on: boolean) {
    if (on === !!this.feed) return;
    this.feed?.cancel();
    this.feed = on ? new WeatherFeed({ store: safeStorage() }) : null;
    this.pullWeather();
  }
  get realWeather(): boolean { return !!this.feed; }

  /** skutečný čas pro počasí; s ručně nastavenými hodinami (testy, ladění) platí klimatický model */
  private get realNow(): number | null { return this.ctx.time.live ? this.ctx.time.abs : null; }

  /** počasí, které si tento prohlížeč stáhl sám */
  get ownWeather(): RealWeather | null { return this.feed?.data ?? null; }

  /** Společné počasí skupiny; první platí hned, další změny přejdou plynule. null = zase vlastní. */
  shareWeather(real: RealWeather | null): void {
    const first = !this.sharedWeather, now = this.realNow;
    this.sharedWeather = real;
    this.pullWeather();
    if (first && real && now !== null) this.weather.snapReal(this.absHour, now);
  }
  /** počasí klimatického modelu pro skupinu, ve které nikdo nemá skutečná data; null, když není potřeba nové */
  modelForGroup(): RealWeather | null {
    const now = this.realNow;
    return now === null || usable(this.sharedWeather, now + 3600) ? null : this.weather.modelSeries(this.absHour, now);
  }

  private pullWeather(): void {
    const now = this.realNow;
    if (!this.weatherSuspended && now !== null && this.weatherAllowed) void this.feed?.tick(now);
    this.weather.real = now !== null && usable(this.sharedWeather, now) ? this.sharedWeather : this.ownWeather;
  }

  /** První použitelná vlastní data po startu; skupina, force, scénář a ruční hodiny zůstanou. */
  private takeLateOwnWeather(): void {
    if (this.lateOwnApplied) return;
    const now = this.realNow;
    const action = firstOwnWeatherAction({
      applied: this.lateOwnApplied,
      shared: now !== null && usable(this.sharedWeather, now),
      live: now !== null,
      held: this.weather.holdReal,
      ready: now !== null && usable(this.ownWeather, now) && this.weather.real === this.ownWeather,
      elapsedSec: (Date.now() - this.weatherStartedAt) / 1000,
    });
    if (action === 'none' || now === null) return;
    const ok = action === 'snap' ? this.weather.snapReal(this.absHour, now) : this.weather.snapRealTemp(now);
    if (ok) this.lateOwnApplied = true;
  }

  addChunk(key: string, roads: RoadRec[], pois: PoiRec[], areas: AreaRec[], shops?: ShopFront[], trees?: TreeArrays | null): void {
    this.eventParking.apply(key);
    this.refreshParking(key);
    this.lamps.addChunk(key, roads, areas, shops);
    this.ambience.probe.addChunk(key, roads, pois, areas);
    this.pigeons.addChunk(key, areas, roads);
    this.insects.addChunk(key, areas, this.ctx.world.tiles.get(key)?.data.furn);
    this.smallAnimals.addChunk(key, this.ctx.world.tiles.get(key)?.data.buildings ?? [], areas, trees);
    const pedestrianPaths = charlesPedestrianPaths(key, roads, this.ctx.collision.bridges.kampaStairs);
    this.peds.addChunk(key, palackehoPedestrianPaths(key, pedestrianPaths), areas);
  }

  removeChunk(key: string): void {
    this.eventParking.remove(key);
    this.lamps.removeChunk(key);
    this.ambience.probe.removeChunk(key);
    this.pigeons.removeChunk(key);
    this.insects.removeChunk(key); this.smallAnimals.removeChunk(key);
    this.peds.removeChunk(key);
  }

  /** kalendářní datum hodiny `absHour`: k dnešnímu datu se přičte jen rozdíl dnů proti dnešku */
  calendarAt(absHour: number) { return gameCalendar(this.ctx.time.date, Math.floor(absHour / 24) - this.ctx.time.day); }
  monthAt(absHour: number): number { return this.calendarAt(absHour).month; }
  get absHour(): number { return Weather.absHour(this.ctx.time.day, this.ctx.time.seconds); }
  get calendar() { return gameCalendar(this.ctx.time.date, 0); }
  get sunRiseSet(): { rise: number; set: number } { const c = this.calendar; return sunTimes(c.year, c.month, c.day); }

  /** poloha Slunce pro oblohu (volat před Sky.update) */
  solar(): SolarPos {
    const c = this.calendar;
    this.sun = solarPosition(c.year, c.month, c.day, this.ctx.time.hours);
    return this.sun;
  }

  /** poloha a fáze Měsíce pro oblohu */
  moon(): MoonPos {
    const c = this.calendar;
    return moonPosition(c.year, c.month, c.day, this.ctx.time.hours);
  }

  /** `savedAt` = čas uložení (počasí mezitím běželo dál) */
  start(save?: WeatherSave, savedAt?: { day: number; seconds: number }): void {
    this.solar();
    if (save && savedAt) this.weather.restore(save, this.absHour, Weather.absHour(savedAt.day, savedAt.seconds)); else this.weather.snap(this.absHour);
    this.weatherStartedAt = Date.now();
    this.lateOwnApplied = false;
    this.pullWeather();
    const now = this.realNow;
    if (now !== null && this.weather.snapReal(this.absHour, now)) this.lateOwnApplied = true;
    const p = this.weather.p;
    this.lamps.on.value = this.lampTarget(p.cloud, p.fog);
  }

  /** I při prvním plnění ulic před spuštěním hodin. */
  pedestrianWeather(month = this.calendar.month) {
    const w = this.weather;
    this.peds.weatherFactor = weatherCrowdFactor(w.p);
    this.peds.rain = Math.max(w.p.rain, w.p.snow * 0.4);
    const dress = (this.peds.dress ??= { temp: w.temp });
    dress.temp = w.temp; dress.rain = w.p.rain; dress.snow = w.p.snow; dress.snowCover = w.snowCover; dress.month = month + 1;
    dress.sun = this.sun.elevation > 4 * RAD && w.p.cloud < 0.6;
    return dress;
  }

  private lampHour = NaN;
  /** zbývající čas (s), kdy se lidé po skoku v čase převléknou i v záběru */
  private jumped = 0;
  private dressDate = NaN;
  private lampTarget(cloud: number, fog: number): number {
    // TSK spíná veřejné osvětlení kolem západu a východu Slunce, za zatažené oblohy a mlhy dřív
    const dark = cloud * 2.5 + fog * 2;
    return 1 - smoothstep(-1 + dark, 2 + dark, this.sun.elevation / RAD);
  }

  /** volat po Sky.update; inside = interiér nebo metro */
  update(dt: number, inside: boolean, titlePanorama = false): void {
    const { time, camera, player } = this.ctx;
    const h = this.absHour;
    const w = this.weather;
    this.pullWeather();
    this.takeLateOwnWeather();
    this.lamps.updateEffects(time.abs);
    w.update(dt, h, this.realNow);
    this.geese.update(time.date, time.seconds, inside, w.p.rain, w.p.snow);
    w.roofed = !inside;
    w.apply(this.deps.sky, this.ctx.scene, camera.position, !!player.bore || this.sheltered());
    this.deps.setGrip(player.bore ? 1 : w.grip);
    this.deps.setRoadConditions(player.bore ? 0 : w.wet, player.bore ? 0 : w.snowCover);
    this.deps.setWind(w.windDir, player.bore ? 0 : w.windNow);
    // lampy: plynulé rozsvícení
    const target = this.lampTarget(w.p.cloud, w.p.fog);
    const lv = this.lamps.on;
    // po skoku času (návrat ke hře po hodinách, ručně nastavené hodiny) lampy nedohasínají
    const hour = this.absHour, jump = Math.abs(hour - this.lampHour) > 0.05;
    this.lampHour = hour;
    lv.value += (target - lv.value) * (jump ? 1 : Math.min(1, dt * 0.8));
    if (lv.value < 0.003) lv.value = 0;
    this.lamps.wet.value = w.wet;
    if (!inside) this.lamps.update(camera);
    // chodci: hustota podle počasí, deštníky
    const calendar = this.calendar;
    const dress = this.pedestrianWeather(calendar.month);
    // počasí se po skoku usadí až v dalších snímcích
    // změna data beze změny hodiny je také skok, běžná půlnoc (o den dál) ne
    const today = Date.UTC(calendar.year, calendar.month, calendar.day) / 864e5, dateJump = today !== this.dressDate && today !== this.dressDate + 1;
    this.dressDate = today;
    this.jumped = jump || dateJump ? 3 : Math.max(0, this.jumped - dt);
    dress.jumped = this.jumped > 0;
    this.peds.view.jumped = dress.jumped;
    w.dry.count.value = this.peds.view.dryNear(this.ctx.camera.position, w.dry.spots);
    this.peds.view.wind.x = w.windDir.x * w.windNow; this.peds.view.wind.z = w.windDir.y * w.windNow;
    player.setWinter(deepWinter(dress));
    // Stejné místní datum a počasí pro ptáky na vodě i zvuk v parku.
    const elevDeg = this.sun.elevation / RAD;
    const conditions = {
      month: calendar.month, day: calendar.day, hour: time.hours, elevation: elevDeg,
      temp: w.temp, rain: w.p.rain, snow: w.p.snow, wind: w.windNow,
      cloud: w.p.cloud, fog: w.p.fog, wet: w.wet, snowCover: w.snowCover,
    };
    this.ctx.hud.setSummerSurface(this.ctx.outdoors && player.mode === 'foot'
      ? summerSurfaceAt(player.pos.x, player.pos.z, conditions)
      : null);
    this.faunaAge += dt;
    if (this.faunaAge >= .2) {
      this.faunaAge = 0;
      this.activity = faunaCalendar(conditions);
    }
    const activity = this.activity;
    const cars = inside ? NO_ANIMAL_THREATS : this.deps.cars();
    const dogs = inside ? NO_ANIMAL_THREATS : this.peds.dogs.threats;
    this.waterfowl.update(dt, activity, inside);
    if (inside) this.pigeons.mesh.visible = false;
    else this.pigeons.update(dt, activity, cars, dogs);
    this.insects.update(dt, activity, inside);
    this.smallAnimals.update(dt, activity, inside, dogs, cars);
    const ground = this.ctx.terrain.heightAt(camera.position.x, camera.position.z);
    this.skyBirds.update(dt, inside, activity, titlePanorama ? 3000 : 135, titlePanorama ? 3000 : 250);
    this.ambience.env.height = Math.max(0, camera.position.y - ground);
    this.ambience.update(dt, inside, conditions, player.pos.x, player.pos.z, this.deps.trams(), activity.birdsong, inside ? 0 : Math.max(this.pigeons.corvidLevel, this.waterfowl.corvidLevel), activity);
  }
}
