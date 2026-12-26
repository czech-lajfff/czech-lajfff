// Jedna nejbližší fronta; délka je funkcí pražských hodin, ne FPS ani času od teleportu.
import { christmasMarketHours, isOpenAt, VENUES, type Hours } from '../attractions/calendar';
import type { GameCtx } from '../core/ctx';
import { toLocal } from '../geo/proj';
import type { DressWeather } from '../people/generator';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { walkingGait } from '../people/archetypes';
import { STATE } from '../people/rig';
import { orlojShows } from '../world/orlojLogic';
import { signKeys } from '../world/shopSignLayout';

type Kind = 'clock' | 'market' | 'food' | 'tickets';
export interface Line { kind: Kind; x: number; z: number; heading: number }

// Diváci orloje se dívají přes ramena první dvojice. Místa zůstávají stejná, i když další teprve přicházejí.
const WATCHERS = [[0.45, 0], [-0.39, 0.29], [1.36, 1.94], [0.09, 2.11], [-1.25, 2.42]] as const;
export function queuePlace(line: Line, i: number) {
  const { x, z, heading } = line, dx = Math.sin(heading), dz = Math.cos(heading);
  const [side, back] = line.kind === 'clock' ? WATCHERS[i] : [0, i];
  return { x: x - dx * back + dz * side, z: z - dz * back - dx * side, heading: heading - Math.atan2(side, Math.hypot(3, 7) + back) };
}

export function queueSize(kind: Kind, seconds: number, marketSeason: boolean, ticketsOpen: boolean, marketHours?: Hours | null): number {
  const hour = Math.floor(seconds / 3600), s = seconds % 3600;
  if (kind === 'clock') {
    // Diváci přibývají posledních pět minut a po průvodu postupně odcházejí.
    if (s >= 3300 && orlojShows(hour + 1)) return 1 + Math.floor((s - 3300) / 60);
    return orlojShows(hour) && s < 150 ? 5 - Math.floor(s / 30) : 0;
  }
  if (kind === 'market') {
    const h = marketHours === undefined ? { open: 10, close: 22 } : marketHours;
    if (!marketSeason || !h || hour < h.open || hour >= h.close) return 0;
  }
  if (kind === 'tickets' && !ticketsOpen || kind === 'food' && (hour < 10 || hour >= 20)) return 0;
  return 4 - Math.abs(4 - Math.floor((seconds + 120) / 45) % 8);
}

/** semínko řady: každé místo má jiné lidi a po čtvrthodině se vystřídají */
export const queueSeed = (x: number, z: number, abs: number): number =>
  Math.imul(Math.round(x * 7), 73856093) ^ Math.imul(Math.round(z * 7), 19349663) ^ Math.imul(Math.floor(abs / 900), 83492791);

/** od středu člověka ke sloupu, koši nebo lavičce: půlka ramen a 40 cm */
export const QUEUE_CLEAR = 0.65;
/** délka řady čtyř lidí i s příchodem posledního (m) */
const QUEUE_LENGTH = 4.4;
/**
 * Řada, která nevede přes překážky `posts` (body na jejich obvodu). U občerstvení zkusí i místo dál od průčelí,
 * o kus vedle a opačný směr; jinde jen odstoupí stranou. Bez volného místa vybere to s nejméně překážkami.
 * `walled` = na místě se kvůli zdi nedá stát; takové místo je horší než kterýkoli sloupek.
 */
export function clearLine(line: Line, posts: readonly { x: number; z: number }[], normal?: { x: number; z: number }, walled?: (x: number, z: number) => boolean): Line {
  const dx = Math.sin(line.heading), dz = Math.cos(line.heading), n = normal ?? { x: dz, z: -dx };
  let best = line, least = Infinity;
  for (const turn of normal ? [0, Math.PI] : [0]) for (const along of normal ? [0, -0.8, 0.8, -1.6, 1.6] : [0]) for (const out of normal ? [0, 0.4, 0.8] : [0, 0.4, -0.4, 0.8, -0.8]) {
    const l = { ...line, x: line.x + dx * along + n.x * out, z: line.z + dz * along + n.z * out, heading: line.heading + turn };
    const hx = Math.sin(l.heading), hz = Math.cos(l.heading);
    let hits = 0;
    if (l.kind === 'clock') {
      for (let i = 0; i < WATCHERS.length; i++) {
        const { x, z } = queuePlace(l, i);
        if (walled?.(x, z)) hits += 10;
        for (const p of posts) if (Math.hypot(x - p.x, z - p.z) < QUEUE_CLEAR) hits++;
      }
    } else for (const p of posts) {
      const back = Math.min(QUEUE_LENGTH, Math.max(0, (l.x - p.x) * hx + (l.z - p.z) * hz));
      if (Math.hypot(p.x - l.x + hx * back, p.z - l.z + hz * back) < QUEUE_CLEAR) hits++;
    }
    if (walled && l.kind !== 'clock') for (let i = 0; i < 4; i++) if (walled(l.x - hx * i, l.z - hz * i)) hits += 10;
    // drobná změna místa stojí méně než překážka, ale víc než nic
    const cost = hits + (Math.abs(along) + Math.abs(out)) * 0.05 + (turn ? 0.02 : 0);
    if (cost < least) { least = cost; best = l; }
  }
  return best;
}
/** body na obvodu drobných předmětů kolem řady (sloupky, lampy, koše, lavičky); zdi domů a stánků mají delší strany */
function postsNear(g: GameCtx, l: Line): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [], y = g.collision.groundAt(l.x, l.z).y;
  for (const s of g.collision.segmentsNear(l.x, l.z, 8)) {
    const w = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (w > 2.1 || s.temporary || s.base > y + 1.8 || Math.max(s.top, s.topB ?? s.top) < y + 0.15) continue;
    for (let i = 0, n = Math.ceil(w / 0.3) || 1; i <= n; i++) out.push({ x: s.ax + (s.bx - s.ax) * i / n, z: s.az + (s.bz - s.az) * i / n });
  }
  for (const st of g.transit.metroStations) for (const e of st.entrances) if (Math.hypot(e.x - l.x, e.z - l.z) < 8) out.push(e);
  return out;
}

const [mx, mz] = toLocal(50.08752, 14.42112);
const [tx, tz] = toLocal(50.09206, 14.40427); // vstup do Zlaté uličky (Attractions.DOORS)
// První vánoční bouda na východě kruhu v Landmarks: pult míří ke stromu.
const MARKET: Line = { kind: 'market', x: mx + 24, z: mz, heading: Math.PI / 2 };
/** pult, před kterým stojí řada z této fronty */
export const MARKET_QUEUE: { x: number; z: number } = MARKET;
const TICKETS: Line = { kind: 'tickets', x: tx, z: tz + 1, heading: Math.PI };
const FOOD_SLOT = signKeys.indexOf('interior.fast_food');
export class CityQueues {
  readonly group: PeopleGroup;
  private members: PlacedPerson[] = [];
  /** místo řady podle zdroje a řada, která se vyhnula překážkám */
  private from?: Line;
  private line?: Line;
  /** otisk poloh překážek, které řada zná; mobiliář a kolize dlaždice se mohou načíst až po ní */
  private known = 0;
  private serial = 0;
  private seed = 0;
  private next = 0;
  private clock: Line;

  constructor(private ctx: GameCtx, people: PeopleRenderer, dress: () => DressWeather | null, clock: { x: number; z: number }, private marketShown: () => boolean,
    private lamps: (x: number, z: number) => readonly { x: number; z: number; ceiling?: boolean }[] = () => []) {
    this.clock = { kind: 'clock', x: clock.x + 3, z: clock.z + 7, heading: Math.atan2(-3, -7) };
    this.group = new PeopleGroup(people, () => dress() ?? { temp: 15 }, (x, z) => ctx.collision.feetAt(x, z));
    this.group.seasonal = this.group.carry = true;
  }

  update(dt: number) {
    const g = this.ctx;
    this.group.update(dt);
    this.next -= dt;
    if (this.next > 0) return;
    this.next = .5;
    const pos = g.player.pos, time = g.time;
    const tickets = isOpenAt(VENUES.zlata.hours(time.today), time.hours);
    let from: Line | undefined, normal: { x: number; z: number } | undefined, nearest = 55, count = 0;
    const marketSeason = this.marketShown() && time.christmasSeason;
    const marketHours = marketSeason ? christmasMarketHours(time.today) : null;
    const consider = (l: Line, front?: { x: number; z: number }) => {
      const d = Math.hypot(pos.x - l.x, pos.z - l.z);
      if (d >= nearest || Math.abs(pos.y - g.terrain.heightAt(l.x, l.z)) > 30) return;
      const n = queueSize(l.kind, time.seconds, marketSeason, tickets, marketHours);
      if (n) { from = l; normal = front; nearest = d; count = n; }
    };
    if (g.outdoors) {
      consider(this.clock); consider(MARKET); consider(TICKETS);
      // Trdelník je v herní nabídce rychlého občerstvení. Řada vede podél skutečného průčelí, ne přes ulici.
      for (const tile of g.world.tilesNear(pos.x, pos.z, nearest)) for (const s of tile.signs ?? []) {
        if (s.slot === FOOD_SLOT) consider({ kind: 'food', x: s.x + s.nx, z: s.z + s.nz, heading: Math.atan2(s.nz, -s.nx) }, { x: s.nx, z: s.nz });
      }
    }
    const changed = from?.x !== this.from?.x || from?.z !== this.from?.z;
    const posts = from ? [...postsNear(g, from), ...this.lamps(from.x, from.z).filter((l) => !l.ceiling)] : [];
    // celá čísla v centimetrech: součet nezávisí na pořadí
    const cm = (a: number, b: number) => Math.round(a * 100) * 31 + Math.round(b * 100) * 17 + 1;
    let known = 0;
    if (from) { for (const p of posts) known += cm(p.x, p.z); for (const s of g.collision.segmentsNear(from.x, from.z, 8)) if (!s.temporary) known += cm(s.ax, s.az) + 3 * cm(s.bx, s.bz); }
    if (from && (changed || known !== this.known)) {
      const y = g.collision.groundAt(from.x, from.z).y, before = this.line;
      this.line = clearLine(from, posts, normal, (x, z) => g.collision.inside(x, z, y + 0.2) || g.collision.resolve(x, z, 0.25, y, 1.8, undefined, false, true).hit);
      // překážka přibyla k hotové řadě: lidé přejdou na nové místo
      if (!changed && before && (before.x !== this.line.x || before.z !== this.line.z || before.heading !== this.line.heading)) {
        this.moveLine(this.line);
      }
    }
    this.known = known;
    if (changed) { this.group.clear(); this.members = []; this.serial = 0; this.from = from; if (!from) this.line = undefined; if (from) this.seed = queueSeed(from.x, from.z, time.abs); }
    if (!this.line) return;
    const { kind, heading } = this.line, dx = Math.sin(heading), dz = Math.cos(heading);
    let shifted = false;
    while (this.members.length > count) {
      const p = kind === 'clock' ? this.members.pop()! : this.members.shift()!;
      if (kind === 'clock') this.group.walkTo(p, p.x - dx * 1.8, p.z - dz * 1.8);
      else this.group.walkTo(p, p.x + dz * 1.8, p.z - dx * 1.8);
      p.arrive = () => true;
      shifted = kind !== 'clock';
    }
    if (shifted) this.moveLine(this.line);
    while (this.members.length < count) {
      const i = this.members.length, gap = changed ? 0 : 1.4;
      const { x: px, z: pz, heading: face } = queuePlace(this.line, i);
      const p = this.group.spawn({ x: px - gap * dx, z: pz - gap * dz, heading: face, state: STATE.WAIT, seed: (this.seed + this.serial++) | 0 });
      p.phase = walkingGait(p.seed, p.look.arch, p.look.scale).phase;
      if (gap) this.group.walkTo(p, px, pz, 1, STATE.WAIT, face);
      this.members.push(p);
    }
  }

  private moveLine(line: Line): void {
    this.members.forEach((p, i) => {
      const { x, z, heading } = queuePlace(line, i);
      this.group.walkTo(p, x, z, 1, STATE.WAIT, heading);
    });
  }
}
