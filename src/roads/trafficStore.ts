import type { CrashState } from './crashReturn';
import { Color } from 'three';
import type { CarSpec, EmergencyKind } from '../vehicles/carSpecs';
import { PARK, type RouteStep, type YieldRole, type BoxPath, type MergeZipState } from './trafficLogic';
import type { DriveJob } from './trafficMission';
import type { SignalStop } from './signals';
import type { WheelPose } from '../vehicles/wheelGround';
import { createCarDamage, type CarDamageState } from '../vehicles/carDamage';

export interface AiCar {
  /** o kolik se auto kreslí výš než `y`, aby stálo na nakresleném povrchu; doplňuje `TrafficRender` */
  lift?: number;
  /** posazení, se kterým se auto kreslí; doplňuje `TrafficRender` */
  tilt?: WheelPose | null;
  id: number;
  /** druh a rozměry auta (osobní, dodávka, taxi) */
  spec: CarSpec;
  edge: number;
  forward: boolean;
  /** ujetá vzdálenost po hraně ve směru jízdy */
  s: number;
  v: number;
  /** pruh (0 = pravý), pruh, ze kterého auto přejíždí, a průběh přejetí 0–1 (1 = v pruhu) */
  lane: number;
  fromLane: number;
  laneT: number;
  /** začátek posledního přejetí (čas provozu `Traffic.t`) a počet přejetí */
  laneAt: number;
  laneChanges: number;
  /** kdy smí auto znovu hledat mezeru v cílovém pruhu (šetří CPU, když mezera není) */
  gapAt: number;
  /** čekání u zúžení (zip): doba držení a uvolnění držené do konce manévru nebo opuštění zúžení */
  zip: MergeZipState;
  /** povolené pruhy podle trasy (zóna řazení); A2b je při předjíždění nesmí opustit */
  laneLo: number;
  laneHi: number;
  /**
   * Jediný příčný regulátor: lat = střed pruhu (během přejetí plynule mezi pruhy) + latAlign (dorovnání skoku
   * osy po přechodu na další hranu, doznívá) + latOffset (posun k okraji při zastavení, A2b) + latYield (uhýbání
   * IZS a poloha IZS v uličce, A3).
   */
  lat: number;
  latAlign: number;
  latOffset: number;
  /** trasa: fronta příštích hran do ~ROUTE_AHEAD m (přes uzly stupně 2 i křižovatky se zvolenou odbočkou) */
  route: RouteStep[];
  /** Prázdná trasa končí na nenahrané dlaždici, nikoli ve slepé ulici. */
  waitingForTile: boolean;
  /** uzel, kde auto už změnilo odbočku, protože nestihlo zařadit */
  repickNode: number;
  /** stojí před uzavřenou silnicí, kde se neotočí: mimo dohled zmizí */
  trapped: boolean;
  x: number; y: number; z: number; h: number;
  color: Color;
  wait: number;
  blockedByPlayer: number;
  honkAt: number;
  stunned: number;
  /** po střetu s hráčovým autem na vlastní fyzice (#1347); null = jede po trase */
  crash: CrashState | null;
  /** délka karoserie (= spec.length) */
  len: number;
  /** proč auto brzdí / stojí (HOLD), i ve frontě za vozem, který stojí z toho důvodu (měření čekání) */
  hold: number;
  /** vizuální odvalení kol a natočení přední nápravy (rad); nehrají roli v simulaci */
  roll: number;
  steer: number;
  /** brzdová světla (doznívání v s, > 0 = svítí) a blinkr (−1 vpravo, 1 vlevo, 0 nic), blinkHold = doznívání */
  brake: number;
  blink: number;
  blinkHold: number;
  /** Visual-only deformation after a contact with the player. */
  damage: CarDamageState;
  /** osobní faktor rychlosti řidiče (0,85–1,05 × limit) a rychlost přání na aktuální hraně (m/s) */
  drive: number;
  v0: number;
  /** příští vyhodnocení předjíždění (MOBIL, čas provozu) */
  mobilAt: number;
  /** dočasné objetí stojícího svozového vozu po prověření protisměru */
  wastePassId: string | null;
  wastePassOffset: number;
  /**
   * Zastavení u pravého okraje (taxi, dodávka): fáze PARK, hrana a směr místa, poloha středu vozu na ní, zbývající
   * doba stání, začátek příjezdu, posun k okraji a kdy auto příště zkusí zastavit.
   */
  park: number;
  parkEdge: number;
  parkFwd: boolean;
  parkS: number;
  parkT: number;
  parkSince: number;
  parkOff: number;
  parkAt: number;
  /** druh vozidla IZS (sanitka, hasiči, policie; karoserie a posádka); null = běžné auto */
  izs: EmergencyKind | null;
  /** jede se sirénou: auta mu uhýbají a smí na červenou; null = řídí se pravidly jako ostatní */
  siren: SirenSource | null;
  /** svítí majáky (i u stojícího vozu zásahu) */
  beacons: boolean;
  /** zadání mise, která vůz řídí */
  job: DriveJob | null;
  /** příčný posun uhýbání IZS (přičítá se k latOffset z A2b) a role vůči IZS (0 nic, 1 uhýbá, 2 protijedoucí) */
  latYield: number;
  yieldRole: YieldRole;
  /** ujetá vzdálenost celkem (m): poloha auta vůči středu rezervované křižovatky */
  odo: number;
  /** do této ujeté vzdálenosti nesmí po změně trasy změnit pruh (záď ještě vyklízí rezervovaný uzel) */
  laneHoldOdo: number;
  /** dráhy přes křižovatky: rezervované (vjíždí, projíždí, vyjíždí) a nejvýš jedna nerezervovaná před vjezdem */
  res: BoxRes[];
  /**
   * auto, na které čeká (id, 0 = žádné): rezervace nebo zábor dráhy, místo za křižovatkou, vůz vpředu ve frontě;
   * řetěz čekání pro pojistku proti zacyklení
   */
  boxBy: number;
  /** Police pursuit keeps this ordinary road-graph vehicle under Traffic control. */
  pursuit: boolean;
  /** Simulation time at which coordinated backup may offer a safe pull-over. */
  pursuitBackupAt: number;
}

/**
 * Vozidlo se sirénou (car = null: řídí ho hráč): poloha, křižovatka, kterou projíždí nebo do 60 m projede (`node`,
 * −1 = žádná; auta z ostatních vjezdů čekají), její vjezd a stopčára, na které jelo na červenou (počítá se jednou).
 */
export interface SirenSource {
  car: AiCar | null;
  x: number; y: number; z: number; h: number;
  node: number;
  appE: number;
  appF: boolean;
  runStop: SignalStop | null;
}

/**
 * Dráha auta přes křižovatku (uzel `node`): vjezd (klíč pruhu hrany příjezdu, −1 = neznámý), výjezd, pruh a posun, pro
 * které je dráha spočtená, stav odometru auta ve středu uzlu, poloviční šířka křižovatky a rezervace (`on`).
 * Rezervovaná dráha platí, dokud záď vozu neopustí křižovatku; auta z jiných vjezdů s křížící se drahou nevjedou.
 */
export interface BoxRes {
  car: AiCar;
  node: number;
  app: number;
  exit: number;
  lane: number;
  off: number;
  nodeOdo: number;
  half: number;
  on: boolean;
  /** auto před křižovatkou čeká déle než BOX.claimAfter: auta z jiných vjezdů, která čekají kratší dobu, ho pustí */
  claim: boolean;
  /** zábor kvůli místu za křižovatkou (BOX.roomClaimAfter): zdrží jen auta se stejným výjezdem */
  room: boolean;
  /** rezervovaná spolu s bližší křižovatkou řetězu (blízké uzly): platí do odjezdu, auto mezi uzly znovu nerozhoduje */
  locked: boolean;
  path: BoxPath;
}

type Spawn = Pick<AiCar, 'spec' | 'edge' | 'forward' | 's' | 'v' | 'lane' | 'drive' | 'x' | 'z' | 'h' | 'lat' | 'parkAt'> & { color: string };

/** Vlastník identity a pořadí aut. Nevybírá hranu, trasu ani náhodné parametry řidiče. */
export class TrafficStore {
  readonly cars: AiCar[] = [];
  private nextId = 1;
  private closure = -1;
  get closedEdge(): number { return this.closure; }

  /** Uzavře jen volnou hranu, na kterou už nemíří žádný vůz. */
  tryCloseEdge(edge: number): boolean {
    if (edge < 0 || this.closure !== -1 || this.cars.some(c => c.edge === edge || c.route.some(s => s.edge === edge))) return false;
    this.closure = edge;
    return true;
  }

  reopenEdge(edge: number): boolean {
    if (edge < 0 || edge !== this.closure) return false;
    this.closure = -1;
    return true;
  }

  create({ spec, edge, forward, s, v, lane, color, drive, x, z, h, lat, parkAt }: Spawn): AiCar {
    const car: AiCar = {
      id: this.nextId++, spec, edge, forward, s, v,
      lane, fromLane: lane, laneT: 1, laneAt: -1e9, laneChanges: 0, gapAt: 0, zip: { wait: 0, released: false }, laneLo: 0, laneHi: lane,
      lat, latAlign: 0, latOffset: 0, route: [], waitingForTile: false, repickNode: -1, trapped: false,
      x: x - Math.cos(h) * lat, y: 0, z: z + Math.sin(h) * lat, h,
      color: new Color(color), wait: 0, blockedByPlayer: 0, honkAt: 0, stunned: 0, crash: null, len: spec.length, hold: 0,
      roll: 0, steer: 0, brake: 0, blink: 0, blinkHold: 0, damage: createCarDamage(), drive, v0: v, mobilAt: 0,
      wastePassId: null, wastePassOffset: 0,
      park: PARK.none, parkEdge: -1, parkFwd: true, parkS: 0, parkT: 0, parkSince: 0, parkOff: 0,
      parkAt,
      izs: null, siren: null, beacons: false, job: null, latYield: 0, yieldRole: 0, odo: 0, laneHoldOdo: -1, res: [], boxBy: 0, pursuit: false, pursuitBackupAt: 0,
    };
    this.cars.push(car);
    return car;
  }

  /** Pořadí zbývajících řidičů rozhoduje o přednosti při rezervaci křižovatky. */
  removeAt(i: number, steps: RouteStep[], reservations: BoxRes[]): AiCar {
    const c = this.cars[i];
    this.cars.splice(i, 1);
    c.crash?.body.dispose(); c.crash = null;
    for (const st of c.route) steps.push(st);
    c.route.length = 0;
    for (const r of c.res) reservations.push(r);
    c.res.length = 0;
    return c;
  }
}

/**
 * Auta podle čísla pruhu nebo uzlu, znovu plněná každý krok. Pole se recyklují (žádné alokace v kroku) a hledání je
 * přímý přístup, ne Map: jedno auto se na sousední hrany ptá i desetkrát za krok.
 */
export class CarIndex {
  // Nula = volno. Seznamy patří obsazeným klíčům v tomto kroku, ne všem ulicím,
  // kterými někdy projelo auto. Pro obvyklé desítky aut stačí bajt na klíč.
  private slots: Uint8Array | Uint32Array = new Uint8Array(0);
  private readonly pool: AiCar[][] = [];
  private readonly keys: number[] = [];
  private readonly active: AiCar[][] = [];

  resize(size: number): void {
    this.clear();
    this.slots = new Uint8Array(size);
  }

  clear(): void {
    for (let i = 0; i < this.active.length; i++) {
      this.slots[this.keys[i]] = 0;
      this.active[i].length = 0;
    }
    this.active.length = 0;
  }

  add(key: number, c: AiCar): void {
    const slot = this.slots[key];
    if (slot) { this.active[slot - 1].push(c); return; }
    const i = this.active.length;
    if (i === 255 && this.slots instanceof Uint8Array) this.slots = new Uint32Array(this.slots);
    this.keys[i] = key;
    this.slots[key] = i + 1;
    const a = this.pool[i] ??= [];
    this.active.push(a);
    a.push(c);
  }

  /** pole držená v tomto kroku (diagnostika paměti) */
  values(): Iterable<readonly AiCar[]> { return this.active; }

  get(key: number): readonly AiCar[] { const slot = this.slots[key]; return slot ? this.active[slot - 1] : NONE; }

  /** seřadí auta každého klíče podle polohy na hraně */
  sort(): void { for (const a of this.active) if (a.length > 1) a.sort(byPosition); }
}
const NONE: readonly AiCar[] = [];
const byPosition = (p: AiCar, q: AiCar): number => p.s - q.s;
