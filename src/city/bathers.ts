// Léto u Vltavy: lidé na ručnících a na hraně náplavky a několik plavců u břehu (Rašínovo nábřeží, Žluté lázně).
// Ležící a sedící jdou přes `SeatedPeople` (zdroj míst), ručníky do společné dávky mobiliáře, plavci jsou postavy
// sdíleného `game.people`; žádný další draw call. V plavkách jsou jen dospělí, děti mají tričko a kraťasy (generator.ts).
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { ColorGeo } from '../vehicles/colorGeo';
import { generatePerson, type DressWeather } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { ARCHETYPES, PIVOTS } from '../people/archetypes';
import { PIVOTS_PER_ARCH, STATE } from '../people/rig';
import type { PromenadeLife } from '../world/promenadeLife';
import { STAIRS } from '../attractions/riverBeachLogic';
import { beachPoint } from '../attractions/riverBeachSite';
import { SWIM_SPEED, swimPace, bathing, laneAt, laneClear, leaveStep, type Lane, type Leaver } from './batherLogic';
import { MAX_SWIMMERS, showSwimmers } from '../world/swimRipples';
import { seatKey, type Seat } from './seatLogic';
import type { SeatSource } from './SeatedPeople';
import { FURN_DRAW_M, type MergeMesh, type MergeSource } from './StreetFurniture';

/** plavci se objevují a mizí jen mezi těmito vzdálenostmi od hráče (m) */
const SWIM_NEAR = 30, SWIM_FAR = 100;
/** odcházející plavec zmizí mimo záběr od téhle vzdálenosti, v záběru až na dohled `SWIM_FAR` */
const GONE_NEAR = 6;
const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 2);
/** nejvyšší podíl obsazených ručníků a míst na hraně */
const TOWEL_P = 0.6, EDGE_P = 0.3, LANE_P = 0.75;
/** pánev plavce pod hladinou (m) */
export const SWIM_DEPTH = 0.16;
const TOWELS = ['#c9574a', '#3f7fa6', '#e2c15a', '#6a9a78', '#d9d2c2'];

interface Spot { seat: Seat; y: number; key: number; towel: number }
interface Swimmer { id: number; lane: Lane; s: number; k: number; /** koupání skončilo: odplouvá a zmizí, až ho hráč nevidí */ gone?: Leaver }

function towelModel(color: string): MergeMesh {
  const kit = new ColorGeo();
  kit.box(0.82, 0.02, 1.85, 0, 0.01, 0, color);
  for (const z of [-0.72, 0.72]) kit.box(0.82, 0.004, 0.1, 0, 0.022, z, '#f2eee2');
  const g = kit.build().toNonIndexed(), attr = (n: string) => g.getAttribute(n).array as Float32Array;
  return { pos: attr('position'), nrm: attr('normal'), col: attr('color'), verts: g.getAttribute('position').count };
}

export class RiverBathers implements SeatSource, MergeSource {
  dirty = false;
  private readonly models = TOWELS.map(towelModel);
  private readonly beach: Spot[] = [];
  private readonly beachLanes: Lane[] = [];
  private readonly swimmers = new Map<number, Swimmer>();
  private shown = new Set<number>();
  private checkT = 0;
  private share = 0;
  private last = { x: NaN, z: NaN, abs: NaN };
  /** sedí nebo leží na místě někdo? (`SeatedPeople.occupied`) */
  occupied: (key: number) => boolean = () => false;

  constructor(private readonly ctx: GameCtx, private readonly people: PeopleRenderer, private readonly bank: PromenadeLife, private readonly dress: () => DressWeather | null) {
    const { terrain } = ctx, toRiver = Math.atan2(STAIRS.dx, STAIRS.dz);
    for (let i = 0; i < 9; i++) {
      const p = beachPoint(7 + i * 5.6, -13.4);
      if (terrain.isWater(p.x, p.z) || terrain.isWater(p.x + STAIRS.dx * 1.4, p.z + STAIRS.dz * 1.4)) continue;
      this.beach.push(this.towel(p.x, p.z, toRiver, terrain.heightAt(p.x, p.z) + 0.02));
    }
    for (const [i, along] of [-13, 0, 13].entries()) for (const off of [16, 22]) {
      const l: Lane = { x: STAIRS.x + STAIRS.dx * off - STAIRS.dz * along, z: STAIRS.z + STAIRS.dz * off + STAIRS.dx * along, ax: -STAIRS.dz, az: STAIRS.dx, half: 5, width: 1.6, seed: 7100 + i * 17 + off };
      if (laneClear(l, (x, z) => terrain.isWater(x, z))) this.beachLanes.push(l);
    }
  }

  /** místo na ručníku: většina leží naznak, někdo sedí opřený o ruce */
  private towel(x: number, z: number, heading: number, y: number): Spot {
    const key = seatKey(x, z, 430), sits = (key >>> 4) % 5 < 2;
    // pánev je u sedícího i ležícího kousek za středem ručníku
    return { key, y, towel: (key >>> 7) % TOWELS.length, seat: { x, z, heading, top: 0.06, pose: sits ? 'rest' : 'flat', dress: 'swim' } };
  }

  /** místa a dráhy na náplavce odvozené z míst na hraně nábřeží (po 4 m) */
  private quay(x: number, z: number, r: number, visit: (s: Spot) => void, lane?: (l: Lane) => void): void {
    const { terrain, collision } = this.ctx, open = (px: number, pz: number, y: number) => terrain.isWater(px, pz) && !collision.inside(px, pz, y + 0.5);
    this.bank.forEachSeat(x, z, r, ({ seat, key, y }) => {
      const h = key >>> 3, fx = Math.sin(seat.heading), fz = Math.cos(seat.heading), ax = fz, az = -fx;
      const at = (along: number, out: number) => ({ x: seat.x + ax * along + fx * out, z: seat.z + az * along + fz * out });
      // dům nebo kotvící loď hned za hranou: tady se nikdo nesluní ani neplave
      const front = at(1, 3);
      if (!open(front.x, front.z, y)) return;
      if (h % 5 < 3) { const p = at(1.9, -2.1); visit(this.towel(p.x, p.z, seat.heading, Math.max(y, collision.crownAt?.(p.x, p.z, y + 0.5) ?? y) + 0.015)); }
      if (h % 4 === 1) { const p = at(2, 0); visit({ key: seatKey(p.x, p.z, 431), y, towel: -1, seat: { ...p, heading: seat.heading, top: 0, dress: 'swim' } }); }
      if (lane && h % 7 < 3) {
        // mimo zakotvené lodě, ať se nepluje pod trupem
        const l: Lane = { ...at(0, 5.5), ax, az, half: 5, width: 1.5, seed: h };
        if (!this.bank.boatNear(l.x, l.z, 18) && laneClear(l, (px, pz) => open(px, pz, y))) lane(l);
      }
    });
  }

  private spots(x: number, z: number, r: number, visit: (s: Spot) => void): void {
    this.quay(x, z, r, visit);
    for (const s of this.beach) if (Math.hypot(s.seat.x - x, s.seat.z - z) < r) visit(s);
  }

  forEachSeat(x: number, z: number, r: number, cb: (seat: Seat, key: number, y: number, p: number) => void): void {
    const share = this.share;
    if (share > 0) this.spots(x, z, r, (s) => cb(s.seat, s.key, s.y, share * (s.towel < 0 ? EDGE_P : TOWEL_P)));
  }

  /** plavci: poloha, rychlost, postava v `game.people` a fáze tempa (vlnky na hladině, natáčení, testy) */
  *swimming(): Generator<{ x: number; z: number; heading: number; speed: number; id: number; phase: number }> {
    for (const w of this.swimmers.values()) { const phase = this.people.slots.phase[w.id]; yield { ...(w.gone ?? laneAt(w.lane, w.s)), speed: SWIM_SPEED * swimPace(phase), id: w.id, phase }; }
  }

  update(dt: number, camera: THREE.Camera, hide = false): void {
    const w = this.dress();
    if (hide || !w) { this.clear(); this.share = 0; return; }
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.5;
      const { time, player: { pos } } = this.ctx;
      this.share = bathing(time.hours, w);
      const jump = !(Math.hypot(pos.x - this.last.x, pos.z - this.last.z) < 30) || !(Math.abs(time.abs - this.last.abs) < 1800);
      this.last = { x: pos.x, z: pos.z, abs: time.abs };
      this.fill(pos.x, pos.z, jump ? 0 : SWIM_NEAR, w, Math.floor(time.abs / 1800));
      const now = new Set<number>();
      if (this.share > 0) this.spots(camera.position.x, camera.position.z, FURN_DRAW_M, (s) => { if (s.towel >= 0 && this.occupied(s.key)) now.add(s.key); });
      if (now.size !== this.shown.size || [...now].some((k) => !this.shown.has(k))) { this.shown = now; this.dirty = true; }
    }
    const { terrain, collision, player: { pos: me } } = this.ctx;
    let framed = false;
    for (const [seed, s] of this.swimmers) {
      const step = dt * swimPace(this.people.slots.phase[s.id]);
      if (s.gone) {
        s.gone = leaveStep(s.gone, s.lane, me, step, (x, z) => terrain.isWater(x, z) && !collision.inside(x, z, terrain.waterLevelAt(x, z) + 0.5));
        if (!framed) { framed = true; frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); }
        const d = Math.hypot(s.gone.x - me.x, s.gone.z - me.z);
        ball.center.set(s.gone.x, terrain.waterLevelAt(s.gone.x, s.gone.z), s.gone.z);
        if (d > SWIM_FAR || d > GONE_NEAR && !frustum.intersectsSphere(ball)) { this.people.remove(s.id); this.swimmers.delete(seed); continue; }
      } else s.s += step * SWIM_SPEED;
      const p = s.gone ?? laneAt(s.lane, s.s);
      // výška kyčle podle postavy, kterou plavec má teď: natáčecí skript ji může vyměnit
      const { arch, scale } = this.people.slots, hip = PIVOTS[(ARCHETYPES[arch[s.id]].body * PIVOTS_PER_ARCH + 2) * 4] * scale[s.id];
      this.people.setTransform(s.id, p.x, terrain.waterLevelAt(p.x, p.z) - hip - SWIM_DEPTH, p.z, p.heading);
    }
    showSwimmers(this.swimming());
  }

  private fill(x: number, z: number, near: number, w: DressWeather, period: number): void {
    const keep = new Set<number>(), lanes: { l: Lane; d: number }[] = [];
    const offer = (l: Lane) => {
      const d = Math.hypot(l.x - x, l.z - z), roll = ((Math.imul(l.seed ^ period * 2654435761, 0x9e3779b1) >>> 8) & 1023) / 1024;
      const want = roll < this.share * LANE_P;
      const has = this.swimmers.get(l.seed);
      if (has) { if (has.gone && near > 0 || d < near || want && d < SWIM_FAR + 15) keep.add(l.seed); }
      else if (want && d >= near && d < SWIM_FAR) lanes.push({ l, d });
    };
    this.quay(x, z, SWIM_FAR + 20, () => {}, offer);
    this.beachLanes.forEach(offer);
    // konec koupání (déšť, chlad, večer): v dohledu nikdo nezmizí, plavci odplují; po skoku v čase nebo místě jsou pryč hned
    if (this.share === 0 && near > 0) for (const [seed, s] of this.swimmers) { s.gone ??= laneAt(s.lane, s.s); keep.add(seed); }
    for (const [seed, s] of this.swimmers) if (!keep.has(seed)) { this.people.remove(s.id); this.swimmers.delete(seed); }
    lanes.sort((a, b) => a.d - b.d);
    for (const { l } of lanes) {
      if (this.swimmers.size >= MAX_SWIMMERS) break;
      const look = generatePerson(l.seed, w, l.seed % 6 === 0 ? 'senior' : 'adult', 'local', 'bathe');
      if (!look.wear?.swim) continue;
      const p = laneAt(l, 0), id = this.people.add(look, p.x, -99, p.z, p.heading, STATE.SWIM);
      // zhruba polovina plave rekreačně s hlavou stále nad vodou, stejný plavec vždy stejně
      this.people.slots.amp[id] = (Math.imul(l.seed, 0x9e3779b1) >>> 16) & 1;
      this.swimmers.set(l.seed, { id, lane: l, s: 0, k: look.scale });
    }
  }

  clear(): void {
    for (const s of this.swimmers.values()) this.people.remove(s.id);
    this.swimmers.clear();
    showSwimmers([]);
    if (this.shown.size) { this.shown.clear(); this.dirty = true; }
    this.last = { x: NaN, z: NaN, abs: NaN };
  }

  collect(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3]): void {
    if (this.shown.size) this.spots(cx, cz, FURN_DRAW_M + margin, (s) => { if (this.shown.has(s.key)) add(this.models[s.towel], s.seat.x, s.y, s.seat.z, s.seat.heading); });
  }
}
