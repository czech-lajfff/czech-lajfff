// Stav postav pro vykreslovač (C1b #63): data podle id instance, hustý seznam aktivních postav, LOD podle 3D
// vzdálenosti ke kameře s hysterezí, výběr vrhačů stínu, viditelnost do dohledu, fáze klidových stavů a prolnutí
// stavů. Čistá logika bez three.js (unit testy v tests/unit/people.test.ts); `PeopleRenderer` z ní zapisuje
// BatchedMesh a datové textury.
import type { CounterSpot } from './ultra/ultraCounter';
import type { CrewSeat } from './ultra/ultraCrew';
import type { RiderHabit } from './ultra/ultraRiders';
import type { SitStyle } from './ultra/ultraPedPose';
import type { StandGrip } from '../vehicles/ultra/standGrip';
import { IDLE_RATE, LINK, STATE, isGait, selectLod, selectShadowCasters } from './rig';

export interface PeopleLodConfig {
  /** prahy LOD0 → LOD1 → LOD2 (3D vzdálenost kamery od pasu postavy, m) */
  lodDist: readonly number[];
  /** hystereze prahů LOD a dohledu (m) */
  hyst: number;
  /** nejvýš tolik nejbližších postav v LOD0 (ostatní spadnou do LOD1) */
  maxLod0: number;
  /** za touto vzdáleností postava nevrhá stín (= hranice LOD1) */
  shadowDist: number;
  /** nejvýš tolik nejbližších postav vrhá stín */
  maxShadow: number;
  /** do této vzdálenosti vrhá stín geometrie LOD1, dál LOD2 (texel stínové mapy má 9 cm, obrys se neliší) */
  shadowDetailDist: number;
  /** dohled: dál se postava nekreslí */
  maxDist: number;
}

/** Detailní tvář a švy držíme jen nablízko (LOD0 do 12 m); dál zůstává síť LOD1/LOD2 beze změny. */
export const PEOPLE_LOD: PeopleLodConfig = { lodDist: [12, 60], hyst: 2, maxLod0: 24, shadowDist: 60, maxShadow: 64, shadowDetailDist: 20, maxDist: 300 };

/** výchozí doba prolnutí stavů (s) */
export const STATE_FADE = 0.3;

const TAU = Math.PI * 2;

/** kódy `LINK` dvojice podle výšky ramen (m); `side` = ruka prvního, druhý podává opačnou */
export function linkCodes(a: number, b: number, side: 'left' | 'right'): [number, number] {
  const left = side === 'left', aHigh = a < b * 0.8, bHigh = b < a * 0.8;
  const l = (high: boolean) => (high ? LINK.L_HIGH : LINK.L_LOW), r = (high: boolean) => (high ? LINK.R_HIGH : LINK.R_LOW);
  return left ? [l(aHigh), r(bHigh)] : [r(aHigh), l(bHigh)];
}

export class PeopleSlots {
  readonly cfg: PeopleLodConfig;
  /** kapacita (počet id) */
  cap = 0;
  // --- podle id instance ---
  active = new Uint8Array(0);
  arch = new Uint16Array(0);
  x = new Float32Array(0);
  y = new Float32Array(0);
  z = new Float32Array(0);
  heading = new Float32Array(0);
  scale = new Float32Array(0);
  /** fáze kroku (chůze, běh, zapisuje volající) nebo čas stavu (ostatní stavy, posouvá `step`) */
  phase = new Float32Array(0);
  amp = new Float32Array(0);
  stopAmp = new Float32Array(0);
  slope = new Float32Array(0);
  state = new Uint8Array(0);
  prev = new Uint8Array(0);
  /** prolnutí z `prev` do `state` 0–1 */
  blend = new Float32Array(0);
  /** rychlost prolnutí (1/s) */
  blendRate = new Float32Array(0);
  /** 1 = pravá ruka drží předmět (deštník; `HOLD_ANGLES`) */
  hold = new Uint8Array(0);
  /** kam už pravá ruka drženou věc spustila: 0 nahoře, 1 podél těla, -1 u tašky na boku; jednoduchá postava paži v půlce pustí naráz */
  lower = new Float32Array(0);
  /** co nese v ruce podél těla: 0 nic, 1 v levé, 2 v pravé; v Ultra kolem toho sevře prsty */
  grip = new Uint8Array(0);
  /** světlo kabiny vozu, ve kterém postava jede (0 = venku nebo zhasnuto); jen Ultra */
  cabin = new Float32Array(0);
  /** 1 = jede uvnitř vozu MHD, 2 = ve stejném voze jako hráč */
  aboard = new Uint8Array(0);
  /** sklon stehen jednoduché postavy sedící ve voze (`seatLegs`), 0 = obyčejný sed */
  legs = new Float32Array(0);
  /** 1 = připravuje se mimo dohled (vystoupí až za chvíli): nekreslí se, podrobná podoba se ale už sestaví */
  hidden = new Uint8Array(0);
  /** plnost u kamery 0–1 (`nearFade.ts`), 1 = celá postava */
  near = new Float32Array(0);
  /** plnost při objevení a zmizení 0–1 (`appear.ts`), 1 = celá postava; na rozdíl od `near` mizí i stín */
  show = new Float32Array(0);
  /** kdo má v každé vzdálenosti jen nejhrubší model, bez stínu a bez podoby Ultra */
  readonly distant = new Set<number>();
  /** kdo se u kamery nerozplývá: hráč s ním právě mluví */
  readonly whole = new Set<number>();
  /** držení za ruku (`LINK`) a id druhého */
  link = new Uint8Array(0);
  readonly partner = new Map<number, number>();
  /** kdo se na koho dívá (jen podrobná podoba v Ultra) */
  readonly gaze = new Map<number, number>();
  /** na jaký bod světa se dívá, když ne na postavu (`lookAtPoint`) */
  readonly gazeAt = new Map<number, { x: number; y: number; z: number }>();
  /** prodavači u pultu (jen podrobná podoba v Ultra) */
  readonly counters = new Map<number, CounterSpot>();
  /** místa posádek ve vozidlech (jen podrobná podoba v Ultra) */
  readonly crews = new Map<number, CrewSeat>();
  /** co sedící dělá s rukama (jen podrobná podoba v Ultra) */
  readonly habits = new Map<number, RiderHabit>();
  /** náklon celého těla do zatáčky (rad, kladně doleva), bruslaři */
  readonly banks = new Map<number, number>();
  readonly seatPitch = new Map<number, number>();
  /** čeho se drží, kdo ve voze stojí (jen podrobná podoba v Ultra) */
  readonly grips = new Map<number, StandGrip>();
  /** jak sedí: opřený, s nohou přes nohu (jen podrobná podoba v Ultra) */
  readonly sits = new Map<number, SitStyle>();
  /** kdo sedí v autě: nešlape po zemi, i když sedí nízko */
  readonly riders = new Set<number>();
  /** kdo stín nevrhá (prodavač pod střechou stánku) */
  readonly shadowless = new Set<number>();
  /** kratší hranice stínu z LOD1 než `shadowDetailDist` (plné náměstí), jinak bez omezení (m) */
  shadowDetail = Infinity;
  /** index v hustém seznamu, −1 = volné id */
  slot = new Int32Array(0);
  // --- hustý seznam (index 0…n−1) ---
  n = 0;
  ids = new Int32Array(0);
  dist = new Float32Array(0);
  /** úroveň LOD 0–2 (255 = nová postava, bez hystereze) */
  lod = new Uint8Array(0);
  /** 1 = vrhá stín */
  caster = new Uint8Array(0);
  /** 1 = v dohledu */
  visible = new Uint8Array(0);
  /** vzdálenost pro výběr úrovně, stínu a podoby Ultra: jako `dist`, jen `distant` jsou vždy daleko */
  rank = this.dist;
  /** `rank` pro výběr vrhačů stínu bez `shadowless` */
  private casting = new Float32Array(0);
  private far = new Float32Array(0);

  constructor(capacity = 64, cfg: Partial<PeopleLodConfig> = {}) {
    this.cfg = { ...PEOPLE_LOD, ...cfg };
    this.grow(capacity);
  }

  /** zvětší pole na kapacitu `cap` (data zůstanou) */
  grow(cap: number): void {
    if (cap <= this.cap) return;
    const g = <T extends Float32Array | Uint8Array | Uint16Array | Int32Array>(a: T, fill?: number): T => {
      const b = new (a.constructor as new (n: number) => T)(cap);
      if (fill !== undefined) b.fill(fill);
      b.set(a);
      return b;
    };
    this.active = g(this.active); this.arch = g(this.arch);
    this.x = g(this.x); this.y = g(this.y); this.z = g(this.z); this.heading = g(this.heading); this.scale = g(this.scale);
    this.phase = g(this.phase); this.amp = g(this.amp); this.stopAmp = g(this.stopAmp); this.slope = g(this.slope); this.state = g(this.state); this.prev = g(this.prev);
    this.blend = g(this.blend); this.legs = g(this.legs); this.blendRate = g(this.blendRate); this.hold = g(this.hold); this.lower = g(this.lower); this.grip = g(this.grip); this.cabin = g(this.cabin); this.aboard = g(this.aboard); this.near = g(this.near, 1); this.show = g(this.show, 1); this.hidden = g(this.hidden); this.link = g(this.link); this.slot = g(this.slot, -1);
    this.ids = g(this.ids); this.dist = g(this.dist); this.lod = g(this.lod); this.caster = g(this.caster); this.visible = g(this.visible);
    this.cap = cap;
  }

  /** obsadí id (volající ho dostal od BatchedMesh.addInstance) */
  add(id: number, arch: number, scale: number, state: number = STATE.STAND): void {
    if (id >= this.cap) this.grow(Math.max(id + 1, this.cap * 2));
    if (this.active[id]) throw new Error(`postava ${id} už existuje`);
    this.active[id] = 1;
    this.arch[id] = arch; this.scale[id] = scale;
    this.x[id] = this.y[id] = this.z[id] = this.heading[id] = 0;
    this.phase[id] = 0; this.amp[id] = this.stopAmp[id] = this.slope[id] = 0;
    this.state[id] = this.prev[id] = state;
    this.blend[id] = 1; this.blendRate[id] = this.legs[id] = 0; this.hold[id] = this.grip[id] = this.lower[id] = 0; this.cabin[id] = this.aboard[id] = 0; this.near[id] = this.show[id] = 1; this.link[id] = this.hidden[id] = 0;
    const i = this.n++;
    this.slot[id] = i;
    this.ids[i] = id;
    this.dist[i] = 0; this.lod[i] = 255; this.caster[i] = 0; this.visible[i] = 0;
  }

  /** uvolní id; poslední postava hustého seznamu se přesune na jeho místo (i se svou úrovní LOD) */
  remove(id: number): void {
    const i = this.slot[id];
    if (i < 0 || !this.active[id]) return;
    const last = --this.n, lid = this.ids[last];
    if (i !== last) {
      this.ids[i] = lid; this.slot[lid] = i;
      this.dist[i] = this.dist[last]; this.lod[i] = this.lod[last]; this.caster[i] = this.caster[last]; this.visible[i] = this.visible[last];
    }
    this.unlink(id);
    this.gaze.delete(id); this.gazeAt.delete(id); this.whole.delete(id); this.distant.delete(id);
    for (const [who, whom] of this.gaze) if (whom === id) this.gaze.delete(who);
    this.crews.delete(id); this.riders.delete(id); this.shadowless.delete(id);
    this.slot[id] = -1;
    this.active[id] = 0;
    this.counters.delete(id);
    this.habits.delete(id); this.grips.delete(id);
    this.banks.delete(id); this.seatPitch.delete(id);
    this.sits.delete(id);
  }

  /** změna stavu s prolnutím za `fade` s (0 = hned); prolnutí, které ještě běží, začne znovu od nového stavu */
  setState(id: number, state: number, fade = STATE_FADE): void {
    if (this.state[id] === state) return;
    // PedRender po zastavení vynuluje nový krok, předchozí ale ještě dobíhá.
    this.stopAmp[id] = (state === STATE.STAND || state === STATE.WAIT) && isGait(this.state[id]) ? this.amp[id] : 0;
    this.prev[id] = this.state[id];
    this.state[id] = state;
    if (fade > 0) { this.blend[id] = 0; this.blendRate[id] = 1 / fade; } else this.blend[id] = 1;
  }

  /** `a` drží `side` rukou ruku `b`, který jde vedle; kdo má rameno o dost níž, zvedne ruku nahoru */
  join(a: number, b: number, side: 'left' | 'right', shoulder: (id: number) => number): void {
    this.unlink(a); this.unlink(b);
    const [la, lb] = linkCodes(shoulder(a), shoulder(b), side);
    this.link[a] = la; this.link[b] = lb;
    this.partner.set(a, b); this.partner.set(b, a);
  }

  /** pustí ruku oběma */
  unlink(id: number): void {
    const other = this.partner.get(id);
    this.link[id] = 0; this.partner.delete(id);
    if (other !== undefined) { this.link[other] = 0; this.partner.delete(other); }
  }

  /**
   * Snímek: fáze klidových stavů a prolnutí (o `dt`), vzdálenost ke kameře (cx, cy, cz), LOD s hysterezí, vrhače
   * stínu (jen postavy v dohledu) a viditelnost.
   */
  step(dt: number, cx: number, cy: number, cz: number): void {
    const cfg = this.cfg, n = this.n, ids = this.ids, dist = this.dist, vis = this.visible;
    const far = cfg.maxDist, farOut = cfg.maxDist + cfg.hyst;
    for (let i = 0; i < n; i++) {
      const id = ids[i], st = this.state[id];
      if (!isGait(st)) {
        const p = this.phase[id] + dt * IDLE_RATE[st];
        this.phase[id] = p >= TAU ? p % TAU : p;
      }
      if (this.blend[id] < 1) this.blend[id] = Math.min(1, this.blend[id] + dt * this.blendRate[id]);
      const d = Math.hypot(this.x[id] - cx, this.y[id] + this.scale[id] - cy, this.z[id] - cz);
      dist[i] = d;
      vis[i] = !this.hidden[id] && d < (vis[i] ? farOut : far) ? 1 : 0;
    }
    if (this.distant.size) {
      if (this.far.length < this.cap) this.far = new Float32Array(this.cap);
      this.rank = this.far;
      for (let i = 0; i < n; i++) this.far[i] = this.distant.has(ids[i]) ? 1e9 : dist[i];
    } else this.rank = dist;
    selectLod(this.rank, n, this.lod, cfg.lodDist, cfg.hyst, cfg.maxLod0);
    // kdo stín nevrhá, nesmí ubrat místo ostatním: vyřadí se už před výběrem
    let cast = this.rank;
    if (this.shadowless.size) {
      if (this.casting.length < this.cap) this.casting = new Float32Array(this.cap);
      cast = this.casting;
      for (let i = 0; i < n; i++) cast[i] = this.shadowless.has(ids[i]) ? 1e9 : this.rank[i];
    }
    selectShadowCasters(cast, n, cfg.shadowDist, cfg.maxShadow, this.caster);
  }

  /** úroveň geometrie, kterou vrhač na pozici `i` seznamu kreslí do stínové mapy */
  shadowLod(i: number): number { return this.dist[i] < Math.min(this.cfg.shadowDetailDist, this.shadowDetail) ? 1 : 2; }
  /** úroveň LOD postavy (255 před prvním `step`) */
  lodOf(id: number): number { return this.slot[id] < 0 ? 255 : this.lod[this.slot[id]]; }
  isCaster(id: number): boolean { return this.slot[id] >= 0 && this.caster[this.slot[id]] === 1; }
  isVisible(id: number): boolean { return this.slot[id] >= 0 && this.visible[this.slot[id]] === 1; }
}
