// Lidé na místech (C2c #66): skupina postav nad `PeopleRenderer`, kterou sdílí zastávky MHD, interiéry, terminál
// letiště a Zoo. Postava stojí, čeká nebo sedí na místě, případně dojde k cíli (fáze kroku podle ujeté dráhy, bez
// klouzání) a pak zmizí, změní stav nebo pokračuje po trase. Tělo z `generatePerson(seed, počasí)` je pevné po celý
// život postavy, oblečení jen bez `seasonal`. Skupina sama nic nekreslí: LOD, dohled a data shaderu zapisuje vlastník vykreslovače
// (`PeopleRenderer.update`).
import { bodyOf, distinguishNeighbours, generatePerson, generateWorker, type CrowdOrigin, type DressWeather, type PersonLook } from './generator';
import type { HandProp, PeopleRenderer } from './PeopleRenderer';
import { PART, STATE, advancePhase, gaitStride, seatHeight, type PersonState } from './rig';
import type { Occasion } from './wear';
import { needsRedress, outOfView, wornFor } from './wardrobe';
import { BODIES, PIVOTS, strideOf, type BodyKind } from './archetypes';

/** postava ve skupině (poloha na zemi pod postavou, při sezení pod pánví) */
export interface PlacedPerson {
  id: number;
  seed: number;
  look: PersonLook;
  x: number; y: number; z: number;
  /** natočení (0 = obličej na +z) */
  heading: number;
  state: PersonState;
  /** cíl chůze; po příchodu `arrive` (bez něj stav `then`) */
  target: { x: number; z: number; speed: number; then: PersonState; heading?: number; heightAt?: (x: number, z: number) => number } | null;
  /** volitelná trasa (smyčka): body, rychlost a pauza na každém bodu (s) */
  route: { pts: { x: number; z: number }[]; speed: number; pause: number } | null;
  routeIdx: number;
  /** zbývající pauza (s) */
  pause: number;
  /** po příchodu do cíle (místo přepnutí stavu); vrátí true, když se postava má odebrat */
  arrive: ((p: PlacedPerson) => boolean | void) | null;
  /** vlastní data uživatele skupiny (zastávka: linka, role) */
  tag: number;
  /** odložená akce (`after`): zbývající čas a akce */
  timer: { t: number; then: () => void } | null;
  phase: number;
  stride: number;
  /** jak zrovna čeká (`STATE.WAIT` se kreslí v několika pózách) */
  pose?: PersonState;
  /** vykreslené natočení (dotáčí se k `heading`) */
  shown: number;
  /** z čeho vznikl vzhled a na jakou pocitovou teplotu je oblečený (`PeopleGroup.seasonal`) */
  readonly from: Pick<SpawnOpts, 'seed' | 'kind' | 'uniform' | 'origin' | 'occasion'>;
  worn: number;
  /** za deště má deštník, jinak kapuci (jen skupiny s `carry`) */
  umbrella: boolean;
  /** stojí na výšce z `ground` skupiny (ne na sedadle ani na výšce, kterou dal ten, kdo postavu postavil) */
  grounded: boolean;
  /** věc v ruce, jak ji kreslí `PedRender` (jen skupiny s `carry`) */
  held?: HandProp;
}

/** kolik dospělých ze skupiny má za deště deštník a kolik jich při čekání kouká do telefonu (odhad) */
const UMBRELLA_SHARE = 0.6, PHONE_SHARE = 0.4;
/** tak blízko u sebe dospělí nečekají ve stejné póze (m); děti mají jen dvě, mezi dvěma sousedy se shodnout mohou */
const NEAR = 1.9;
/** dva deštníky blíž u sebe by se v řadě po metru prolínaly; další ve frontě přichází o kus dál, než pak stojí (m) */
const UMBRELLA_GAP = 2.5;
const mix = (seed: number, salt: number) => ((Math.imul(seed ^ salt, 0x45d9f3b) ^ Math.imul(seed, 0x119de1f3) >>> 15) >>> 0) / 4294967296;

export interface SpawnOpts {
  kind?: BodyKind;
  seed: number;
  x: number; z: number;
  /** výška počátku; bez ní terén (`ground`) */
  y?: number;
  heading?: number;
  state?: PersonState;
  /** sedí na sedadle s horní plochou ve výšce `seat` nad `y` (výška počátku podle těla, `seatedY`) */
  seat?: number;
  /** leží nebo sedí s nataženýma nohama (`STATE.LIE`), hodnota z `LIE_AMP`; pánev je na `seat` */
  lie?: number;
  /** přichází do vozu nebo z něj vystupuje: deštník neotevře ani ve skupině s `carry` */
  sheltered?: boolean;
  /** jednotná barva vršku (obsluha, personál) */
  uniform?: number;
  /** mezi kým se pohybuje (váhy vzhledu); výchozí místní */
  origin?: CrowdOrigin;
  /** proč tu je (šaty do divadla, turista); výchozí běžný den */
  occasion?: Occasion;
  tag?: number;
}

/**
 * Výška počátku sedící postavy (počátek je na zemi pod pánví): sedák postavy (`seatHeight` těla) na horní ploše
 * sedadla. Vysoké postavě by chodidla zajela pod podlahu: počátek je nejvýš 2 cm pod podlahou, sedák pak zůstane
 * o zbytek nad sedadlem (u sedadel ve výšce 0,46 m k tomu nedojde: nejvyšší muž má sedák 0,47 m).
 */
export function seatedY(top: number, bodySeat: number): number {
  // Na hraně náplavky je sedák v úrovni dlažby a nohy visí přes okraj.
  return top === 0 ? -bodySeat : Math.max(-0.02, top - bodySeat);
}

/** rychlost dotočení natočení (1/s), jako chodci PedRender */
const TURN_RATE = 7;
/** dosažení cíle (m) */
const ARRIVE = 0.15;
const wrapPi = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

const flat = () => 0;
/** jak často se ověřuje výška stojících (s): nakreslený povrch dlaždice může přijít až po nich */
const RESTAND = 0.5;

export class PeopleGroup {
  readonly list: PlacedPerson[] = [];
  /** lidé venku: po změně počasí se převléknou (mimo záběr, po skoku v čase hned) */
  seasonal = false;
  /** sousedé ve skupině nemají stejný svršek ani čepici; lidé venku vždy */
  varied = false;
  /** úprava vzhledu při vzniku i po převlečení (obsluha nemá přes rameno tašku) */
  adjust: ((look: PersonLook, seed: number) => void) | null = null;
  /** při čekání mají v ruce telefon a za deště deštník; kreslí je vykreslovač chodců, takže jen lidé venku ve společném davu */
  carry = false;
  private wardrobeT = 0;
  private standT = 0;

  /**
   * `dress` = počasí pro oblečení při vzniku postavy (venku podle počasí, uvnitř pokojová teplota),
   * `ground` = výška, na které tu postava stojí (venku `collision.feetAt`, v interiéru 0)
   */
  constructor(
    readonly people: PeopleRenderer,
    private readonly dress: () => DressWeather,
    private readonly ground: (x: number, z: number) => number = flat,
  ) {}

  get size(): number { return this.list.length; }

  private lookOf(o: PlacedPerson['from'], x: number, z: number, umbrella: boolean, self?: PlacedPerson): PersonLook {
    // v uniformě a zástěře pracují jen dospělí
    // kdo ze skupiny nemá deštník, má za deště kapuci
    const w: DressWeather = { ...this.dress(), ...(this.seasonal && { umbrella }), ...(o.uniform !== undefined && { staff: true }) };
    const look = o.uniform !== undefined && !o.kind ? generateWorker(o.seed, w, o.origin) : generatePerson(o.seed, w, o.kind, o.origin, o.occasion);
    this.adjust?.(look, o.seed);
    if (o.uniform !== undefined) {
      const pal = look.palette, top = pal[PART.TOP];
      pal[PART.TOP] = o.uniform;
      if (pal[PART.SLEEVE] === top) pal[PART.SLEEVE] = o.uniform;
      look.wear = undefined;
      return look;
    }
    return this.varied || this.seasonal ? distinguishNeighbours(look, x, z, self ? this.list.filter((q) => q !== self) : this.list) : look;
  }

  private redress(dt: number): void {
    const w = this.dress();
    this.wardrobeT = Math.min(this.wardrobeT - dt, w.jumped ? 0.2 : Infinity);
    if (this.wardrobeT > 0) return;
    this.wardrobeT = 1;
    if (!this.list.some((p) => needsRedress(p.worn, w))) return;
    const unseen = outOfView(this.people.view);
    for (const p of this.list) {
      if (!needsRedress(p.worn, w) || !(w.jumped || unseen(p.x, p.y, p.z))) continue;
      p.look = this.lookOf(p.from, p.x, p.z, p.umbrella, p);
      p.worn = wornFor(w);
      p.stride = strideOf(p.look.arch, p.look.scale);
      const held = p.held;
      if (held) held.height = p.look.height;
      this.people.setLook(p.id, p.look);
    }
  }

  spawn(o: SpawnOpts): PlacedPerson {
    const child = (o.kind ?? BODIES[bodyOf(o.seed)].kind) === 'child', umbrella = this.carry && !o.sheltered && !child && mix(o.seed, 0x51f15e) < UMBRELLA_SHARE
      && !this.list.some((q) => q.umbrella && Math.hypot(q.x - o.x, q.z - o.z) < UMBRELLA_GAP);
    const look = this.lookOf(o, o.x, o.z, umbrella);
    let y = o.y ?? this.ground(o.x, o.z);
    const sit = seatHeight(PIVOTS, look.body, look.scale);
    // vleže nemá chodidla na zemi, počátek smí být i pod ní
    if (o.seat !== undefined) y += o.lie !== undefined ? o.seat - sit : seatedY(o.seat, sit);
    const h = o.heading ?? 0, state = o.state ?? (o.lie !== undefined ? STATE.LIE : o.seat !== undefined ? STATE.SIT : STATE.STAND);
    const id = this.people.add(look, o.x, y, o.z, h, state);
    if (o.lie !== undefined) this.people.setGait(id, 0, o.lie);
    const p: PlacedPerson = {
      id, seed: o.seed, look, x: o.x, y, z: o.z, heading: h, state, target: null, route: null, routeIdx: 0, pause: 0,
      arrive: null, tag: o.tag ?? 0, timer: null, phase: 0, stride: strideOf(look.arch, look.scale), shown: h,
      from: { seed: o.seed, kind: o.kind, uniform: o.uniform, origin: o.origin, occasion: o.occasion }, worn: wornFor(this.dress()), umbrella,
      grounded: o.y === undefined && o.seat === undefined,
    };
    if (this.carry) this.people.props.set(id, p.held = { seed: o.seed, height: look.height, umbrella, phone: false, pose: null });
    if (state === STATE.WAIT) this.people.setState(id, this.waiting(p, state), 0);
    this.list.push(p);
    return p;
  }

  /** dojde k bodu rychlostí `speed` (m/s); po příchodu stav `then`, případně natočení `heading` */
  walkTo(p: PlacedPerson, x: number, z: number, speed = 1.3, then: PersonState = STATE.STAND, heading?: number, heightAt?: (x: number, z: number) => number): void {
    p.target = { x, z, speed, then, heading, heightAt };
    p.grounded = !heightAt;
    this.setState(p, STATE.WALK);
  }

  /** přenese stojící postavu jinam (připravený vystupující do dveří) */
  place(p: PlacedPerson, x: number, z: number): void {
    p.x = x; p.z = z; p.y = this.ground(x, z); p.grounded = true;
    this.people.setTransform(p.id, x, p.y, z, p.shown);
  }

  /** posune postavu svisle (sedadlo pod ní se dorovnalo na nakreslený povrch) */
  raise(p: PlacedPerson, by: number): void {
    p.y += by;
    this.people.setTransform(p.id, p.x, p.y, p.z, p.shown);
  }

  private restand(dt: number): void {
    if (this.ground === flat || (this.standT -= dt) > 0) return;
    this.standT = RESTAND;
    for (const p of this.list) {
      if (!p.grounded || p.target) continue;
      const by = this.ground(p.x, p.z) - p.y;
      if (Math.abs(by) > 1e-3) this.raise(p, by);
    }
  }

  /** krok na místo, které určuje vlastník skupiny (lidé za průvodcem); krok drží ujetou dráhu, bez pohybu stojí */
  follow(p: PlacedPerson, x: number, z: number, heading: number, walking: boolean): void {
    const step = Math.hypot(x - p.x, z - p.z);
    p.heading = heading;
    this.setState(p, walking ? STATE.WALK : STATE.STAND);
    if (step > 0) {
      p.x = x; p.z = z; p.y = this.ground(x, z); p.grounded = true;
      p.phase = advancePhase(p.phase, step, p.look.height, p.stride);
      this.people.setTransform(p.id, x, p.y, z, p.shown);
    }
    this.people.setGait(p.id, p.phase, walking ? 1 : 0);
  }

  /** chodí dokola po bodech trasy s pauzou `pause` s na každém (stání) */
  setRoute(p: PlacedPerson, pts: { x: number; z: number }[], speed = 1.1, pause = 4): void {
    p.route = { pts, speed, pause };
    p.routeIdx = 0;
    p.pause = 0;
    p.arrive = (q) => {
      q.pause = pause * (0.6 + ((q.seed >>> 3) % 9) / 10);
      q.routeIdx = (q.routeIdx + 1) % pts.length;
      return false;
    };
    const pt = pts[0];
    this.walkTo(p, pt.x, pt.z, speed);
  }

  /** akce za `delay` s (postava mezitím dělá, co dělala) */
  after(p: PlacedPerson, delay: number, then: () => void): void {
    p.timer = { t: delay, then };
  }

  setState(p: PlacedPerson, state: PersonState): void {
    if (p.state === state) return;
    p.state = state;
    this.people.setState(p.id, this.waiting(p, state));
  }

  /** póza čekajícího podle semínka, nikdy stejná jako u nejbližších; ostatní stavy se nemění */
  private waiting(p: PlacedPerson, state: PersonState): PersonState {
    const held = p.held;
    if (state !== STATE.WAIT) { if (held) { held.pose = null; held.phone = false; } return state; }
    const child = BODIES[p.look.body].kind === 'child', near = this.list.filter((q) => q !== p && q.state === STATE.WAIT && Math.hypot(q.x - p.x, q.z - p.z) < NEAR);
    const phones = near.some((q) => q.held?.phone);
    if (held) held.phone = !child && !phones && mix(p.seed, 0x7e1e) < PHONE_SHARE;
    let pose: PersonState = STATE.WAIT;
    if (!held?.phone) {
      const all: PersonState[] = child ? [STATE.STAND, STATE.WAIT] : [STATE.STAND, STATE.WAIT, STATE.FOLDED], first = Math.floor(mix(p.seed, 0x3a7) * all.length);
      const taken = new Set(near.filter((q) => !q.held?.phone).map((q) => q.pose));
      pose = all[first];
      for (let i = 0; i < all.length && taken.has(pose); i++) pose = all[(first + i) % all.length];
    }
    if (held) held.pose = pose;
    return p.pose = pose;
  }

  remove(p: PlacedPerson): void {
    const i = this.list.indexOf(p);
    if (i < 0) return;
    this.people.remove(p.id);
    this.list[i] = this.list[this.list.length - 1];
    this.list.pop();
  }

  clear(): void {
    for (const p of this.list) this.people.remove(p.id);
    this.list.length = 0;
  }

  /** pohyb chodících postav a zápis do vykreslovače (jednou za snímek před `PeopleRenderer.update`) */
  update(dt: number): void {
    if (this.seasonal && this.list.length) this.redress(dt);
    this.restand(dt);
    const people = this.people, turn = Math.min(1, dt * TURN_RATE);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.timer) {
        p.timer.t -= dt;
        if (p.timer.t <= 0) {
          const fn = p.timer.then;
          p.timer = null;
          fn();
          if (this.list[i] !== p) continue;
        }
      }
      if (p.pause > 0) {
        p.pause -= dt;
        if (p.pause <= 0 && p.route) { const r = p.route, pt = r.pts[p.routeIdx]; this.walkTo(p, pt.x, pt.z, r.speed); }
        continue;
      }
      const t = p.target;
      if (!t) {
        if (Math.abs(wrapPi(p.heading - p.shown)) > 1e-3) {
          p.shown += wrapPi(p.heading - p.shown) * turn;
          people.setTransform(p.id, p.x, p.y, p.z, p.shown);
        }
        continue;
      }
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
      const step = Math.min(d, t.speed * dt);
      if (d > 1e-6) {
        p.x += (dx / d) * step; p.z += (dz / d) * step;
        p.heading = Math.atan2(dx, dz);
      }
      const heightAt = t.heightAt ?? this.ground;
      p.y = heightAt(p.x, p.z);
      p.phase = advancePhase(p.phase, step, p.look.height, p.stride * gaitStride(p.state));
      p.shown += wrapPi(p.heading - p.shown) * turn;
      people.setTransform(p.id, p.x, p.y, p.z, p.shown);
      people.setGait(p.id, p.phase, 1);
      if (d - step > ARRIVE) continue;
      // příchod: dorovnat na cíl (poslední krok kratší než práh)
      p.x = t.x; p.z = t.z; p.y = heightAt(p.x, p.z);
      people.setTransform(p.id, p.x, p.y, p.z, p.shown);
      p.target = null;
      people.setGait(p.id, p.phase, 0);
      if (t.heading !== undefined) p.heading = t.heading;
      if (p.arrive) {
        if (p.arrive(p) === true) { this.remove(p); continue; }
        if (p.target) continue;
      }
      this.setState(p, p.route && p.pause > 0 ? STATE.STAND : t.then);
    }
  }
}
