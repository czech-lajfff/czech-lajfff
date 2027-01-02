import { metroStationWalls, type MetroWallLabel } from './stationWalls';
import { routeColors, TRANSIT_INK, TRANSIT_PAPER } from './routePalette';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { MetroStation } from '../data/types';
import { NIGHT_HUB, fmtTime, isWeekendOrHoliday, metroOpen } from './schedule';
import { t } from '../i18n';
import { metroClosures } from './metroClosures';
import { metroPlanner, nearestStation } from './metroRoutes';
import { metroMenu } from '../ui/metroMenu';
import { tunnelMesh } from '../roads/tunnelMesh';
import { PeopleRenderer } from '../people/PeopleRenderer';
import { PeopleGroup } from '../people/PlacePeople';
import { STATE } from '../people/rig';
import { loadLate } from '../core/loadLate';
import { underRoof, type DressWeather } from '../people/generator';
import { riderOccasion, riderSeeds } from './riderLooks';
import { ultraMode } from '../render/ultraMode';
import { retryDelay } from '../world/tileRetry';
import { hallOf, platformLeft } from './metroHalls';
import { rideFill, rideSlots } from './cabinSeats';
import { seatLegs } from '../people/seatBack';
import { METRO_BENCH, SEAT_GIVE } from './rideCabin';
import type { DressedStation, StationKit } from './ultra/UltraStation';
import type { WindowReflection } from './ultra/tunnel';
import { insideBuilding, placeMetroSign, SIGN_REACH } from './metroSigns';
import { WALKER_GAUGE } from '../roads/walkGauge';
import { waitForTravel } from '../world/waitForTravel';

const TRANSFERS: Record<string, string[]> = { 'Můstek': ['A', 'B'], 'Muzeum': ['A', 'C'], 'Florenc': ['B', 'C'] };
/** výška podrobného nástupiště nad ložem koleje (stejná jako HALL.floor v ultra/stationMaterial.ts) */
const STATION_FLOOR = 0.66;
/** nejvíc lidí v jednom voze (kapacita dávky postav) */
const METRO_CROWD = 32;
/** nejdéle takhle se za zatmavenou obrazovkou čeká na podrobné cestující (ms) */
const SETTLE_MS = 2500;
const METRO_SCENE_METRES_PER_CUTSCENE_SECOND = 20;

/** Krátká délka cutscény je záměrná a nesmí se měnit kvůli vizualizaci tubusu. */
export function metroRideDuration(stopCount: number): number {
  return Math.min(10, 3 + Math.max(0, stopCount) * 1.6);
}

/** Normalizovaný postup viditelné jízdy; vnější jízdní řád ani skutečný čas nemění. */
export function metroRideProgress(elapsed: number, duration: number): number {
  return duration > 0 ? Math.max(0, Math.min(1, elapsed / duration)) : 1;
}

export function metroRideVisualDistance(duration: number): number {
  // Jde jen o místní dráhu kamery ve zrychlené scéně, nikoli o tvrzení o skutečné trase či rychlosti.
  return Math.max(80, duration * METRO_SCENE_METRES_PER_CUTSCENE_SECOND);
}

/** kam jízda dorazí; `e` = vchod, pokud se vystupuje u některého */
interface MetroArrival { e: MetroEntrance | null; at: { x: number; z: number } }

/**
 * Poloha vozu na dráze v Ultra: u podrobné stanice se vlak plynule rozjede nebo dobrzdí, doba jízdy zůstává.
 * `departs`/`arrives` = na začátku/konci stojí podrobná stanice.
 */
export function metroRideEase(progress: number, departs: boolean, arrives: boolean): number {
  const p = Math.max(0, Math.min(1, progress)), a = departs ? 0.42 : 0, b = arrives ? 0.42 : 0;
  // rychlost roste lineárně na úseku `a`, klesá na úseku `b`; `v` = rychlost mezi nimi
  const v = 1 / (1 - (a + b) / 2);
  if (p < a) return v * p * p / (2 * a);
  if (p > 1 - b) return 1 - v * (1 - p) * (1 - p) / (2 * b);
  return v * (p - a / 2);
}

/** semínko jednoho vlaku: trasa a dvouminutový interval; jiná jízda veze jiné lidi, opakované vykreslení stejné */
export function rideSeed(from: string, to: string, seconds: number): number {
  let h = Math.floor(seconds / 120) + 1;
  for (const c of `${from}>${to}`) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return h >>> 0;
}

/** linka, kterou se odjíždí a přijíždí: společná, jinak podle přestupního uzlu (jako `route`) */
export function rideLines(from: readonly string[], to: readonly string[]): [string, string] {
  const common = from.find((l) => to.includes(l));
  if (common) return [common, common];
  for (const lines of Object.values(TRANSFERS)) {
    const a = from.find((l) => lines.includes(l)), b = to.find((l) => lines.includes(l));
    if (a && b) return [a, b];
  }
  return [from[0] ?? 'A', to[0] ?? 'A'];
}

/** Počet cestujících v obecném voze; pevný pro danou hodinu, hustší ve špičce. */
export function metroPassengerCount(hours: number): number {
  const hour = ((hours % 24) + 24) % 24;
  const daytime = hour >= 6 && hour < 22 ? 1 : 0;
  const morning = Math.exp(-(((hour - 8) / 1.8) ** 2));
  const evening = Math.exp(-(((hour - 17.5) / 2.1) ** 2));
  return Math.max(3, Math.min(11, Math.round(3.5 + 3 * daytime + 4 * morning + 4.5 * evening)));
}
/**
 * dohled vstupů metra (3D vzdálenost od kamery, m): cedule 0,9 m má ve 400 m na 720p ~1,4 px, sloupek 0,12 m
 * pod 0,2 px; dřív se kreslilo všech ~260 vstupů ve městě (~11k trojúhelníků v každém pohledu)
 */
export const ENTRANCE_DIST = 400;

interface EntranceMark { x: number; y: number; z: number; line: string }
/** vchod: bod z mapy a značka, u které se vstupuje (u vchodu uvnitř domu stojí venku) */
interface MetroEntrance { x: number; z: number; st: MetroStation; sign: EntranceMark }

export const METRO_SIGN = { radius: 0.45, center: 3.1, pole: 2.68 };
// Měřítko sloupků a kotoučů nesmí převzít rozměry posledního dílu vozu.
const signScale = new THREE.Vector3(1, 1, 1);

/** indexy bodů do `r` (3D) od (x, y, z) do pole `out` (přepíše ho) */
export function compactNear(list: readonly { x: number; y: number; z: number }[], x: number, y: number, z: number, r: number, out: number[] = []): number[] {
  out.length = 0;
  const r2 = r * r;
  for (let i = 0; i < list.length; i++) {
    const a = list[i], dx = a.x - x, dy = a.y - y, dz = a.z - z;
    if (dx * dx + dy * dy + dz * dz <= r2) out.push(i);
  }
  return out;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _pos = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

const inReach = (e: { x: number; z: number }, r: { minX: number; maxX: number; minZ: number; maxZ: number }): boolean =>
  e.x > r.minX - SIGN_REACH && e.x < r.maxX + SIGN_REACH && e.z > r.minZ - SIGN_REACH && e.z < r.maxZ + SIGN_REACH;

/** Metro: vstupy, výběr cílové stanice, průjezd tunelem jako krátká scéna, výstup u vstupu cílové stanice. */
export class Metro {
  readonly group = new THREE.Group();
  scene: THREE.Scene | null = null;
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 400);
  readonly passengerPeople: PeopleRenderer;
  private readonly passengers: PeopleGroup;
  private readonly passengerCamera = new THREE.PerspectiveCamera();
  private ride: { t: number; dur: number; distance: number; to: MetroStation; stops: string[]; announced: number; carriage: THREE.Group; ease: [boolean, boolean]; left: boolean; /** jízda čeká, než se připraví cestující */ hold?: boolean; /** chystá se cíl výstupu */ arriving?: boolean; /** nachystaný cíl, použije ho příští snímek */ spot?: MetroArrival; /** revizor ještě pokutu nestrhl */ fine?: boolean } | null = null;
  private entrances: MetroEntrance[] = [];
  private stations: DressedStation[] = [];
  private kit: StationKit | null = null;
  private reflection: WindowReflection | null = null;
  private kitLoading: Promise<void> | null = null;
  private kitFails = 0;
  private kitRetryAt = 0;
  /** čekající na podrobných nástupištích, vzniknou až s první takovou stanicí */
  private platform: PeopleGroup | null = null;
  onChange: ((active: boolean) => void) | null = null;
  onBoard?: (station: MetroStation) => void;
  /** podrobný vnitřek vozu, stažený jen v Ultra */
  private ultraCar: typeof import('../vehicles/ultra/metroCar') | null = null;

  /** `dress` = počasí venku: cestující jsou oblečení jako lidé na ulici */
  constructor(private ctx: GameCtx, private fewerPeopleGeometries = false, private dress: () => DressWeather = () => ({ temp: 15 })) {
    // podrobní jen cestující na dohled kamery, v zadní části vozu stačí běžní
    this.passengerPeople = new PeopleRenderer({ capacity: METRO_CROWD, name: 'people-metro', fewerGeometries: fewerPeopleGeometries, ultra: { max: METRO_CROWD, enter: 20, leave: 22 } });
    this.passengerPeople.mesh.castShadow = false;
    this.passengers = new PeopleGroup(this.passengerPeople, () => (this.passengers.varied ? underRoof(dress()) : dress()));
    this.passengerCamera.position.set(-0.2, 1.62, 0.4);
    ultraMode.register({ name: 'metro', part: 'interiors', load: () => import('../vehicles/ultra/metroCar'), apply: (m) => { this.ultraCar = m; }, remove: () => { this.ultraCar = null; } });
    this.group.name = 'metro-entrances';
    ctx.scene.add(this.group);
    const signMats = new Map<string, THREE.Material>();
    const signMat = (line: string) => {
      let m = signMats.get(line);
      if (!m) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 64;
        const g = cv.getContext('2d')!;
        const { color } = routeColors('metro', line);
        g.beginPath();
        g.moveTo(2, 2); g.lineTo(50, 2); g.lineTo(62, 14); g.lineTo(62, 62); g.lineTo(2, 62); g.closePath();
        g.fillStyle = TRANSIT_PAPER; g.fill();
        g.fillStyle = color; g.fillRect(2, 2, 7, 60);
        g.fillStyle = TRANSIT_INK; g.font = 'bold 38px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('M', 32, 29);
        g.font = 'bold 16px system-ui'; g.fillText(line, 50, 51);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, forceSinglePass: true });
        signMats.set(line, m);
      }
      return m;
    };
    // sloupky: 1 InstancedMesh, cedule: InstancedMesh na linku (natáčené ke kameře); kreslí se jen vstupy
    // do `ENTRANCE_DIST` od kamery (compactNear), dál by sloupek i cedule měly pod 1,5 px (#115)
    const all: EntranceMark[] = [];
    for (const st of ctx.transit.metroStations) for (const e of st.entrances) {
      const sign = { x: e.x, y: ctx.collision.groundAt(e.x, e.z).y, z: e.z, line: st.lines[0] };
      this.entrances.push({ x: e.x, z: e.z, st, sign });
      all.push(sign);
    }
    ctx.world.onTileLoaded.push((tile) => this.placeSigns(tile.rect));
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, METRO_SIGN.pole, 6), new THREE.MeshStandardMaterial({ color: '#555' }), Math.max(1, all.length));
    this.marks.push({ mesh: poles, list: all, dy: METRO_SIGN.pole / 2, face: false });
    const signGeo = new THREE.PlaneGeometry(2 * METRO_SIGN.radius, 2 * METRO_SIGN.radius);
    for (const line of ['A', 'B', 'C']) {
      const list = all.filter((a) => a.line === line);
      if (!list.length) continue;
      this.marks.push({ mesh: new THREE.InstancedMesh(signGeo, signMat(line), list.length), list, dy: METRO_SIGN.center, face: true });
    }
    for (const k of this.marks) {
      k.mesh.count = 0;
      k.mesh.visible = false;
      // počet instancí se mění s polohou kamery, obalová koule by neodpovídala
      k.mesh.frustumCulled = false;
      this.group.add(k.mesh);
    }
  }

  /** vstupy metra po meshích (sloupky, cedule podle linky); `face` = cedule natočená ke kameře */
  private marks: { mesh: THREE.InstancedMesh; list: EntranceMark[]; dy: number; face: boolean }[] = [];
  private signTimer = 0;
  private near: number[] = [];

  /** vchody, jejichž značka stojí přesně v bodě (cíl přesunu k nim míří přes značku) */
  originsAt(x: number, z: number): { x: number; z: number }[] {
    return this.entrances.filter((e) => e.sign.x === x && e.sign.z === z);
  }

  /** vchod, u kterého hráč naposledy vystoupil */
  private arrival: MetroEntrance | null = null;

  /** ověřené místo u vchodu (u posunuté značky vedle ní), i když tam mezitím stojí památka z fronty */
  private exitSpot(e: MetroEntrance): { x: number; z: number } | null {
    const moved = e.sign.x !== e.x || e.sign.z !== e.z;
    const x = moved ? e.sign.x + 0.8 : e.x + 1.5, z = moved ? e.sign.z : e.z + 1.5;
    this.ctx.world?.prepareSite?.(x, z);
    return this.ctx.collision.freeSpot(x, z, 0.4, 40);
  }

  /**
   * Cíl jízdy: náhodný vchod s volným místem, jinak volné místo u stanice; null = zatím nikde. Během jízdy se cíl
   * nestreamuje, proto se jeho okolí nejdřív načte (i s kolizemi a památkami) a teprve pak se hledá.
   */
  private async arrivalSpot(to: MetroStation): Promise<MetroArrival | null> {
    const exits = this.entrances.filter((e) => e.st === to), first = Math.floor(Math.random() * exits.length);
    for (let i = 0; i < exits.length; i++) {
      const e = exits[(first + i) % exits.length];
      const at = await this.loaded(e.sign.x, e.sign.z, 45, () => this.exitSpot(e));
      if (at) return { e, at };
    }
    const x = to.x + 1.5, z = to.z + 1.5;
    const at = await this.loaded(x, z, 80, () => this.ctx.collision.freeSpot(x, z, 0.4, 80));
    return at && { e: null, at };
  }

  /** dotaz na kolize až s načteným okolím cíle; `waitForTravel` postaví i čekající památky */
  private async loaded<T>(x: number, z: number, radius: number, query: () => T): Promise<T | null> {
    const { world } = this.ctx, release = world.pinFocus(x, z);
    try {
      return await waitForTravel(world, x, z, radius) && world.travelReady(x, z, radius) ? query() : null;
    } finally { release(); }
  }

  /** přesune hráče od vchodu s posunutou značkou; bez volného místa ho nechá stát */
  private leaveAtSign(e: MetroEntrance): void {
    if (e.sign.x === e.x && e.sign.z === e.z) return;
    const at = this.exitSpot(e);
    if (at) this.ctx.player.spawn(at.x, at.z);
  }

  /** vchody, jejichž okolí se změnilo; místo hledá `placeNext` po jednom za snímek, u velké haly trvá i 16 ms */
  private waiting = new Set<MetroEntrance>();
  /** dlaždice s počtem domů a ulic, podle kterých má vchod místo: návrat do stejného okolí nic nepočítá, náhrada nouzové prázdné dlaždice ano */
  private placedFor = new Map<MetroEntrance, string>();

  private placeSigns(rect: { minX: number; maxX: number; minZ: number; maxZ: number }): void {
    for (const e of this.entrances) if (inReach(e, rect)) this.waiting.add(e);
  }

  /** Najde značce jednoho čekajícího vchodu místo před domem. */
  private placeNext(): void {
    if (!this.waiting.size) return;
    const { world, collision } = this.ctx;
    // jen značky před touto v pořadí, ať místo nezávisí na pořadí načtení dlaždic
    for (const [i, e] of this.entrances.entries()) {
      if (!this.waiting.delete(e)) continue;
      const tiles = [...world.tiles].filter(([, t]) => inReach(e, t.rect)), key = tiles.map(([k, t]) => `${k}:${t.data.buildings.length}:${t.data.roads.length}`).sort().join(' ');
      if (!tiles.length || this.placedFor.get(e) === key) continue;
      this.placedFor.set(e, key);
      const buildings = tiles.flatMap(([, t]) => t.data.buildings), roads = tiles.flatMap(([, t]) => t.data.roads);
      if (!insideBuilding(buildings, e.x, e.z)) continue;
      const taken = this.entrances.slice(0, i).filter((o) => o.st === e.st).map((o) => o.sign);
      const blocked = (x: number, z: number): boolean => (world.tramClear?.railDistance(x, z) ?? Infinity) < WALKER_GAUGE || collision.groundAt(x, z).water;
      const spot = placeMetroSign(e.x, e.z, { buildings, roads, taken, blocked });
      if (spot) {
        e.sign.x = spot.x;
        e.sign.z = spot.z;
        e.sign.y = collision.groundAt(spot.x, spot.z).y;
        this.signTimer = 0;
        // domy kolem cílové stanice se načetly až po výstupu: hráč by zůstal stát uvnitř
        const p = this.ctx.player;
        if (e === this.arrival && !this.ride && p.mode === 'foot' && this.ctx.outdoors && Math.hypot(p.pos.x - e.x, p.pos.z - e.z) < 6 && insideBuilding(buildings, p.pos.x, p.pos.z)) this.leaveAtSign(e);
      }
      return;
    }
  }

  update(dt: number): void {
    this.placeNext();
    // blízké vstupy a cedule natočené ke kameře (stačí 4× za sekundu)
    this.signTimer -= dt;
    if (this.signTimer <= 0) {
      this.signTimer = 0.25;
      const cam = this.ctx.camera.position;
      for (const k of this.marks) {
        const near = compactNear(k.list, cam.x, cam.y, cam.z, ENTRANCE_DIST, this.near);
        for (let i = 0; i < near.length; i++) {
          const a = k.list[near[i]];
          _q.setFromAxisAngle(_up, k.face ? Math.atan2(cam.x - a.x, cam.z - a.z) : 0);
          k.mesh.setMatrixAt(i, _m.compose(_pos.set(a.x, a.y + k.dy, a.z), _q, signScale));
        }
        k.mesh.count = near.length;
        k.mesh.visible = near.length > 0;
        if (near.length) k.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.ride) return this.updateRide(dt);
    if (this.ctx.player.mode !== 'foot') return;
    const p = this.ctx.player.pos;
    for (const e of this.entrances) {
      // odmocnina místo Math.hypot: ten ve smyčce každým snímkem přiděluje paměť
      const d = Math.min(Math.sqrt((e.x - p.x) ** 2 + (e.z - p.z) ** 2), Math.sqrt((e.sign.x - p.x) ** 2 + (e.sign.z - p.z) ** 2));
      if (d < 3.5) {
        const { time, transit } = this.ctx;
        const station = e.st.name;
        const label = metroClosures(time.date, time.seconds).has(station) ? t('metro.works', { station })
          : metroOpen(transit, time.seconds, time.date).open ? t('metro.enter', { station, lines: e.st.lines.join(', ') })
          : t('metro.closedLabel', { station });
        this.ctx.offerInteraction({ key: 'KeyE', label, dist: d, action: () => this.openMenu(e.st) });
        break;
      }
    }
  }

  navigationTarget?: () => { x: number; z: number } | null;

  openMenu(from: MetroStation): void {
    const { transit, time, economy, hud } = this.ctx;
    const closed = metroClosures(time.date, time.seconds);
    if (closed.has(from.name)) {
      hud.dialog(t('metro.closedTitle', { station: from.name }), t('metro.passThrough'), []);
      return;
    }
    const m = metroOpen(transit, time.seconds, time.date);
    if (!m.open) {
      // metro v noci nejezdí, nahrazují ho noční tramvaje a autobusy
      this.ctx.hud.dialog(t('metro.closedTitle', { station: from.name }), t('metro.closedText', { first: fmtTime(m.first), last: fmtTime(m.last), hub: NIGHT_HUB }), []);
      this.ctx.audio.announce('Metro je mimo provoz. Použijte noční linky.', 'caption.metroClosed');
      return;
    }
    const plan = metroPlanner(transit, time.seconds, time.date);
    const target = nearestStation(transit.metroStations.filter(s => !closed.has(s.name)), this.navigationTarget?.());
    const min = economy.ticketMinutes;
    const ticket = min > 0 ? t('metro.ticketOk', { min }) : t('metro.noTicket');
    metroMenu(hud, transit.metroStations, from, target, closed, ticket, to => plan(from, to), to => {
      // Během výběru mohl ujet poslední vlak nebo přípoj.
      const trip = this.route(from, to);
      if (trip) this.start(from, to, trip);
      else this.openMenu(from);
    });
  }

  private route(from: MetroStation, to: MetroStation) {
    const { transit, time } = this.ctx;
    return metroPlanner(transit, time.seconds, time.date)(from, to);
  }

  private start(from: MetroStation, to: MetroStation, info: { stops: string[]; passedStops?: number; lines?: [string, string] }): void {
    const ctx = this.ctx, lines = info.lines ?? rideLines(from.lines, to.lines);
    // Jediná kontrola při nástupu, podle skutečného času, ještě před načítáním scény.
    const validTicket = ctx.economy.hasValidTicket();
    // modul podrobné haly a tunelu se stahuje až za zatmavenou obrazovkou; nestihne-li se, jede se s běžnou stanicí
    const ready = ultraMode.has('interiors') ? this.fetchKit() : undefined;
    void ctx.fade(async () => {
      // Délka cutscény zůstává stejná jako před vizuální úpravou; scénou se pouze projede kamera.
      const dur = metroRideDuration(info.stops.length + (info.passedStops ?? 0));
      const distance = metroRideVisualDistance(dur);
      const { scene, carriage } = this.buildTunnel(distance, lines[0], rideSeed(from.name, to.name, ctx.time.seconds),
        [{ name: from.name, line: lines[0] }, { name: to.name, line: lines[1] }]);
      this.scene = scene;
      this.ride = { t: 0, dur, distance, to, stops: info.stops, announced: -1, carriage, ...this.dressStations(scene, distance, [from, to], lines) };
      carriage.position.set(0, 0.65, 0);
      this.setPassengerCamera();
      if (ultraMode.has('interiors') && this.kit && this.ultraCar) this.reflection = this.kit.reflection(scene, carriage, this.ride.left ? -1 : 1);
      ctx.player.mode = 'cutscene';
      this.onBoard?.(from);
      ctx.audio.announce('Ukončete, prosím, výstup a nástup, dveře se zavírají.', 'caption.metroDoors');
      this.onChange?.(true);
      // revizor v metru
      if (!validTicket && Math.random() < 0.35) {
        // strhne se až za jízdy (`updateRide`): po výstupu, v nabídce ani po pádu už nepřijde
        this.ride.fine = true;
      }
      // cestující na obou stranách skla stojí v konečné podobě ještě za zatmavenou obrazovkou
      if (ultraMode.has('interiors')) {
        const ride = this.ride;
        ride.hold = true;
        try {
          await Promise.all([this.passengerPeople.settle(this.passengerCamera, SETTLE_MS), this.platform?.people.settle(this.camera, SETTLE_MS)]);
        } finally { ride.hold = false; }
      }
    }, ready);
  }

  private fetchKit(): Promise<void> {
    if (this.kit || performance.now() < this.kitRetryAt) return Promise.resolve();
    return this.kitLoading ??= loadLate(() => import('./ultra/UltraStation')).then((m) => { this.kit = m.createStationKit(); this.kitFails = 0; }, (error) => {
      this.kitRetryAt = performance.now() + retryDelay(++this.kitFails);
      console.warn('Ultra: stanici metra se nepodařilo načíst, zkusím to při další jízdě.', error);
    }).finally(() => { this.kitLoading = null; });
  }

  /** V Ultra nahradí běžnou halu podrobnou; vrací, na kterých koncích dráhy stojí. */
  private dressStations(scene: THREE.Scene, distance: number, stations: readonly [MetroStation, MetroStation], lines: readonly [string, string]): { ease: [boolean, boolean]; left: boolean } {
    const done: { ease: [boolean, boolean]; left: boolean } = { ease: [false, false], left: false }, kit = ultraMode.has('interiors') ? this.kit : null;
    if (!kit) return done;
    kit.prepare(scene);
    const { hours, seconds } = this.ctx.time, ride = rideSeed(stations[0].name, stations[1].name, seconds);
    stations.forEach((st, i) => {
      const line = lines[i], look = hallOf(st.name, line);
      if (!look) return;
      const seed = Math.floor(hours) * 97 + st.name.length * 13 + i, crowd = Math.imul(seed, 31) + ride % 100_003;
      const label = { name: st.name, line, color: routeColors('metro', line).color, exit: t('metro.exitSign'), seconds };
      const station = kit.dress(scene, i as 0 | 1, i ? -distance : 0, look, label, metroPassengerCount(hours) * 2, seed, crowd);
      const group = this.platform ??= new PeopleGroup(new PeopleRenderer({ capacity: 64, name: 'people-metro-platform', fewerGeometries: this.fewerPeopleGeometries, ultra: { max: 8, enter: 14, leave: 17 } }), () => underRoof(this.dress()));
      group.varied = true;
      const folk = riderSeeds(station.waiting.length, crowd), off = isWeekendOrHoliday(this.ctx.time.date);
      station.waiting.forEach((w, k) => group.spawn({ seed: folk[k], occasion: riderOccasion(folk[k], hours, off), ...w, y: STATION_FLOOR, state: STATE.STAND }));
      group.people.mesh.castShadow = false;
      scene.add(group.people.mesh);
      this.stations.push(station);
      done.ease[i] = true;
      done.left ||= platformLeft(look);
    });
    return done;
  }

  private updateRide(dt: number): void {
    const r = this.ride!;
    if (r.hold) return;
    r.t += dt;
    if (r.fine && r.t >= 1.5) {
      r.fine = false;
      this.ctx.economy.spend(1200, t('metro.fineLog'), true);
      this.ctx.hud.notify(t('metro.fine'), 'bad', 6000);
    }
    // Vůz i kamera sdílejí pohyb po ose tratě; pohled zůstává v kabině cestujících.
    const progress = metroRideProgress(r.t, r.dur);
    const x = Math.sin(r.t * 7) * 0.02;
    const z = -r.distance * metroRideEase(progress, ...r.ease);
    r.carriage.position.set(x, 0.65, z);
    // pohled míří k nástupišti
    const side = r.left ? -1 : 1;
    this.camera.position.set(x - side * 0.2, 2.27 + Math.sin(r.t * 11) * 0.012, z + 0.4);
    this.camera.lookAt(x + side * 3.0 + Math.sin(r.t * 7 + 0.3) * 0.02, 0.45, z - 2.5);
    this.aimPassengerCamera();
    this.passengers.update(dt);
    this.passengerPeople.update(dt, this.passengerCamera);
    this.reflection?.update(this.ctx.renderer, this.camera, r.t);
    if (this.stations.length && this.platform) { this.platform.update(dt); this.platform.people.update(dt, this.camera); }
    const idx = Math.min(r.stops.length - 1, Math.floor(progress * r.stops.length));
    if (idx !== r.announced && idx >= 0 && r.stops[idx]) {
      r.announced = idx;
      const next = r.stops[idx];
      this.ctx.hud.setPrompt(t('metro.nextStation', { name: next }));
      // hlášení zůstává česky (autentický pražský prvek)
      this.ctx.audio.announce(`Příští stanice ${next}`, 'transit.next.train', { name: next });
    }
    if (r.spot) this.leaveRide(r.spot);
    else if (r.t >= r.dur && !r.arriving) {
      r.arriving = true;
      // Cíl se chystá za jízdy (na pomalém připojení i desítky sekund); zatmívá se až hotový přesun.
      void this.arrivalSpot(r.to).catch(() => null).then((spot) => {
        // nikde volno: jízda pokračuje a výstup se za chvíli zkusí znovu
        if (spot) r.spot = spot;
        else { r.t = r.dur - 1; r.arriving = false; }
      });
    }
  }

  /**
   * Volá jen běžící snímek: po pauze, odložení do nabídky nebo pádu se hotový cíl nikam nepřesune sám. Když se jeho
   * okolí mezitím uvolnilo, hledá se znovu.
   */
  private leaveRide(spot: MetroArrival): void {
    const r = this.ride!, to = r.to;
    r.spot = undefined;
    if (!this.ctx.world.travelReady(spot.at.x, spot.at.z, 45)) { r.arriving = false; return; }
    this.ride = null;
    void this.ctx.fade(() => {
      this.disposeRideScene();
      this.ctx.player.mode = 'foot';
      this.arrival = spot.e;
      this.ctx.player.spawn(spot.at.x, spot.at.z);
      this.ctx.rig.target.copy(this.ctx.player.pos);
      this.ctx.rig.snap();
      this.ctx.hud.setPrompt(null);
      this.ctx.hud.notify(t('transit.stop.train', { name: to.name }), 'info');
      this.onChange?.(false);
    });
  }

  private setPassengerCamera(): void {
    const side = this.ride?.left ? -1 : 1;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.position.set(side * -0.2, 2.27, 0.4);
    this.passengerCamera.position.x = side * -0.2;
    this.camera.lookAt(side * 3.0, 0.45, -2.5);
    this.camera.updateProjectionMatrix();
    this.aimPassengerCamera();
  }

  /** cestující měří vzdálenost od kamery v soustavě vozu (vůz se neotáčí): směr, blízká rovina i záběr jako skutečná */
  private aimPassengerCamera(): void {
    this.passengerCamera.quaternion.copy(this.camera.quaternion);
    this.passengerCamera.near = this.camera.near;
    this.passengerCamera.projectionMatrix.copy(this.camera.projectionMatrix);
  }

  private buildTunnel(distance: number, line: string, ride: number, labels: readonly [MetroWallLabel, MetroWallLabel]): { scene: THREE.Scene; carriage: THREE.Group } {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#252321');
    const concrete = new THREE.MeshStandardMaterial({ color: '#b2ada5', roughness: 0.9 });
    const platformMat = new THREE.MeshStandardMaterial({ color: '#777a7b', roughness: 0.92 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: '#e5c46d', roughness: 0.8 });
    const metal = new THREE.MeshStandardMaterial({ color: '#74797b', metalness: 0.66, roughness: 0.38 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: '#33383a', metalness: 0.42, roughness: 0.66 });
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const box = (root: THREE.Group | THREE.Scene, name: string, material: THREE.Material,
      specs: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[]) => {
      if (!specs.length) return null;
      const mesh = new THREE.InstancedMesh(boxGeo, material, specs.length);
      mesh.name = name;
      for (let i = 0; i < specs.length; i++) {
        const p = specs[i];
        mesh.setMatrixAt(i, _m.compose(_pos.set(p.x, p.y, p.z), _q.identity(), _one.set(p.sx, p.sy, p.sz)));
      }
      mesh.instanceMatrix.needsUpdate = true;
      root.add(mesh);
      return mesh;
    };
    const transitionGeo = new THREE.BufferGeometry();
    const transitionPos: number[] = [], transitionIndex: number[] = [];
    const addQuad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
      const n = transitionPos.length / 3;
      transitionPos.push(...a, ...b, ...c, ...d);
      transitionIndex.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };

    // Platformy mají délku 30 m. Hloubená pole končí přesně tam, kde začíná nástupiště
    // a tubus, aby dvě plochy nikdy neležely přes sebe.
    const stationHalf = 15;
    const tubeStart = -22;
    const tubeEnd = -distance + 22;
    const transitionRanges: [number, number][] = [[-stationHalf, tubeStart], [tubeEnd, -distance + stationHalf]];
    const stationRanges: [number, number][] = [[-stationHalf, stationHalf], [-distance - stationHalf, -distance + stationHalf]];
    const bore = {
      id: -1,
      halfWidth: 3.2,
      axis: [{ x: 0, z: tubeStart, y: 0 }, { x: 0, z: tubeEnd, y: 0 }],
    };
    const lining = tunnelMesh(bore, undefined, { value: 0 }, { appearance: 'metro', openEnds: true });
    lining.name = 'metro-tunnel-lining';
    lining.visible = true;
    scene.add(lining);

    for (const [near, far] of transitionRanges) {
      const w = 3.2, h = 5.0;
      addQuad([-w, 0, near], [-w, 0, far], [-w, h, far], [-w, h, near]);
      addQuad([w, 0, far], [w, 0, near], [w, h, near], [w, h, far]);
      addQuad([-w, h, near], [w, h, near], [w, h, far], [-w, h, far]);
    }
    transitionGeo.setAttribute('position', new THREE.Float32BufferAttribute(transitionPos, 3));
    transitionGeo.setIndex(transitionIndex);
    transitionGeo.computeVertexNormals();
    const transition = new THREE.Mesh(transitionGeo, new THREE.MeshStandardMaterial({
      color: '#99948c', roughness: 0.9, side: THREE.DoubleSide,
    }));
    transition.name = 'metro-cut-cover-sections';
    scene.add(transition);

    const stationCenters = [0, -distance];
    box(scene, 'metro-station-roof', concrete, stationCenters.map((z) => ({ x: 0, y: 5.11, z, sx: 10.4, sy: 0.22, sz: stationHalf * 2 })));
    box(scene, 'metro-station-platform', platformMat, stationCenters.flatMap((z) => [-1, 1].map((side) => ({ x: side * 3.5, y: 0.15, z, sx: 2.6, sy: 0.24, sz: stationHalf * 2 }))));
    box(scene, 'metro-platform-edge', edgeMat, stationCenters.flatMap((z) => [-1, 1].map((side) => ({ x: side * 2.27, y: 0.29, z, sx: 0.13, sy: 0.035, sz: stationHalf * 2 - 2 }))));
    const walls = stationCenters.flatMap((z) => [-1, 1].map((side) => ({ x: side * 5.18, y: 2.72, z, sx: 0.24, sy: 5.0, sz: stationHalf * 2 })));
    const quality = this.ctx.settings.quality;
    if (quality === 'low' || quality === 'medium') scene.add(metroStationWalls(walls, labels, concrete));
    else box(scene, 'metro-station-wall', concrete, walls);

    // Sloupy jsou na nástupišti před jeho zadní stěnou, nikoli za přechodovým tubusem.
    const columnGeo = new THREE.CylinderGeometry(0.18, 0.21, 1, 8);
    const columns = new THREE.InstancedMesh(columnGeo, darkMetal, 8);
    columns.name = 'metro-station-columns';
    let ci = 0;
    for (const center of stationCenters) for (const side of [-1, 1]) for (const dz of [-7, 7]) {
      columns.setMatrixAt(ci++, _m.compose(_pos.set(side * 3.5, 2.57, center + dz), _q.identity(), _one.set(1, 5.0, 1)));
    }
    columns.instanceMatrix.needsUpdate = true;
    scene.add(columns);

    // Jednokolejný svršek, rozchod 1 435 mm a krytá třetí kolejnice.
    // Jeho délka končí u nástupišť; dál za konec viditelné trasy nic nepřidáváme.
    const trackLength = distance + 2 * stationHalf;
    const trackCenter = -distance / 2;
    const trackStart = stationHalf;
    box(scene, 'metro-track-bed', darkMetal, [{ x: 0, y: -0.04, z: trackCenter, sx: 2.5, sy: 0.12, sz: trackLength }]);
    const railGeo = new THREE.BoxGeometry(0.075, 0.14, trackLength);
    const rails = new THREE.InstancedMesh(railGeo, metal, 3);
    rails.name = 'metro-track-rails';
    [-0.7175, 0.7175, 1.2].forEach((x, i) => rails.setMatrixAt(i, _m.makeTranslation(x, i === 2 ? 0.28 : 0.17, trackCenter)));
    rails.instanceMatrix.needsUpdate = true;
    scene.add(rails);

    const sleeperStep = 0.65;
    const sleeperCount = Math.floor(trackLength / sleeperStep) + 1;
    const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.35, 0.14, 0.22), platformMat, sleeperCount);
    sleepers.name = 'metro-track-sleepers';
    for (let i = 0; i < sleeperCount; i++) sleepers.setMatrixAt(i, _m.makeTranslation(0, 0.04, trackStart - i * sleeperStep));
    sleepers.instanceMatrix.needsUpdate = true;
    scene.add(sleepers);

    const insulatorCount = Math.floor(trackLength / 2.6) + 1;
    const insulators = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.13, 0.2), edgeMat, insulatorCount);
    insulators.name = 'metro-third-rail-insulators';
    for (let i = 0; i < insulatorCount; i++) insulators.setMatrixAt(i, _m.makeTranslation(1.2, 0.16, trackStart - i * 2.6));
    insulators.instanceMatrix.needsUpdate = true;
    scene.add(insulators);

    const cableLength = distance + 2 * 22;
    const cableCenter = (tubeStart + tubeEnd) / 2;
    box(scene, 'metro-cable-tray', darkMetal, [-1, 1].map((side) => ({ x: side * 2.65, y: 1.15, z: cableCenter, sx: 0.23, sy: 0.09, sz: cableLength })));
    const cableGeo = new THREE.BoxGeometry(0.045, 0.045, cableLength);
    const cables = new THREE.InstancedMesh(cableGeo, metal, 6);
    cables.name = 'metro-service-cables';
    let cable = 0;
    for (const side of [-1, 1]) for (const dy of [-0.1, 0, 0.1]) {
      cables.setMatrixAt(cable++, _m.makeTranslation(side * 2.65, 1.31 + dy, cableCenter));
    }
    cables.instanceMatrix.needsUpdate = true;
    scene.add(cables);

    const lightPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
    for (let z = tubeStart + 4; z > tubeEnd + 4; z -= 8) for (const x of [-1.05, 1.05]) {
      lightPositions.push({ x, y: 4.74, z, sx: 0.18, sy: 0.075, sz: 2.4 });
    }
    for (const center of stationCenters) for (const dz of [-9, 0, 9]) for (const x of [-1.05, 1.05]) {
      lightPositions.push({ x, y: 4.83, z: center + dz, sx: 0.22, sy: 0.08, sz: 3.2 });
    }
    box(scene, 'metro-tunnel-lights', new THREE.MeshBasicMaterial({ color: '#fff0c8' }), lightPositions);
    const wallLights = new THREE.MeshBasicMaterial({ color: '#ffedc8' });
    box(scene, 'metro-tunnel-wall-lights', wallLights, [
      ...Array.from({ length: Math.ceil(distance / 10) }, (_, i) => tubeStart - 3 - i * 10)
        .filter((z) => z > tubeEnd + 2)
        .flatMap((z) => [-1, 1].map((side) => ({ x: side * 2.84, y: 1.2, z, sx: 0.1, sy: 0.16, sz: 1.7 }))),
    ]);
    box(scene, 'metro-platform-light-bands', wallLights, stationCenters.flatMap((center) => [-1, 1].map((side) => ({
      x: side * 4.92, y: 1.45, z: center, sx: 0.08, sy: 0.12, sz: 22,
    }))));

    // Rozptýlené osvětlení interiéru tubusu a široké osvětlení obou nástupišť. Svítidla jsou bez stínů.
    scene.add(new THREE.AmbientLight('#fff8e9', 1.2));
    scene.add(new THREE.HemisphereLight('#fff4dc', '#56585a', 1.15));
    for (const center of stationCenters) for (const side of [-1, 1]) {
      const light = new THREE.PointLight('#ffedc8', 58, 24, 1.35);
      light.position.set(side * 2.8, 4.55, center);
      scene.add(light);
    }
    for (let z = tubeStart + 8; z > tubeEnd + 8; z -= 28) {
      const light = new THREE.PointLight('#ffe9c2', 17, 15, 1.6);
      light.name = 'metro-tunnel-light';
      light.position.set(0, 3.55, z);
      scene.add(light);
    }

    // Vůz je samostatná skupina v souřadnicích kamery; celá kabina se posouvá spolu s ní.
    const sections = {
      tube: [Math.min(tubeStart, tubeEnd), Math.max(tubeStart, tubeEnd)],
      transitions: transitionRanges.map(([a, b]) => [Math.min(a, b), Math.max(a, b)]),
      stations: stationRanges,
      columns: stationCenters.flatMap((center) => [-1, 1].flatMap((side) => [-7, 7].map((dz) => ({ x: side * 3.5, z: center + dz })))),
      line,
    };
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.passengers.clear();
    this.passengers.varied = false;
    // tyče má jen podrobný vůz (`fillUltra`); v jednoduchém by cestující dál seděli zakloněně jako v něm
    this.passengerPeople.riders = null;
    if (this.ultraCar) {
      const car = this.ultraCar.metroCar(line, routeColors('metro', line).color), passengerCount = this.fillUltra(this.ultraCar.metroSpots(), ride);
      car.add(this.passengerPeople.mesh);
      scene.add(car);
      scene.userData.metroSections = { ...sections, passengerCount };
      return { scene, carriage: car };
    }
    const carriage = new THREE.Group();
    carriage.name = 'metro-carriage';
    const shellMat = new THREE.MeshStandardMaterial({ color: '#c6c5c0', roughness: 0.76 });
    const doorMat = new THREE.MeshStandardMaterial({ color: '#9b9d9a', roughness: 0.68, metalness: 0.12 });
    const floorMat = new THREE.MeshStandardMaterial({ color: '#44484a', roughness: 0.88 });
    const seatMat = new THREE.MeshStandardMaterial({ color: '#29475f', roughness: 0.94 });
    const seatSeamMat = new THREE.MeshStandardMaterial({ color: '#1e3549', roughness: 0.98 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#777c7d', metalness: 0.78, roughness: 0.3 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: routeColors('metro', line).color });
    const glassMat = new THREE.MeshBasicMaterial({ color: '#a8c6cf', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    const cabinLightMat = new THREE.MeshBasicMaterial({ color: '#fff4d8' });
    box(carriage, 'metro-carriage-floor', floorMat, [{ x: 0, y: -0.03, z: 0, sx: 2.82, sy: 0.12, sz: 18.0 }]);
    box(carriage, 'metro-carriage-ceiling', shellMat, [{ x: 0, y: 2.38, z: 0, sx: 2.82, sy: 0.12, sz: 18.0 }]);
    box(carriage, 'metro-carriage-shell', shellMat, [
      { x: 0, y: 1.15, z: -8.88, sx: 2.82, sy: 2.3, sz: 0.12 },
      { x: 0, y: 1.15, z: 8.88, sx: 2.82, sy: 2.3, sz: 0.12 },
      ...[-1, 1].flatMap((side) => [
        { x: side * 1.36, y: 0.22, z: 0, sx: 0.09, sy: 0.36, sz: 17.5 },
        { x: side * 1.36, y: 2.34, z: 0, sx: 0.09, sy: 0.08, sz: 17.5 },
        ...[-8.3, -7.5, -4.85, -2.9, -1.2, 1.2, 2.9, 4.85, 7.5, 8.3].map((z) => ({ x: side * 1.36, y: 1.3, z, sx: 0.09, sy: 1.65, sz: 0.12 })),
      ]),
    ]);
    box(carriage, 'metro-carriage-doors', doorMat, [-1, 1].flatMap((side) => [-3.9, 3.9].map((z) => ({
      x: side * 1.32, y: 0.23, z, sx: 0.045, sy: 0.4, sz: 1.46,
    }))));
    box(carriage, 'metro-carriage-line-stripe', stripeMat, [-1, 1].map((side) => ({
      x: side * 1.27, y: 0.75, z: 0, sx: 0.05, sy: 0.14, sz: 17.5,
    })));
    // Podélné lavice jen mezi dveřmi (z = ±3,9), nikdy přes ně.
    const { cushion, back, sit } = METRO_BENCH, benches = [{ z: -6.2, length: 2.6 }, { z: 0, length: 5.8 }, { z: 6.2, length: 2.6 }];
    box(carriage, 'metro-carriage-seats', seatMat, [-1, 1].flatMap((side) => benches.flatMap(({ z, length }) => [
      { x: side * cushion.x, y: METRO_BENCH.top - cushion.sy / 2, z, sx: cushion.sx, sy: cushion.sy, sz: length },
      { x: side * back.x, y: back.y, z, sx: back.sx, sy: back.sy, sz: length },
    ])));
    box(carriage, 'metro-carriage-seat-seams', seatSeamMat, [-1, 1].flatMap((side) => [-6.2, -1.45, 0, 1.45, 6.2].map((z) => ({
      x: side * cushion.x, y: METRO_BENCH.top + 0.005, z, sx: 0.51, sy: 0.018, sz: 0.035,
    }))));

    const windowSpecs: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
    const frameSpecs: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
    for (const side of [-1, 1]) {
      for (const z of [-6.3, 0, 6.3]) {
        windowSpecs.push({ x: side * 1.315, y: 1.445, z, sx: 0.025, sy: 1.59, sz: 2.25 });
        for (const y of [0.65, 2.24]) frameSpecs.push({ x: side * 1.315, y, z, sx: 0.07, sy: 0.07, sz: 2.42 });
        for (const dz of [-1.18, 1.18]) frameSpecs.push({ x: side * 1.315, y: 1.445, z: z + dz, sx: 0.07, sy: 1.66, sz: 0.075 });
      }
      for (const z of [-3.9, 3.9]) {
        windowSpecs.push({ x: side * 1.295, y: 1.45, z, sx: 0.025, sy: 1.6, sz: 1.42 });
        for (const y of [0.65, 2.25]) frameSpecs.push({ x: side * 1.295, y, z, sx: 0.1, sy: 0.06, sz: 1.55 });
        for (const dz of [-0.78, 0.78]) frameSpecs.push({ x: side * 1.295, y: 1.45, z: z + dz, sx: 0.1, sy: 1.66, sz: 0.07 });
      }
    }
    const panes = box(carriage, 'metro-carriage-window-glass', glassMat, windowSpecs)!;
    panes.renderOrder = 2;
    box(carriage, 'metro-carriage-window-frame', trimMat, frameSpecs);
    box(carriage, 'metro-carriage-light-strip', cabinLightMat, [
      { x: -0.63, y: 2.25, z: 0, sx: 0.16, sy: 0.035, sz: 15.8 },
      { x: 0.63, y: 2.25, z: 0, sx: 0.16, sy: 0.035, sz: 15.8 },
    ]);

    const poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 8);
    const poles = new THREE.InstancedMesh(poleGeo, trimMat, 22);
    poles.name = 'metro-carriage-handrails';
    let pi = 0;
    const setPole = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
      const a = _pos.set(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
      const dir = b.sub(a), length = dir.length();
      _q.setFromUnitVectors(_up, dir.normalize());
      poles.setMatrixAt(pi++, _m.compose(a.addScaledVector(dir, length / 2), _q, _one.set(1, length, 1)));
    };
    for (const side of [-1, 1]) {
      setPole(side * 0.62, 1.18, -6.2, side * 0.62, 2.12, -6.2);
      setPole(side * 0.62, 1.18, -1.6, side * 0.62, 2.12, -1.6);
      setPole(side * 0.62, 1.18, 3.0, side * 0.62, 2.12, 3.0);
      setPole(side * 0.62, 2.07, -7.3, side * 0.62, 2.07, 7.3);
    }
    for (const z of [-5.5, 0, 5.5]) setPole(-0.75, 2.07, z, 0.75, 2.07, z);
    poles.count = pi;
    poles.instanceMatrix.needsUpdate = true;
    carriage.add(poles);

    const seatRows = [-2.2, 2.2, -5.6, 5.6];
    const seatSpots = seatRows.flatMap((z) => [
      { x: -sit, z, heading: Math.PI / 2 },
      { x: sit, z, heading: -Math.PI / 2 },
    ]);
    const standingSpots = [
      { x: 0.36, z: -1.6, heading: Math.PI / 2 }, { x: -0.35, z: 2.8, heading: 0 },
      { x: 0.3, z: -5.2, heading: Math.PI / 2 }, { x: -0.25, z: 5.0, heading: 0 },
    ];
    const hours = this.ctx.time.hours;
    const count = metroPassengerCount(hours);
    const seatCount = Math.min(seatSpots.length, Math.max(2, Math.ceil(count * 0.68)));
    const daySeed = ((this.ctx.time.today.y * 372 + this.ctx.time.today.m * 31 + this.ctx.time.today.d) * 24 + Math.floor(hours)) | 0;
    for (let i = 0; i < seatCount; i++) {
      const spot = seatSpots[i];
      const { id, look, y } = this.passengers.spawn({ seed: Math.imul(daySeed + i + 1, 8191), ...spot, seat: METRO_BENCH.top - SEAT_GIVE });
      this.passengerPeople.setSeatLegs(id, seatLegs(look.body, look.scale, y));
    }
    for (let i = seatCount; i < count; i++) {
      const spot = standingSpots[(i - seatCount + Math.floor(hours / 3)) % standingSpots.length];
      this.passengers.spawn({ seed: Math.imul(daySeed + i + 19, 8191), ...spot, state: STATE.STAND });
    }
    carriage.add(this.passengerPeople.mesh);

    scene.add(carriage);
    scene.userData.metroSections = { ...sections, passengerCount: count };
    return { scene, carriage };
  }

  /** cestující ve voze Ultra podle hodiny a dne, sedící i stojící; každý vlak (trasa a dvě minuty) veze jiné lidi */
  private fillUltra({ seats, stands, poles }: { poles: readonly { x: number; z: number }[]; seats: readonly { x: number; z: number; heading: number; seat?: number }[]; stands: readonly { x: number; z: number; heading: number }[] }, ride: number): number {
    const { hours, today, date } = this.ctx.time, seed = Math.imul((today.y * 372 + today.m * 31 + today.d) * 24 + Math.floor(hours), 8191) + ride >>> 0;
    // metro jezdí ve špičce po dvou minutách a v polovině trasy bývá nejplnější
    const fill = rideFill({ hour: hours, weekend: isWeekendOrHoliday(date), headway: 120, night: false, along: 0.5, seed });
    const off = isWeekendOrHoliday(date);
    this.passengers.varied = true;
    const count = Math.max(2, Math.min(METRO_CROWD, seats.length + stands.length, Math.round(fill * seats.length)));
    const folk = riderSeeds(count, seed);
    for (const [i, { standing, slot }] of rideSlots(seats.length, stands.length, seed).slice(0, count).entries()) {
      const spot = (standing ? stands : seats)[slot];
      this.passengers.spawn({ seed: folk[i], occasion: riderOccasion(folk[i], hours, off), ...spot, ...(standing ? { state: STATE.STAND } : {}) });
    }
    this.passengerPeople.riders = poles;
    return count;
  }

  private disposeRideScene(): void {
    const scene = this.scene;
    if (!scene) return;
    this.passengers.clear();
    this.passengers.varied = false;
    this.passengerPeople.mesh.removeFromParent();
    this.platform?.clear();
    this.platform?.people.mesh.removeFromParent();
    for (const station of this.stations ?? []) station.dispose();
    this.reflection?.dispose();
    this.reflection = null;
    this.stations = [];
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    scene.traverse((object) => {
      if (object.userData.shared) return;
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (!(object instanceof THREE.Mesh)) return;
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    });
    for (const geometry of geometries) if (!geometry.userData.shared) geometry.dispose();
    for (const material of materials) if (!material.userData.shared) material.dispose();
    this.scene = null;
  }
}
