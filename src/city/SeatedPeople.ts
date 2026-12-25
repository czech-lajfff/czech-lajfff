// Sedící lidé (#213, část #202): na lavičkách z OSM, u stolků zahrádek kaváren a u pomníků (obruba záhonu u Husa,
// spodní stupeň sv. Václava; stepSeats.ts) v okolí hráče. Místa a obsazenost počítá seatLogic.ts (podle hodiny,
// počasí, teploty a půlhodinových úseků, pokaždé stejně), postavy jdou přes sdílený `game.people` (`PeopleGroup`),
// takže platí společné stropy LOD0 a dohledu. Obsazení se mění jen u míst dál než `CHANGE_R` od hráče nebo mimo záběr, aby lidé
// nemizeli a neobjevovali se před očima; kdo už sedět nemá (setmělo se, mrzne), odejde i zblízka, jakmile není v záběru,
// a po skoku v čase hned. Výjimkou jsou místa, která se objevila teprve teď (načtená dlaždice, začátek
// sezóny zahrádek, postavený pomník), lidé se objeví s nimi. Nová místa vznikají po několika za snímek.
import type { PromenadeLife } from '../world/promenadeLife';
import type * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { DressWeather } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import type { BeerGardens } from './BeerGardens';
import type { StreetFurniture } from './StreetFurniture';
import { outOfView } from '../people/wardrobe';
import { benchParty, SEAT_KINDS, SEAT_PERIOD, seatKey, seatOccupancy, seatTaken, seatsOf, type Seat, type SeatWeather } from './seatLogic';
import { husSeats, stepOccupancy, wenceslasSeats } from './stepSeats';
import { LIE_AMP } from '../people/rig';
import { TOWERS } from '../world/landmarkRules';

/** místa se obsazují do této vzdálenosti od hráče (m), dál se uvolní (s hysterezí) */
const SEAT_ACTIVE_R = 60;
const RELEASE_R = 72;
/** obsazení se mění jen dál od hráče (m) */
const CHANGE_R = 28;
/** nejvýš tolik sedících celkem (nejbližší místa první) */
export const MAX_SEATED = 48;
/** nových postav za snímek (vznik postavy je generátor vzhledu a zápis do dávky) */
const SPAWN_PER_FRAME = 3;
/** přehled míst po tolika sekundách */
const SCAN_S = 0.5;

/** Další místa k sezení s vlastní obsazeností (pivní zahrádky, letní areál). */
export interface SeatSource {
  forEachSeat(x: number, z: number, r: number, cb: (seat: Seat, key: number, y: number, p: number) => void): void;
}

interface Want { key: number; seat: Seat; y: number; d: number }

export class SeatedPeople {
  beerGardens?: BeerGardens;
  readonly sources: SeatSource[] = [];
  private beerSeen?: Set<number>;
  private group: PeopleGroup;
  /** obsazená místa: klíč místa → postava */
  private seated = new Map<number, PlacedPerson>();
  /** výška místa, na které si postava sedla */
  private seatY = new Map<number, number>();
  private want: Want[] = [];
  private scanT = 0;
  private camera: THREE.Camera | null = null;
  /** poloha hráče při posledním přehledu (po skoku přes město se obsadí i místa u hráče) */
  private last = { x: NaN, z: NaN };
  /** herní čas při posledním přehledu */
  private lastAbs = NaN;
  /** místa k sezení u pomníků (TOWERS, stepSeats.ts) */
  private readonly steps: { seat: Seat; key: number; tower: string }[] = [];
  private readonly stepKeys = new Set<number>();
  /** pomníky, jejichž stupně už prošly přehledem (po postavení modelu se obsadí i místa u hráče, objeví se s ním) */
  private readonly stepsSeen = new Set<string>();
  /** `StreetFurniture.stamp` při minulém přehledu: místa z později přibylých kusů se obsadí i u hráče (objeví se s nimi) */
  private seenStamp = 0;
  private bankSeen = new Set<number>();

  constructor(
    private ctx: GameCtx, private furniture: StreetFurniture, people: PeopleRenderer, private dress: () => DressWeather | null,
    /** výška počátku postaveného modelu pomníku (`LandmarkRuntime.towerOrigin`) */
    private towerOrigin: (key: string) => number | undefined = () => undefined,
    private riverside?: PromenadeLife,
  ) {
    this.group = new PeopleGroup(people, () => this.dress() ?? { temp: 15 }, (x, z) => ctx.collision.feetAt(x, z));
    this.group.seasonal = true;
    for (const t of TOWERS) {
      const make = t.key === 'hus' ? husSeats : t.key === 'wenceslas' ? wenceslasSeats : null;
      if (make) make(t).forEach((seat, i) => { const key = seatKey(seat.x, seat.z, 100 + i); this.steps.push({ seat, key, tower: t.key }); this.stepKeys.add(key); });
    }
  }

  /** počet sedících (testy) */
  get count(): number { return this.group.size; }
  /** na místě už někdo sedí */
  has(key: number): boolean { return this.seated.has(key); }
  /** z toho u pomníků (testy) */
  get atMonuments(): number { let n = 0; for (const k of this.seated.keys()) if (this.stepKeys.has(k)) n++; return n; }
  /** sedící postavy (testy a ladění) */
  get list(): readonly PlacedPerson[] { return this.group.list; }

  /** jednou za snímek venku (`hide` = interiér, metro, vysoko nad městem: místa se vyprázdní) */
  update(dt: number, camera: THREE.Camera, hide = false): void {
    if (hide || !this.dress() || camera.position.y - this.ctx.player.pos.y > 150) { this.clear(); return; }
    this.camera = camera;
    this.scanT -= dt;
    if (this.scanT <= 0) { this.scanT = SCAN_S; this.scan(); }
    // vznik po několika za snímek, nejbližší první (want je seřazený)
    let n = 0;
    while (this.want.length && n < SPAWN_PER_FRAME && this.seated.size < MAX_SEATED) {
      const w = this.want.shift()!;
      if (this.seated.has(w.key)) continue;
      const p = this.group.spawn({ seed: w.key, x: w.seat.x, z: w.seat.z, y: w.y, heading: w.seat.heading, seat: w.seat.top, lie: w.seat.pose && LIE_AMP[w.seat.pose], occasion: w.seat.dress && 'beach' });
      this.seated.set(w.key, p);
      this.seatY.set(w.key, w.y);
      n++;
    }
    this.group.update(dt);
  }

  private scan(): void {
    const pl = this.ctx.player.pos, d = this.dress()!;
    const w: SeatWeather = { temp: d.temp, rain: d.rain ?? 0, snow: d.snow ?? 0, snowCover: d.snowCover, wind: this.ctx.weather.windSpeed };
    const hours = this.ctx.time.hours, period = Math.floor(this.ctx.time.abs / SEAT_PERIOD);
    const occ = { bench: seatOccupancy('bench', hours, w), cafe_table: seatOccupancy('cafe_table', hours, w) };
    const stepP = stepOccupancy(hours, w);
    const keep = new Set<number>(), want: Want[] = [];
    // první přehled nebo přesun (teleport, jízda): místa u hráče se obsadí hned, nikdo je předtím neviděl
    // i skok v čase (nastavené datum, spánek): obsazenost se změnila naráz, ne postupně
    const jump = !(Math.hypot(pl.x - this.last.x, pl.z - this.last.z) < 30) || !(Math.abs(this.ctx.time.abs - this.lastAbs) < SEAT_PERIOD);
    this.last = { x: pl.x, z: pl.z };
    this.lastAbs = this.ctx.time.abs;
    // kdo zůstává u hráče, i když místo už obsazené být nemá
    const reset = jump || !!d.jumped, unseen = outOfView(this.camera);
    const stays = (key: number, dist: number): boolean => { const p = this.seated.get(key)!; return dist < CHANGE_R && !reset && !unseen(p.x, p.y, p.z); };
    /** smí se tu někdo posadit? daleko, nebo za zády hráče */
    const arrives = (dist: number, min: number, seat: Seat, y: number): boolean => dist >= min || (dist > 6 && unseen(seat.x, y, seat.z));
    const minD = reset ? 0 : CHANGE_R, seen = this.seenStamp;
    this.seenStamp = this.furniture.stamp;
    // Část čerstvě obsazených míst se vykreslí až po dalším přehledu (limit vzniku za snímek).
    const beerPending = this.beerSeen && this.want.length ? new Set(this.want.map(w => w.key)) : undefined;
    let beerNow: Set<number> | undefined;
    const freshBeer = (key: number) => {
      (beerNow ??= new Set()).add(key);
      return !this.beerSeen?.has(key) || beerPending?.has(key);
    };
    const offer = (seat: Seat, key: number, y: number, p: number) => {
      const dist = Math.hypot(seat.x - pl.x, seat.z - pl.z);
      const fresh = freshBeer(key);
      const has = this.seated.has(key), taken = seatTaken(key, period, p);
      if (has && ((taken && dist < RELEASE_R) || stays(key, dist))) keep.add(key);
      if (!has && taken && dist < SEAT_ACTIVE_R && (fresh || arrives(dist, minD, seat, y))) want.push({ key, seat, y, d: dist });
    };
    this.beerGardens?.forEachSeat(pl.x, pl.z, RELEASE_R, offer);
    for (const source of this.sources) source.forEachSeat(pl.x, pl.z, RELEASE_R, offer);
    this.furniture.forEachNear(pl.x, pl.z, RELEASE_R, (kind, x, z, h, y, stamp) => {
      if (!SEAT_KINDS.has(kind)) return;
      const beer = kind === 'cafe_table' ? this.beerGardens?.terraceOccupancy(x, z) : undefined;
      if (beer === 0) return; // zavřená zahrádka vyprázdní i místa u hráče
      const near = stamp > seen ? 0 : minD;
      const p = beer ?? occ[kind as 'bench' | 'cafe_table'];
      const party = kind === 'bench' ? benchParty(x, z, period, p) : null;
      let prev: boolean | undefined;
      seatsOf(kind, x, z, h).forEach((seat, i) => {
        const key = seatKey(x, z, i), dist = Math.hypot(seat.x - pl.x, seat.z - pl.z);
        const fresh = beer !== undefined && freshBeer(key);
        const sits = party?.[i], taken = party ? !!sits : seatTaken(key, period, p, prev);
        if (!party) prev = taken;
        const has = this.seated.has(key);
        // lavička se dorovnala na dlažbu, která se nakreslila až po ní
        const by = has ? y - this.seatY.get(key)! : 0;
        if (by) { this.group.raise(this.seated.get(key)!, by); this.seatY.set(key, y); }
        // blízko hráče zůstává, jak je (nikdo se neobjeví ani nezmizí před očima)
        if (has && ((taken && dist < RELEASE_R) || stays(key, dist))) { keep.add(key); return; }
        if (has || !taken || dist >= SEAT_ACTIVE_R || !(fresh || arrives(dist, near, seat, y))) return;
        const at = sits ? { x: seat.x + Math.cos(h) * sits.shift, z: seat.z - Math.sin(h) * sits.shift, heading: h + sits.turn, top: seat.top } : seat;
        want.push({ key, seat: at, y, d: dist });
      });
    });
    const bankNow = new Set<number>();
    this.riverside?.forEachSeat(pl.x, pl.z, RELEASE_R, ({ key, seat, y }) => {
      bankNow.add(key);
      const dist = Math.hypot(seat.x - pl.x, seat.z - pl.z);
      const taken = seatTaken(key, period, stepP), has = this.seated.has(key);
      if (has && (taken || stays(key, dist))) keep.add(key);
      if (!has && taken && dist < SEAT_ACTIVE_R && (arrives(dist, minD, seat, y) || !this.bankSeen.has(key))) want.push({ key, seat, y, d: dist });
    });
    this.bankSeen = bankNow;
    // u pomníků (obruba záhonu u Husa, stupeň sv. Václava)
    for (const st of this.steps) {
      const origin = this.towerOrigin(st.tower);
      if (origin === undefined) continue; // pomník ještě nestojí (dlaždice kolem něj se načítají)
      // obruba u Husa sleduje svah (země pod místem), stupně sv. Václava jsou vodorovné od paty modelu
      const y = st.tower === 'hus' ? this.ctx.collision.groundAt(st.seat.x, st.seat.z).y : origin;
      const fresh = !this.stepsSeen.has(st.tower);
      const dist = Math.hypot(st.seat.x - pl.x, st.seat.z - pl.z);
      if (dist > RELEASE_R) continue;
      const taken = seatTaken(st.key, period, stepP), has = this.seated.has(st.key);
      if (has && (taken || stays(st.key, dist))) { keep.add(st.key); continue; }
      if (!has && taken && dist < SEAT_ACTIVE_R && (fresh || arrives(dist, minD, st.seat, y))) want.push({ key: st.key, seat: st.seat, y, d: dist });
    }
    for (const st of this.steps) if (this.towerOrigin(st.tower) !== undefined) this.stepsSeen.add(st.tower);
    for (const [key, p] of this.seated) if (!keep.has(key)) { this.group.remove(p); this.seated.delete(key); this.seatY.delete(key); }
    this.beerSeen = beerNow;
    want.sort((a, b) => a.d - b.d);
    this.want = want.slice(0, Math.max(0, MAX_SEATED - this.seated.size));
  }

  /** sedí na místě s tímto klíčem někdo? */
  occupied(key: number): boolean { return this.seated.has(key); }

  clear(): void {
    this.last = { x: NaN, z: NaN };
    this.beerSeen = undefined;
    this.group.clear();
    this.bankSeen.clear();
    this.seated.clear();
    this.seatY.clear();
    this.want.length = 0;
  }
}
