// Zářez trati lanovky u Újezdu: kolej klesá pod lávku (OSM 25915876) a do stanice pod úrovní ulice, do vestibulu se z nástupiště
// vychází po schodech nahoru. Čistá geometrie bez kreslení: dno i obrys odtud berou terén, kolize, kolej i stanice.
// Podklady: fotografie z lávky (Commons, Lopatalopez, 2. 10. 2026, CC BY 4.0) a popis stanice s výtahem „do horního patra“
// (bakalářská práce o bezbariérovosti lanovky, dk.upce.cz). Výšky jsou odhad z podjezdu pod lávkou, zaměřené nejsou.
import type { Polyline } from '../core/util';
import { funicularPose, platformTreads, type FunicularPose } from './funicularPlatforms';

/** kde kolej vyjde na dnešní terén, kde končí zdi (m trati od Újezdu) a sklon mezi stanicí a terénem */
export const CUT_GRADE_END = 80, CUT_END = 68, CUT_GRADE = 0.215;
/** líc zdí a okraj výřezu v terénu od osy koleje (m); ve stanici je výřez širší o tloušťku stěn */
export const CUT_WALL = 2.6, CUT_HALF = 3, CUT_STATION_HALF = 3.4;
/** hala Újezd v m z kopce od středu stojícího vozu: horní čelo s portálem a konec nástupišť */
export const UJEZD_HALL = [-7, 7.8] as const;
/**
 * Východ podle OSM (1561300653, 390797487): z přechodu za vozem dveřmi v pravé stěně haly, po schodech stranou, na podestě
 * se zalomí a dveřmi budovy 390797488 vyjde na náměstíčko. V osách haly (`u` kladné vlevo při pohledu z kopce): `d0`–`d1` =
 * šířka prvního ramene, `far`–`near` = šířka druhého, `out` = líc dveří. Přímo za halou stojí činžovní dům 519682728.
 */
export const UJEZD_EXIT = { hall: 11.9, d0: 9.3, d1: 11.9, far: -10.6, near: -8.2, out: 18.2, foot: -4 } as const;
const CROSSING = 6.4, RISER = 0.17, TREAD = 0.3, CUT_LIP = 0.15;
/** schodiště a chodba východu: stupeň nebo podesta v osách haly, `along` = ke které ose stoupá */
export interface ExitStep { u: readonly [number, number]; d: readonly [number, number]; y: number; along: 'u' | 'd' }

export interface CutSection { /** m trati, záporné za jejím začátkem */ s: number; x: number; z: number; half: number; floor: number }
type Ground = (x: number, z: number) => number;

export class FunicularCut {
  /** poloha vozu stojícího ve stanici */
  readonly pose: FunicularPose;
  /** plocha před schody ve výšce nejnižšího stupně nástupiště */
  readonly landing: number;
  /** schody do vestibulu zdola nahoru; mezi rameny je podesta, poslední plocha je chodba ke dveřím */
  readonly stairs: ExitStep[] = [];
  /** obrys výřezu shora (konec zářezu) dolů (čelo haly u domu): osa, poloviční šířka a výška dna; skok šířky má dva řezy na témže místě */
  readonly sections: CutSection[] = [];
  private readonly end: number;
  private readonly bounds: readonly [number, number, number, number];

  /** `track` = trať z Újezdu nahoru, `dock` = staničení středu stojícího vozu na ní, `terrain` = povrch bez zářezu */
  constructor(private readonly track: Polyline, private readonly dock: number, terrain: Ground) {
    const [ex, ez] = track.sample(CUT_GRADE_END);
    this.end = terrain(ex, ez);
    const [cx, cz, up] = this.sample(this.dock);
    this.pose = funicularPose((x, z) => this.rail(this.at(x, z).s), cx, cz, up + Math.PI);
    const treads = platformTreads(this.pose, (d) => this.rail(this.dock - d), UJEZD_HALL);
    this.landing = treads[treads.length - 1].y;
    // první rameno stoupá stranou k podestě, druhé podél domu ke dveřím ve výšce náměstíčka
    const E = UJEZD_EXIT, door = this.point((E.far + E.near) / 2, E.out + 0.3), rise = terrain(door[0], door[1]) - this.landing;
    const n = Math.ceil(rise / RISER), first = Math.round((E.foot - E.near) / TREAD);
    for (let i = 1; i <= n; i++) {
      const y = this.landing + rise * i / n, d = E.d1 + TREAD * (i - first - 2), u = E.foot - TREAD * (i - 1);
      if (i <= first) this.stairs.push({ u: [u - TREAD, u], d: [E.d0, E.d1], y, along: 'u' });
      else if (i === first + 1) this.stairs.push({ u: [E.far, E.near], d: [E.d0, E.d1], y, along: 'u' });
      else this.stairs.push({ u: [E.far, E.near], d: [d, i === n ? E.out : d + TREAD], y, along: 'd' });
    }
    const top = this.dock - UJEZD_HALL[0], section = (s: number, half: number): void => { const [x, z] = this.sample(s); this.sections.push({ s, x, z, half, floor: this.floor(s) }); };
    for (let s = CUT_END; s > top + 1; s -= 4) section(s, CUT_HALF);
    section(top, CUT_HALF); section(top, CUT_STATION_HALF); section(this.dock - UJEZD_HALL[1], CUT_STATION_HALF); section(this.dock - E.hall - 0.2, CUT_STATION_HALF);
    const reach = [this.point(E.far, E.d0), this.point(E.far, E.out)];
    const xs = [...this.sections.map((q) => q.x), ...reach.map((q) => q[0])], zs = [...this.sections.map((q) => q.z), ...reach.map((q) => q[1])], m = CUT_STATION_HALF + 1;
    this.bounds = [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m];
  }

  /** výška koleje bez vlastní konstrukce; nad `CUT_GRADE_END` platí terén */
  rail(s: number): number { return this.end - CUT_GRADE * (CUT_GRADE_END - s); }

  /** bod osy, i za začátkem trati */
  sample(s: number): [number, number, number] {
    const [x, z, h] = this.track.sample(s), k = Math.min(0, s);
    return [x + Math.sin(h) * k, z + Math.cos(h) * k, h];
  }

  /** bod v osách haly (u vlevo, d z kopce od středu vozu) */
  point(u: number, d: number): [number, number] { const s = Math.sin(this.pose.heading), c = Math.cos(this.pose.heading); return [this.pose.x + c * u + s * d, this.pose.z - s * u + c * d]; }

  /** podlaha východu mimo halu, i s okrajem pod jeho zdmi; jinde undefined */
  private exitFloor(u: number, d: number): number | undefined {
    const E = UJEZD_EXIT, L = CUT_LIP;
    if (u < E.far - L || u > -CUT_STATION_HALF || d < E.d0 - L || d > E.out || (d > E.d1 + L && u > E.near + L)) return undefined;
    if (d <= E.d1 && u > E.foot) return this.landing;
    const up = d > E.d1 && u <= E.near + L, x = Math.min(Math.max(u, E.far), (up ? E.near : E.foot) - 1e-6), z = up ? d : Math.min(Math.max(d, E.d0), E.d1 - 1e-6);
    return this.stairs.find((k) => x >= k.u[0] - 1e-6 && x <= k.u[1] && z >= k.d[0] - 1e-6 && z <= k.d[1] + 1e-6)?.y;
  }

  /** přechod za vozem a schody do ulice pro halu stanice */
  get exit(): { from: number; landing: number; stairs: readonly ExitStep[] } { return { from: CROSSING, landing: this.landing, stairs: this.stairs }; }

  /** staničení a vzdálenost od osy (kladná vpravo při pohledu dolů) */
  at(x: number, z: number): { s: number; u: number } {
    let { s } = this.track.project(x, z);
    const [ax, az, h] = this.track.sample(s), dx = x - ax, dz = z - az;
    if (s < 1e-6) s = Math.min(0, dx * Math.sin(h) + dz * Math.cos(h));
    return { s, u: dx * Math.cos(h) - dz * Math.sin(h) };
  }

  /** dno na ose: kolej, za vozem přechod */
  floor(s: number): number { return this.dock - s < CROSSING ? this.rail(s) : this.landing; }

  /** povrch pod kolejí: v zářezu dno, posledních pár metrů plynule přejde na nakreslený terén `drawn` */
  surface(x: number, z: number, drawn: number): number {
    const floor = this.height(x, z);
    if (floor === undefined) return drawn;
    const k = Math.max(0, 1 - (CUT_END - this.at(x, z).s) / 6);
    return k && drawn > floor ? floor + (drawn - floor) * k : floor;
  }

  /** dno zářezu a stanice, mimo ně undefined; nástupiště leží nad ním a mají vlastní plochy */
  height(x: number, z: number): number | undefined {
    const [x0, z0, x1, z1] = this.bounds;
    if (x < x0 || x > x1 || z < z0 || z > z1) return undefined;
    const { s, u } = this.at(x, z), S = this.sections;
    if (s > CUT_END) return undefined;
    // `at` má kladnou stranu vpravo při pohledu dolů, osy haly vlevo
    if (u > CUT_STATION_HALF) return this.exitFloor(-u, this.dock - s);
    if (s < S[S.length - 1].s) return undefined;
    return Math.abs(u) <= (s <= this.dock - UJEZD_HALL[0] ? CUT_STATION_HALF : CUT_HALF) ? this.floor(s) : undefined;
  }
}
