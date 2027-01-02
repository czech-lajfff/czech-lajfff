// Lidé na zastávkách MHD (C2c #66): v okolí hráče čekají u označníku tramvají, trolejbusů a autobusů, při příjezdu
// vozu část vystoupí (objeví se ve dveřích a odejdou po nástupišti) a čekající na tu linku dojdou ke dveřím
// a zmizí v nich. Počty podle hodiny a jedoucích linek (`stopCrowd.ts`), postavy přes sdílený `game.people`
// (`PeopleGroup`), takže platí společné stropy LOD0 a dohledu. Zastávky dál než `ACTIVE_R` od hráče jsou prázdné.
import type * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { Car, Line, Transit } from './Transit';
import { CabinLoad } from './cabinSeats';
import type { DressWeather } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import { STATE } from '../people/rig';
import { outOfView } from '../people/wardrobe';
import { mulberry32 } from '../core/util';
import { tramStand } from './stopStand';
import { KEEP_CLEAR, type Closures } from '../city/closures';
import { rightOf } from './trackGeom';
import { platformWalk, railPlatformAt, type RailPlatform } from '../roads/railYards';
import { alightCount, arrivalDelay, boarders, doorOffsets, nearestDoor, pickRoutes, waitSlot, waitingTarget, type StopKind } from './stopCrowd';

/** nástupiště: bod zastavení čela vozu na koleji, směr jízdy a strana dveří */
export interface Platform {
  x: number; z: number; y: number;
  /** směr jízdy (jednotkový) a strana nástupu (jednotkový, od koleje k nástupišti) */
  dx: number; dz: number; nx: number; nz: number;
  kind: StopKind;
  /** linky (trasy) zastavující na nástupišti; index = linka, na kterou čekající čeká */
  routes: Line['route'][];
  lines: Line[];
  /** u mostu výška plochy, po které linka jede (`stopLevel`) */
  level?: number;
  /** nástupiště nádraží: přichází a odchází se podchodem pod halou */
  yard?: RailPlatform;
}

/** čekající: postava, linky, kterými může jet (maska indexů `Platform.routes`), nástup, místo čekání */
interface Waiter { p: PlacedPerson; routes: number; boarding: boolean; sx: number; sz: number; sh: number; /** nemá kam ustoupit: zmizí, až na něj nebude vidět */ stuck?: boolean }
interface Active {
  /** ostrůvky, podle kterých se lidé rozmístili */
  islands?: Float32Array;
  pl: Platform;
  waiting: Waiter[];
  /** vystupující a přicházející (odebrat při deaktivaci) */
  others: PlacedPerson[];
  nextArrival: number;
  /** vůz stojící u nástupiště (událost příjezdu jen jednou) */
  car: Car | null;
  alight: number;
  /** vystupující připravení předem, dokud vůz přijíždí a stojí: skrytí, dokud nevyjdou ze dveří */
  exits: PlacedPerson[];
  /** vůz, ze kterého jsou `exits` */
  coming: Car | null;
  alightT: number;
  doors: { x: number; z: number }[];
  seed: number;
  /** pořadí dalšího místa čekání (místa se neopakují hned po sobě) */
  slotN: number;
  /** čekající, kteří při aktivaci už stojí na místě (vznikají po jednom za snímek) */
  initial: number;
  /** zastávka leží v uzavírce: nečeká se na ní, nenastupuje ani nevystupuje */
  shut: boolean;
  /** za jak dlouho se ověří místa ustoupivších (s) */
  checkT: number;
}

/** zastávky se plní jen do této vzdálenosti od hráče (m); dál se vyprázdní (s hysterezí) */
export const ACTIVE_R = 95;
const RELEASE_R = 125;
/** vystupující se připraví, když je vůz takhle daleko před zastávkou (m; ve dveřích pak nejsou v jednoduché podobě) */
const PREPARE_S = 70;
/** nejvýš tolik aktivních nástupišť a postav na zastávkách celkem */
const MAX_PLATFORMS = 6;
const MAX_PEOPLE = 40;
/** odstup dveří od osy koleje (m, polovina šířky vozu) */
const DOOR_SIDE = 1.35;
/** u vlaku hned za hranou nástupiště, před ní je hloubka ke kolejím */
const TRAIN_DOOR = 1.8;
const KIND: Record<string, StopKind> = { tram: 'tram', bus: 'bus', trolleybus: 'trolleybus' };
/** buňka mřížky nástupišť (m) */
const GRID = 100;
const cellKey = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

/** nástupiště ze všech linek tramvají, trolejbusů a autobusů a z vlaků ve stanicích s perony (sloučená podle polohy a směru) */
export function buildPlatforms(lines: readonly Line[], ground: (x: number, z: number, level?: number) => number,
  levelOf: (line: Line, s: number, x: number, z: number) => number | undefined = () => undefined): { list: Platform[]; byLine: Map<Line, Map<number, Platform>> } {
  const list: Platform[] = [];
  const byLine = new Map<Line, Map<number, Platform>>();
  const grid = new Map<string, Platform[]>();
  for (const line of lines) {
    const rail = line.route.mode === 'rail', kind = rail ? 'tram' : KIND[line.route.mode];
    if (!kind) continue;
    const m = new Map<number, Platform>();
    byLine.set(line, m);
    line.stopS.forEach((s, i) => {
      const [x, z, h] = line.track.sample(s);
      const dx = Math.sin(h), dz = Math.cos(h);
      // strana nástupu = strana odsazení koleje od osy trasy, tj. vpravo ve směru jízdy (rightOf, jako zastávky v Transit, #83)
      let [nx, nz] = rightOf(h);
      if (rail) {
        // vlak: jen skutečné nástupiště, na té straně, kde leží; jinde by lidé stáli v kolejích
        // (výška země nestačí: i svah vedle trati bývá výš)
        const up = [1, -1].find((k) => railPlatformAt(x + nx * 4 * k, z + nz * 4 * k));
        if (!up) return;
        nx *= up; nz *= up;
      }
      const key = `${Math.round(x / 6)},${Math.round(z / 6)}`;
      const near = grid.get(key);
      let pl = near?.find((q) => q.kind === kind && q.dx * dx + q.dz * dz > 0.8 && Math.hypot(q.x - x, q.z - z) < 6);
      if (!pl) {
        const level = rail ? undefined : levelOf(line, s, x + nx * 2.8, z + nz * 2.8);
        pl = { x, z, y: ground(x + nx * 2.8, z + nz * 2.8, level), level, dx, dz, nx, nz, kind, routes: [], lines: [], yard: rail ? railPlatformAt(x + nx * 4, z + nz * 4) : undefined };
        list.push(pl);
        if (near) near.push(pl); else grid.set(key, [pl]);
      }
      if (!pl.routes.includes(line.route)) pl.routes.push(line.route);
      pl.lines.push(line);
      m.set(i, pl);
    });
  }
  return { list, byLine };
}

export class StopPeople {
  readonly cabinLoad = new CabinLoad();
  readonly group: PeopleGroup;
  private platforms: Platform[] = [];
  /** nástupiště v mřížce GRID m (výběr v okolí hráče bez procházení všech) */
  private grid = new Map<number, Platform[]>();
  private byLine = new Map<Line, Map<number, Platform>>();
  private active = new Map<Platform, Active>();
  private scanT = 0;
  private rnd = mulberry32(6601);
  private built = false;
  /** uzavírky pro chodce (závod, trh, zásah) */
  closures: Closures | null = null;

  constructor(private ctx: GameCtx, private transit: Transit, people: PeopleRenderer, private dress: () => DressWeather | null, private weather: () => number = () => 1) {
    this.group = new PeopleGroup(people, () => this.dress() ?? { temp: 15 }, (x, z) => ctx.collision.feetAt(x, z, this.hintAt(x, z)));
    this.group.seasonal = this.group.carry = true;
  }

  /** počet postav na zastávkách */
  get count(): number { return this.group.size; }
  /** aktivní nástupiště (ladění a testy) */
  get activePlatforms(): Platform[] { return [...this.active.keys()]; }

  /** Čeká na aktivním nástupišti někdo právě na tuto linku? */
  waitingFor(line: Line, index: number): boolean {
    const pl = this.byLine.get(line)?.get(index);
    const a = pl && this.active.get(pl);
    if (!a || !pl) return false;
    const mask = 1 << pl.routes.indexOf(line.route);
    return a.waiting.some(w => (w.routes & mask) !== 0);
  }

  /** jednou za snímek venku (`hide` = interiér, metro, vysoko nad městem: zastávky se vyprázdní) */
  update(dt: number, camera: THREE.Camera, hide = false): void {
    if (!this.built) {
      if (!this.transit.lines.length) return;
      const b = buildPlatforms(this.transit.lines, (x, z, level) => this.ctx.collision.groundAt(x, z, level === undefined ? Infinity : level + 2).y,
        (line, s, x, z) => this.transit.stopLevelOf(line, s, x, z));
      this.platforms = b.list; this.byLine = b.byLine; this.built = true;
      for (const pl of b.list) {
        const k = cellKey(Math.floor(pl.x / GRID), Math.floor(pl.z / GRID));
        const c = this.grid.get(k);
        if (c) c.push(pl); else this.grid.set(k, [pl]);
      }
    }
    if (hide || camera.position.y - this.ctx.player.pos.y > 150) { this.clear(); return; }
    this.scanT -= dt;
    if (this.scanT <= 0) { this.scanT = 0.5; this.scan(); }
    const hours = this.ctx.time.hours;
    // vozy stojící v zastávce u aktivních nástupišť
    for (const car of this.transit.cars) {
      if (car.temp || !car.mesh.visible) continue;
      if (car.dwell <= 0 || car.stoppedAt < 0) {
        const left = car.line.stopS[car.next] - car.s, next = left > 0 && left < PREPARE_S ? this.byLine.get(car.line)?.get(car.next) : undefined, soon = next && this.active.get(next);
        // stojí-li tam ještě předchozí vůz, počká se, až jeho lidé vystoupí
        if (soon && !soon.shut && !soon.car && !soon.coming) this.prepareExits(soon, car, hours);
        continue;
      }
      const pl = this.byLine.get(car.line)?.get(car.stoppedAt);
      const a = pl && this.active.get(pl);
      if (a && !a.shut && a.car !== car) this.carArrived(a, car, hours);
    }
    for (const a of this.active.values()) this.tick(a, dt, hours);
    this.group.update(dt);
  }

  /** u zastávky pod mostem nebo na něm nápověda výšky, ať čekající nevyskočí na jinou desku */
  private hintAt(x: number, z: number): number {
    const i = Math.floor(x / GRID), j = Math.floor(z / GRID);
    let level: number | undefined, near = 30;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const pl of this.grid.get(cellKey(a, b)) ?? []) {
      const d = Math.hypot(pl.x - x, pl.z - z);
      if (d < near) { near = d; level = pl.level; }
    }
    return level === undefined ? Infinity : level + 2;
  }

  /** výběr nástupišť v okolí hráče */
  private scan(): void {
    const p = this.ctx.player.pos;
    // po dostavbě silnic (graf ulic se načítá zvlášť) se ostrůvky změní a lidé se rozmístí znovu
    for (const [pl, a] of this.active) if (Math.hypot(pl.x - p.x, pl.z - p.z) > RELEASE_R || a.islands !== this.islandsAt(pl)) this.release(a);
    if (this.active.size >= MAX_PLATFORMS) return;
    const cand: { pl: Platform; d: number }[] = [];
    const r = Math.ceil(ACTIVE_R / GRID), cx = Math.floor(p.x / GRID), cz = Math.floor(p.z / GRID);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      for (const pl of this.grid.get(cellKey(i, j)) ?? []) {
        if (this.active.has(pl)) continue;
        const d = Math.hypot(pl.x - p.x, pl.z - p.z);
        // lidé se rozmístí podle ostrůvků a chodníků, proto až s načtenou zemí kolem zastávky
        if (d < ACTIVE_R && !this.ctx.world.missingAround(pl.x, pl.z, 45).missing) cand.push({ pl, d });
      }
    }
    cand.sort((a, b) => a.d - b.d);
    for (const c of cand) {
      if (this.active.size >= MAX_PLATFORMS) break;
      this.activate(c.pl);
    }
  }

  /** ostrůvky dlaždice, ve které se na zastávce stojí */
  private islandsAt(pl: Platform): Float32Array | undefined {
    return this.ctx.world.tiles.get(`${Math.floor((pl.x + pl.nx * 3) / 500)},${Math.floor((pl.z + pl.nz * 3) / 500)}`)?.islands;
  }

  /** místo na zastávce: ostrůvek nebo chodník, nikdy vozovka (stopStand.ts); (x, z) = bod na ose koleje nebo jízdního pruhu */
  private stand(pl: Platform, x: number, z: number, side: number): { x: number; z: number } | null {
    return pl.yard ? { x: x + pl.nx * side, z: z + pl.nz * side } : tramStand(this.ctx.world, x, z, pl.nx, pl.nz, side);
  }

  /** indexy linek nástupiště, které právě jezdí */
  private activeRoutes(pl: Platform): number[] {
    const out: number[] = [];
    pl.routes.forEach((r, i) => { if (pl.lines.some((l) => l.route === r && this.transit.lineActive(l))) out.push(i); });
    return out;
  }

  private activeLines(pl: Platform): number { return this.activeRoutes(pl).length; }

  private activate(pl: Platform): void {
    if (!this.dress()) return;
    const seed = (Math.round(pl.x * 7) * 73856093) ^ (Math.round(pl.z * 7) * 19349663);
    // čekající, kteří už na zastávce jsou (počet podle hodiny), vzniknou v dalších snímcích po jednom
    const n = waitingTarget(this.ctx.time.hours, pl.kind, this.activeLines(pl), this.weather());
    const a: Active = { pl, waiting: [], others: [], nextArrival: 0, car: null, alight: 0, alightT: 0, doors: [], exits: [], coming: null, seed, slotN: (seed >>> 0) % 7, initial: n, shut: false, checkT: 1, islands: this.islandsAt(pl) };
    if (this.closedAt(pl)) { a.shut = true; a.initial = 0; }
    this.active.set(pl, a);
    a.nextArrival = arrivalDelay(n + 1, n, this.rnd());
  }

  /** Vede uzavírka místem, kde se na zastávce čeká? */
  private closedAt(pl: Platform): boolean {
    const c = this.closures;
    if (!c?.size) return false;
    const { side } = waitSlot(0, pl.kind, 0.5), { x, z } = this.stand(pl, pl.x, pl.z, side) ?? { x: pl.x + pl.nx * side, z: pl.z + pl.nz * side };
    return !c.open(x, z, this.ctx.collision.groundAt(x, z, this.hintAt(x, z)).bridge);
  }

  /** Zavření zastávky odvede čekající ke kraji, otevření je vrátí na jejich místa. */
  private setShut(a: Active, shut: boolean): void {
    a.shut = shut; a.alight = 0; a.car = null;
    this.dropExits(a);
    this.settle(a, a.waiting);
  }

  /** Pošle čekající na místo podle toho, zda je zastávka zavřená; ostatní už svá místa mají. */
  private settle(a: Active, list: readonly Waiter[]): void {
    const shut = a.shut, taken: { x: number; z: number }[] = a.waiting.filter((w) => !list.includes(w)).map((w) => w.p.target ?? w.p);
    for (const w of list) {
      w.boarding = false; w.p.arrive = null;
      const at = shut ? this.kerbSpot(a.pl, w, taken) : { x: w.sx, z: w.sz };
      w.stuck = !at;
      if (!at) { w.p.target = null; this.group.setState(w.p, STATE.WAIT); continue; }
      taken.push(at);
      // Při ústupu i návratu se drž stejného patra jako při hledání místa.
      this.group.walkTo(w.p, at.x, at.z, 1.3, STATE.WAIT, shut ? Math.atan2(w.sx - at.x, w.sz - at.z) : w.sh,
        (x, z) => this.ctx.collision.feetAt(x, z, w.p.y));
    }
  }

  /** Volné místo u kraje uzavírky, kam se dá rovně dojít; čekající se rozestaví podél něj. */
  private kerbSpot(pl: Platform, w: Waiter, taken: readonly { x: number; z: number }[]): { x: number; z: number } | null {
    const c = this.closures, { collision, terrain } = this.ctx, { x, y, z } = w.p, bridge = collision.groundAt(w.sx, w.sz, y + 2).bridge;
    if (!c) return null;
    for (let k = 0; k <= 12; k++) {
      const along = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.7;
      const q = c.pushOut(w.sx + pl.dx * along, w.sz + pl.dz * along, bridge, KEEP_CLEAR), g = collision.groundAt(q.x, q.z, y);
      if (!c.open(q.x, q.z, bridge) || taken.some((t) => Math.hypot(t.x - q.x, t.z - q.z) < 0.6)) continue;
      if (Math.abs(g.y - y) > 1 || g.bridge !== bridge || (!bridge && terrain.isWater(q.x, q.z)) || collision.inside(q.x, q.z, g.y + 0.5)) continue;
      const d = Math.hypot(q.x - x, q.z - z);
      if (collision.resolve(q.x, q.z, 0.3, g.y, 1.8).hit || (d > 0.05 && collision.rayDistance(x, z, q.x, q.z, y + 1) < d - 0.01)) continue;
      return q;
    }
    return null;
  }

  private release(a: Active): void {
    for (const w of a.waiting) this.group.remove(w.p);
    for (const p of a.others) this.group.remove(p);
    this.dropExits(a);
    this.active.delete(a.pl);
  }

  clear(): void {
    for (const a of [...this.active.values()]) this.release(a);
  }

  /** nový čekající; `walkIn` = přijde po nástupišti, jinak už stojí na místě */
  private addWaiter(a: Active, walkIn: boolean): void {
    const pl = a.pl, r = this.rnd;
    const slot = waitSlot(a.slotN++, pl.kind, r());
    const ax = pl.x - pl.dx * slot.along, az = pl.z - pl.dz * slot.along, spot = this.stand(pl, ax, az, slot.side);
    if (!spot) return;
    const { x: sx, z: sz } = spot;
    // pohled ke koleji, zčásti proti směru, odkud vůz přijede
    const sh = Math.atan2(-pl.nx * 0.7 - pl.dx * 0.5, -pl.nz * 0.7 - pl.dz * 0.5) + (r() - 0.5) * 0.9;
    const seed = (a.seed + Math.floor(r() * 1e9)) | 0;
    const state = r() < 0.5 ? STATE.WAIT : STATE.STAND;
    let p: PlacedPerson;
    const exit = this.exitNear(pl, sx, sz);
    if (walkIn && exit) {
      p = this.group.spawn({ seed, x: exit[0], z: exit[1], state: STATE.WALK });
      this.walkPlatform(p, pl.yard!, exit, [sx, sz], 1.25 + r() * 0.2, () => { p.arrive = null; this.group.walkTo(p, sx, sz, 1.2, state, sh); });
    } else if (walkIn && !pl.yard) {
      const back = r() < 0.5 ? -1 : 1, d = 10 + r() * 6;
      const from = this.stand(pl, ax + pl.dx * back * d, az + pl.dz * back * d, slot.side + 1.5) ?? spot;
      p = this.group.spawn({ seed, x: from.x, z: from.z, state: STATE.WALK });
      this.group.walkTo(p, sx, sz, 1.25 + r() * 0.2, state, sh);
    } else p = this.group.spawn({ seed, x: sx, z: sz, heading: sh, state });
    a.waiting.push({ p, routes: pickRoutes(this.activeRoutes(pl), r(), r()), boarding: false, sx, sz, sh });
  }

  /** nejbližší podchod na nástupišti nádraží */
  private exitNear({ yard }: Platform, x: number, z: number): readonly number[] | undefined {
    return yard?.exits.reduce<readonly number[] | undefined>((b, e) => (!b || Math.hypot(e[0] - x, e[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? e : b), undefined);
  }

  /** chůze osou nástupiště; `end` na konci (vrátí-li true, postava zmizí) */
  private walkPlatform(p: PlacedPerson, yard: RailPlatform, from: readonly number[], to: readonly number[], speed: number, end: () => boolean | void): void {
    const pts = platformWalk(yard, from, to);
    let i = 0;
    const next = (): boolean | void => {
      if (i === pts.length) return end();
      const [x, z] = pts[i++];
      p.arrive = next;
      this.group.walkTo(p, x, z, speed);
    };
    next();
  }

  private tick(a: Active, dt: number, hours: number): void {
    const pl = a.pl, shut = this.closedAt(pl);
    if (shut !== a.shut) this.setShut(a, shut);
    if (shut) {
      a.initial = 0;
      // uzavírka mohla přibýt i tam, kam čekající ustoupili (diváci se rozestavují postupně)
      a.checkT -= dt;
      if (a.checkT <= 0) {
        a.checkT = 1;
        const caught = a.waiting.filter((w) => !w.stuck && !w.p.target && !this.closures!.open(w.p.x, w.p.z, this.ctx.collision.groundAt(w.p.x, w.p.z, w.p.y + 2).bridge));
        if (caught.length) this.settle(a, caught);
      }
      if (a.waiting.some((w) => w.stuck)) {
        const unseen = outOfView(this.ctx.camera);
        a.waiting = a.waiting.filter((w) => { const gone = w.stuck && unseen(w.p.x, w.p.y, w.p.z); if (gone) this.group.remove(w.p); return !gone; });
      }
      return;
    }
    if (a.initial > 0) {
      a.initial--;
      if (this.group.size < MAX_PEOPLE) this.addWaiter(a, false);
      return;
    }
    // vůz odjel: kdo nestihl nastoupit, vrátí se na místo
    if (a.car && (a.car.dwell <= 0 || a.car.stoppedAt < 0 || !a.car.mesh.visible)) {
      a.car = null;
      a.alight = 0;
      this.dropExits(a);
      for (const w of a.waiting) if (w.boarding) { w.boarding = false; w.p.arrive = null; this.group.walkTo(w.p, w.sx, w.sz, 1.3, STATE.WAIT, w.sh); }
    }
    if (a.coming && !a.car && !a.coming.mesh.visible) this.dropExits(a);
    // vystupující: po jednom ze dveří
    if (a.car && a.alight > 0) {
      a.alightT -= dt;
      if (a.alightT <= 0) {
        a.alightT = 0.4 + this.rnd() * 0.7;
        a.alight--;
        this.cabinLoad.change(a.car, a.car.next, -1);
        this.alightOne(a);
      }
    }
    // příchod dalších čekajících podle hodiny
    a.nextArrival -= dt;
    if (a.nextArrival <= 0) {
      const target = waitingTarget(hours, pl.kind, this.activeLines(pl), this.weather());
      const cur = a.waiting.length;
      if (cur < target && this.group.size < MAX_PEOPLE && !a.car) this.addWaiter(a, true);
      a.nextArrival = Math.min(30, arrivalDelay(target, a.waiting.length, this.rnd()));
    }
  }

  /** dveře vozu ve světě (strana nástupiště) */
  private doorPoints(car: Car, pl: Platform): { x: number; z: number; along: number }[] {
    const parts = 1 + (car.extra?.length ?? 0);
    const offs = doorOffsets(pl.kind, car.partLen, parts, car.gap);
    return offs.map((o) => {
      const [x, z] = car.line.track.sample(Math.max(0, car.s - o));
      const side = car.kind === 'train' ? TRAIN_DOOR : DOOR_SIDE + (car.lateral ?? 0);
      return { x: x + pl.nx * side, z: z + pl.nz * side, along: o };
    });
  }

  private carArrived(a: Active, car: Car, hours: number): void {
    const pl = a.pl, r = this.rnd;
    a.car = car;
    const doors = this.doorPoints(car, pl);
    a.doors = doors;
    if (a.coming !== car) { this.dropExits(a); this.prepareExits(a, car, hours); }
    a.alight = a.exits.length;
    a.alightT = 0.6;
    const route = pl.routes.indexOf(car.line.route);
    const list = boarders(a.waiting, route);
    for (const i of list) {
      const w = a.waiting[i];
      w.boarding = true;
      // podél vozu: vzdálenost místa čekání za čelem
      const along = car.s - car.line.track.project(w.sx, w.sz).s;
      const d = doors[nearestDoor(doors.map((q) => q.along), along)];
      const delay = 1.2 + r() * 2.5;
      w.p.pause = 0;
      // nástup až po výstupu: krátká pauza, pak ke dveřím a zmizí v nich
      this.group.after(w.p, delay, () => {
        if (!w.boarding) return;
        w.p.arrive = () => {
          this.cabinLoad.change(car, car.next, 1);
          const k = a.waiting.indexOf(w);
          if (k >= 0) a.waiting.splice(k, 1);
          return true;
        };
        this.group.walkTo(w.p, d.x, d.z, 1.4);
      });
    }
  }

  /** kdo z přijíždějícího vozu vystoupí: vzhled je daný předem a v Ultra se podrobná podoba stihne sestavit */
  private prepareExits(a: Active, car: Car, hours: number): void {
    const pl = a.pl, r = this.rnd;
    a.coming = car;
    for (let n = alightCount(hours, pl.kind, r()); n > 0 && this.group.size < MAX_PEOPLE; n--) {
      const p = this.group.spawn({ seed: (a.seed ^ Math.floor(r() * 1e9)) | 0, x: pl.x, z: pl.z, heading: Math.atan2(pl.nx, pl.nz), state: STATE.WALK });
      this.group.people.setHidden(p.id, true);
      a.exits.push(p);
    }
  }

  private dropExits(a: Active): void {
    for (const p of a.exits.splice(0)) this.group.remove(p);
    a.coming = null;
  }

  private alightOne(a: Active): void {
    const pl = a.pl, r = this.rnd, d = a.doors[Math.floor(r() * a.doors.length)], p = a.exits.shift();
    if (!p) return;
    if (!d) { this.group.remove(p); return; }
    this.group.place(p, d.x, d.z);
    this.group.people.setHidden(p.id, false);
    a.others.push(p);
    const exit = this.exitNear(pl, d.x, d.z);
    if (pl.yard) {
      // na nádraží k podchodu pod halou; kde není, za zastřešením zmizí uprostřed nástupiště
      const out = exit ?? platformWalk(pl.yard, [d.x, d.z], pl.yard.lamps[Math.floor(pl.yard.lamps.length / 2)]).at(-1)!;
      this.walkPlatform(p, pl.yard, [d.x, d.z], out, 1.3 + r() * 0.2, () => {
        const k = a.others.indexOf(p);
        if (k >= 0) a.others.splice(k, 1);
        return true;
      });
      return;
    }
    // ze dveří na nástupiště, pak po chodníku pryč
    const side = 3.5 + r() * 2, dir = r() < 0.5 ? -1 : 1, far = 32 + r() * 14;
    const spot = this.stand(pl, d.x - pl.nx * DOOR_SIDE, d.z - pl.nz * DOOR_SIDE, DOOR_SIDE + side);
    this.group.walkTo(p, spot?.x ?? d.x + pl.nx * side, spot?.z ?? d.z + pl.nz * side, 1.35);
    const done = (q: PlacedPerson) => {
      const k = a.others.indexOf(q);
      if (k >= 0) a.others.splice(k, 1);
      return true;
    };
    // po kouscích: po ostrůvku na jeho konec, tam přes vozovku na chodník a po něm dál, ne podél ve vozovce;
    // kde napříč není kam stoupnout (ústí ulice), krok se přeskočí
    const speed = 1.3 + r() * 0.2, along = (d.x - pl.x) * pl.dx + (d.z - pl.z) * pl.dz, STEP = 6;
    const next = (q: PlacedPerson, k: number): boolean => {
      for (; (k - 1) * STEP < far; k++) {
        const to = along + dir * Math.min(k * STEP, far), at = this.stand(pl, pl.x + pl.dx * to, pl.z + pl.dz * to, DOOR_SIDE + side);
        if (!at) continue;
        this.group.walkTo(q, at.x, at.z, speed);
        q.arrive = (n) => next(n, k + 1);
        return false;
      }
      return done(q);
    };
    p.arrive = (q) => next(q, 1);
  }
}
