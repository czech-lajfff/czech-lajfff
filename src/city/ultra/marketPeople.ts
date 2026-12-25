// Lidé na vánočním trhu, jen v otevírací době: v úrovni Ultra prodavač v každém stánku a zákazníci u pultu, ve střední
// a vysoké totéž jen v okolí hráče a místo chodců na náměstí (`MarketCrowdContext.reserve`), ne navíc.
// Postavy jdou přes sdílený `game.people`, takže nepřidávají draw call a platí pro ně společné LOD a dohled.
import { hash01 } from '../../core/util';
import type { CameraBox } from '../../player/cameraObstruction';
import type { DressWeather } from '../../people/generator';
import type { BodyKind } from '../../people/archetypes';
import type { PeopleRenderer } from '../../people/PeopleRenderer';
import { PeopleGroup, type PlacedPerson } from '../../people/PlacePeople';
import type { CounterItem, CounterSpot } from '../../people/ultra/ultraCounter';
import { STATE, type PersonState } from '../../people/rig';

/** obsazuje se do této vzdálenosti od hráče, dál se místa uvolní; zákazníci se střídají jen dál než `CHANGE_R` (m) */
const ACTIVE_R = 90, RELEASE_R = 105, CHANGE_R = 28;
/** totéž mimo Ultra (m) a kolik zákazníků tam nejvýš stojí v okolí kteréhokoli stánku */
const PLAIN_R = 40, PLAIN_GUESTS = 32;
/** mimo Ultra vrhají stín jen zákazníci do této vzdálenosti od hráče (m) */
const GUEST_SHADOW_R = 20;
/** po této době (s) se u pultů vystřídají lidé */
const PERIOD = 1800;
/** podlaha stánku nad dlažbou (m) */
const FLOOR = 0.11;
/** Prodavač stojí tam, kde je na pultu volno: kam se opře, odkud bere zboží a kam ho podává (m vůči němu), podle druhu stánku. */
interface Seller { x: number; item: CounterItem; home: readonly [number, number]; place: readonly [number, number]; lift: number }
const SELLERS: readonly Seller[] = [
  { x: 0.2, item: 'mug', home: [-0.22, 0.42], place: [-0.32, 0.64], lift: 0.2 },
  { x: 0.05, item: 'bag', home: [-0.22, 0.4], place: [-0.24, 0.62], lift: 0.18 },
  { x: 0.1, item: 'box', home: [-0.3, 0.36], place: [-0.12, 0.38], lift: 0.36 },
  { x: 0.1, item: 'tray', home: [-0.22, 0.4], place: [-0.32, 0.62], lift: 0.2 },
];
/** prodavač od středu stánku, vnitřní okraj a horní plocha pultu (m, city/ultra/ultraHut.ts) */
const SELLER_Z = 0.47, COUNTER_EDGE = 0.68, COUNTER_TOP = 1.09;
/** totéž u kruhového občerstvení (city/ultra/marketSquare.ts): volno je jen před hrnky */
const BAR: Seller = { x: 0.3, item: 'mug', home: [-0.2, 0.38], place: [-0.1, 0.47], lift: 0.2 };
const BAR_SELLER_Z = 0.57, BAR_EDGE = 0.78, BAR_TOP = 1.085;
const APRONS = [0x7a1f22, 0x2f4a38, 0x5a4632, 0x37475a];
/** půdorys stánku s místem na jednoho člověka (půlka šířky a hloubky, m) */
const BODY_W = 1.9, BODY_D = 1.4;
/** místa zákazníků před pultem: vpravo a dopředu od středu stánku (m); poslední dvojice stojí opodál a povídá si */
const SPOTS: readonly { x: number; z: number; turn: number }[] = [
  { x: -0.85, z: 1.95, turn: Math.PI + 0.2 }, { x: 0.15, z: 1.9, turn: Math.PI }, { x: 0.95, z: 2.0, turn: Math.PI - 0.25 },
  { x: 1.9, z: 3.0, turn: Math.PI / 2 }, { x: 2.75, z: 3.05, turn: -Math.PI / 2 },
];

/** stánek trhu, `round` = pult kruhového občerstvení */
export interface MarketStall extends CameraBox { round?: boolean }
/** `seller` = místní, kdo na trhu pracuje nebo vystupuje; `counter` má jen ten, kdo stojí za pultem */
export interface MarketPerson { key: number; x: number; z: number; y: number; heading: number; seller: boolean; state: PersonState; kind: BodyKind; apron?: number; counter?: Omit<CounterSpot, 'serve'> }

/** podíl obsazených míst u pultu: nejvíc navečer, v dešti méně */
export function marketBusy(hours: number, rain = 0): number {
  return (0.45 + 0.35 * Math.exp(-(((hours - 18) / 3) ** 2))) * (1 - 0.6 * Math.min(1, rain * 2));
}

/** kdo má na trhu stát; `queue` = pult, před kterým si řadu řídí `CityQueues`. Stejný úsek dne dá vždy stejné lidi. */
export function marketPeople(stalls: readonly MarketStall[], period: number, busy: number, queue?: { x: number; z: number }): MarketPerson[] {
  const out: MarketPerson[] = [];
  const inStall = (x: number, z: number) => stalls.some((o) => {
    const dx = x - o.x, dz = z - o.z, sn = Math.sin(o.heading), cs = Math.cos(o.heading);
    return Math.abs(cs * dx - sn * dz) < BODY_W && Math.abs(sn * dx + cs * dz) < BODY_D;
  });
  stalls.forEach((s, i) => {
    const sn = Math.sin(s.heading), cs = Math.cos(s.heading);
    const put = (key: number, x: number, z: number, turn: number, rest: Pick<MarketPerson, 'y' | 'seller' | 'state' | 'kind' | 'apron' | 'counter'>) =>
      out.push({ key, x: s.x + cs * x + sn * z, z: s.z - sn * x + cs * z, heading: s.heading + turn, ...rest });
    const h = hash01(i * 977 + 13);
    const { x: sx, ...work } = s.round ? BAR : SELLERS[i % SELLERS.length], sz = s.round ? BAR_SELLER_Z : SELLER_Z;
    const counter = { top: (s.round ? BAR_TOP : COUNTER_TOP) - FLOOR, edge: (s.round ? BAR_EDGE : COUNTER_EDGE) - sz, ...work };
    put(i * 100, sx, sz, (h - 0.5) * 0.08, { y: FLOOR, seller: true, state: STATE.STAND, kind: 'adult', apron: APRONS[i % APRONS.length], counter });
    if (queue && Math.hypot(queue.x - s.x, queue.z - s.z) < 4) return;
    const blocked = SPOTS.map((p) => inStall(s.x + cs * p.x + sn * p.z, s.z - sn * p.x + cs * p.z));
    if (blocked[4]) blocked[3] = true;
    const taken = (k: number) => hash01(i * 7919 + k * 131 + period * 17) < busy;
    SPOTS.forEach((p, k) => {
      // dvojice opodál je tam celá, nebo vůbec
      if (!taken(Math.min(k, 3))) return;
      // vedle konce řady může stát jiný stánek
      if (blocked[k]) return;
      const j = hash01(i * 331 + k * 53 + period), senior = j > 0.85;
      put(i * 100 + 1 + k + (period % 5000) * 10000, p.x + (j - 0.5) * 0.12, p.z + (j - 0.5) * 0.14, p.turn, { y: 0, seller: false, state: j < 0.4 ? STATE.WAIT : STATE.STAND, kind: senior ? 'senior' : 'adult' });
    });
  });
  return out;
}

/**
 * Zákazníci mimo Ultra: rovnoměrně prořídnou tak, aby jich v okolí žádného stánku nebylo víc než `PLAIN_GUESTS`.
 * Výběr nezávisí na hráči. Kdyby se počítalo jen `PLAIN_GUESTS` nejbližších, drželi by místa ti za ním a před ním by nikdo nestál.
 */
export function thinGuests(list: readonly MarketPerson[], stalls: readonly MarketStall[]): MarketPerson[] {
  const near = new Uint16Array(stalls.length), units = new Map<number, MarketPerson[]>(), kept = new Set<MarketPerson>();
  // dvojice opodál (poslední dvě místa) zůstane celá, nebo odejde celá
  for (const p of list) if (!p.seller) { const k = p.key % 100 === 5 ? p.key - 1 : p.key; units.set(k, [...units.get(k) ?? [], p]); }
  for (const [, unit] of [...units].sort(([a], [b]) => hash01(a * 0.37 + 5) - hash01(b * 0.37 + 5))) {
    const add = stalls.map((s) => unit.filter((p) => Math.hypot(s.x - p.x, s.z - p.z) < PLAIN_R).length);
    if (add.some((n, i) => n && near[i] + n > PLAIN_GUESTS)) continue;
    add.forEach((n, i) => { near[i] += n; });
    for (const p of unit) kept.add(p);
  }
  return list.filter((p) => p.seller || kept.has(p));
}

export interface MarketCrowdContext {
  people: PeopleRenderer;
  dress(): DressWeather | null;
  ground(x: number, z: number): number;
  /** hráč je venku na zemi (ne v interiéru ani v metru) */
  outdoors(): boolean;
  player(): { x: number; z: number };
  /** hodiny dne, plynulý čas (s) a zda má trh otevřeno */
  time(): { hours: number; abs: number; open: boolean };
  queue?: { x: number; z: number };
  /** kolik lidí běžného trhu se má odečíst z chodců na náměstí */
  reserve?(people: number): void;
}

export class MarketCrowd {
  private group: PeopleGroup;
  private here = new Map<number, PlacedPerson>();
  /** pulty stojících prodavačů */
  private counters = new Map<PlacedPerson, CounterSpot>();
  private want: MarketPerson[] = [];
  private scan = 0;
  private last = { x: NaN, z: NaN, abs: NaN };
  /** po příchodu se místa teprve obsazují, i ta blízko hráče; při nízkém FPS to trvá déle než jeden přepočet */
  private filling = false;
  /** prořídlí zákazníci pro daný úsek dne a obsazenost */
  private thin: { key: string; list: MarketPerson[] } = { key: '', list: [] };

  /** `extra` = lidé mimo pulty (pódium) pro daný úsek dne */
  constructor(private ctx: MarketCrowdContext, private stalls: readonly MarketStall[], private extra: (period: number, hours: number, busy: number) => MarketPerson[] = () => [], private plain = false) {
    this.group = new PeopleGroup(ctx.people, () => ctx.dress() ?? { temp: 2, month: 12 }, (x, z) => ctx.ground(x, z));
    this.group.seasonal = true;
  }

  get list(): readonly PlacedPerson[] { return this.group.list; }

  /** jednou za snímek před `PeopleRenderer.update`; `shown` = podrobný trh je vidět */
  update(dt: number, shown: boolean): void {
    if (!shown || !this.ctx.outdoors() || !this.ctx.time().open) { this.clear(); return; }
    this.scan -= dt;
    if (this.scan <= 0) { this.scan = 0.5; this.plan(); }
    // nejvýš dvě nové postavy za snímek
    for (let n = 0; n < 2 && this.want.length; n++) {
      const w = this.want.shift()!;
      const p = this.group.spawn({ seed: w.key + 4177, x: w.x, z: w.z, y: this.ctx.ground(w.x, w.z) + w.y, heading: w.heading, state: w.state, kind: w.kind, uniform: w.apron, origin: w.seller ? 'local' : 'centre' });
      this.here.set(w.key, p);
      // stín pod střechou stánku by nebyl vidět, stínový průchod náměstí má malou rezervu
      if (this.plain && (w.seller || this.farGuest(p))) this.ctx.people.setShadowless(p.id);
      if (!w.counter || this.plain) continue;
      const spot: CounterSpot = { ...w.counter, serve: false };
      this.counters.set(p, spot);
      this.ctx.people.setCounter(p.id, spot);
    }
    this.group.update(dt);
  }

  private plan(): void {
    const { x, z } = this.ctx.player(), t = this.ctx.time(), d = this.ctx.dress();
    // příchod teleportem nebo skok v čase: nikdo neviděl, kdo tu stál předtím
    const jump = !(Math.hypot(x - this.last.x, z - this.last.z) < 30) || !(Math.abs(t.abs - this.last.abs) < PERIOD);
    this.last = { x, z, abs: t.abs };
    this.filling = jump || this.filling && this.want.length > 0;
    const active = this.plain ? PLAIN_R : ACTIVE_R, release = active + RELEASE_R - ACTIVE_R;
    // daleko od trhu není koho postavit ani odebrat
    if (!this.here.size && !this.stalls.some((s) => Math.hypot(s.x - x, s.z - z) < active + 5) && !this.extra(0, t.hours, 1).some((p) => Math.hypot(p.x - x, p.z - z) < active)) { this.want.length = 0; return; }
    const period = Math.floor(t.abs / PERIOD), busy = marketBusy(t.hours, Math.max(d?.rain ?? 0, d?.snow ?? 0));
    const plan = new Map([...this.guests(period, busy), ...this.extra(period, t.hours, busy)].map((p) => [p.key, p]));
    const dist = (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z);
    for (const [key, p] of this.here) {
      const far = dist(p);
      if (far > release || !plan.has(key) && (jump || far > CHANGE_R)) { this.group.remove(p); this.here.delete(key); this.counters.delete(p); }
    }
    for (const [seller, spot] of this.counters) spot.serve = this.served(seller, x, z);
    // místo zákazníka z minulého úseku je obsazené, dokud neodejde
    const free = (p: MarketPerson) => !this.group.list.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.4);
    this.want = [...plan.values()].filter((p) => !this.here.has(p.key) && dist(p) < active && (this.filling || p.seller || this.here.size === 0 || dist(p) > CHANGE_R) && free(p)).sort((a, b) => dist(a) - dist(b));
    if (!this.plain) return;
    for (const [key, p] of this.here) if (key % 100) this.ctx.people.setShadowless(p.id, this.farGuest(p));
  }

  private guests(period: number, busy: number): MarketPerson[] {
    if (!this.plain) return marketPeople(this.stalls, period, busy, this.ctx.queue);
    // obsazenost se mění plynule, výběr stačí přepočítat po krocích
    const step = Math.round(busy * 25) / 25, key = `${period}/${step}`;
    if (key !== this.thin.key) this.thin = { key, list: thinGuests(marketPeople(this.stalls, period, step, this.ctx.queue), this.stalls) };
    return this.thin.list;
  }

  private farGuest(p: { x: number; z: number }): boolean { return Math.hypot(p.x - this.last.x, p.z - this.last.z) > GUEST_SHADOW_R; }

  /** před pultem čeká zákazník, řada z `CityQueues` nebo hráč */
  private served(seller: PlacedPerson, px: number, pz: number): boolean {
    const fx = seller.x + Math.sin(seller.heading) * 1.5, fz = seller.z + Math.cos(seller.heading) * 1.5, near = (p: { x: number; z: number }, r: number) => Math.hypot(p.x - fx, p.z - fz) < r;
    const { queue } = this.ctx;
    return near({ x: px, z: pz }, 1.3) || queue !== undefined && near(queue, 1.6) || this.group.list.some((p) => !this.counters.has(p) && near(p, 1.2));
  }

  clear(): void {
    if (!this.here.size && !this.want.length) return;
    this.group.clear();
    this.here.clear();
    this.counters.clear();
    this.want.length = 0;
    this.scan = 0;
    this.last = { x: NaN, z: NaN, abs: NaN };
  }
}
