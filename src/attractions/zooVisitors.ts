// Návštěvníci Zoo u výběhů (C2c #66): v otevírací době stojí u plotu výběhů v okolí hráče a dívají se dovnitř, po
// chvíli odejdou podél plotu a přijdou jiní. Počty podle hodiny, ročního období a počasí (čistá logika níže,
// unit testy), postavy přes sdílený `game.people` (`PeopleGroup`).
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { DressWeather } from '../people/generator';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import { STATE } from '../people/rig';
import { mulberry32 } from '../core/util';

/** výběh pro návštěvníky: střed, poloměr a výška plotu */
export interface ZooPen { x: number; z: number; r: number; fence?: number }

/** návštěvnost podle hodiny (0–1; Zoo Praha otevírá v 9 h, nejvíc lidí kolem poledne) */
const ZOO_DAY: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0.15, 0.4, 0.7, 0.9, 1, 1, 0.95, 0.8, 0.6, 0.45, 0.35, 0.3, 0.2, 0.1, 0, 0];
/** nejvýš tolik návštěvníků u jednoho výběhu */
export const PEN_MAX = 7;

/** počet návštěvníků u výběhu: hodina, měsíc (v zimě méně), počasí 0–1, velikost výběhu; zavřeno = 0 */
export function penVisitors(hours: number, month: number, open: boolean, weather: number, r: number): number {
  if (!open) return 0;
  const h = ((hours % 24) + 24) % 24, i = Math.floor(h), f = h - i;
  const day = ZOO_DAY[i] + (ZOO_DAY[(i + 1) % 24] - ZOO_DAY[i]) * f;
  const season = month === 12 || month <= 2 ? 0.45 : month === 3 || month === 11 ? 0.65 : month >= 6 && month <= 8 ? 1 : 0.85;
  const w = Math.max(0.3, Math.min(1, weather));
  return Math.min(PEN_MAX, Math.round(day * season * w * (2.5 + r / 3.5)));
}

/**
 * Místa u plotu: `n` bodů na kružnici kousek vně plotu (rovnoměrně s náhodným posunem), natočených do výběhu.
 * Body, které nevyhoví `ok` (budova, voda, jiný výběh), se vynechají.
 */
export function fenceSlots(pen: ZooPen, n: number, seed: number, ok: (x: number, z: number) => boolean = () => true): { x: number; z: number; heading: number }[] {
  const r = mulberry32(seed);
  r();
  const out: { x: number; z: number; heading: number }[] = [];
  const R = pen.r + 0.9 + (pen.fence ? 0.2 : 0);
  const a0 = r() * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2 + (r() - 0.5) * (Math.PI / n);
    const rr = R + r() * 0.6;
    const x = pen.x + Math.cos(a) * rr, z = pen.z + Math.sin(a) * rr;
    if (!ok(x, z)) continue;
    out.push({ x, z, heading: Math.atan2(pen.x - x, pen.z - z) + (r() - 0.5) * 0.5 });
  }
  return out;
}

interface Visitor { p: PlacedPerson; slot: number; stay: number }
interface ActivePen { pen: ZooPen; slots: { x: number; z: number; heading: number }[]; used: boolean[]; visitors: Visitor[]; others: PlacedPerson[]; next: number }

const ACTIVE_R = 140, RELEASE_R = 170, MAX_PENS = 5, MAX_PEOPLE = 30;

export class ZooVisitors {
  readonly group: PeopleGroup;
  private active = new Map<ZooPen, ActivePen>();
  private scanT = 0;
  private rnd = mulberry32(1931 * 7);

  constructor(
    people: PeopleRenderer,
    private pens: readonly ZooPen[],
    private dress: () => DressWeather | null,
    ground: (x: number, z: number) => number,
    /** volné místo pro návštěvníka (ne v budově, ve vodě ani v jiném výběhu) */
    private ok: (x: number, z: number) => boolean,
  ) {
    this.group = new PeopleGroup(people, () => this.dress() ?? { temp: 15 }, ground);
    this.group.seasonal = true;
  }

  get count(): number { return this.group.size; }

  /** `open` = Zoo otevřená, `weather` 0–1, `hours` herní čas, `month` 1–12 */
  update(dt: number, px: number, pz: number, open: boolean, hours: number, month: number, weather: number): void {
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.6;
      for (const [pen, a] of this.active) if (Math.hypot(pen.x - px, pen.z - pz) > RELEASE_R) this.release(a);
      const cand = this.pens.filter((p) => !this.active.has(p)).map((pen) => ({ pen, d: Math.hypot(pen.x - px, pen.z - pz) })).filter((c) => c.d < ACTIVE_R).sort((a, b) => a.d - b.d);
      for (const c of cand) { if (this.active.size >= MAX_PENS || !this.dress()) break; this.activate(c.pen, open, hours, month, weather); }
    }
    const r = this.rnd;
    for (const a of this.active.values()) {
      for (let i = a.visitors.length - 1; i >= 0; i--) {
        const v = a.visitors[i];
        v.stay -= dt;
        if (v.stay <= 0) this.leave(a, v);
      }
      a.next -= dt;
      if (a.next <= 0) {
        a.next = 4 + r() * 8;
        const target = penVisitors(hours, month, open, weather, a.pen.r);
        if (a.visitors.length < target && this.group.size < MAX_PEOPLE) this.arrive(a);
      }
    }
    this.group.update(dt);
  }

  private activate(pen: ZooPen, open: boolean, hours: number, month: number, weather: number): void {
    const seed = (Math.round(pen.x) * 73856093) ^ (Math.round(pen.z) * 19349663);
    const slots = fenceSlots(pen, Math.min(12, 6 + Math.round(pen.r / 3)), seed, this.ok);
    const a: ActivePen = { pen, slots, used: slots.map(() => false), visitors: [], others: [], next: 3 };
    this.active.set(pen, a);
    const n = penVisitors(hours, month, open, weather, pen.r);
    for (let i = 0; i < n && this.group.size < MAX_PEOPLE; i++) this.place(a, false);
  }

  private release(a: ActivePen): void {
    for (const v of a.visitors) this.group.remove(v.p);
    for (const p of a.others) this.group.remove(p);
    this.active.delete(a.pen);
  }

  clear(): void { for (const a of [...this.active.values()]) this.release(a); }

  private freeSlot(a: ActivePen): number {
    const free = a.used.map((u, i) => (u ? -1 : i)).filter((i) => i >= 0);
    return free.length ? free[Math.floor(this.rnd() * free.length)] : -1;
  }

  /** návštěvník u plotu; `walk` = přijde podél plotu */
  private place(a: ActivePen, walk: boolean): void {
    const k = this.freeSlot(a);
    if (k < 0) return;
    const s = a.slots[k], r = this.rnd;
    a.used[k] = true;
    const seed = (Math.round(s.x * 13) ^ Math.floor(r() * 1e9)) | 0;
    const state = r() < 0.35 ? STATE.WAIT : STATE.STAND;
    let p: PlacedPerson;
    if (walk) {
      // přichází po tečně ke kružnici plotu
      const tx = Math.cos(s.heading), tz = -Math.sin(s.heading), dir = r() < 0.5 ? -1 : 1, d = 14 + r() * 6;
      const sx = s.x + tx * dir * d, sz = s.z + tz * dir * d;
      if (!this.ok(sx, sz)) { p = this.group.spawn({ seed, x: s.x, z: s.z, heading: s.heading, state }); }
      else { p = this.group.spawn({ seed, x: sx, z: sz, state: STATE.WALK }); this.group.walkTo(p, s.x, s.z, 1.1 + r() * 0.3, state, s.heading); }
    } else p = this.group.spawn({ seed, x: s.x, z: s.z, heading: s.heading, state });
    a.visitors.push({ p, slot: k, stay: 25 + r() * 50 });
  }

  private arrive(a: ActivePen): void { this.place(a, true); }

  private leave(a: ActivePen, v: Visitor): void {
    const s = a.slots[v.slot], r = this.rnd;
    const tx = Math.cos(s.heading), tz = -Math.sin(s.heading), dir = r() < 0.5 ? -1 : 1, d = 16 + r() * 8;
    const ex = v.p.x + tx * dir * d, ez = v.p.z + tz * dir * d;
    if (!this.ok(ex, ez)) { v.stay = 10 + r() * 20; return; }
    a.used[v.slot] = false;
    a.visitors.splice(a.visitors.indexOf(v), 1);
    a.others.push(v.p);
    v.p.arrive = (q) => { const i = a.others.indexOf(q); if (i >= 0) a.others.splice(i, 1); return true; };
    this.group.walkTo(v.p, ex, ez, 1.1 + r() * 0.3);
  }
}
