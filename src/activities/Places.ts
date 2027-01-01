import { passageDoors } from './passageDoor';
import { roadsNearDoor } from './doorRoads';
import { offerCatalogTower } from '../attractions/catalogTowers';
import * as THREE from 'three';
import { DISTRICT_MUSEUM_POIS } from '../attractions/districtVisitSites';
import type { GameCtx } from '../core/ctx';
import type { Interiors, InteriorType } from '../interiors/Interiors';
import { interiorName } from '../interiors/Interiors';
import { offerOpeningDoor } from './openingDoors';
import { preloadGroceries } from '../data/groceries';
import { preloadShopOpenings } from '../data/shopOpenings';
import { LANDMARKS, towerAdmissionFee, type Landmark } from '../data/landmarks';
import { PETRIN_LAT, PETRIN_LON, PETRIN_VIEWPOINT_R } from '../world/petrinTower';
import { toLocal } from '../geo/proj';
import type { Buildings } from '../world/Buildings';
import type { WorldStream, LoadedTile } from '../world/WorldStream';
import { isOpenCanopy } from '../world/openCanopy';
import { isHiddenBuilding, UNDERPASS_HIDDEN_DOORS } from '../world/landmarkRules';
import { formatKc, hash01, pointInRing } from '../core/util';
import { isOpenAt, petrinTowerHours } from '../attractions/calendar';
import { tileOf, tileKey } from '../data/worldCodec.mjs';
import { gymDoors } from '../interiors/gymDoors';
import { poiName } from '../data/placeNames.mjs';
import { hotelClass, lodgingKind, type Property } from './lodgingLogic';
import { klarovDoor } from './klarovDoors';
import { rytirskaDoor } from './rytirskaDoors';
import { LODGING_ENTRANCES } from './lodgingSites';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { MUNICIPAL_DOOR, MUNICIPAL_INTERIOR } from '../interiors/municipalVisit';
import { buildFantaHall } from '../interiors/fantaHall';
import { FANTA_DOOR, FANTA_HALL, FANTA_SPAWN, fantaHallOpen, sanitizeFantaResume, type FantaResume } from '../interiors/fantaPlan';
import { buildKlementinumLibrary } from '../interiors/klementinumLibrary';
import { KLEMENTINUM_LIBRARY, KLEMENTINUM_TOUR_PRICE, klementinumTourHours, klementinumTourOpen } from '../interiors/klementinumPlan';
import { MISSION_ENTRANCES, entranceLabel, type MissionEntrance } from '../missions/entranceAccess';
import { SPANISH_SYNAGOGUE_MUSEUM_POI } from '../attractions/catalogVisitDoors';
import { galleryAdmission, museumHours } from './purchaseLogic';
import { galleryDesk, MuseumDesk } from './museumDesk';
import { DOOR, DoorMarkers } from './doorMarker';
import { outsideRoad } from '../city/rainCover';
import { DOOR_STEP, doorsOfBuilding, nearestDrawnDoor, type DrawnDoor } from '../world/doorFronts';
import { canReachPlaceDoor, canReachTower, CellSet, doorCandidates, exteriorSideCandidates, thresholdAt, WALK_OUT, walksOut } from './placesDoor';

/** číselný klíč buňky mřížky (souřadnice buněk 50 m jsou v rozsahu ±1000) */
const cellKey = (gx: number, gz: number) => (gx + 32768) * 65536 + (gz + 32768);

/** obrys budovy s obálkou pro rychlé vyřazení v snap() */
interface SnapBuilding { id: number; p: ArrayLike<number>; x0: number; z0: number; x1: number; z1: number; raised: boolean; canopy: boolean }
/** dveře u nejbližší stěny: poloha, rozměr obálky a id budovy, obrys pro hledání dosažitelné strany */
interface Snap { x: number; z: number; footprint: [number, number]; id: number; p: ArrayLike<number>; raised: boolean }
/** dveře, jejichž přístup se ověřuje kolizí: snap a bod POI pro hledání jiné strany, id pro diagnostiku */
interface DoorCheck { door: Door; s: Snap; x: number; z: number; id: number; queued: boolean; /** první přichycení k domu */ snap: Snap; /** vstup už stojí u nakreslených dveří, dům žádné volné nemá, nebo má zaměřenou polohu (podniky s vlastním vstupem, památky) */ aligned?: boolean; /** dům stojí celý ve dvoře: 'waits' čeká, až mají své dveře sousedé, 'gate' smí k uličnímu domu */ court?: 'waits' | 'gate'; /** rozpracované hledání místa */ job?: Generator<void, Spot | null>; /** někdo na dveře čeká: ověří se přednostně i mimo dosah */ wanted?: boolean; /** čeká na ně brána u dveří v dosahu: ověří se i mimo něj */ blocks?: boolean }
interface Spot { x: number; z: number; front?: DrawnDoor }
const doorCell = (d: Spot) => `${Math.floor(d.x / 40)},${Math.floor(d.z / 40)}`;
/** zdroj dveří: až se načte sousední dlaždice, může být nejbližší dům v ní */
interface DoorSource extends Spot {
  /** založí dveře; vrátí jejich kontrolu, 'fixed' u zvláštního vstupu nebo pevné polohy, null bez domu v dosahu */
  place: (grid: BuildingGrid) => Placed;
  placed: Placed;
}
type Placed = DoorCheck | 'fixed' | null;
type BuildingGrid = Map<number, SnapBuilding[]>;
/** okraj kolem obálky nové kolize pro opakované ověření dveří: dosah interakce a poloměr hráče (m) */
const RECHECK_MARGIN = 3;
/** nejdelší vzdálenost bodu POI od stěny domu, ke které se dveře přichytí (m) */
const SNAP_REACH = 18;
/** jak daleko se vstup posune k nakresleným dveřím svého domu a nejmenší rozestup dvou vstupů (m) */
const ALIGN_REACH = 12, DOOR_SPACING = 1.5;
/** jak daleko od podniku ve dvoře se hledá uliční dům, kterým se do bloku vchází (m) */
const GATE_REACH = 60;
/** v úzké ulici stojí vstup blíž ke stěně, aby nebyl ve vozovce (m od stěny) */
const DOOR_STEPS = [DOOR_STEP, 0.45];
/** čas na ověřování dveří v jednom snímku (ms) */
const CHECK_BUDGET_MS = 1;
/** Dveře se ověřují jen do této vzdálenosti od hráče (m); ostatní počkají, až se přiblíží. */
const CHECK_RADIUS = 200;
/** name = vlastní jméno (OSM, památka); bez něj se zobrazí přeložený typ interiéru */
export interface Door { gallery?: boolean; buildingId?: number; lodging?: Property; x: number; z: number; type: InteriorType | typeof FANTA_HALL | typeof MUNICIPAL_INTERIOR; name: string | null; seed: number; /** ID bodu v OSM; `seed` se může u dvou míst shodovat */ poi?: number; footprint?: readonly [number, number]; landmark?: Landmark; tile: string; venue?: VenueEntrance }

const FANTA_TILE = tileKey(...tileOf(FANTA_DOOR.x, FANTA_DOOR.z));

/** Zvláštní vchod místo obecného interiéru stejného OSM POI. */
interface VenueEntrance {
  lat: number;
  lon: number;
  /** Place the venue marker on the nearest exterior wall to this point of interest. */
  snap?: boolean;
  name: () => string;
  open: (door: Door) => void;
}

/** druhy dveří, které mají skutečnou otevírací dobu v `shop-openings.json` */
const HAS_OPENINGS = new Set<Door['type']>(['shop', 'mall', 'cafe', 'restaurant', 'fast_food', 'pub']);
const poiSeed = (id: number): number => 1 + Math.floor(hash01(id) * 1e6);

const POI_TO_INTERIOR: Record<string, InteriorType> = {
  fitness_centre: 'gym', boxing: 'boxing',
  shop: 'shop', mall: 'mall', pub: 'pub', bar: 'pub', restaurant: 'restaurant', cafe: 'cafe', fast_food: 'fast_food',
  museum: 'museum', church: 'church', theatre: 'theatre', hotel: 'hotel', hostel: 'hotel', guest_house: 'hotel', botel: 'hotel', apartment: 'hotel', camp_site: 'hotel', bank: 'bank', pharmacy: 'pharmacy',
};

/** Dveře do budov (POI z OSM + památky), vyhlídky a drobné interakce u památek. */
export class Places {
  reception?: (door: Door) => void;
  readonly venueDoors = new Map<number, VenueEntrance>();
  readonly museumDesk: MuseumDesk;
  readonly doors: Door[] = [];
  readonly campDoors: Door[] = [];
  /** vstup se přesunul, nebo vznikl až s domem ze sousední dlaždice (from = null): kdo si polohu drží (ubytování, úkryt před deštěm), srovná si ji */
  readonly onDoorMoved: ((from: Door | null, to: Door) => void)[] = [];
  readonly missionDoors = new Map<number, MissionEntrance>();
  /** Revize R06: POI bez dosažitelných dveří po dlaždicích (neregistrované), pro ladění a kontrolu. */
  readonly unreachable = new Map<string, number[]>();
  private grid = new Map<string, Door[]>();
  /** dveře s ověřovaným přístupem a fronta kontrol (zpracovává update po CHECK_BUDGET_MS na snímek) */
  private placement = new Map<Door, DoorCheck>();
  private checks: DoorCheck[] = [];
  /** vstupy z domů ve dvoře, které čekají na sousedy; bez toho by jim obsadily jejich vlastní dveře */
  private inCourt: DoorCheck[] = [];
  readonly doorMarkers = new DoorMarkers();
  /**
   * V dosahu na nic nečeká: dokud se hráč od `x, z` nevzdálí o `slack` a do fronty nic nepřibude, netřeba ji znovu
   * procházet (tisíce vzdálených dveří v každém snímku). null = neví se.
   */
  private idle: { x: number; z: number; radius: number; slack: number } | null = null;
  private drawn = new WeakMap<Door, DrawnDoor | null>();
  /** místa bez cesty ven a s cestou ven pro walksOut, společná všem dveřím do další změny kolize */
  private courts = new CellSet();
  private streets = new CellSet();
  /** zdroje dveří načtených dlaždic podle klíče dlaždice */
  private sources = new Map<string, DoorSource[]>();
  /** pořadí budov v dlaždici podle čísla domu */
  private buildingIndex = new WeakMap<LoadedTile, Map<number, number>>();
  private viewpoint: { prev: THREE.Vector3; firstPerson: boolean; yaw: number; pitch: number; orbit?: { x: number; z: number; y: number; r: number } } | null = null;
  lucky = false;
  /** pozice sochy sv. Jana Nepomuckého (z Landmarks) */
  nepomuk: THREE.Vector3 | null = null;
  private readonly hotelRatings: Record<string, 2 | 3 | 4 | 5>;

  constructor(private ctx: GameCtx, private interiors: Interiors, private buildings: Buildings, world: WorldStream) {
    this.hotelRatings = world?.manifest?.hotelStars ?? {};
    interiors.custom.set(FANTA_HALL, (_name, exit) => buildFantaHall(ctx, exit));
    interiors.custom.set(KLEMENTINUM_LIBRARY, buildKlementinumLibrary);
    this.museumDesk = new MuseumDesk(ctx);
    // dveře se zakládají a ruší po dlaždicích (streaming světa)
    world.onTileLoaded.push((t) => this.addTile(t));
    world.onTileUnloaded.push((t) => this.removeTile(t.key));
    // Kolize přibývá i po založení dveří (sousední dlaždice, zahrádky, mobiliář): dveře v jejím dosahu ověř znovu.
    // Plující loď hlásí změnu v každém snímku: ke dveřím se přes vodu nechodí a hledání by začínalo pořád znovu.
    ctx.collision.onAdded.push((x0, z0, x1, z1, moving) => { if (moving) return; this.forgetWalks(); this.recheckArea(x0, z0, x1, z1); });
    ctx.scene.add(this.doorMarkers.mesh);
  }

  /** přiřazení bodu k nejbližší stěně budovy (dveře), max. 18 m, střecha bez stěn jen když jiná poblíž není; grid = budovy okolí v mřížce 50 m (klíč cellKey) */
  private snap(x: number, z: number, grid: BuildingGrid, groundOnly = false, canopies = false): Snap | null {
    let best: Snap | null = null, bd = SNAP_REACH;
    const gx = Math.floor(x / 50), gz = Math.floor(z / 50);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of grid.get(cellKey(gx + i, gz + j)) ?? []) {
      // obálka dál než dosavadní nejlepší vzdálenost → žádná hrana nemůže být blíž (většina budov v okolí)
      if (x < b.x0 - bd || x > b.x1 + bd || z < b.z0 - bd || z > b.z1 + bd || groundOnly && b.raised || b.canopy !== canopies) continue;
      const p = b.p;
      for (let k = 0; k < p.length; k += 2) {
        const ax = p[k], az = p[k + 1], bx = p[(k + 2) % p.length], bz = p[(k + 3) % p.length];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t;
        const d = Math.hypot(x - px, z - pz);
        // společná zeď dvou domů: rozhodne číslo domu, ne pořadí načtení
        if (d < bd - 1e-6 || best && d < bd + 1e-6 && b.id < best.id) {
          bd = Math.min(bd, d);
          // posun 0,9 m ven od stěny (směrem k POI, resp. normálou)
          const l = Math.sqrt(l2);
          let nx = dz / l, nz = -dx / l;
          if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; }
          best = { x: px + nx * 0.9, z: pz + nz * 0.9, footprint: [b.x1 - b.x0, b.z1 - b.z0], id: b.id, p, raised: b.raised };
        }
      }
    }
    return best ?? (canopies || groundOnly ? null : this.snap(x, z, grid, false, true));
  }

  /**
   * Revize R06: snap() posouvá dveře na stranu bodu POI. Leží-li POI uvnitř obrysu, skončí značka uvnitř
   * budovy. Dveře, ke kterým se dá přijít, zůstávají přesně na místě. Jinak vnější strana nejbližších stěn
   * podle vinutí obrysu, pak volné místo podél obrysu, obojí ověřené kolizí. null = nic volného.
   */
  /** Dosah ověřování od hráče; testy a diagnostika si ho smějí zvětšit. */
  checkRadius = CHECK_RADIUS;

  /** Počet dveří v dosahu hráče čekajících na ověření přístupu (testy čekají na 0). */
  get pendingDoorChecks(): number {
    let n = 0;
    for (const list of [this.checks, this.inCourt]) for (const c of list) if (this.inReach(c)) n++;
    return n;
  }

  /** Poloha dveří je konečná: nejsou ve frontě k ověření. */
  settled(door: Door): boolean { return !this.placement.get(door)?.queued; }

  /** Dveře, na které míří zakázka: ověří se hned, ať je hráč kdekoli. */
  verify(door: Door): void {
    const c = this.placement.get(door);
    if (c?.queued) { c.wanted = true; this.idle = null; }
  }

  private inReach(c: DoorCheck): boolean {
    const { x, z } = this.ctx.player.pos;
    return c.wanted || c.blocks || (c.x - x) ** 2 + (c.z - z) ** 2 <= this.checkRadius ** 2;
  }

  private queueCheck(c: DoorCheck): void {
    c.job = undefined; // kolize se změnila, rozpracované hledání začne znovu
    if (c.queued) return;
    c.queued = true;
    this.checks.push(c);
    this.idle = null;
  }

  /**
   * Ověří frontu dveří po CHECK_BUDGET_MS. Dveře bez volného místa do dosahu interakce nebo v uzavřeném dvoře přesune
   * na dosažitelnou stranu budovy, z domu celého ve dvoře k uličnímu domu. Bez volného místa je zruší.
   * Ověřuje se až v snímku: kolize sousedních dlaždic přibývá později a hledání jiné strany je na jednu dlaždici moc drahé.
   */
  private processChecks(): void {
    const end = performance.now() + CHECK_BUDGET_MS;
    // jeden čekající za snímek; další na řadě se zkusí příště
    const waiting = this.inCourt.shift();
    if (waiting) {
      let blocked = false;
      const needed = this.inReach(waiting);
      for (const o of this.checks) if (Math.sqrt((o.x - waiting.x) ** 2 + (o.z - waiting.z) ** 2) < GATE_REACH + ALIGN_REACH) {
        blocked = true;
        // bez sousedů mimo dosah by čekající brána neskončila
        if (waiting.wanted) { if (!o.wanted) this.idle = null; o.wanted = true; }
        else if (needed) { if (!o.blocks) this.idle = null; o.blocks = true; }
      }
      if (blocked) this.inCourt.push(waiting);
      else { waiting.court = 'gate'; this.checks.push(waiting); this.idle = null; }
    }
    if (!this.checks.length) return;
    let chosen = false;
    while (this.checks.length && performance.now() < end) {
      const last = this.checks.length - 1;
      // Jednou za snímek i u rozpracovaného hledání: velký dvůr nesmí zdržet dveře, ke kterým hráč mezitím došel.
      if (!chosen && !this.nearestCheckTo(last)) break; // v dosahu už nic nečeká
      chosen = true;
      const c = this.checks[last];
      let spot: Spot | null = c.door;
      if (this.placement.get(c.door) === c) {
        const step = (c.job ??= this.findSpot(c)).next();
        if (!step.done) continue;
        spot = step.value;
      }
      this.checks.pop();
      chosen = false;
      c.job = undefined;
      if (spot && c.court === 'waits') { this.inCourt.push(c); continue; }
      c.court = undefined;
      c.queued = c.wanted = c.blocks = false;
      if (spot === c.door) continue;
      // Jen dotčená buňka: stavět po každém přesunu mřížku všech dveří znovu trvalo déle než celé ověření.
      const from = c.door, at = this.doors.indexOf(from), cell = this.grid.get(doorCell(from))!, camp = this.campDoors.indexOf(from);
      this.placement.delete(from);
      cell.splice(cell.indexOf(from), 1);
      if (camp >= 0) this.campDoors.splice(camp, 1);
      if (!spot) { this.doors.splice(at, 1); this.dropDoor(from.tile, c.id); continue; }
      c.door = this.doors[at] = { ...from, x: spot.x, z: spot.z };
      this.addToGrid(c.door);
      this.placement.set(c.door, c);
      for (const moved of this.onDoorMoved) moved(from, c.door);
    }
  }

  /**
   * Místo vstupu: volné nakreslené dveře domu, jinak dosažitelné místo u stěny; null = k domu se nedá přijít.
   * Nakreslené dveře jdou první, u většiny vstupů se tak současné místo vůbec neprohledává.
   */
  private *findSpot(c: DoorCheck): Generator<void, Spot | null> {
    if (!c.door.venue && !c.door.landmark) {
      // Uliční vstup z OSM 11077640202, propojený s pěší cestou ve dvoře.
      const [x, z] = c.id === 2824688153 ? toLocal(50.0880228, 14.3987228) : [c.x, c.z];
      // POI ve Vršovické leží u společné zdi. Vstup patří k jižní fasádě domu,
      // v němž bod leží, nikoli k náhodně bližší hraně souseda.
      const building = c.id === 4184392618 && this.buildings.infosNear(x, z, 20)
        .find(b => b.rec.id === 49731025 && pointInRing(x, z, b.rec.p));
      const options = building
        ? exteriorSideCandidates(building.rec.p, x, z, { offset: .7, maxCandidates: 100 }).filter(p => p.nz > .9)
        : c.id === 2824688153 ? [{ x, z }] : c.door.type === 'boxing'
        ? doorCandidates(c.s.p, x, z, { offset: .7, maxSides: 200, maxOutlineSamples: 600, outlineSpacing: 1 })
          .sort((a,b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
        : this.passageOptions(c);
      for (const p of options) {
        yield;
        if (!(yield* this.standsClear(p.x, p.z))) continue;
        if (!(yield* walksOut(this.stand, p.x, p.z, this.ctx.collision.groundAt(p.x, p.z).y, this.courts, this.streets))) continue;
        if (this.nearDoors(p.x, p.z).some(o => o !== c.door && Math.hypot(o.x - p.x, o.z - p.z) < DOOR_SPACING)) continue;
        if (building) c.door.buildingId = building.rec.id;
        else if ('id' in p && typeof p.id === 'number') c.door.buildingId = p.id;
        c.door.name = null;
        return p;
      }
    }
    const drawn = yield* this.drawnSpot(c, c.door);
    if (drawn) { c.aligned = true; return yield* this.sidewalk(c, drawn); }
    const spot = yield* this.reachableSpot(c);
    const other = spot && spot !== c.door ? yield* this.drawnSpot(c, spot) : null;
    // ani neúspěch se neopakuje: přibývající kolize další dveře neotevře
    c.aligned ||= !!this.tileOfBuilding(c.s.id, c.door);
    const at = other ?? spot;
    return at && c.court !== 'waits' ? yield* this.sidewalk(c, at) : at;
  }

  private passageBuildings = new WeakMap<LoadedTile, LoadedTile['infos']>();

  private passageOptions(c: DoorCheck): Spot[] {
    const tiles = this.ctx.world.tilesNear(c.x, c.z, 80);
    const buildings = tiles.flatMap(tile => {
      let list = this.passageBuildings.get(tile);
      if (!list) {
        list = tile.infos.filter(b => b.passage);
        this.passageBuildings.set(tile, list);
      }
      return list;
    });
    const options = passageDoors(c, buildings);
    if (!options.length) return options;
    // V průjezdu pro auta nemusí být po stranách žádný chodník. Pak hledáme běžný vstup na fasádě.
    const roads = roadsNearDoor(tiles, c, 10);
    return options.filter(p => roads.every(r => outsideRoad(p, r.p, r.w / 2)));
  }

  /** V uličce bez chodníku hledáme přístup podél fasády téhož domu. Vstup s volným
   * chodníkem v dosahu klávesy E zůstane na místě, i když značka zasahuje do ulice. */
  private *sidewalk(c: DoorCheck, at: Spot): Generator<void, Spot> {
    const { world, collision } = this.ctx;
    if (!world.tiles.size) return at;
    const tiles = world.tilesNear(at.x, at.z, ALIGN_REACH + 20);
    const roads = roadsNearDoor(tiles, at, ALIGN_REACH + 3);
    const clear = (p: Spot) => roads.every(r => outsideRoad(p, r.p, r.w / 2));
    if (clear(at) && collision.freeSpot(at.x, at.z, .35, 0)) return at;
    if (!roads.length) return at;
    for (const p of this.approaches(at.x, at.z)) {
      if (p && clear(p)) return at;
      yield;
    }
    const distance = (p: Spot) => Math.hypot(p.x - at.x, p.z - at.z);
    // Dveře na fasádě jsou pevný bod. Když není chodník blízko, značku necháme na místě.
    const front = at.front ?? this.drawnDoor({ ...c.door, x: at.x, z: at.z });
    const tracks = tiles.flatMap(t => t.data.rails.filter(r => !r.bridge && !r.tunnel && r.t !== 'platform'));
    const safe = (p: Spot) => clear(p) && tracks.every(r => outsideRoad(p, r.p, 1.5));
    const taken = (p: Spot) => this.nearDoors(p.x, p.z).some(o => o !== c.door && Math.hypot(o.x - p.x, o.z - p.z) < DOOR_SPACING);
    if (front) {
      // Od prahu jen kolmo ven. Začínáme těsně před fasádou, abychom netestovali zeď domu.
      const x = front.x + .05 * front.nx, z = front.z + .05 * front.nz;
      const origin = { x, z, y: collision.groundAt(at.x, at.z).y };
      for (let i = 4; i <= 30; i++) {
        yield;
        const p = { x: front.x + front.nx * i / 10, z: front.z + front.nz * i / 10 };
        if (!safe(p) || !(yield* this.standsClear(p.x, p.z, origin.y))) continue;
        const y = collision.groundAt(p.x, p.z, origin.y).y;
        if (Math.abs(y - origin.y) > 1.2 || collision.blocksExit(origin, { ...p, y })) continue;
        if (!taken(p)) return p;
      }
      return at;
    }
    const from = collision.freeSpot(at.x, at.z, .35, 2.18);
    if (!from) return at;
    const origin = { ...from, y: collision.groundAt(from.x, from.z).y };
    const choices: Spot[] = [];
    for (const offset of [.9, .42, 1.5]) {
      yield;
      for (const p of doorCandidates(c.s.p, at.x, at.z, { offset, outlineSpacing: .5, maxOutlineSamples: 240 }))
        if (distance(p) <= ALIGN_REACH && safe(p)) choices.push(p);
    }
    choices.sort((a, b) => distance(a) - distance(b));
    for (const p of choices) {
      yield;
      if (!(yield* this.standsClear(p.x, p.z, origin.y))) continue;
      const y = collision.groundAt(p.x, p.z, origin.y).y;
      if (Math.abs(y - origin.y) > 1.2 || collision.blocksExit(origin, { ...p, y })) continue;
      if (!(yield* walksOut(this.stand, p.x, p.z, y, this.courts, this.streets))) continue;
      if (!taken(p)) return p;
    }
    // V úzké ulici může vozovka sahat až k oběma fasádám. Zkusíme nejbližší
    // začátek chodníku, kam se dá od původního vstupu dojít bez průchodu zdí.
    for (let r = .5; r <= ALIGN_REACH; r += .5) for (let i = 0; i < 96; i++) {
      if (i % 8 === 0) yield;
      const a = i * Math.PI / 48, x = from.x + r * Math.cos(a), z = from.z + r * Math.sin(a);
      if (distance({ x, z }) > ALIGN_REACH || !safe({ x, z }) || !(yield* this.standsClear(x, z, origin.y))) continue;
      const y = collision.groundAt(x, z, origin.y).y;
      if (Math.abs(y - origin.y) > 1.2 || collision.blocksExit(origin, { x, z, y })) continue;
      if (!(yield* walksOut(this.stand, x, z, y, this.courts, this.streets))) continue;
      if (!taken({ x, z })) return { x, z };
    }
    return at;
  }

  /** Dlaždice s domem a jeho pořadí v ní; dům může ležet ve vedlejší dlaždici. */
  private tileOfBuilding(id: number, near: Spot): { tile: LoadedTile; index: number } | null {
    for (const tile of this.ctx.world.tiles.values()) {
      const { minX, minZ, maxX, maxZ } = tile.rect;
      if (near.x < minX - 150 || near.x > maxX + 150 || near.z < minZ - 150 || near.z > maxZ + 150) continue;
      let ids = this.buildingIndex.get(tile);
      if (!ids) this.buildingIndex.set(tile, ids = new Map(tile.data.buildings.map((b, i) => [b.id, i])));
      const index = ids.get(id);
      if (index !== undefined) return { tile, index };
    }
    return null;
  }

  /** Místo před nejbližšími volnými nakreslenými dveřmi téhož domu; null = žádné není. */
  private *drawnSpot(c: DoorCheck, from: Spot): Generator<void, Spot | null> {
    const found = c.aligned ? null : this.tileOfBuilding(c.s.id, from);
    if (!found) return null;
    const doors = doorsOfBuilding(found.tile.doorFronts, found.index, from.x, from.z, ALIGN_REACH);
    return doors.length ? yield* this.frontSpot(c, doors, this.roadsNear([found.tile], from, ALIGN_REACH + 1)) : null;
  }

  /**
   * Vstup domu, který stojí celý ve dvoře bez cesty na ulici: místo před nejbližšími nakreslenými dveřmi uličního domu.
   * Tudy se do bloku vchází a podnik zůstane dostupný; null = v dosahu žádné volné nejsou.
   */
  private *gateSpot(c: DoorCheck): Generator<void, Spot | null> {
    const tiles = [...this.ctx.world.tiles.values()].filter(({ rect: r }) =>
      c.x > r.minX - GATE_REACH && c.x < r.maxX + GATE_REACH && c.z > r.minZ - GATE_REACH && c.z < r.maxZ + GATE_REACH);
    const doors = tiles.flatMap(t => doorsOfBuilding(t.doorFronts, null, c.x, c.z, GATE_REACH))
      .sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
    yield;
    return yield* this.frontSpot(c, doors, this.roadsNear(tiles, c, GATE_REACH + 1));
  }

  private roadsNear = roadsNearDoor;

  /** První volné místo před některými z dveří, od kterého se dá odejít na ulici; místo ve vozovce až nakonec. */
  private *frontSpot(c: DoorCheck, doors: readonly DrawnDoor[], roads: LoadedTile['data']['roads']): Generator<void, Spot | null> {
    const { courts, streets } = this;
    const taken = (x: number, z: number) => this.nearDoors(x, z).some(o => o !== c.door && Math.hypot(o.x - x, o.z - z) < DOOR_SPACING);
    let inRoad: Spot | null = null;
    for (const d of doors) for (const step of DOOR_STEPS) {
      yield;
      const x = d.x + d.nx * step, z = d.z + d.nz * step;
      if (taken(x, z)) break;
      if (!(yield* this.standsClear(x, z))) continue;
      const road = !roads.every(r => outsideRoad({ x, z }, r.p, r.w / 2));
      if (road && inRoad) continue;
      // dveře do uzavřeného dvora jsou nejbližší často přes dům, ale z ulice k nim nikdo nedojde
      if (!(yield* walksOut(this.stand, x, z, this.ctx.collision.groundAt(x, z).y, courts, streets))) break;
      // hledání mohlo trvat víc snímků a místo mezitím obsadil jiný vstup
      if (taken(x, z)) break;
      if (!road) return { x, z, front: d };
      inRoad = { x, z, front: d };
    }
    // ulička bez chodníku: všechny dveře domu vedou rovnou do vozovky
    return inRoad && !taken(inRoad.x, inRoad.z) ? inRoad : null;
  }

  /** Na bodě se dá stát a aspoň z jedné strany k němu vede volný krok ve stejné výšce. */
  private *standsClear(x: number, z: number, near?: number): Generator<void, boolean> {
    const collision = this.ctx.collision;
    if (!collision.freeSpot(x, z, .35, 0, near)) return false;
    const y = collision.groundAt(x, z, near).y;
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8, px = x + Math.cos(a) * 1.2, pz = z + Math.sin(a) * 1.2;
      if (collision.freeSpot(px, pz, .35, 0, y) && canReachPlaceDoor(1.2, collision.groundAt(px, pz, y).y, y) && collision.rayDistance(x, z, px, pz, y + 1) >= 1.18) return true;
      if (i % 4 === 3) yield;
    }
    return false;
  }

  /** Na místo `last` přesune kontrolu nejblíž hráči: u něj musí dveře sedět první. false = v dosahu už nic nečeká. */
  private nearestCheckTo(last: number): boolean {
    const { checks, idle, checkRadius } = this, { x, z } = this.ctx.player.pos;
    // rezerva 1 mm na zaokrouhlení
    if (idle && idle.radius === checkRadius && Math.hypot(x - idle.x, z - idle.z) < idle.slack - 0.001) return false;
    let best = -1, bd = Infinity, out = Infinity;
    for (let i = 0; i <= last; i++) {
      const c = checks[i], d2 = (c.x - x) ** 2 + (c.z - z) ** 2;
      if (!this.inReach(c)) { if (d2 < out) out = d2; continue; }
      const d = c.wanted ? -1 : d2;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) {
      this.idle = { x, z, radius: checkRadius, slack: Math.sqrt(out) - Math.abs(checkRadius) }; // inReach dosah umocňuje
      return false;
    }
    [checks[best], checks[last]] = [checks[last], checks[best]];
    return true;
  }

  /**
   * Současné dveře, pokud se od nich dá odejít na ulici; jinak nejbližší taková strana budovy. Když žádná není,
   * vstup z ulice do bloku, ve kterém dům stojí. Bez něj první místo, ke kterému se dá aspoň postavit, a null, když není ani to.
   */
  private *reachableSpot(c: DoorCheck): Generator<void, Spot | null> {
    const { courts, streets } = this;
    let fallback: Spot | null = null;
    // Kandidát na jiné straně budovy musí mít stejně jako nabídka v update volné místo v dosahu
    // a hráč na něm musí být ve výškovém prahu canReachPlaceDoor (ne nad vodou nebo pod zdí).
    const outline = (spacing: number) => doorCandidates(c.s.p, c.x, c.z, { maxSides: 6, maxOutlineSamples: 32, outlineSpacing: spacing });
    // druhý, řidší obchůzka kolem obrysu dojde i na uliční stranu velkého domu
    for (const list of [() => [c.door], () => [c.s, ...outline(0.75)], () => outline(3)]) for (const spot of list()) {
      // první volné místo může být mezi truhlíky nebo v obrysu zaparkovaného auta, proto se zkouší všechna
      for (const at of this.approaches(spot.x, spot.z)) {
        if (!at) { yield; continue; }
        if (yield* walksOut(this.stand, at.x, at.z, this.ctx.collision.groundAt(at.x, at.z).y, courts, streets)) return spot;
        fallback ??= spot;
        yield;
      }
      yield;
    }
    if (!fallback) return null;
    if (c.court !== 'gate') { c.court = 'waits'; return c.door; }
    return (yield* this.gateSpot(c)) ?? fallback;
  }

  private stand = (x: number, z: number, y: number): number | null => {
    const { collision } = this.ctx, ground = collision.groundAt(x, z, y + 0.6);
    return ground.water || Math.abs(ground.y - y) > 0.6 || collision.resolve(x, z, 0.35, ground.y).hit ? null : ground.y;
  };

  /** Místa, odkud hráč dosáhne na dveře (2,2 m) i výškově: volná místa v kruhu kolem dveří; null = chvíle na přerušení. */
  private *approaches(x: number, z: number): Generator<Spot | null, void> {
    const collision = this.ctx.collision;
    const reachable = (px: number, pz: number) => {
      const feetY = collision.groundAt(px, pz).y;
      return canReachPlaceDoor(Math.hypot(px - x, pz - z), feetY, thresholdAt(collision, x, z, feetY));
    };
    const near = collision.freeSpot(x, z, .45, 2.18);
    if (near && Math.hypot(near.x - x, near.z - z) < 2.2 && reachable(near.x, near.z)) yield near;
    // Úzký chodník mezi body kruhu po 2 m: hustší prstence blíž dveřím.
    for (const r of [.5, 1, 1.5, 2.05]) for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (collision.freeSpot(px, pz, .45, 0) && reachable(px, pz)) yield { x: px, z: pz };
      else if (i % 4 === 3) yield null;
    }
  }

  private dropDoor(tile: string, id: number): void {
    (this.unreachable.get(tile) ?? this.unreachable.set(tile, []).get(tile)!).push(id);
  }

  private addTile(t: LoadedTile): void {
    this.drawn = new WeakMap();
    for (const entrance of MISSION_ENTRANCES) {
      if (tileKey(...tileOf(entrance.x, entrance.z)) === t.key && t.data.buildings.some(b => b.id === entrance.building)) {
        this.missionDoors.set(entrance.osm, entrance);
      }
    }
    if (t.key === FANTA_TILE) this.addDoor({ ...FANTA_DOOR, type: FANTA_HALL, tile: t.key, seed: 378, name: null });
    // budovy dlaždice a okolí do mřížky 50 m (podle prvního vrcholu, jako dřív); snap() hledá v buňkách ±1 kolem
    // POI uvnitř dlaždice, stačí tedy okraj 100 m, pro body sousedů u přesahujících domů (resnapBorder) víc (infosNear přidává k r ještě 300 m)
    const grid: BuildingGrid = new Map();
    const hiddenUnderpass: { p: ArrayLike<number> }[] = [];
    const cx = (t.rect.minX + t.rect.maxX) / 2, cz = (t.rect.minZ + t.rect.maxZ) / 2;
    for (const b of this.buildings.infosNear(cx, cz, 150)) {
      const p = b.rec.p;
      const k = cellKey(Math.floor(p[0] / 50), Math.floor(p[1] / 50));
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1]; }
      // Stejná mřížka slouží i resnapBorder, skrytá stavba pod mostovkou se proto nevrátí ani od sousední dlaždice.
      if (UNDERPASS_HIDDEN_DOORS.has(b.rec.id) && isHiddenBuilding(b.rec)) {
        hiddenUnderpass.push({ p });
        continue;
      }
      (grid.get(k) ?? grid.set(k, []).get(k)!).push({ id: b.rec.id, p, x0, z0, x1, z1, raised: (b.rec.minH ?? 0) > 2.5, canopy: isOpenCanopy(b.rec) });
    }
    // POI skryté stavby a dveře na zbylém přístřešku se stejným půdorysem nemají po skrytí zůstat na vozovce.
    const lostWithHidden = (x: number, z: number, host?: ArrayLike<number>) =>
      hiddenUnderpass.some((h) => pointInRing(x, z, h.p)
        || host !== undefined && host.length === h.p.length && host.length >= 2
          && Math.abs(host[0] - h.p[0]) < 0.05 && Math.abs(host[1] - h.p[1]) < 0.05);
    const supplement = LODGING_ENTRANCES.filter(p => p.tile === t.key && !t.data.pois.some(q => q.id === p.id));
    const trainingSites = gymDoors.filter(p => p.tile === t.key && !t.data.pois.some(q => q.id === p.id && q.k === p.k));
    const pois = supplement.length || trainingSites.length ? [...t.data.pois, ...supplement, ...trainingSites] : t.data.pois;
    const sources: DoorSource[] = [];
    const add = (x: number, z: number, place: DoorSource['place']) => { sources.push({ x, z, place, placed: place(grid) }); };
    for (const poi of pois) {
      if (DISTRICT_MUSEUM_POIS.has(poi.id)) continue;
      if (poi.id === 14008416763) continue; // občerstvení v patře je uvnitř centra (mall.fastFood)
      if (poi.id === 6006888109) continue; // kavárna pod kupolí je už součástí sálu
      if (poi.id === 993541537) continue; // Veletržní palác má vlastní pokladnu.
      if (poi.id === SPANISH_SYNAGOGUE_MUSEUM_POI) continue;
      const type = POI_TO_INTERIOR[poi.k];
      if (!type) continue;
      const venue = this.venueDoors.get(poi.id);
      const [x, z] = venue ? toLocal(venue.lat, venue.lon) : [poi.x, poi.z];
      const fixed = venue ? !venue.snap : poi.k === 'botel' || poi.k === 'camp_site';
      const seed = poiSeed(poi.id);
      add(x, z, (grid) => {
        if (lostWithHidden(x, z)) return null;
        const s = fixed ? { x, z, footprint: undefined, id: undefined } : this.snap(x, z, grid);
        if (!s) return null;
        if ('p' in s && lostWithHidden(x, z, s.p)) return null;
        const rating = poi.k === 'hotel' ? hotelClass(poi.id, this.hotelRatings[String(poi.id)], x, z, s.footprint) : undefined;
        const lodging: Property | undefined = lodgingKind(poi.k)
          ? { id: poi.id, kind: poi.k, ...(rating && { stars: rating.stars, starsSource: rating.source }) } : undefined;
        const training = type === 'gym' || type === 'boxing';
        // POI leží uvnitř obrysu: umísti značku na průchozí stranu stěny.
        const fixedTraining = training && poi.k !== 'boxing';
        const trainingDoor = fixedTraining ? this.ctx.collision.freeSpot(s.x, s.z, .45, 12) : null;
        if (fixedTraining && !trainingDoor) return null;
        // U nového apartmánu je uzel uvnitř obrysu domu; ke kódu i při odchodu musí jít stát venku.
        const apartmentDoor = poi.k === 'apartment' ? this.ctx.collision.freeSpot(poi.x, poi.z, .45, 14) : null;
        if (poi.k === 'apartment' && !apartmentDoor) return null;
        const entrance = !venue && poi.k === 'hotel' ? klarovDoor(poi.id, t.data.buildings)
          : trainingDoor ?? apartmentDoor ?? (venue ? undefined : rytirskaDoor(poi, t.data.buildings));
        // Zvláštní vstupy (trénink, apartmány, Klárov, Rytířská) a pevné polohy zůstávají, jak jsou.
        const door = entrance ?? s;
        const added: Door = { x: door.x, z: door.z, footprint: s.footprint, buildingId: s.id, type, gallery: poi.id === 3926969670, lodging, venue, name: training || lodging ? null : (poiName(poi.k, poi.name) ?? null), seed, poi: poi.id, tile: t.key };
        this.addDoor(added);
        return !entrance && !fixed && 'p' in s ? this.track(added, s, x, z, poi.id, grid) : 'fixed';
      });
    }
    for (const lm of LANDMARKS) {
      if (!lm.interior || lm.interior === 'tower') continue;
      if (lm.id === 'strahov' || lm.id === 'ntm') continue; // Mají vlastní pokladnu a expozici v Attractions.
      const [x, z] = toLocal(lm.lat, lm.lon);
      const [tx, tz] = tileOf(x, z);
      if (tileKey(tx, tz) !== t.key) continue;
      const seed = 2e6 + LANDMARKS.indexOf(lm), type = lm.interior;
      add(x, z, (grid) => {
        const snapped = lm.interior === MUNICIPAL_INTERIOR ? null : this.snap(x, z, grid);
        const s = lm.interior === MUNICIPAL_INTERIOR ? MUNICIPAL_DOOR : lm.door ? { x: lm.door[0], z: lm.door[1] } : snapped ?? { x, z };
        const added: Door = { x: s.x, z: s.z, footprint: snapped?.footprint, type, name: lm.name, seed, landmark: lm, tile: t.key };
        this.addDoor(added);
        return snapped && !lm.door ? this.track(added, snapped, x, z, seed, grid) : 'fixed';
      });
    }
    this.sources.set(t.key, sources);
    this.resnapBorder(t, grid);
  }

  /**
   * Dveře sousedních dlaždic v dosahu domů nové dlaždice se znovu přichytí k nejbližšímu domu: ten může být až v ní.
   * Bez toho by poloha dveří závisela na pořadí, v jakém se dlaždice načetly.
   */
  private resnapBorder(t: LoadedTile, grid: BuildingGrid): void {
    const { minX, maxX, minZ, maxZ } = t.rect, own = new Set(t.data.buildings.map((b) => b.id)), R = SNAP_REACH;
    // jen domy nové dlaždice, které dosáhnou přes její hranici
    const reach = [...grid.values()].flat().filter((b) => own.has(b.id) && (b.x0 - R < minX || b.x1 + R > maxX || b.z0 - R < minZ || b.z1 + R > maxZ));
    if (!reach.length) return;
    const [tx, tz] = t.key.split(',').map(Number), changed: DoorSource[] = [];
    let removed = false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (!i && !j) continue;
      const key = tileKey(tx + i, tz + j);
      for (const source of this.sources.get(key) ?? []) {
        const { x, z, placed: c } = source;
        if (c === 'fixed' || !reach.some((b) => x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R)) continue;
        const s = this.snap(x, z, grid);
        // stejný dům: dveře už stojí, nebo se k nim nedá přijít a byly zrušené
        if (!s || c && s.x === c.snap.x && s.z === c.snap.z && s.id === c.snap.id) continue;
        if (c && this.placement.get(c.door) === c) {
          this.placement.delete(c.door);
          this.doors.splice(this.doors.indexOf(c.door), 1);
          removed = true;
        } else if (c) {
          const dropped = this.unreachable.get(key), at = dropped?.indexOf(c.id) ?? -1;
          if (at >= 0) dropped!.splice(at, 1);
        }
        changed.push(source);
      }
    }
    if (removed) this.rebuildGrid();
    for (const source of changed) {
      const old = source.placed, count = this.doors.length;
      source.placed = source.place(grid);
      if (this.doors.length > count) for (const moved of this.onDoorMoved) moved(old && old !== 'fixed' ? old.door : null, this.doors[count]);
    }
  }

  private recheckArea(x0: number, z0: number, x1: number, z1: number): void {
    if (!this.placement.size) return;
    // celá dlaždice může uzavřít i dvůr, ve kterém stojí dveře dál od jejího okraje
    const margin = Math.min(x1 - x0, z1 - z0) > 200 ? WALK_OUT : RECHECK_MARGIN;
    x0 -= margin; z0 -= margin; x1 += margin; z1 += margin;
    for (let cx = Math.floor(x0 / 40); cx <= Math.floor(x1 / 40); cx++) for (let cz = Math.floor(z0 / 40); cz <= Math.floor(z1 / 40); cz++) {
      for (const d of this.grid.get(`${cx},${cz}`) ?? []) {
        const c = d.x > x0 && d.x < x1 && d.z > z0 && d.z < z1 ? this.placement.get(d) : undefined;
        if (c) this.queueCheck(c);
      }
    }
  }

  /**
   * Dveře k ověření. Visí-li nejbližší stěna ve vzduchu (část budovy nad ulicí, lucerna kopule), hledá se jiná
   * strana u nejbližší budovy od země; dveře, ke kterým se dá přijít, ale zůstávají, kde jsou.
   */
  private track(door: Door, s: Snap, x: number, z: number, id: number, grid: BuildingGrid): DoorCheck {
    const c: DoorCheck = { door, s: s.raised ? this.snap(x, z, grid, true) ?? s : s, snap: s, x, z, id, queued: false, aligned: !!(door.venue || door.landmark) };
    this.placement.set(door, c);
    this.queueCheck(c);
    return c;
  }

  private forgetWalks(): void { this.courts = new CellSet(); this.streets = new CellSet(); }

  private removeTile(key: string): void {
    this.forgetWalks();
    this.unreachable.delete(key);
    this.sources.delete(key);
    for (const entrance of this.missionDoors.values()) {
      if (tileKey(...tileOf(entrance.x, entrance.z)) === key) this.missionDoors.delete(entrance.osm);
    }
    for (const d of this.placement.keys()) if (d.tile === key) this.placement.delete(d);
    // vzdálené kontroly zpracování nevyprázdní, bez tohohle by s dlaždicemi jen přibývaly
    this.checks = this.checks.filter((c) => c.door.tile !== key);
    this.inCourt = this.inCourt.filter((c) => c.door.tile !== key);
    const keep = this.doors.filter((d) => d.tile !== key);
    if (keep.length === this.doors.length) return;
    this.doors.length = 0;
    this.doors.push(...keep);
    this.rebuildGrid();
  }

  private rebuildGrid(): void {
    const all = this.doors.splice(0);
    this.campDoors.length = 0;
    this.grid.clear();
    for (const d of all) this.addDoor(d);
  }

  private addDoor(d: Door): void {
    this.doors.push(d);
    this.addToGrid(d);
  }

  private addToGrid(d: Door): void {
    if (d.lodging?.kind === 'camp_site') this.campDoors.push(d);
    const k = doorCell(d);
    (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(d);
  }

  /** dveře nakreslené na fasádě za bodem nabídky; dům z vedlejší dlaždice je najde ve své */
  private drawnDoor(d: Door): DrawnDoor | null {
    let found = this.drawn.get(d);
    if (found === undefined) {
      found = null;
      for (const t of this.ctx.world.tiles.values()) {
        const { minX, minZ, maxX, maxZ } = t.rect;
        if (d.x < minX - 150 || d.x > maxX + 150 || d.z < minZ - 150 || d.z > maxZ + 150) continue;
        found = nearestDrawnDoor(t.doorFronts, d.x, d.z) ?? found;
      }
      this.drawn.set(d, found);
    }
    return found;
  }

  /** Dveře obchodů podle ID OSM pro mapu; null = zrušené, protože se k nim nedá dojít, undefined = nenačtené. */
  shopDoors(ids: readonly number[]): ([number, number] | null | undefined)[] {
    const doors = new Map(this.doors.filter(d => d.type === 'shop').map(d => [d.poi, [d.x, d.z] as [number, number]]));
    const gone = new Set([...this.unreachable.values()].flat());
    return ids.map(id => gone.has(id) ? null : doors.get(id));
  }

  private nearDoors(x: number, z: number): Door[] {
    const out: Door[] = [];
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(this.grid.get(`${cx + i},${cz + j}`) ?? []));
    return out;
  }

  private closed: string | null = null;
  /** „Obchod: zavřeno, otevírá v 8:00“ u nejbližších zavřených dveří: jen text, bez klávesy a bez tlačítka. */
  get closedNote(): string | null { return this.ctx.player.mode === 'foot' && !this.interiors.scene ? this.closed : null; }

  update(dt: number): void {
    this.processChecks();
    this.closed = null;
    const { player, collision } = this.ctx;
    if (this.viewpoint) return this.updateViewpoint();
    this.doorMarkers.clear();
    if (player.mode !== 'foot' || this.interiors.scene) return;
    const p = player.pos;
    const near = this.nearDoors(p.x, p.z);
    for (const entrance of this.missionDoors.values()) {
      const dist = Math.hypot(p.x - entrance.x, p.z - entrance.z);
      if (dist < 2.2 && canReachPlaceDoor(dist, p.y, thresholdAt(collision, entrance.x, entrance.z, p.y))) {
        const label = entranceLabel(entrance.site, entrance.state);
        this.ctx.offerInteraction({ key: 'KeyF', label, dist, action: () => this.ctx.hud.notify(label, 'info') });
      }
    }
    near.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    for (const d of near) {
      const dist = Math.hypot(d.x - p.x, d.z - p.z);
      if (dist >= DOOR.far) break;
      if (this.placement.get(d)?.queued) continue;
      const thresholdY = thresholdAt(collision, d.x, d.z, p.y);
      this.doorMarkers.add(d.x, thresholdY, d.z, dist, this.drawnDoor(d));
      if (canReachPlaceDoor(dist, p.y, thresholdY)) {
        if (d.type === MUNICIPAL_INTERIOR) {
          this.ctx.offerInteraction({ key: 'KeyE', label: t('municipal.desk'), dist, action: () => this.interiors.municipal.openDesk() });
          continue;
        }
        if (d.type === FANTA_HALL) {
          this.offerFanta(dist);
          continue;
        }
        if (d.lodging && this.reception) {
          this.ctx.offerInteraction({ key: 'KeyE', label: t(d.lodging.kind === 'apartment' ? 'lodging.lock' : d.lodging.kind === 'camp_site' ? 'lodging.pitch' : 'lodging.reception'), dist, action: () => this.reception!(d) });
          continue;
        }
        if (d.landmark?.id === 'klementinum') {
          this.offerKlementinum(dist, d);
          continue;
        }
        if (!d.venue && d.type === 'museum') {
          const nm = d.landmark?.id === 'nm';
          const name = t(nm ? 'museum.nm' : d.gallery ? 'museum.gallery' : 'interior.museum');
          const near = () => Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < 2.2;
          const enter = (afterEnter?: () => void) => {
            // Stejné místo návratu jako u běžných dveří, i když je značka uvnitř obrysu.
            const { x, y, z } = player.pos;
            const day = this.ctx.time.today;
            const hours = d.gallery ? galleryAdmission(day) : museumHours(day);
            if (!hours) return;
            const closesAt = Date.UTC(day.y, day.m - 1, day.d, hours.close) / 1000;
            this.interiors.enter('museum', name, d.x, d.z, d.seed, d.footprint, { visit: {
              from: { x, z, heightHint: y, heading: player.heading + Math.PI }, hours: { door: d, closesAt },
            }, afterEnter });
          };
          this.ctx.offerInteraction({
            key: 'KeyE', label: t(nm || d.gallery ? 'museum.desk' : 'museum.info'), dist,
            action: () => {
              if (nm) this.museumDesk.open(near, enter);
              else if (d.gallery) galleryDesk(this.ctx, near, enter);
              else this.ctx.hud.notify(t('museum.unavailable'), 'info');
            },
          });
          continue;
        }
        const name = d.venue?.name() ?? d.name ?? interiorName(d.type);
        const venue = d.venue;
        if (venue) this.ctx.offerInteraction({ key: 'KeyE', label: t('places.enter', { name }), dist, action: () => venue.open(d) });
        else {
          if (d.type === 'shop') preloadGroceries();
          if (HAS_OPENINGS.has(d.type)) preloadShopOpenings();
          const closed = offerOpeningDoor(this.ctx, this.interiors, d, name, dist);
          this.closed ??= closed; // dveře jdou od nejbližších
        }
      }
    }
    void dt;
    // vyhlídky a památky
    for (const lm of LANDMARKS) {
      const [x, z] = toLocal(lm.lat, lm.lon);
      const d = Math.hypot(x - p.x, z - p.z);
      const maxDist = lm.id === 'petrin' ? 16 : 12;
      if (d >= maxDist || !canReachTower(d, p.y, thresholdAt(collision, x, z, p.y), maxDist)) continue;
      if (lm.kind === 'viewpoint' && !lm.interior) offerCatalogTower(this.ctx, lm, d, fee => this.climb(lm, fee));
      // první úkol průvodce je fotka orloje: nabídka výstupu (i klávesa E) by ji přebila
      if (lm.interior === 'tower' && !(lm.id === 'orloj' && this.ctx.awaitingFirstPhoto)) {
        const fee = towerAdmissionFee(lm);
        const towerOpen = lm.id !== 'petrin' || isOpenAt(petrinTowerHours(this.ctx.time.today), this.ctx.time.hours);
        this.ctx.offerInteraction({
          key: 'KeyE',
          label: towerOpen ? t('places.climb', { name: lm.name, fee: formatKc(fee) }) : t('tower.closed', { name: lm.name }),
          dist: d + 1,
          action: () => {
            if (lm.id === 'petrin' && !isOpenAt(petrinTowerHours(this.ctx.time.today), this.ctx.time.hours)) {
              this.ctx.hud.notify(t('tower.closed', { name: lm.name }), 'info');
              return;
            }
            this.climb(lm, fee);
          },
        });
      }
    }
    // sv. Jan Nepomucký na Karlově mostě
    const nep = this.nepomuk;
    if (nep && !this.lucky && Math.hypot(nep.x - p.x, nep.z - p.z) < 3) {
      this.ctx.offerInteraction({ key: 'KeyE', label: t('places.nepomuk'), dist: 1, action: () => {
        this.lucky = true;
        this.ctx.audio.chime();
        this.ctx.economy.earn(77, t('places.nepomukLuck'));
      } });
    }
  }

  saveFanta(): FantaResume | undefined {
    if (this.interiors.current?.type !== FANTA_HALL) return;
    const { pos: { x, z }, heading } = this.ctx.player;
    return sanitizeFantaResume({ x, z, heading }) ?? { ...FANTA_SPAWN, heading: Math.PI };
  }

  restoreFanta(resume: FantaResume): void {
    // Jde o návrat dovnitř po načtení, nikoli nový vstup: otevření dveří se neověřuje.
    if (this.ctx.canTravel) this.enterFanta(resume);
  }

  private enterFanta(resume?: FantaResume): void {
    const { x, z, heading } = FANTA_DOOR;
    this.interiors.enter(FANTA_HALL, t('fanta.name'), x, z, 378, undefined, { exitHeading: heading, resume });
  }

  private offerFanta(dist: number): void {
    const ctx = this.ctx;
    if (!ctx.outdoors || !ctx.canTravel) return;
    const closed = () => !fantaHallOpen(ctx.time.hours);
    ctx.offerInteraction({
      key: 'KeyE', dist, label: closed() ? t('fanta.hallClosed') : t('places.enter', { name: t('fanta.name') }),
      action: () => {
        if (!ctx.outdoors || !ctx.canTravel) return;
        if (closed()) ctx.hud.notify(t('fanta.hallClosed'));
        else this.enterFanta();
      },
    });
  }

  /** Sál je přístupný jen v rámci placené prohlídky; návštěvník zůstává u dveří. */
  private offerKlementinum(dist: number, door: Door): void {
    const ctx = this.ctx;
    const hours = klementinumTourHours(ctx.time.today);
    const open = () => klementinumTourOpen(ctx.time.today, ctx.time.hours);
    const closedLabel = () => t('klementinum.closed', { open: hours.open, close: hours.close });
    ctx.offerInteraction({
      key: 'KeyE', dist,
      label: open() ? t('klementinum.tourEnter', { price: formatKc(KLEMENTINUM_TOUR_PRICE) }) : closedLabel(),
      action: () => {
        const { player } = ctx;
        if (!ctx.canTravel || !ctx.outdoors || Math.hypot(player.pos.x - door.x, player.pos.z - door.z) >= 2.2) return;
        ctx.time.update(0);
        if (!klementinumTourOpen(ctx.time.today, ctx.time.hours)) {
          const current = klementinumTourHours(ctx.time.today);
          ctx.hud.notify(t('klementinum.closed', { open: current.open, close: current.close }));
          return;
        }
        const ticket = t('klementinum.tourTicket');
        if (!ctx.economy.canSpend(KLEMENTINUM_TOUR_PRICE)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
        // Peníze se strhnou až uvnitř: když se sál nepodaří připravit, prohlídka nic nestojí.
        this.interiors.enter(KLEMENTINUM_LIBRARY, t('klementinum.name'), door.x, door.z, door.seed, undefined, {
          afterEnter: () => {
            ctx.economy.spend(KLEMENTINUM_TOUR_PRICE, ticket, true);
            ctx.audio.coin();
            ctx.hud.notify(t('klementinum.viewingNote'), 'info', 6500);
          },
        });
      },
    });
  }

  private climb(lm: Landmark, fee: number): void {
    const { ctx } = this;
    if (!ctx.canTravel || this.viewpoint) return;
    if (!ctx.economy.canSpend(fee)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
    const [x, z] = lm.id === 'petrin' ? toLocal(PETRIN_LAT, PETRIN_LON) : toLocal(lm.lat, lm.lon);
    this.showViewpoint(lm.name, x, z, lm.viewHeight ?? 40, undefined, fee, lm.id === 'petrin' ? PETRIN_VIEWPOINT_R : 0);
  }

  /** Společný režim vyhlídky; volitelné vstupné účtuj až při zahájení, `orbitR` drží pohled u okna kolem osy věže. */
  showViewpoint(name: string, x: number, z: number, height: number, yaw?: number, fee?: number, orbitR = 0): void {
    const { ctx } = this;
    if (!ctx.canTravel || this.viewpoint) return;
    void ctx.fade(() => {
      if (!ctx.outdoors || ctx.player.mode !== 'foot' || this.viewpoint) return;
      if (fee !== undefined && !ctx.economy.spend(fee, t('places.admission', { name }))) {
        ctx.hud.notify(t('places.noMoney'), 'bad');
        return;
      }
      const rig = ctx.rig;
      const y = ctx.collision.groundAt(x, z).y + height;
      const startYaw = yaw !== undefined ? yaw : rig.yaw;
      const orbit = orbitR > 0 ? { x, z, y: y - rig.height, r: orbitR } : undefined;
      this.viewpoint = { prev: ctx.player.pos.clone(), firstPerson: rig.firstPerson, yaw: rig.yaw, pitch: rig.pitch, orbit };
      this.doorMarkers.clear();
      ctx.player.mode = 'cutscene';
      ctx.player.setVisible(false);
      rig.firstPerson = true;
      rig.yaw = startYaw;
      rig.pitch = 0.15;
      const ox = orbit ? x + Math.sin(startYaw) * orbitR : x;
      const oz = orbit ? z + Math.cos(startYaw) * orbitR : z;
      rig.target.set(ox, y - rig.height, oz);
      rig.snap();
      ctx.hud.notify(t('places.viewpoint', { name, ...helpKeys(ctx.input.bindings) }), 'info', 6000);
    });
  }

  private updateViewpoint(): void {
    const v = this.viewpoint!;
    if (v.orbit) {
      const { rig } = this.ctx;
      const a = rig.yaw;
      rig.target.set(v.orbit.x + Math.sin(a) * v.orbit.r, v.orbit.y, v.orbit.z + Math.cos(a) * v.orbit.r);
      rig.snap();
    }
    this.ctx.offerInteraction({ key: 'KeyE', label: t('places.descend'), dist: 0, action: () => {
      void this.ctx.fade(() => {
        this.viewpoint = null;
        this.ctx.rig.firstPerson = v.firstPerson;
        this.ctx.rig.yaw = v.yaw;
        this.ctx.rig.pitch = v.pitch;
        this.ctx.player.mode = 'foot';
        this.ctx.player.setVisible(true);
        this.ctx.player.spawn(v.prev.x, v.prev.z, this.ctx.player.heading);
        this.ctx.rig.target.copy(this.ctx.player.pos);
        this.ctx.rig.snap();
      });
    } });
  }

  get inViewpoint(): boolean { return !!this.viewpoint; }
}
