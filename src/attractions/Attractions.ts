// Atrakce a sezónní obsah: Zoo Praha, Troja, Výstaviště (Křižíkova fontána, Matějská pouť), interiéry památek
// (Zlatá ulička, NTM, Strahovská knihovna, Vítkov…), Lennonova zeď, Festival světla, Silvestr, kluziště, závod lodí.
// Geometrie se staví líně podle vzdálenosti hráče (LazySite) a uvolňuje se; kalendáře jsou v calendar.ts.
import type { Closure } from '../city/closures';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { Course } from '../transit/eventClosure';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { ultraPeople } from '../people/ultra/ultraFlag';
import type { DressWeather } from '../people/generator';
import type { Places } from '../activities/Places';
import type { InteriorBuilder, Interiors } from '../interiors/Interiors';
import type { PhotoPass } from '../activities/Activities';
import type { Phone } from '../ui/Phone';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Bridges } from '../world/Bridges';
import type { Buildings } from '../world/Buildings';
import type { Waypoint } from '../activities/Activities';
import { formatKc } from '../core/util';
import { at, type ReadyFn } from './common';
import { restorePart } from '../save/saveGuard';
import type { Crowd, CrowdOpts } from './crowd';
import { lodScale } from '../world/viewLod';
import { VENUES, venueStatus, nextOpening, fmtDay, ymd, hhmm, type Day, type VenueId, zooFeedings, zooHours, chairliftHours, matejskaHours, newYearPhase, HYDROPOLIS_OPENING, isOpenAt } from './calendar';
import { openCasemates } from './casematesVisit';
import { municipalPhoto } from '../interiors/municipalHouse';
import { MUNICIPAL_INTERIOR } from '../interiors/municipalVisit';
import { DoorMarkers, VISIT } from '../activities/doorMarker';
import { CATALOG_VISIT_DOORS } from './catalogVisitDoors';
import { registerAnezsky } from './anezsky';
import { ART_CENTRE, ART_CENTRE_POI, HOLESOVICE_DOORS, isHolesoviceVisit } from './holesovice';
import { josefovTicketUntil } from './catalogVisitHours';
import { registerJosefovRooms } from './josefovRooms';
import { modeRules } from '../core/gameMode';
import { planetariumDesk } from './planetariumShow';
import { loadLate } from '../core/loadLate';
import { Zoo, type ZooSave } from './Zoo';
import { LennonWall, type LennonSave } from './Lennon';
import { Fountain } from './Fountain';
import { Fair } from './Fair';
import { NewYear } from './NewYear';
import { Signal } from './Signal';
import { Marathon } from './Marathon';
import { Rink } from './Rink';
import { RINK_SITES } from './rinkSites';
import { rinkSessions } from './rinkSchedule';
import { phoneEventCalendar } from './phoneEventCalendar';
import { MUSEUM_ENTRIES } from './catalogMuseums';
import { BoatRace } from './BoatRace';
import { TrojaSlalom } from './TrojaSlalom';
import { Bungee } from './Bungee';
import { SIGHTSEEING_PIER } from '../transit/Sightseeing';
import { nextSailing } from '../transit/sightseeingSchedule';
import { HELICOPTER_DOORS, type HelicopterWeather } from './helicopterLogic';
import { HelicopterTour } from './HelicopterTour';
import { RIVER_BEACH_DOORS } from './riverBeachLogic';
import { DISTRICT_DOORS, isDistrictVisit } from './districtVisitSites';
import { openDistrictVisit, registerDistrictVisits } from './districtVisits';
import { t, loc, fmtDate, fmtNum, type TKey } from '../i18n';
import { winterEventsOn } from '../city/winterGardenCalendar';
import type { RoadGraph } from '../roads/RoadGraph';

export interface AttractionDeps {
  recordRace: (rating: import('../missions/MissionRunner').Rating) => void;
  interiors: Interiors;
  places: Places;
  photo: PhotoPass;
  phone: Phone;
  vehicles: VehicleManager;
  bridges: Bridges;
  buildings: Buildings;
  /** 0 = den, 1 = noc (z oblohy) */
  night: () => number;
  clearSky: () => boolean;
  flightWeather: () => Omit<HelicopterWeather, 'windMs'>;
  /** postavy venku (`game.people`: diváci nablízku C2b, návštěvníci Zoo C2c) a oblečení podle počasí (null = počasí ještě není) */
  people?: PeopleRenderer;
  dress?: () => DressWeather | null;
  /** méně variant v davech (prohlížeč bez WEBGL_multi_draw, crowd.ts `fewerVariants`) */
  fewerVariants?: boolean;
  /** uzavírka pro chodce (null = zrušit) */
  setWalkClosure?: (id: string, closure: Closure | null) => void;
  /** silniční graf a dočasné uzavírky pro organizované akce */
  roadGraph: () => RoadGraph | null;
  setEventParkingClosures?: (edges: Set<number>) => void;
  setEventRoadClosures: (edges: Iterable<number>, initial?: boolean) => void;
  /** trať závodu pro MHD: linky na zavřené části končí před ní */
  setTransitClosure?: (course: Course | null) => void;
  lampsNear?: (x: number, z: number, radius: number) => readonly { x: number; y: number; z: number }[];
  lampPoleAt?: (x: number, z: number, y: number, radius: number) => boolean;
  /** pohybující se vozidla; běžci je nesmějí protínat */
  trafficBlocked?: (x: number, z: number, radius: number) => boolean;
  /** vliv počasí na počet lidí venku (0–1, jako chodci) */
  crowdWeather?: () => number;
  syncUi: () => void;
  setWaypoint: (w: Waypoint | null) => void;
}

export interface AttractionsSave { tickets?: Record<string, number>; zoo?: ZooSave; lennon?: LennonSave; raceBest?: number | null; slalomBest?: number | null; slalomRaftBest?: number | null; rinkUntil?: number; letnaRinkUntil?: number }

interface VenueDoor {
  venue: VenueId;
  lat: number; lon: number;
  /** typ vlastního interiéru (Interiors.custom); bez něj jen vstupenka / informace */
  interior?: string;
  /** přichytit ke stěně nejbližší budovy */
  snap?: boolean;
  /** ověřit, že před vstupem lze stát i po načtení kolizí památky */
  checkAccess?: boolean;
  /** vstupenka platí i pro jiná místa (Botanická zahrada → Fata Morgana) */
  ticketKey?: string;
  /** vlastní popisek u vchodu (klíč slovníku) */
  label?: TKey;
  x?: number; z?: number; resolved?: boolean;
}

/** vchody do placených míst (souřadnice OSM, vchod se přichytí ke stěně budovy) */
export const DOORS: readonly VenueDoor[] = [
  ...CATALOG_VISIT_DOORS.map(d => ({ ...d, checkAccess: true })),
  ...DISTRICT_DOORS,
  ...HOLESOVICE_DOORS,
  ...RIVER_BEACH_DOORS,
  ...HELICOPTER_DOORS,
  // Před východním průchodem brány na pěšině OSM 494921200, k pokladně kasemat (uzel 292756808).
  { venue: 'casemates', lat: 50.0651598, lon: 14.4191723 },
  // OSM: entrance=yes, uzel 3928427183 na obrysu 25920526.
  { venue: 'maze', lat: 50.0834272, lon: 14.3962439, interior: 'maze', snap: true },
  { venue: 'zlata', lat: 50.09206, lon: 14.40427, interior: 'zlata-ulicka', ticketKey: 'hrad' },
  // OSM: vstupní uzel 6836822863 na budově 159477035.
  { venue: 'observatory', lat: 50.0813621, lon: 14.3976588, interior: 'observatory', snap: true },
  { venue: 'ntm', lat: 50.09755, lon: 14.42530, interior: 'ntm', snap: true },
  { venue: 'strahov', lat: 50.08629, lon: 14.38871, interior: 'strahov', snap: true },
  { venue: 'vitkov', lat: 50.08872, lon: 14.44880, interior: 'vitkov', snap: true },
  { venue: 'troja', lat: 50.11630, lon: 14.41285, interior: 'troja', snap: true },
  { venue: 'botanic', lat: 50.11909, lon: 14.41108, ticketKey: 'botanic', label: 'attr.botanicDesk' },
  { venue: 'fatamorgana', lat: 50.12200, lon: 14.41380, interior: 'fatamorgana', snap: true, ticketKey: 'botanic' },
  { venue: 'lapidarium', lat: 50.10578, lon: 14.43098, snap: true },
  { venue: 'planetarium', lat: 50.10548, lon: 14.42759, interior: 'planetarium', snap: true },
  { venue: 'hydropolis', lat: 50.07536, lon: 14.45012, interior: 'hydropolis', snap: true },
  { venue: 'florenc', ...MUSEUM_ENTRIES.florenc, interior: 'florenc', snap: true },
  { venue: 'veletrzni', ...MUSEUM_ENTRIES.veletrzni, interior: 'veletrzni', snap: true },
];

const EXTRA_INTERIORS = new Set([
  'zlata-ulicka', 'maze', 'observatory', 'florenc', 'veletrzni', 'ntm', 'strahov',
  'vitkov', 'troja', 'fatamorgana', 'planetarium', 'hydropolis', 'vit-cathedral', 'vit-tower',
  'market-hall', 'art-centre',
]);

/** Orchestrátor atrakcí: vchody a vstupenky, funkce (Zoo, fontána, eventy…), aplikace v telefonu, save. */
export class Attractions {
  readonly zoo: Zoo;
  readonly lennon: LennonWall;
  readonly fountain: Fountain;
  readonly fair: Fair;
  readonly newYear: NewYear;
  readonly signal: Signal;
  readonly marathon: Marathon;
  readonly rink: Rink;
  readonly rinks: readonly Rink[];
  readonly race: BoatRace;
  readonly slalom: TrojaSlalom;
  readonly bungee: Bungee;
  readonly helicopter: HelicopterTour;
  /** zakoupené vstupenky: klíč → poslední platný den (yyyymmdd) */
  readonly tickets = new Map<string, number>();
  readonly ready: ReadyFn;
  readonly doorMarkers = new DoorMarkers(VISIT);
  private doorTimer = 0;
  private extraInteriors: Promise<void> | null = null;
  private readonly doors = DOORS.map(d => ({ ...d, ...at(d.lat, d.lon) }));

  constructor(readonly ctx: GameCtx, readonly deps: AttractionDeps) {
    this.ready = (x, z, r) => ctx.world.isAreaLoaded(x, z, r);
    const custom = deps.interiors.custom;
    for (const id of EXTRA_INTERIORS) {
      const build: InteriorBuilder = async (...args) => {
        await this.loadExtraInteriors();
        const registered = custom.get(id);
        if (!registered || registered === build) throw new Error(`Missing interior builder: ${id}`);
        return registered(...args);
      };
      custom.set(id, build);
    }
    deps.interiors.custom.set(MUNICIPAL_INTERIOR, (_name, exit) => deps.interiors.municipal.build(exit));
    registerAnezsky(this, deps.places);
    deps.places.venueDoors.set(ART_CENTRE_POI, {
      ...ART_CENTRE, snap: true, name: () => VENUES.artCentre.name,
      open: (door) => this.openDoor({ venue: 'artCentre', ...ART_CENTRE, interior: 'art-centre', x: door.x, z: door.z }),
    });
    deps.photo.interiorSubject = (cam) => deps.interiors.current?.type === MUNICIPAL_INTERIOR && municipalPhoto(cam) ? 'obecni' : null;
    registerDistrictVisits(this);
    registerJosefovRooms(this);
    deps.interiors.custom.set('casemates', async (_name, exit) => {
      const { buildCasemates } = await loadLate(() => import('./casemates'));
      return buildCasemates(ctx, exit);
    });
    this.zoo = new Zoo(this);
    this.lennon = new LennonWall(this);
    this.fountain = new Fountain(this);
    this.fair = new Fair(this);
    this.newYear = new NewYear(this);
    this.signal = new Signal(this);
    this.marathon = new Marathon(this);
    this.rink = new Rink(this, 'wenceslas');
    this.rinks = [this.rink, new Rink(this, 'letna')];
    ctx.collision.rinkFloorAt = (x, z) => ctx.outdoors ? this.rinks[0].floorAt(x, z) ?? this.rinks[1].floorAt(x, z) : undefined;
    this.race = new BoatRace(this);
    this.slalom = new TrojaSlalom(ctx, deps.vehicles);
    this.bungee = new Bungee(this);
    this.helicopter = new HelicopterTour(this);
    deps.photo.handlers.push((cam) => this.zoo.photograph(cam));
    deps.phone.extraApps.push({
      id: 'attractions', icon: '🎡', get label() { return t('attr.app'); },
      open: () => this.phonePage(), act: (a, v) => this.phoneAct(a, v),
      refresh: () => this.phoneView === 'zoo-pass' ? this.phoneAct('zoo-pass') : this.phonePage(),
      refreshOnClock: () => this.phoneView === 'main',
    });
    ctx.scene.add(this.doorMarkers.mesh);
  }

  // ---------- čas a kalendář ----------
  get day(): Day { return this.ctx.time.today; }
  get hour(): number { return this.ctx.time.hours; }

  // ---------- diváci (C2b) ----------
  /** možnosti davu: oblečení podle aktuálního počasí, animovaní diváci nablízku přes game.people */
  crowdOpts(o: CrowdOpts = {}): CrowdOpts {
    return { weather: this.deps.dress?.() ?? { temp: 8, month: this.day.m }, people: this.deps.people ?? null, fewerVariants: this.deps.fewerVariants, ...o };
  }

  /** snímek davu (oblečení podle počasí, pečení variant, živí diváci); LOD buněk podle dohledu */
  tickCrowd(c: Crowd | null | undefined, dt: number): void {
    const w = this.deps.dress?.();
    if (w) c?.dressFor(w, this.ctx.camera);
    c?.update(this.ctx.camera, dt, lodScale(this.ctx.settings.drawDistance));
  }

  /** Ultra: silvestrovský dav kolem nového místa kamery se připraví ještě za tmou (nejvýš `ms`); jindy hned hotovo */
  async settleCrowd(ms: number): Promise<void> {
    if (!ultraPeople() || !this.ctx.outdoors || this.newYear.phase === 'none') return;
    // kamera dojde za přemístěným hráčem až v dalších snímcích; na pozadí snímky neběží
    for (let k = 0; k < 2; k++) await new Promise<void>((r) => { const t = setTimeout(r, 100); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
    await this.newYear.crowd?.settle(this.ctx.camera, ms);
  }
  get today(): number { return ymd(this.day); }
  get night(): number { return this.deps.night(); }

  hasTicket(key: string): boolean { return (this.tickets.get(key) ?? 0) >= this.today; }
  /** koupí vstupenku platnou `days` dní (0 = jednorázový vstup bez opakovaného použití); vrací false, když nejsou peníze */
  buyTicket(key: string, price: number, label: string, days = 1, through?: Day): boolean {
    if (days > 0 && this.hasTicket(key)) return true;
    if (price > 0 && !this.ctx.economy.spend(price, label)) { this.ctx.hud.notify(t('attr.noMoney'), 'bad'); return false; }
    if (days > 0) {
      const until = new Date(this.day.y, this.day.m - 1, this.day.d + days - 1);
      this.tickets.set(key, through ? ymd(through) : until.getFullYear() * 10000 + (until.getMonth() + 1) * 100 + until.getDate());
    }
    if (price > 0) { this.ctx.audio.coin(); this.ctx.hud.notify(t('attr.bought', { label, price: formatKc(price) }), 'good'); }
    return true;
  }

  /** Vstupenka do interiéru: peníze ověří hned, ale koupi provede až vrácená funkce po vstupu. null = na vstup nemá. */
  ticketOnEntry(key: string, price: number, label: string, days = 1, through?: Day): (() => void) | null {
    if (!this.ctx.economy.canSpend(price)) { this.ctx.hud.notify(t('attr.noMoney'), 'bad'); return null; }
    return () => { this.buyTicket(key, price, label, days, through); };
  }

  // ---------- smyčka (jen v exteriéru) ----------
  update(dt: number): void {
    const p = this.ctx.player.pos;
    this.zoo.update(dt);
    this.lennon.update(dt);
    this.fountain.update(dt);
    this.fair.update(dt);
    this.newYear.update(dt);
    this.signal.update(dt);
    this.marathon.update(dt);
    for (const rink of this.rinks) rink.update(dt);
    this.race.update(dt);
    this.slalom.update(dt);
    this.bungee.update(dt);
    this.helicopter.update(dt);
    this.doorTimer -= dt;
    if (this.doorTimer <= 0) { this.doorTimer = 0.5; this.resolveDoors(); }
    this.updateDoors(p);
  }

  /** Esc: zavře kreslení na zdi apod.; true = spotřebováno */
  onEscape(): boolean { return this.lennon.onEscape(); }

  private resolveDoors(): void {
    const p = this.ctx.player.pos;
    for (const d of this.doors) {
      if (d.resolved || Math.hypot(d.x! - p.x, d.z! - p.z) > 400 || !this.ready(d.x!, d.z!, 60)) continue;
      const snapDistrict = d.snap && isDistrictVisit(d.venue);
      // Načtená dlaždice ještě nemusí mít připojené budovy a kolize.
      if ((d.checkAccess || snapDistrict) && this.ctx.world.pendingApply) continue;
      if (d.checkAccess) {
        const stand = this.ctx.collision.freeSpot(d.x, d.z, 0.4, 8);
        if (!stand) continue;
        d.x = stand.x; d.z = stand.z;
      }
      const s = d.snap ? this.snapToWall(d.x!, d.z!) : null;
      if (snapDistrict && !s) continue;
      if (s) { d.x = s[0]; d.z = s[1]; }
      d.resolved = true;
    }
  }

  /** přichycení vchodu ke stěně nejbližší budovy (max. 25 m), 1 m před stěnu */
  snapToWall(x: number, z: number, maxD = 25): [number, number] | null {
    const collision = this.ctx.collision;
    const candidates: { x: number; z: number; d: number; order: number }[] = [];
    let fallback: [number, number] | null = null, fallbackD = maxD, order = 0;
    for (const b of this.deps.buildings.infosNear(x, z, 120)) {
      const q = b.rec.p;
      if (b.rec.h < 3) continue;
      for (let k = 0; k < q.length; k += 2) {
        const ax = q[k], az = q[k + 1], bx = q[(k + 2) % q.length], bz = q[(k + 3) % q.length];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * u, pz = az + dz * u, d = Math.hypot(x - px, z - pz);
        if (d >= maxD) continue;
        const l = Math.sqrt(l2);
        let nx = dz / l, nz = -dx / l;
        // ven z budovy: střed úsečky posunutý po normále nesmí být uvnitř obrysu
        const inside = (ux: number, uz: number) => { let c = false; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) { const xi = q[i], zi = q[i + 1], xj = q[j], zj = q[j + 1]; if ((zi > uz) !== (zj > uz) && ux < ((xj - xi) * (uz - zi)) / (zj - zi) + xi) c = !c; } return c; };
        if (inside(px + nx * 0.5, pz + nz * 0.5)) { nx = -nx; nz = -nz; }
        const sx = px + nx, sz = pz + nz;
        if (d < fallbackD) { fallbackD = d; fallback = [sx, sz]; }
        candidates.push({ x: sx, z: sz, d, order: order++ });
      }
    }
    // Překrývající se obrysy (křídla NTM, kopule planetária): nejbližší stěna může skončit uvnitř
    // jiné budovy. Bereme první kandidáty od POI, které leží mimo obrysy, ne ve vodě a mají volné
    // místo v dosahu vstupu.
    candidates.sort((a, b) => a.d - b.d || a.order - b.order);
    for (const c of candidates) {
      // Vchod sám musí být volný bod (mimo obrysy, vodu a kolizi), ne jen mít volno do 2,4 m.
      if (!collision.freeSpot(c.x, c.z, 0.35, 0)) continue;
      return [c.x, c.z];
    }
    return fallback;
  }

  private updateDoors(p: THREE.Vector3): void {
    const { player, collision } = this.ctx;
    this.doorMarkers.clear();
    if (player.mode !== 'foot') return;
    for (const d of this.doors) {
      if (!d.resolved && (d.checkAccess || (d.snap && isDistrictVisit(d.venue)))) continue;
      const dist = Math.hypot(d.x! - p.x, d.z! - p.z);
      if (dist < VISIT.far) this.doorMarkers.add(d.x!, collision.groundAt(d.x!, d.z!, p.y + 2).y, d.z!, dist);
      if (dist < 2.4) {
        const venue = VENUES[d.venue];
        const scheduled = d.venue === 'planetarium' && modeRules[this.ctx.gameMode].documentedActivities;
        const label = scheduled ? t('show.planetarium') : d.label ? t(d.label)
          : venue.price ? t('attr.doorLabel', { name: venue.name, price: formatKc(this.doorPrice(d.venue)) }) : venue.name;
        this.ctx.offerInteraction({ key: 'KeyE', label, dist, action: () => this.openDoor(d) });
      }
    }
  }

  private doorPrice(id: VenueId): number {
    return VENUES[id].priceAt?.(this.day, this.hour) ?? VENUES[id].price;
  }

  private loadExtraInteriors(): Promise<void> {
    return this.extraInteriors ??= loadLate(() => import('./interiorsExtra')).then(({ registerInteriors }) => {
      registerInteriors(this);
    }).catch(error => {
      this.extraInteriors = null;
      throw error;
    });
  }

  /** Načti stavitele placeného interiéru před změnou peněženky nebo vstupenky. */
  async prepareInterior(id: string): Promise<boolean> {
    if (!EXTRA_INTERIORS.has(id)) return true;
    try {
      await this.loadExtraInteriors();
      return true;
    } catch {
      this.ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
      return false;
    }
  }

  /** dialog u vchodu: stav (otevřeno / zavřeno), koupě vstupenky a vstup */
  openDoor(d: VenueDoor): void {
    if (!this.ctx.canTravel || d.x === undefined || d.z === undefined) return;
    const { x, z } = d;
    if (isDistrictVisit(d.venue)) { openDistrictVisit(this, d.venue, x, z); return; }
    if (d.venue === 'helicopter') { this.helicopter.openDesk(x, z); return; }
    if (d.venue === 'casemates') { openCasemates(this, x, z); return; }
    if (d.venue === 'planetarium') { planetariumDesk(this, x, z); return; }
    const v = VENUES[d.venue];
    const price = this.doorPrice(d.venue);
    const st = venueStatus(d.venue, this.day, this.hour);
    const key = d.ticketKey ?? d.venue;
    const tower = d.venue === 'southTower';
    const p = this.ctx.player;
    const from = { x: p.pos.x, z: p.pos.z, heightHint: p.pos.y, heading: p.heading + Math.PI };
    const owned = !tower && (price === 0 || this.hasTicket(key));
    const enter = (afterEnter?: () => void) => {
      if (d.interior) {
        // Klášter a místa v Holešovicích mají vlastní provozní kalendář; návštěva se při zavření ukončí stejně jako původní muzeum.
        const hours = d.venue === 'anezsky' || isHolesoviceVisit(d.venue) ? v.hours(this.day, this.hour) : null;
        const timed = hours && {
          closesAt: this.ctx.time.day * 86400 + hours.close * 3600,
          read: () => ({ now: this.ctx.time.day * 86400 + this.ctx.time.seconds, open: this.isOpen(d.venue) }),
        };
        this.deps.interiors.enter(d.interior, v.name, x, z, 1, undefined,
          { visit: { from, ...(timed ? { hours: timed } : {}) }, afterEnter });
      } else if (tower) {
        // Model ochozu má plný objem; oko patří těsně před jeho jihovýchodní líc, ne dovnitř stěny.
        this.deps.places.showViewpoint(v.name, -1490.4, -345.2, 56, Math.PI * 16 / 180);
      }
    };
    const ticket = loc(v.ticket, v.ticketEn);
    const opts: { label: string; action: () => void }[] = [];
    if (st.open) {
      const near = () => this.ctx.canTravel && Math.hypot(x - this.ctx.player.pos.x, z - this.ctx.player.pos.z) < 2.4;
      const activate = async () => {
        if (!near()) return;
        if (d.interior && !await this.prepareInterior(d.interior)) return;
        if (!near()) return;
        // Čas se nezastavuje, když hráč nechá otevřený dialog. Oprávnění i cena se ověřují znovu.
        if (!this.isOpen(d.venue) || this.doorPrice(d.venue) !== price || (owned && price > 0 && !this.hasTicket(key))) {
          this.openDoor(d);
          return;
        }
        if (tower) {
          if (!this.ctx.economy.spend(price, ticket)) { this.ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
          this.ctx.audio.coin();
        } else if (price > 0 && !this.hasTicket(key)) {
          const terms = [key, price, ticket, v.singleEntry ? 0 : key === 'hrad' ? 2 : 1, key === 'josefov' ? josefovTicketUntil(this.day) : undefined] as const;
          if (d.interior) {
            const pay = this.ticketOnEntry(...terms);
            if (pay) enter(pay);
            return;
          }
          if (!this.buyTicket(...terms)) return;
        }
        enter();
      };
      if (owned && d.interior) opts.push({ label: t('attr.enter'), action: activate });
      if (!owned) opts.push({ label: t(tower || d.interior ? 'attr.buyEnter' : 'attr.buy', { price: formatKc(price) }), action: activate });
    }
    const priceTxt = v.price ? t('attr.priceTxt', { price: formatKc(price), ticket }) : ticket + '.';
    this.ctx.hud.dialog(v.name, `<p>${st.text}</p><p>${priceTxt}${owned && price ? t(key === 'josefov' || key === 'hrad' ? 'visit.ticketOwned' : 'attr.ticketOwned') : ''}</p>${tower ? `<p>${t('visit.towerNote')}</p>` : ''}`, opts);
  }

  // ---------- telefon ----------
  /** podobrazovka aplikace v telefonu (pro překreslení po přepnutí jazyka) */
  private phoneView: 'main' | 'zoo-pass' = 'main';

  private phonePage(): [string, string] {
    this.phoneView = 'main';
    const day = this.day, h = this.hour;
    const row = (a: string, b: string) => `<div class="row"><span>${a}</span><span style="text-align:right">${b}</span></div>`;
    const { today, forthcoming } = phoneEventCalendar(day, h);
    const eventRow = ({ id, from, to, estimated }: (typeof today)[number], scheduledToday: boolean): string => {
      const rink = id === 'wenceslas' || id === 'letna' ? this.rinks.find((rink) => rink.id === id) : undefined;
      const title = id === 'wenceslas' || id === 'letna' ? t(RINK_SITES[id].title) : t(`attr.ev.${id}`);
      const estimate = estimated ? t('attr.estimate') : '';
      const end = fmtDay(to) + (to.y !== day.y ? ` ${to.y}` : '');
      if (rink && scheduledToday) {
        const sessions = rinkSessions(rink.id, day), last = sessions.at(-1);
        if (last && h >= last.close) return row(title, t('attr.rinkClosedToday', { time: hhmm(last.close) }));
        return row(title, rink.hoursText());
      }
      if (id === 'newYear') {
        return row(title, scheduledToday && newYearPhase(day, h) !== 'none'
          ? t('attr.newYearNow') : t('attr.newYearDate', { date: end }));
      }
      const fairHours = id === 'matejska' && scheduledToday ? matejskaHours(day) : null;
      if (fairHours) return row(title, t('attr.todayHours', { from: hhmm(fairHours.open), to: hhmm(fairHours.close) }) + estimate);
      const dates = ymd(from) === ymd(to) ? end : t('attr.dateRange', { from: fmtDay(from), to: end });
      return row(title, dates + estimate);
    };
    const ev = today.map((event) => eventRow(event, true));
    const sailing = nextSailing(day, this.ctx.time.seconds);
    const cruise = sailing
      ? t('cruise.next', { name: t(sailing.kind === 'advent' ? 'cruise.advent' : 'cruise.name'), time: hhmm(sailing.departure / 3600) })
      : t('cruise.closed');
    for (const e of winterEventsOn(this.ctx.time.date)) {
      const date = fmtDate(this.ctx.time.date, { day: 'numeric', month: 'long', year: 'numeric' });
      // Rozpis už udává pražské hodiny. UTC tu jen zachová čísla při formátování v pásmu hráče.
      const time = (h: number) => fmtDate(new Date(h * 3_600_000), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
      const price = e.price === 0 ? t('beer.winter.free') : t(e.kind === 'craft' ? 'beer.winter.price.child' : 'beer.winter.price.person', { price: formatKc(e.price) });
      ev.push(row(t(`beer.winter.${e.site}`), t('beer.winter.details', {
        date, from: time(e.open), to: time(e.close), program: t(`beer.winter.${e.kind}`), price,
      })));
    }
    if (!ev.length) ev.push(`<p class="phone-note">${t('attr.noEventsToday')}</p>`);
    ev.push(row(cruise, `<button data-a="cruise-pier">${t('cruise.pier')}</button>`));
    const zh = zooHours(day), lift = chairliftHours(day);
    const feeds = zooFeedings(day).filter((f) => f.time > h - 0.1).slice(0, 4).map((f) => `${hhmm(f.time)} ${loc(f.label, f.labelEn)}`).join(', ');
    const places = (Object.keys(VENUES) as VenueId[]).filter((id) => id !== 'stromovka').map((id) => {
      const next = this.isOpen(id) ? null : nextOpening(VENUES[id].hours, day, h);
      const status = this.isOpen(id) ? t('attr.open') : next ? t('attr.closedUntil', { when: next }) : t('attr.closed');
      const info = VENUES[id].visitorInfo;
      return row(VENUES[id].name, info ? `${status}<br><small>${info}</small>` : status);
    }).join('');
    const pass = this.zoo.passProgress();
    const best = this.race.best;
    return [t('attr.app'), `
      <h3 style="font-size:14px;margin:6px 0 2px">${t('attr.today')}</h3>${ev.join('')}
      <h3 style="font-size:14px;margin:10px 0 2px">${t('attr.comingUp')}</h3>${forthcoming.map((event) => eventRow(event, false)).join('')}
      <h3 style="font-size:14px;margin:10px 0 2px">${t('attr.byBooking')}</h3>${row(t('attr.ev.fountain'), t('attr.fountainRent'))}
      <h3 style="font-size:14px;margin:10px 0 2px">${t('attr.zooTitle')}</h3>
      ${row(t('attr.zooOpen'), `${hhmm(zh.open)}–${hhmm(zh.lastEntry ?? zh.close)}`)}
      ${row(t('attr.zooStay'), hhmm(zh.close))}
      ${row(t('attr.zooLift'), lift ? `${hhmm(lift.open)}–${hhmm(lift.close)}` : t('attr.noRunToday'))}
      ${row(t('attr.feeding'), feeds || t('attr.noFeeding'))}
      ${row(t('attr.zooPass'), `${pass.done}/${pass.total}`)}<button data-a="zoo-pass">${t('attr.animalList')}</button>
      <h3 style="font-size:14px;margin:10px 0 2px">${t('attr.museums')}</h3>${places}
      ${row('Hydropolis', t(this.today >= ymd(HYDROPOLIS_OPENING) ? 'attr.hydropolisOpen' : 'attr.hydropolisSoon'))}
      <h3 style="font-size:14px;margin:10px 0 2px">${t('attr.raceTitle')}</h3>
      ${row(t('attr.record'), best ? `${fmtNum(best, 1, 1)} s` : '—')}
      ${row(t('troja.slalom.title'), this.slalom.best === null ? '—' : `${fmtNum(this.slalom.best, 1, 1)} s`)}
      <p style="font-size:11px;color:#8a96a6">${t('attr.sources')}</p>`];
  }

  private phoneAct(a: string, _v?: string): [string, string] | void {
    if (a === 'cruise-pier') this.deps.setWaypoint({ ...SIGHTSEEING_PIER, get label() { return t('cruise.pier'); } });
    if (a === 'zoo-pass') { this.phoneView = 'zoo-pass'; return [t('attr.zooPass'), this.zoo.passHtml()]; }
  }

  // ---------- save ----------
  serialize(): AttractionsSave {
    return { tickets: Object.fromEntries(this.tickets), zoo: this.zoo.serialize(), lennon: this.lennon.serialize(), raceBest: this.race.best, slalomBest: this.slalom.serialize(), slalomRaftBest: this.slalom.serializeRaft(), rinkUntil: this.rink.until, letnaRinkUntil: this.rinks[1].until };
  }

  load(d: unknown, report?: (message: string) => void): void {
    if (!d || typeof d !== 'object') return;
    const s = d as AttractionsSave;
    const part = (name: string, run: () => void) => restorePart(`attractions.${name}`, run, report);
    part('tickets', () => {
      if (!s.tickets || typeof s.tickets !== 'object' || Array.isArray(s.tickets)) return;
      for (const [k, v] of Object.entries(s.tickets)) if (typeof v === 'number' && Number.isFinite(v)) this.tickets.set(k, v);
    });
    if (s.zoo) part('zoo', () => this.zoo.load(s.zoo!));
    if (s.lennon) part('lennon', () => this.lennon.load(s.lennon!));
    part('rink', () => { if (Number.isFinite(s.rinkUntil)) this.rink.until = s.rinkUntil!; });
    part('letnaRink', () => { if (Number.isFinite(s.letnaRinkUntil)) this.rinks[1].until = s.letnaRinkUntil!; });
    part('raceBest', () => {
      this.race.best = typeof s.raceBest === 'number' && Number.isFinite(s.raceBest) && s.raceBest > 0 ? s.raceBest : null;
    });
    part('slalom', () => this.slalom.load(s.slalomBest, s.slalomRaftBest));
  }

  /** je vchod do místa právě otevřený (testy, mapa) */
  isOpen(id: VenueId): boolean { return isOpenAt(VENUES[id].hours(this.day, this.hour), this.hour); }
}
