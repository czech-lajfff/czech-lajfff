// Nejbližší chodci v podobě Ultra. `PeopleRenderer` dál drží všechny lidi, vybírá úrovně detailu a kreslí ty vzdálené;
// tady dostane pár nejbližších podrobnou postavu na vlastní kostře. Výměna: podrobná postava se během čtvrt sekundy
// objeví přes jednodušší, ta pak zmizí, a při vzdálení obráceně. Póza vychází ze stejných stavů (ultraPedPose.ts).
import * as THREE from 'three';
import { tradeGear } from '../workwear';
import { retryDelay } from '../../world/tileRetry';
import { BONE, newPose, type AvatarDims } from '../../player/avatarPose';
import { horsePose } from '../../player/horsePose';
import { bodyDims, makeBones, restJoints } from '../../player/avatarRig';
import { ARCHETYPES, BODIES, CUT, LINK_HAND, PIVOTS, STRIDE } from '../archetypes';
import type { Wear } from '../wear';
import type { BodyBall, NearView } from '../nearFade';
import type { PeopleSlots } from '../peopleSlots';
import { BLADE, isGait, PART, seatHeight, STATE } from '../rig';
export { personFeatures } from '../features';
import { UltraFigure } from './UltraFigure';
import { personFeatures } from '../features';
import type { UltraGear } from './ultraGearLook';
import { CounterWork } from './ultraCounter';
import { CrewWork } from './ultraCrew';
import { holdOn, metroGrip, riderHabit, RiderHands, type RiderHabit, type RiderPole } from './ultraRiders';
import type { GroundProbe } from './ultraMotion';
import { hurryUp, paced, turn } from './ultraPace';
import { SHADE_FAR, SHADE_NEAR } from './ultraShade';
import { aimHand, curlHand, reachArm } from './ultraReach';
import { seatedY } from '../seatBack';
import { cabinStyle, gaitPhase, gazeTo, lying, pedPose, seated, seatRest, benchRest, SEAT_BACKS, SEAT_HIP, sporting, stepArm, type HeldArm, type SeatRest, type SitStyle } from './ultraPedPose';

/** nejvýš tolik podrobných chodců a do jaké vzdálenosti od kamery (m); zpět na jednoduchou podobu o kus dál */
export const ULTRA_CROWD = { max: 24, enter: 30, leave: 33, fade: 0.25, /** takhle blízko před kamerou je v davu podrobný každý, až do `closeMax` lidí */ close: 10, closeMax: 48 };
/** kolik postav se smí načítat souběžně, běžně a po příchodu na nové místo */
const LOADS = 6, LOADS_RUSH = 24;
/** pořadí přípravy společného stínu: poslední */
const SHADE_ORDER = Number.MAX_SAFE_INTEGER;
/** čas snímku na další sestavené postavy po té první (ms), běžně a chvíli po příchodu na nové místo */
const BUILD_MS = 3, BUILD_RUSH_MS = 10;
/** skok kamery (m), který znamená nové místo, a jak dlouho se pak spěchá (s) */
const JUMP = 25, RUSH = 0.8;
/** předstih: kdo se přibližuje, řadí se podle místa, kde bude za `LEAD` s, nejvýš o `LEAD_MAX` m blíž */
const LEAD = 0.8, LEAD_MAX = 6;
/** cestující za sklem cizího vozu dostanou místa až po lidech venku a tolik navíc (jen v davu s navýšením `closeMax`) */
const GLASS = 8;
/** takhle blízko před kamerou (m) je podrobný i každý cestující za sklem, dřív než lidé venku; celkem nejvýš `closeMax` lidí */
const GLASS_CLOSE = 6;
interface CrowdLimit { max: number; enter: number; leave: number; close?: number; closeMax?: number }

/** v jednom voze s hráčem jsou podrobní všichni, dokud se vejdou do `max`; lidé venku mají navíc aspoň `outside` míst */
const ABOARD = { max: 44, outside: 8 };
/** Koho kreslit podrobně: nejbližší do `enter`, stávající vydrží do `leave`; koho kamera nevidí, má nižší přednost. */
export function selectUltra(ids: ArrayLike<number>, dist: ArrayLike<number>, behind: (i: number) => boolean, n: number, has: (id: number) => boolean, cfg: CrowdLimit = ULTRA_CROWD, /** jede v jednom voze s hráčem */ beside: (id: number) => boolean = () => false, /** o kolik blíž se postava řadí, protože se přibližuje (m) */ lead: (id: number) => number = () => 0, /** jede v cizím voze */ glazed: (id: number) => boolean = () => false): number[] {
  const list: { id: number; d: number; close: boolean; glass: boolean; pane: boolean }[] = [];
  let own = 0;
  for (let i = 0; i < n; i++) {
    const id = ids[i], old = has(id), d = dist[i] - lead(id), back = behind(i);
    if (d >= (old ? cfg.leave : cfg.enter)) continue;
    // stávající má náskok, aby se dva stejně vzdálení lidé nestřídali
    const near = beside(id);
    if (near) own++;
    list.push({ id, glass: glazed(id), d: d + (back ? 6 : 0) - (old ? 1.5 : 0) - (near ? 100 : 0), close: !back && dist[i] < (cfg.close ?? 0), pane: !back && glazed(id) && dist[i] < (old ? GLASS_CLOSE + 0.5 : GLASS_CLOSE) });
  }
  // lidé ve voze jsou v seznamu první; místa pro ty za oknem jim nevezmou ani v plném voze
  list.sort((p, q) => p.d - q.d);
  const inside = Math.min(own, ABOARD.max);
  if (!own) {
    // tramvaj u kamery je podrobná celá, dál nevezme plná tramvaj místa těm, kdo z ní vystupují nebo stojí na zastávce
    const top = cfg.closeMax ?? cfg.max, pane = cfg.closeMax ? list.filter((p) => p.pane).slice(0, top) : [];
    const out = list.filter((p) => !p.glass).filter((p, i) => i < cfg.max || p.close && i < top).slice(0, top - pane.length), most = cfg.max + (cfg.closeMax ? GLASS : 0);
    return [...pane, ...out, ...list.filter((p) => p.glass && !pane.includes(p)).slice(0, Math.max(0, most - out.length - pane.length))].map((p) => p.id);
  }
  return [...list.slice(0, inside), ...list.slice(own, own + Math.max(ABOARD.outside, cfg.max - inside))].map((p) => p.id);
}

/** střihy, ve kterých nejde dát nohu přes nohu */
const LONG: ReadonlySet<number> = new Set([CUT.SKIRT, CUT.COAT, CUT.COAT_WINTER, CUT.COAT_CAP, CUT.SKIRT_WITCH, CUT.COAT_MITRE, CUT.COAT_HORNS, CUT.SKIRT_HALO]);

interface Person {
  id: number; root: THREE.Group; tilt: THREE.Group; bones: THREE.Bone[]; dims: AvatarDims; body: number;
  figure: UltraFigure | null; castle: boolean; alive: boolean; fade: number; wanted: boolean;
  x: number; z: number; phase: number; cycle: number; speed: number; time: number;
  /** tak daleko, že stín vrhá jednoduchá postava */
  far: boolean;
  /** klidová výška kyčelních kloubů pod pánví; odlehčená noha o kousek klesne */
  thighY?: number;
  /** práce u pultu (prodavač) */
  work?: CounterWork;
  /** místo ve vozidle (řidič, spolujezdec) */
  crew?: CrewWork;
  /** ruce cestujícího ve voze MHD nebo sedícího venku */
  rider?: RiderHands;
  /** klidové polohy kloubů (jen kdo přišel ke kameře) */
  rest?: [number, number, number][];
  /** stálé číslo osoby podle vzhledu */
  seed: number;
  /** připravená mimo dohled: po odkrytí se ukáže hned celá */
  held: boolean;
  /** o kolik nad výškou z kolizí postava stojí (vozovka leží pár cm nad terénem); NaN = ještě se neměřilo */
  lift: number;
  /** paže s deštníkem, telefonem nebo zásilkou */
  arm: HeldArm;
  ground: GroundProbe;
}

const spot = new THREE.Vector3(), out = newPose(), reins = newPose(), m = new THREE.Matrix4(), forward = new THREE.Vector3(), eye = new THREE.Vector3();
/** prsty ležícího jsou natažené víc než ve volné ruce, ta je v klidu pokrčená */
const LYING_GRIP = -0.35;
/** plavec má ruku plochou */
const SWIM_GRIP = -0.5;
const grip = new THREE.Vector3(), palm = [new THREE.Vector3(), new THREE.Vector3()], fingers = new THREE.Vector3(), facing = new THREE.Vector3(), qHand = new THREE.Quaternion();
/** výška očí těl ve stoji a vsedě (m) */
const EYES = BODIES.map((_, body) => { const d = bodyDims(body), y = d.chinY + 0.07 * d.height; return [y, y - d.hipY + d.kneeY]; });
const wrap = (p: number) => p - Math.PI * 2 * Math.round(p / (Math.PI * 2));

const stance = [0, 0, 0, 0];

export class UltraCrowd {
  readonly group = new THREE.Group();
  private people = new Map<number, Person>();
  private building = 0;
  /** sestavení postav, na která se čeká; dělá je `update` po troškách */
  private builds: { p: Person; go: () => void; skip: () => void }[] = [];
  /** hotové postavy s přeloženými shadery: každý snímek se poprvé nakreslí jen jedna */
  private shows: { p: Person; go: () => void }[] = [];
  private buildMs = 0;
  /** aspoň jedna postava se načetla: další se smějí načítat souběžně */
  private proven = false;
  private rush = RUSH;
  private readonly lastEye = new THREE.Vector3(NaN);
  /** vzdálenost v minulém snímku a vyhlazená rychlost přibližování (m/s) podle id */
  private lastDist = new Float32Array(0);
  private closing = new Float32Array(0);
  /** neúspěšná stažení v řadě a čas dalšího pokusu (ms), společné pro celý dav */
  private fails = 0;
  private retryAt = 0;
  /** komu se data nestáhla: po prodlevě mají přednost ostatní, aby je jeden chybějící soubor nezdržoval */
  private failed = new Set<number>();
  ground: GroundProbe | null = null;
  /** přeloží shadery nové postavy na pozadí, než se poprvé vykreslí (jinak by nový druh oděvu zdržel snímek) */
  prepare: ((o: THREE.Object3D) => Promise<unknown>) | null = null;
  /** dav jsou cestující ve voze s těmito tyčemi: ruce mají na stehnech, na věcech nebo na tyči */
  riders: readonly RiderPole[] | null = null;

  constructor(private readonly slots: PeopleSlots, private readonly paletteOf: (id: number) => number[], private readonly gearOf: (id: number) => UltraGear | undefined = () => undefined, private readonly limit: CrowdLimit = ULTRA_CROWD, /** barvy, ze kterých se losují osobní rysy (před ztlumením) */ private readonly sourceOf: (id: number) => readonly number[] = paletteOf, private readonly wearOf: (id: number) => Wear | undefined = () => undefined, private readonly stanceOf: (id: number, out: number[]) => number[] = (_, out) => out) { this.group.name = 'people-ultra'; }

  get size(): number { return this.people.size; }
  /** jednodušší postavu teď zakrývá podrobná */
  covers(id: number): boolean { return (this.people.get(id)?.fade ?? 0) >= 1; }

  /** posune `out` (dlaň jednoduché postavy ve světě) do dlaně podrobné, je-li vidět; věc v ruce pak nevisí vedle ní */
  toGrip(id: number, left: boolean, out: THREE.Vector3, reach = 0.2): void {
    const p = this.people.get(id), s = this.slots;
    if (!p?.figure || !p.fade) return;
    p.figure.gripPoint(left ? 0 : 1, p.root, grip).multiplyScalar(s.scale[id]);
    const c = Math.cos(s.heading[id]), n = Math.sin(s.heading[id]);
    grip.set(s.x[id] + c * grip.x + n * grip.z, s.y[id] + grip.y, s.z[id] + c * grip.z - n * grip.x);
    // poloha je z minulého snímku: při změně pózy (zvedá deštník) platí jednoduchá postava
    if (grip.distanceToSquared(out) < reach * reach) out.lerp(grip, p.fade);
  }

  /** po `PeopleSlots.step`; `visible` = postava je v dohledu */
  update(dt: number, camera: THREE.Camera): void {
    this.approach(dt, camera);
    const want = this.choose(camera);
    for (const p of this.people.values()) p.wanted = false;
    const fresh: number[] = [];
    for (const id of want) {
      const p = this.people.get(id);
      if (p) p.wanted = true; else fresh.push(id);
    }
    // `want` je seřazené od nejdůležitějšího; dokud se nic nenačetlo (nebo vypadla síť), zkouší se jen jedna postava
    if (fresh.length && performance.now() >= this.retryAt) {
      const loads = !this.proven || this.fails ? 1 : this.rush > 0 ? LOADS_RUSH : LOADS;
      if (this.failed.size) fresh.sort((a, b) => +this.failed.has(a) - +this.failed.has(b));
      for (const id of fresh) { if (this.building >= loads) break; void this.create(id); }
    }
    // spěchá se i dokud je blízko kamery někdo hranatý
    hurryUp(this.rush > 0 || this.building > 0 && want.some((id) => this.lastDist[id] < ULTRA_CROWD.close && !this.people.get(id)?.figure && !this.slots.hidden[id]));
    this.work(dt, want);
    for (const p of this.people.values()) {
      if (p.figure && this.slots.hidden[p.id]) { p.held = true; p.fade = 0; p.figure.setFade(0); } else if (p.figure) {
        p.fade = p.held && p.wanted ? 1 : Math.min(1, Math.max(0, p.fade + (p.wanted ? dt : -dt) / ULTRA_CROWD.fade));
        // přenesení ke dveřím není chůze
        if (p.held) { p.x = this.slots.x[p.id]; p.z = this.slots.z[p.id]; p.speed = 0; }
        p.held = false;
        p.figure.setFade(p.fade, this.slots.near[p.id] * this.slots.show[p.id]);
        this.shade(p);
        this.pose(p, dt);
      }
      if (!p.wanted && p.fade <= 0) this.drop(p.id);
    }
  }

  /** rychlost přibližování lidí ke kameře a příchod na nové místo */
  private approach(dt: number, camera: THREE.Camera): void {
    const s = this.slots;
    camera.getWorldPosition(eye);
    const jumped = !(this.lastEye.distanceTo(eye) < JUMP);
    this.lastEye.copy(eye);
    this.rush = jumped ? RUSH : Math.max(0, this.rush - dt);
    if (this.lastDist.length < s.cap) { this.lastDist = new Float32Array(s.cap); this.closing = new Float32Array(s.cap); }
    if (dt <= 0) return;
    for (let i = 0; i < s.n; i++) {
      const id = s.ids[i], v = (this.lastDist[id] - s.dist[i]) / dt;
      // skok (nová postava, přesun) není rychlost
      this.closing[id] = jumped || Math.abs(v) > 30 ? 0 : this.closing[id] + (v - this.closing[id]) * (1 - Math.exp(-4 * dt));
      this.lastDist[id] = s.dist[i];
    }
  }

  /** sestaví a ukáže připravené postavy; aspoň jednu za snímek, další jen když se vejdou do rozpočtu */
  private work(dt: number, want: readonly number[]): void {
    if (!this.shows.length && !this.builds.length) return;
    const rank = new Map(want.map((id, i) => [id, i])), order = (a: { p: Person }, b: { p: Person }) => (rank.get(a.p.id) ?? 1e9) - (rank.get(b.p.id) ?? 1e9);
    this.shows.sort(order); this.builds.sort(order);
    for (const s of this.shows.splice(0, this.rush > 0 ? 4 : 1)) s.go();
    const budget = this.rush > 0 ? BUILD_RUSH_MS : dt < 0.019 ? BUILD_MS : 0, from = performance.now();
    for (let first = true; this.builds.length; first = false) {
      const t = performance.now();
      if (!first && t - from + this.buildMs > budget) break;
      const job = this.builds.shift()!;
      if (!job.p.alive) { job.skip(); continue; }
      job.go();
      this.buildMs += (performance.now() - t - this.buildMs) * (this.buildMs ? 0.2 : 1);
    }
  }

  /** zdálky a při objevení a zmizení vrhá místo podrobné postavy stín jednoduchá (`PeopleRenderer`) */
  private shade(p: Person): void {
    const s = this.slots, i = s.slot[p.id], d = i < 0 ? 0 : s.dist[i];
    p.far = !p.castle && d > (p.far ? SHADE_NEAR : SHADE_FAR);
    p.figure!.cast(!p.far && s.show[p.id] === 1);
  }
  /** stojí podrobná postava tak daleko, že za ni vrhá stín jednoduchá? */
  farShade(id: number): boolean { return this.people.get(id)?.far ?? false; }

  /** plnost u kamery platí hned v tomto snímku */
  setNear(id: number, near: number): void { const p = this.people.get(id); p?.figure?.setFade(p.fade, near); }

  /** mezera mezi podrobnou postavou v právě nastavené póze a blízkou rovinou, `null` = podrobná není */
  nearGap(id: number, view: NearView, balls: readonly BodyBall[]): number | null {
    const p = this.people.get(id);
    if (!p?.figure || p.fade <= 0) return null;
    p.root.updateWorldMatrix(true, true);
    // kamera je v prostoru postav (vůz metra má vlastní soustavu)
    m.copy(this.group.matrixWorld).invert();
    const rest = p.rest ??= restJoints(p.dims), k = this.slots.scale[id];
    let gap = Infinity;
    for (const b of balls) {
      const j = rest[b.bone];
      spot.set(b.x - j[0], b.y - j[1], b.z - j[2]).applyMatrix4(p.bones[b.bone].matrixWorld).applyMatrix4(m);
      gap = Math.min(gap, view.gap(spot.x, spot.y, spot.z) - b.r * k);
    }
    return gap;
  }

  private choose(camera: THREE.Camera): number[] {
    const s = this.slots;
    camera.getWorldDirection(forward); camera.getWorldPosition(eye);
    const behind = (i: number) => { const id = s.ids[i]; return (s.x[id] - eye.x) * forward.x + (s.z[id] - eye.z) * forward.z < -1; };
    return selectUltra(s.ids, s.rank, behind, s.n, (id) => this.people.has(id), this.limit, (id) => s.aboard[id] === 2, (id) => Math.min(LEAD_MAX, Math.max(0, (this.closing[id] ?? 0) * LEAD)), (id) => s.aboard[id] === 1 && !s.crews.has(id));
  }

  /**
   * Za zatmavenou obrazovkou: vytvoří všechny vybrané postavy najednou a hned je plně zobrazí, takže scéna začne bez
   * přechodů. Kdo se nestihne do `until` (ms, `performance.now`), objeví se běžným přechodem.
   */
  async settle(camera: THREE.Camera, until: number): Promise<void> {
    if (performance.now() < this.retryAt) return;
    await Promise.all(this.choose(camera).map(async (id) => {
      if (!this.people.has(id)) await this.create(id, true);
      const p = this.people.get(id);
      if (!p?.figure || performance.now() > until || this.slots.hidden[id]) return;
      p.fade = 1; p.figure.setFade(1);
    }));
  }

  /** `now` = za tmou: sestaví a ukáže hned, bez čekání na snímky */
  private create(id: number, now = false): Promise<void> {
    const s = this.slots, arch = s.arch[id], body = ARCHETYPES[arch].body, palette = this.paletteOf(id);
    const uniform = this.gearOf(id), skates = s.state[id] === STATE.SKATE, own = uniform ? undefined : this.wearOf(id),
      // nůž patří pod botu: v sandálech ani holínkách se nebruslí
      wear: Wear | undefined = skates && own && (own.shoes === 'sandal' || own.shoes === 'wellies') ? { ...own, shoes: 'boot' } : own, gear = uniform ?? s.crews.get(id)?.gear ?? tradeGear(wear), { hair, face, cloth } = personFeatures(arch, s.scale[id], this.sourceOf(id), wear), dims = bodyDims(body);
    const root = new THREE.Group(), tilt = new THREE.Group(), bones = makeBones(dims);
    // paže chodců se natáčejí nejdřív kolem svislé osy ramene, viz `poseVertexAngles`
    bones[BONE.L_UPPER_ARM].rotation.order = bones[BONE.R_UPPER_ARM].rotation.order = 'YXZ';
    tilt.matrixAutoUpdate = false;
    tilt.add(bones[BONE.PELVIS]); root.add(tilt);
    const seat = s.crews.get(id);
    const p: Person = { id, root, tilt, bones, dims, body, figure: null, castle: gear?.castle !== undefined, alive: true, fade: 0, wanted: true, x: s.x[id], z: s.z[id], phase: s.phase[id], cycle: STRIDE[body], speed: 0, time: (id * 7.31) % 50, seed: 0, held: false, far: false, lift: NaN, arm: { w: s.hold[id] ? 1 : 0, at: [0, 0, 0] }, ground: (gx, gz, gy) => this.ground!(gx, gz, gy) + p.lift };
    if (seat) p.crew = new CrewWork(seat, p.time);
    this.people.set(id, p);
    this.building++;
    return UltraFigure.create({ arch, hair: gear?.castle ? 'crop' : hair, palette, swim: wear?.swim !== undefined, wetHair: s.state[id] === STATE.SWIM, face: gear?.castle ? { ...face, beard: 0, glasses: null } : face, cloth, gear, wear, skates, bag: !seat && !this.riders && !seated(s.state[id]) && !skates }, bones, palette.map((c) => new THREE.Color(c)), dims, () => p.alive, now ? undefined : (build) => new Promise((resolve, reject) => {
      this.builds.push({ p, go: () => { try { resolve(build()); } catch (error) { reject(error); } }, skip: () => resolve(null) });
    })).then(async (figure) => {
      // sestavení shaderů zabere několik ms na postavu: víc hotových najednou se rozdělí jako ostatní příprava
      if (figure && this.prepare && !now) await turn();
      if (figure && this.prepare) try { await this.prepare(figure.group); } catch { /* přeloží se až při kreslení */ }
      if (figure && !now && p.alive) await new Promise<void>((go) => this.shows.push({ p, go }));
      if (figure && !p.alive) { figure.dispose(); return; }
      this.proven ||= !!figure;
      this.fails = this.retryAt = 0;
      this.failed.clear();
      if (!figure) return;
      p.figure = figure;
      figure.setFade(0);
      const spot = s.counters.get(id);
      if (spot) figure.hold((p.work = new CounterWork(spot, p.time)).item);
      p.seed = palette.reduce((h, c) => Math.imul(h ^ c, 0x01000193), Math.round(s.scale[id] * 1e4) + arch * 7919) >>> 0;
      if (this.riders && !seat && !s.hold[id] && !s.link[id]) this.occupy(p, seated(s.state[id]), s.habits.get(id));
      this.pose(p, 0);
      tilt.add(figure.group);
      this.group.add(root);
      // až po všech, kdo teprve vznikají; do té doby vrhají stín jednotlivé díly
      void paced(figure.shadeSteps(), SHADE_ORDER, () => !p.alive);
    }).catch((error: unknown) => {
      // bez sítě nebo při chybějícím souboru zůstává jednoduchá postava, další pokus až po prodlevě 2–60 s
      this.retryAt = performance.now() + retryDelay(++this.fails);
      this.failed.add(id);
      if (p.alive) { console.warn('Chodec Ultra se nenačetl', error); this.drop(id); }
    }).finally(() => { this.building--; });
  }

  /** děti nohama nedosáhnou na zem, sukně a kabát by se přes sebe složily */
  private sitStyle(id: number, body: number, seed: number): SitStyle | undefined {
    if (BODIES[body].kind === 'child') return undefined;
    const style = this.slots.sits.get(id), long = LONG.has(ARCHETYPES[this.slots.arch[id]].cut);
    if (!style) return this.riders || this.slots.aboard[id] ? cabinStyle(seed, long) : undefined;
    return style !== 'back' && long ? undefined : style;
  }

  /** sedadlo ve voze i lavička mají opěradlo hned za zády */
  private seatRest(p: Person, k: number): SeatRest | undefined {
    const s = this.slots;
    if (!p.figure || p.crew || s.state[p.id] !== STATE.SIT && s.prev[p.id] !== STATE.SIT) return undefined;
    if (!this.riders && !s.aboard[p.id]) return benchRest(p.figure.benchDepth[s.sits.get(p.id) === 'back' ? 1 : 0], SEAT_HIP * p.dims.height, k);
    if (s.sits.has(p.id)) return undefined;
    const seat = SEAT_BACKS[this.riders ? 'metro' : 'coach'];
    // dítěti nohy visí, dospělý je má na podlaze i na sedadle vyšším, než je jeho sed
    const drop = BODIES[p.body].kind === 'child' ? undefined : seatedY(seat.top, seatHeight(PIVOTS, p.body, k)) / k;
    return seatRest(seat, p.figure.backDepth, SEAT_HIP * p.dims.height, k, drop);
  }

  /** ruce a věc v nich; `habit` neurčený = losuje se podle osoby */
  private occupy(p: Person, sitting: boolean, habit?: RiderHabit): void {
    p.rider?.dispose();
    p.rider = new RiderHands(p.seed, BODIES[p.body].kind === 'child', sitting, habit, p.figure!.coat, p.figure!.trunk);
    if (p.rider.item) p.figure!.hold(p.rider.item);
  }

  /** sedící ve voze má ruce zaměstnané vždy, venku je má na stehnech, nebo v nich má, co mu někdo určil (`setHabit`) */
  private keepHabit(p: Person): void {
    const s = this.slots, id = p.id, busy = p.crew || p.work || s.hold[id] || s.link[id] || !this.settled(id);
    const habit = busy ? undefined : s.habits.get(id) ?? (s.aboard[id] ? riderHabit(p.seed, BODIES[p.body].kind === 'child') : 'thighs');
    if (habit === p.rider?.habit) return;
    if (habit) this.occupy(p, true, habit); else { p.rider?.dispose(); p.rider = undefined; }
  }

  /** jak moc postava sedí (0–1): roste při dosedání, klesá při vstávání */
  private settled(id: number): number {
    const s = this.slots, b = s.blend[id], w = s.state[id] === STATE.SIT ? (s.prev[id] === STATE.SIT ? 1 : b) : s.prev[id] === STATE.SIT ? 1 - b : 0;
    return w * w * (3 - 2 * w);
  }

  private pose(p: Person, dt: number): void {
    const s = this.slots, id = p.id, k = s.scale[id], x = s.x[id], z = s.z[id], state = s.state[id];
    p.time += dt;
    const gait = isGait(state), skate = state === STATE.SKATE, sport = sporting(state) || sporting(s.prev[id]) && s.blend[id] < 1;
    if (dt > 0) {
      const dist = Math.hypot(x - p.x, z - p.z), turn = wrap(s.phase[id] - p.phase);
      p.speed += ((dist < 1.5 ? dist / dt : 0) - p.speed) * (1 - Math.exp(-10 * dt));
      // délku kroku určuje, kdo postavou hýbe: dráha na jednu otočku fáze
      if (gait && turn > 0.01 && dist > 0.002 && dist < 1) {
        p.cycle += (Math.min(Math.max(dist / turn * Math.PI * 2 / k, 0.35 * STRIDE[p.body]), 2.6 * STRIDE[p.body]) - p.cycle) * (1 - Math.exp(-14 * dt));
      }
      p.x = x; p.z = z; p.phase = s.phase[id];
    }
    if (!this.riders) this.keepHabit(p);
    const hold = s.hold[id];
    stepArm(p.arm, hold, s.lower[id], dt);
    const fall = pedPose(p.dims, p.body, { state, prev: s.prev[id], blend: s.blend[id], phase: s.phase[id], amp: s.amp[id], hold, lower: s.lower[id], arm: p.arm, link: s.link[id], cycle: p.cycle, scale: k, time: p.time, sit: seated(state) || seated(s.prev[id]) ? this.sitStyle(id, p.body, p.seed) : undefined, rest: this.seatRest(p, k), stance: p.work || p.crew || s.grips.has(id) ? undefined : this.stanceOf(id, stance) }, out);
    const still = !gait && !sport && p.speed < 0.05;
    p.work?.lean(dt, still && state === STATE.STAND, out);
    p.crew?.sit(p.dims, k, dt, s.heading[id], p.speed, out);
    const settled = p.rider ? this.settled(id) : 0;
    if (settled) p.rider!.look(out, p.time, settled);
    const r = out.rot, b = p.bones, drill = p.castle && gait;
    if (drill) {
      // puška na rameni: pravá ruka pokrčená v lokti drží pažbu, levá se kývá dál
      const u = BONE.R_UPPER_ARM * 3;
      r[u] = 0.06; r[u + 1] = 0; r[u + 2] = 0.04; r[u + 3] = -1.52; r[u + 4] = 0; r[u + 5] = 0;
    }
    if (p.castle) p.figure!.carryRifle(drill);
    for (let i = 0; i < b.length; i++) b[i].rotation.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]);
    b[BONE.PELVIS].position.set(out.pelvisX ?? 0, p.dims.hipY + out.pelvisY, out.pelvisZ);
    p.thighY ??= b[BONE.L_THIGH].position.y;
    b[BONE.L_THIGH].position.y = p.thighY - (out.freeLeg === 0 ? out.freeDrop! : 0); b[BONE.R_THIGH].position.y = p.thighY - (out.freeLeg === 1 ? out.freeDrop! : 0);
    p.root.position.set(x, s.y[id] + (skate ? BLADE * k : 0), z); p.root.rotation.y = s.heading[id]; p.root.scale.setScalar(k);
    if (p.crew) {
      // sedí na skutečném sedáku, ne na místě jednoduché postavy
      const [dx, , dz] = p.crew.seat.shift, c = Math.cos(s.heading[id]), sn = Math.sin(s.heading[id]);
      p.root.position.x += c * dx + sn * dz; p.root.position.z += c * dz - sn * dx; p.root.position.y = s.y[id] + p.crew.seat.shift[1] + p.crew.base(p.dims, k);
    }
    // pád: stejné pořadí otočení jako ve shaderu jednodušší postavy
    const hip = p.dims.hipY, t = p.tilt.matrix.identity(), bank = s.banks.get(id);
    if (bank) t.makeRotationZ(-bank);
    else if (s.aboard[id]) t.makeRotationX(s.seatPitch.get(id) ?? 0);
    if (fall.drop) t.multiply(m.makeTranslation(0, hip - fall.drop * hip, 0)).multiply(m.makeRotationZ(0.4 * fall.drop)).multiply(m.makeTranslation(0, -hip, 0));
    if (fall.down) t.multiply(m.makeTranslation(0, 0.17 * fall.down, 0)).multiply(m.makeRotationX(1.42 * fall.down));
    if (fall.lean) t.multiply(m.makeTranslation(0, hip, 0)).multiply(m.makeRotationX(fall.lean)).multiply(m.makeTranslation(0, -hip, 0));

    const down = lying(state) || lying(s.prev[id]) && s.blend[id] < 1, sit = seated(state) || seated(s.prev[id]) && s.blend[id] < 1;
    const y = s.y[id];
    // stojící cestující se veze s vozem: chodidla drží u těla, ne na dlažbě
    const over = this.ground !== null && (gait || still) ? y - this.ground(x, z, y + 0.12) : NaN, onGround = over > -0.06 && over < 0.1;
    // vozovka je nakreslená kousek nad výškou z kolizí a kdo postavu vede, to ví: chodidla drží u jeho výšky, ne u terénu.
    // Krátký rozdíl na obrubníku, kde výška těla dobíhá, se neprojeví.
    if (onGround) p.lift = Number.isNaN(p.lift) ? Math.max(0, over) : p.lift + (Math.max(0, over) - p.lift) * (1 - Math.exp(-2 * dt));
    p.figure!.move({
      look: down || p.crew || p.rider?.reading && !this.riders ? null : this.gaze(id), cabin: s.cabin[id] || (p.crew ? 0 : undefined), aboard: s.aboard[id] > 0, pedals: !!p.crew,
      dt, speed: gait ? p.speed : 0, state: down || sport ? 'air' : sit || state === STATE.RIDE ? 'sit' : skate ? 'skate' : state === STATE.SWIM ? 'swim' : 'ground', phase: gaitPhase(s.phase[id]), root: p.root, ground: onGround ? p.ground : null,
      pillow: state === STATE.LIE && s.amp[id] > 0 ? { y: seatHeight(PIVOTS, ARCHETYPES[s.arch[id]].body), weight: Math.min(1, s.amp[id]) * s.blend[id] } : undefined,
      body: !down && !sport && state !== STATE.RIDE && !(p.castle && still), arms: !p.castle && !hold && !p.work && !s.link[id] && !sport && (gait || state === STATE.STAND || state === STATE.WAIT || state === STATE.LISTEN), plant: still, attention: p.castle || state === STATE.SWIM || state === STATE.TALK || state === STATE.LISTEN || state === STATE.FOLDED, talk: state === STATE.TALK ? 1 : 0, friendly: p.castle ? false : state === STATE.TALK || state === STATE.LISTEN || state === STATE.SWIM && s.amp[id] > 0.5 || undefined, hold: p.castle, grip: p.castle ? (gait ? 0.75 : 0.4) : hold ? 1 : state === STATE.DRIVE ? 0.9 : state === STATE.PUNCH ? 1.1 : state === STATE.LIE ? LYING_GRIP : state === STATE.SWIM ? SWIM_GRIP : gait ? (s.link[id] ? 0.2 : undefined) : 0,
    });
    if (state === STATE.FOLDED || s.prev[id] === STATE.FOLDED && s.blend[id] < 1) this.fold(p, state === STATE.FOLDED ? s.blend[id] : 1 - s.blend[id]);
    if (s.link[id] && !down && !(hold && s.link[id] > 2)) this.join(p, k);
    if (s.grip[id] && !down) p.figure!.clasp(s.grip[id] - 1);
    p.work?.reach(p.figure!.bones, k);
    p.crew?.reach(p.figure!.bones, p.dims, k);
    // jezdec na kolotočovém koni svírá tyč stejně jako hráč
    if (state === STATE.RIDE) p.figure!.grasp(horsePose(p.dims, 1 / k, p.time, reins), s.blend[id]);
    if (settled) p.rider!.sit(p.figure!.bones, p.dims, p.time, settled);
    else if (state === STATE.STAND && !p.crew && !hold && !s.link[id]) {
      const grip = this.riders ? metroGrip(this.riders, x, z, s.heading[id]) : s.grips.get(id);
      if (grip) holdOn(p.figure!.bones, p.dims, k, grip);
    }
    p.figure!.near(s.slot[id] >= 0 ? s.dist[s.slot[id]] : 0);
  }

  /** směr k očím toho, na koho se postava dívá */
  private gaze(id: number): [number, number] | null {
    const s = this.slots, other = s.gaze.get(id), at = s.gazeAt.get(id);
    const eyes = (i: number) => s.y[i] + s.scale[i] * EYES[ARCHETYPES[s.arch[i]].body][seated(s.state[i]) ? 1 : 0];
    if (at) return gazeTo(at.x - s.x[id], at.y - eyes(id), at.z - s.z[id], s.heading[id], 40);
    if (other === undefined) return null;
    return gazeTo(s.x[other] - s.x[id], eyes(other) - eyes(id), s.z[other] - s.z[id], s.heading[id]);
  }

  /** založené ruce: předloktí přes hrudník, levá dlaň pod pravým loktem, pravá na levé paži */
  private fold(p: Person, w: number): void {
    const b = p.figure!.bones, d = p.dims, x = d.shoulderX, y = d.shoulderY;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      palm[0].set(s * x * 0.36, y - 0.142 * d.height - i * 0.014 * d.height, d.height * (i ? 0.158 : 0.132));
      reachArm(b, i, palm[0], aimHand(qHand, b, i, fingers.set(s, i ? 0.25 : 0.1, -0.35), facing.set(-s * 0.3, 0, -1)), w, 'out');
      curlHand(b, i, 0.25, w);
    }
  }

  /** drží se za ruku: obě dlaně se potkají v polovině mezi místy, kde by byly samy */
  private join(p: Person, k: number): void {
    const s = this.slots, other = s.partner.get(p.id);
    if (other === undefined) return;
    [p.id, other].forEach((id, i) => {
      const o = (ARCHETYPES[s.arch[id]].body * 4 + s.link[id] - 1) * 3, q = s.scale[id], c = Math.cos(s.heading[id]), n = Math.sin(s.heading[id]);
      const x = LINK_HAND[o] * q, z = LINK_HAND[o + 2] * q;
      // v zatáčce se každý naklání kolem svých bruslí, dlaň jede s ním
      const y = LINK_HAND[o + 1] * q, bank = s.banks.get(id) ?? 0, u = Math.sin(bank), v = Math.cos(bank), side = x * v + y * u;
      palm[i].set(s.x[id] + c * side + n * z, s.y[id] + y * v - x * u, s.z[id] + c * z - n * side);
    });
    // příliš daleko od sebe: paže zůstane v základní póze
    if (palm[0].distanceTo(palm[1]) > 0.3) return;
    const link = s.link[p.id], i = link > 2 ? 1 : 0, high = link % 2 === 0, lead = !high && (s.link[other] % 2 === 0 || p.id < other), out = i ? -1 : 1;
    const x = (palm[0].x + palm[1].x) / 2 - s.x[p.id], z = (palm[0].z + palm[1].z) / 2 - s.z[p.id], c = Math.cos(s.heading[p.id]), n = Math.sin(s.heading[p.id]);
    // dlaň vedoucího míří dozadu, druhý do ní ruku vkládá zezadu
    if (high) fingers.set(out * 0.75, 0.45, 0.35); else fingers.set(out * 0.2, -0.93, 0.3);
    facing.set(0, high ? 0.2 : 0, lead ? -1 : 1);
    const side = c * x - n * z, y = (palm[0].y + palm[1].y) / 2 - s.y[p.id], bank = s.banks.get(p.id) ?? 0, u = Math.sin(bank), v = Math.cos(bank);
    palm[0].set(side * v - y * u, side * u + y * v, n * x + c * z).divideScalar(k).addScaledVector(fingers.normalize(), -0.47 * p.dims.handLen);
    palm[0].z += (lead ? 1 : -1) * 0.014;
    reachArm(p.figure!.bones, i, palm[0], aimHand(qHand, p.figure!.bones, i, fingers, facing));
    curlHand(p.figure!.bones, i, lead ? 0.8 : 0.65);
  }

  /** postava zmizela nebo změnila vzhled */
  drop(id: number): void {
    const p = this.people.get(id);
    if (!p) return;
    p.alive = false;
    p.work?.dispose();
    p.rider?.dispose();
    p.figure?.dispose();
    p.root.removeFromParent();
    this.people.delete(id);
  }

  dispose(): void {
    for (const id of [...this.people.keys()]) this.drop(id);
    for (const b of this.builds.splice(0)) b.skip();
    for (const w of this.shows.splice(0)) w.go();
    this.group.removeFromParent();
  }
}
