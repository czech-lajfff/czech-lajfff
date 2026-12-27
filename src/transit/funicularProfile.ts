// Podélný profil trati lanovky na Petřín nad zářezem u Újezdu: nejvýš skutečných 296 ‰, bez skoků a nikde pod terénem. Do Nebozízku
// trať sleduje nakreslený terén hry a jen se místy zvedne, od Nebozízku nahoru je to přímka z DMR (data/petrinHeights.ts). Přes svah nad
// Nebozízkem vede most, pod kterým se dá projít. Soubor terrain.bin se nemění; stejná plocha platí pro kolej, vůz, stanice i chůzi.
import type { Polyline } from '../core/util';
import { PETRIN_BRIDGE_TOP, PETRIN_LINE, petrinLine } from '../data/petrinHeights';
import { PETRIN_CUT_TO, petrinAt, petrinAxis, petrinPoint } from '../world/petrinCut';
import { CUT_GRADE_END } from './funicularCut';
import { SLAB_HALF } from './funicularTrack';
import { FUNICULAR_ROUTE_METRES, funicularPassingOffset } from './funicularDutyLogic';

type Ground = (x: number, z: number) => number;
/** plocha, pod kterou se dá projít; bez `soffit` je pod ní plné těleso */
export interface RailDeck { y: number; soffit?: number }
/** líc dolní opěry mostu (OSM začíná most už na 285. metru, tam je ale pod deskou jen metr) a horní opěra */
export const BRIDGE = [298.5, PETRIN_BRIDGE_TOP] as const;
/** povrch desky nad plochou trati a tloušťka mostovky: tenká, aby pod ní na cestě 1234073358 prošel člověk */
export const DECK_TOP = 0.06, DECK = 0.3;
/** odkud platí přímka; mezi `FLAT` a `LEVEL` příčný sklon desky přejde z terénu do roviny */
const LEVEL = 292, FLAT = 272;
/** polovina pásu, na kterém platí plocha trati (deska, na které se stojí, je užší: `SLAB_HALF`), a přímé pokračování za osou dat */
const HALF = 2.6, BEND = 120;
/** podíl roviny napříč trati */
const level = (s: number): number => { const t = Math.min(1, Math.max(0, (s - FLAT) / (LEVEL - FLAT))); return t * t * (3 - 2 * t); };

export class FunicularProfile {
  /** výška osy po metru od `CUT_GRADE_END` do `LEVEL` */
  private readonly y: number[];
  private readonly scale: number;

  /** `track` = trať z Újezdu nahoru, `terrain` = nakreslený povrch bez zářezů */
  constructor(private readonly track: Polyline, private readonly terrain: Ground) {
    this.scale = FUNICULAR_ROUTE_METRES / track.length;
    const from = CUT_GRADE_END, n = LEVEL - from, own = Array.from({ length: n + 1 }, (_, i) => this.axisTerrain(from + i)), g = PETRIN_LINE.grade;
    // nejnižší trať nad terénem, která na přímku navazuje a nikde není strmější
    const y = own.map((v, i) => (i > n - 20 ? Math.max(v, petrinLine(from + i)) : v));
    y[n] = petrinLine(LEVEL);
    // druhá kolej výhybny leží na příčném sklonu svahu; oč na metru stoupne proti ose, o to musí být osa mírnější
    const grade = own.map((_, i) => { let most = 0; for (let k = 0; k < 10; k++) most = Math.max(most, (this.across(from + i + (k + 1) / 10) - this.across(from + i + k / 10)) * 10); return g - most; });
    const steep = (): void => { for (let i = n - 1; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - grade[i]); };
    steep();
    // zaoblení lomů; oba konce drží výšku i směr, protože se průměruje s pokračováním za nimi
    const at = (i: number): number => (i > n ? petrinLine(from + i) : i < 0 ? own[0] + (own[1] - own[0]) * i : y[i]);
    for (let k = 0; k < ROUNDS; k++) {
      const next = y.map((_, i) => (at(i - 2) + 2 * at(i - 1) + 3 * at(i) + 2 * at(i + 1) + at(i + 2)) / 9);
      for (let i = 1; i < n; i++) y[i] = Math.max(next[i], own[i]);
    }
    steep();
    this.y = y;
  }

  private axisTerrain(s: number): number {
    const [x, z] = s < BEND ? this.track.sample(s) : petrinPoint(s, petrinAxis(s));
    return this.terrain(x, z);
  }

  /** posun druhé koleje výhybny od osy a o kolik je výš než osa */
  private siding(s: number): number { return s < LEVEL ? funicularPassingOffset(s * this.scale, FUNICULAR_ROUTE_METRES, 1) : 0; }
  private across(s: number): number {
    const off = this.siding(s);
    return off && s >= BEND ? (this.terrain(...petrinPoint(s, petrinAxis(s) + off)) - this.axisTerrain(s)) * (1 - level(s)) : 0;
  }

  /** staničení a vzdálenost od osy koleje (kladná vlevo při jízdě nahoru); dál než 14 m od osy undefined */
  at(x: number, z: number): { s: number; u: number } | undefined {
    const { s, u } = petrinAt(x, z);
    if (s >= BEND) { const off = u - petrinAxis(s); return Math.abs(off) < 14 ? { s, u: off } : undefined; }
    if (s < 60 || u < -14 || u > 24) return undefined;
    const q = this.track.project(x, z);
    if (q.d > 14) return undefined;
    const [ax, az, h] = this.track.sample(q.s);
    return { s: q.s, u: (x - ax) * Math.cos(h) - (z - az) * Math.sin(h) };
  }

  /** výška osy trati bez desky */
  axis(s: number): number { return s >= LEVEL ? petrinLine(s) : sample(this.y, s - CUT_GRADE_END); }

  /** povrch pod kolejí; mimo pás trati a za jeho konci zůstává terén `drawn` */
  surface(x: number, z: number, drawn: number): number {
    const p = this.at(x, z);
    return p && this.covers(p.s, p.u) ? this.height(p.s, drawn) : drawn;
  }

  private covers(s: number, u: number, half = HALF): boolean {
    return s > CUT_GRADE_END && s < PETRIN_CUT_TO && u >= -half && u <= half + this.siding(s);
  }

  private height(s: number, drawn: number): number {
    if (s >= LEVEL) return petrinLine(s);
    // příčný sklon svahu se bere od terénu v ose na stejném místě: osa pak drží profil přesně, i mezi metrovými vzorky
    return this.axis(s) + (drawn - this.axisTerrain(s)) * (1 - level(s));
  }

  /** deska trati jako plocha pro chůzi: těleso až k opěře, na mostě s volným místem pod ní */
  deck(x: number, z: number): RailDeck | undefined {
    const p = this.at(x, z);
    if (!p || p.s > BRIDGE[1] || !this.covers(p.s, p.u, SLAB_HALF)) return undefined;
    const y = this.height(p.s, p.s < LEVEL ? this.terrain(x, z) : 0) + DECK_TOP;
    return p.s < BRIDGE[0] ? { y } : { y, soffit: y - DECK };
  }

  /** okolí všech ploch `deck` i nástupiště u mostu [x0, z0, x1, z1] pro rychlé odmítnutí */
  deckArea(): [number, number, number, number] {
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let s = CUT_GRADE_END; s <= BRIDGE[1] + 2; s += 2) {
      const [x, z] = s < BEND ? this.track.sample(s) : petrinPoint(s, petrinAxis(s));
      box[0] = Math.min(box[0], x - 8); box[1] = Math.min(box[1], z - 8); box[2] = Math.max(box[2], x + 8); box[3] = Math.max(box[3], z + 8);
    }
    return box;
  }

  /** spodek boku desky, jejíž podklad je ve výšce `y`: na mostě tloušťka mostovky, jinde až pod terén */
  foot(x: number, z: number, y: number): number {
    const p = this.at(x, z);
    if (p && p.s >= BRIDGE[0] && p.s <= BRIDGE[1]) return y + DECK_TOP - DECK;
    return Math.min(y - 0.35, this.terrain(x, z) - 0.2);
  }
}
const ROUNDS = 40;
function sample(a: readonly number[], t: number): number { const i = Math.min(a.length - 2, Math.max(0, Math.floor(t))); return a[i] + (a[i + 1] - a[i]) * Math.min(1, Math.max(0, t - i)); }
