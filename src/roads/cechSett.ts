// Křižovatka u severního konce Čechova mostu je v kostkách. Pásy silnic a kolejí z OSM se tu překrývají s různým povrchem,
// takže hranice dlažby a asfaltu vycházela zubatá a s ostrůvky. Kostky proto platí v jednom obrysu: trojúhelníky se jím
// rozříznou, uvnitř dostanou dlažbu, venku zůstanou. Jen barva a kód povrchu, výšky ani tvar se nemění.
import { Buf, C, KIND, roadCode } from './roadGeometry';

/** konvexní obrys dlažby (x, z), po směru hodinových ručiček při pohledu shora */
export const CECH_SETT: readonly (readonly [number, number])[] = [
  [-358.4, -709.2], [-311.2, -728.1], [-308.8, -720.6], [-328.7, -705.2], [-335, -702.9], [-351.7, -699.3], [-355, -699],
];

/** asfalt níž pod mostovkou dlažbu nedostává */
const DECK_FLOOR = 9;
const FLOOR_LIFT = 0.02;
/** jak daleko vně obrysu se ještě zídky snižují a o kolik pod plochu mostovky (m) */
const WALL_REACH = 0.3, WALL_SINK = 0.01, EXPOSED = 0.12;
type P = [number, number, number];

/** obchází obrys po hodinových ručičkách, nebo proti nim: `side` s tímto znaménkem je uvnitř kladná */
const SIGN = Math.sign(CECH_SETT.reduce((s, [x, z], k) => { const [u, v] = CECH_SETT[(k + 1) % CECH_SETT.length]; return s + x * v - u * z; }, 0));
export const inCechSett = (x: number, z: number): boolean => CECH_SETT.every((_, k) => SIGN * side(k, x, z) >= 0);

const edge = (k: number): number => { const [ax, az] = CECH_SETT[k], [bx, bz] = CECH_SETT[(k + 1) % CECH_SETT.length]; return Math.hypot(bx - ax, bz - az); };

/** strana přímky: kladná uvnitř */
function side(k: number, x: number, z: number): number {
  const [ax, az] = CECH_SETT[k], [bx, bz] = CECH_SETT[(k + 1) % CECH_SETT.length];
  return (bx - ax) * (z - az) - (bz - az) * (x - ax);
}

function split(poly: P[], f: (v: P) => number): [P[], P[]] {
  const inside: P[] = [], outside: P[] = [];
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length], a = f(p), b = f(q);
    if (a >= 0) inside.push(p); else outside.push(p);
    if (a >= 0 !== b >= 0) {
      const t = a / (a - b), cut: P = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      inside.push(cut); outside.push(cut);
    }
  }
  return [inside, outside];
}

/** Asfalt předmostí (trojúhelníky po devíti číslech) bez částí uvnitř obrysu: jeho nepravidelný okraj by přes dlažbu z dlaždice
 * dělal schody. */
export function cutCechAsphalt(vertices: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let t = 0; t < vertices.length; t += 9) {
    let inside: P[] = [0, 3, 6].map((k) => [vertices[t + k], vertices[t + k + 1], vertices[t + k + 2]] as P);
    const outside: P[][] = [];
    for (let k = 0; k < CECH_SETT.length && inside.length >= 3; k++) {
      const [keep, cut] = split(inside, (v) => SIGN * side(k, v[0], v[2]));
      if (cut.length >= 3) outside.push(cut);
      inside = keep;
    }
    for (const poly of inside.length < 3 ? [[0, 3, 6].map((k) => [vertices[t + k], vertices[t + k + 1], vertices[t + k + 2]] as P)] : outside)
      for (let k = 1; k + 1 < poly.length; k++) out.push(...poly[0], ...poly[k], ...poly[k + 1]);
  }
  return out;
}

/** kousky dlažby z OSM, které u západního přechodu vybíhaly z obrysu (schod a samostatný ostrůvek): kreslí se asfaltem */
const STRAY = { minX: -362, maxX: -349, minZ: -703, maxZ: -694 };
/** ústí mostu uvnitř obrysu: vozovku tu dřív dával jen asfalt mostu, pod pásy silnic a kolejí proto mohou zůstat díry */
const MOUTH = { minX: -352, maxX: -321.5, minZ: -712, maxZ: -698 };

/** Jak daleko od výšky mostovky (m) smí být povrch, aby patřil na most, a ne na vozovku pod ním nebo vedle. */
const ON_DECK = 0.5;
const onDeck = (height: (x: number, z: number) => number | null, x: number, y: number, z: number): boolean => {
  const deck = height(x, z);
  return deck !== null && y >= DECK_FLOOR && Math.abs(y - deck) <= ON_DECK;
};

/** Ústí mostu, kde výplň ulice nesmí vzniknout: vozovku tam kreslí asfalt mostu. Jen u severního konce (kousek za
 * šikmou hranou) a jen pro povrch ve výšce mostovky. */
export function inCechDeckMouth(x: number, y: number, z: number, height: (x: number, z: number) => number | null): boolean {
  return x > MOUTH.minX && x < MOUTH.maxX && z > -699 - (x + 349) * 8 / 17 && z < MOUTH.maxZ + 2 && onDeck(height, x, y, z);
}

/** Totéž ústí jako poloroviny (uvnitř kladné), aby se výplň dala na hranici rozříznout. */
const MOUTH_PLANES: readonly ((x: number, z: number) => number)[] = [
  (x) => x - MOUTH.minX, (x) => MOUTH.maxX - x, (x, z) => z + 699 + (x + 349) * 8 / 17, (_, z) => MOUTH.maxZ + 2 - z,
];
type XZ = readonly [number, number];

/** Části výplně (konvexní mnohoúhelník) mimo ústí mostu ve výšce `y`; `null` = do ústí nezasahuje, kreslí se celá. */
export function outsideCechMouth(poly: readonly XZ[], y: (x: number, z: number) => number, height: (x: number, z: number) => number | null): XZ[][] | null {
  const area = (p: P[]) => Math.abs(p.reduce((s, [x, , z], k) => s + x * p[(k + 1) % p.length][2] - p[(k + 1) % p.length][0] * z, 0)) / 2;
  let inside: P[] = poly.map(([x, z]) => [x, 0, z]);
  const outside: P[][] = [];
  for (const plane of MOUTH_PLANES) {
    const [keep, cut] = split(inside, (v) => plane(v[0], v[2]));
    if (cut.length >= 3 && area(cut) > 1e-4) outside.push(cut);
    inside = keep;
    if (inside.length < 3) return null;
  }
  if (area(inside) <= 1e-4) return null;
  const x = inside.reduce((s, v) => s + v[0], 0) / inside.length, z = inside.reduce((s, v) => s + v[2], 0) / inside.length;
  return inCechDeckMouth(x, y(x, z), z, height) ? outside.map((p) => p.map(([px, , pz]) => [px, pz] as const)) : null;
}

/** Úseky okraje výplně mimo ústí mostu (nula až dva); `null` = do ústí nezasahuje. */
export function edgeOutsideCechMouth(a: XZ, b: XZ, y: (x: number, z: number) => number, height: (x: number, z: number) => number | null): [XZ, XZ][] | null {
  let from = 0, to = 1;
  for (const plane of MOUTH_PLANES) {
    const p = plane(a[0], a[1]), q = plane(b[0], b[1]);
    if (p <= 0 && q <= 0) return null;
    if (p < 0) from = Math.max(from, p / (p - q));
    else if (q < 0) to = Math.min(to, p / (p - q));
  }
  const at = (t: number): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [x, z] = at((from + to) / 2);
  if (to - from <= 1e-3 || !inCechDeckMouth(x, y(x, z), z, height)) return null;
  return ([[0, from], [to, 1]] as const).filter(([s, t]) => t - s > 1e-3).map(([s, t]) => [at(s), at(t)]);
}

/** Zídky, které pod mostovkou klesají ke spodní vozovce, nesmí horní hranou vyčnívat nad její povrch (tenké světlé čáry).
 * Zídky zůstanou, jen jejich horní okraj klesne pod mostovku: v obrysu dlažby a těsně u něj vždy, jinde (chodník vedle
 * vozovky) jen když vyčnívá nejvýš o `EXPOSED`; vyšší zeď je skutečná. */
export function sinkCechWalls(b: Buf, height: (x: number, z: number) => number | null): void {
  for (const i of b.idx) {
    const code = b.road[4 * i + 3], x = b.pos[3 * i], y = b.pos[3 * i + 1], z = b.pos[3 * i + 2];
    // líc zídky: kind obrubník, bit 8 a u < −0,5 (WALL_FACE v roadGeometry)
    if (((code >> 8) & 15) !== KIND.curb || !(code & 8) || b.road[4 * i] >= -0.5 || y < DECK_FLOOR) continue;
    const deck = height(x, z);
    if (deck === null || y <= deck - WALL_SINK) continue;
    if (y > deck + EXPOSED && CECH_SETT.some((_, k) => SIGN * side(k, x, z) < -WALL_REACH * edge(k))) continue;
    b.pos[3 * i + 1] = deck - WALL_SINK;
  }
}

/** Spodní vrstva dlažby v ústí mostu na profilu mostovky: co nezakryje žádný pás ani výplň, je pořád dlážděné. */
export function floorCechSett(bufs: Buf[], quad: (x: number, z: number) => number, height: (x: number, z: number) => number | null): void {
  const step = 1.5, code = roadCode(0, false, 0, false, true, KIND.carriage);
  for (let x0 = MOUTH.minX; x0 < MOUTH.maxX; x0 += step) for (let z0 = MOUTH.minZ; z0 < MOUTH.maxZ; z0 += step) {
    let poly: P[] = [[x0, 0, z0], [x0, 0, z0 + step], [x0 + step, 0, z0 + step], [x0 + step, 0, z0]];
    for (let k = 0; k < CECH_SETT.length && poly.length >= 3; k++) poly = split(poly, (v) => SIGN * side(k, v[0], v[2]))[0];
    if (poly.length < 3) continue;
    const ys = poly.map(([x, , z]) => height(x, z));
    if (ys.some((y) => y === null || y < DECK_FLOOR)) continue;
    const b = bufs[quad(x0 + step / 2, z0 + step / 2)];
    // nad plochou mostovky, jinak by s ní problikávala; pod výplní mezi pásy
    const v = poly.map(([x, , z], i) => b.v(x, ys[i]! + FLOOR_LIFT, z, C.sett, x, z, 50, code, 0));
    for (let k = 1; k + 1 < v.length; k++) b.idx.push(v[0], v[k], v[k + 1]);
  }
}

/** Trojúhelníky ostrůvku vně obrysu dostanou asfalt na vlastních vrcholech (sdílené by přebarvily i sousedy). */
function clearStray(b: Buf, height: (x: number, z: number) => number | null): void {
  for (let t = 0; t < b.idx.length; t += 3) {
    const ids = [b.idx[t], b.idx[t + 1], b.idx[t + 2]], code = b.road[ids[0] * 4 + 3];
    const x = (b.pos[3 * ids[0]] + b.pos[3 * ids[1]] + b.pos[3 * ids[2]]) / 3, z = (b.pos[3 * ids[0] + 2] + b.pos[3 * ids[1] + 2] + b.pos[3 * ids[2] + 2]) / 3;
    const kind = (code >> 8) & 15;
    if ((kind !== KIND.carriage && kind !== KIND.nonAsphalt && !(kind === KIND.tram && !(code & 64))) || !(code & 128) || x < STRAY.minX || x > STRAY.maxX || z < STRAY.minZ || z > STRAY.maxZ || inCechSett(x, z)) continue;
    // jen povrch na mostovce: nábřeží a vozovka pod mostem ve stejném obdélníku zůstávají, jak jsou
    if (!ids.every((i) => onDeck(height, b.pos[3 * i], b.pos[3 * i + 1], b.pos[3 * i + 2]))) continue;
    for (const [k, i] of ids.entries()) {
      b.idx[t + k] = b.v(b.pos[3 * i], b.pos[3 * i + 1], b.pos[3 * i + 2], C.asphalt, b.road[4 * i], b.road[4 * i + 1], b.road[4 * i + 2], b.road[4 * i + 3] - 128, b.mask[i] / 255, b.lane[i]);
    }
  }
}

/** Vrací, zda dlaždice v obrysu něco má. */
export function paintCechSett(b: Buf, height: (x: number, z: number) => number | null): boolean {
  let any = false;
  const out: number[] = [];
  const minX = Math.min(...CECH_SETT.map((p) => p[0])), maxX = Math.max(...CECH_SETT.map((p) => p[0]));
  const minZ = Math.min(...CECH_SETT.map((p) => p[1])), maxZ = Math.max(...CECH_SETT.map((p) => p[1]));
  for (let t = 0; t < b.idx.length; t += 3) {
    const ids = [b.idx[t], b.idx[t + 1], b.idx[t + 2]], code = b.road[ids[0] * 4 + 3], kind = (code >> 8) & 15;
    const xs = ids.map((i) => b.pos[3 * i]), zs = ids.map((i) => b.pos[3 * i + 2]);
    // jen vozovka a pás trati v asfaltu nebo dlažbě; štěrkové těleso (bit 64) a značení zůstávají
    const paintable = kind === KIND.carriage || kind === KIND.nonAsphalt || (kind === KIND.tram && !(code & 64));
    if (!paintable || Math.max(...xs) < minX || Math.min(...xs) > maxX || Math.max(...zs) < minZ || Math.min(...zs) > maxZ ||
      ids.some((i) => b.pos[3 * i + 1] < DECK_FLOOR)) { out.push(...ids); continue; }
    let inside: P[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const outside: P[][] = [];
    const at = (v: P) => [v[0] * xs[0] + v[1] * xs[1] + v[2] * xs[2], v[0] * zs[0] + v[1] * zs[1] + v[2] * zs[2]] as const;
    for (let k = 0; k < CECH_SETT.length && inside.length >= 3; k++) {
      const [keep, cut] = split(inside, (v) => SIGN * side(k, ...at(v)));
      if (cut.length >= 3) outside.push(cut);
      inside = keep;
    }
    if (inside.length < 3) { out.push(...ids); continue; }
    any = true;
    const corner = (v: P, paint: boolean): number => {
      const mix = (a: number[], size: number, c: number) => v[0] * a[ids[0] * size + c] + v[1] * a[ids[1] * size + c] + v[2] * a[ids[2] * size + c];
      const n = b.pos.length / 3;
      for (let c = 0; c < 3; c++) { b.pos.push(mix(b.pos, 3, c)); b.col.push(paint ? C.sett[c] : Math.round(mix(b.col, 3, c))); }
      // dlažba: bit 128, vozovka navíc bez pruhů a čar (bity 0–6); zlomek pořadí vrstvy zůstává
      const painted = kind === KIND.tram ? Math.floor(code) | 128 : (Math.floor(code) & ~127) | 128;
      b.road.push(mix(b.road, 4, 0), mix(b.road, 4, 1), mix(b.road, 4, 2), paint ? painted + (code - Math.floor(code)) : code);
      b.mask.push(Math.round(mix(b.mask, 1, 0))); b.lane.push(b.lane[ids[0]]);
      return n;
    };
    for (const [poly, paint] of [[inside, true], ...outside.map((p) => [p, false] as const)] as const) {
      const v = poly.map((p) => corner(p, paint));
      for (let k = 1; k + 1 < v.length; k++) out.push(v[0], v[k], v[k + 1]);
    }
  }
  b.idx = out;
  clearStray(b, height);
  return any;
}
