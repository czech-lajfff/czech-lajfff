import { collectGroups, restoreGroups, type Neighbours, type Seams } from './iprLodGroups';
import { ringArea } from '../core/util';
import type { BuildingRec, Coords, LodBuilding } from '../data/types';

type Footprint = Pick<BuildingRec, 'id' | 'p' | 'holes'>;

// Obě vrstvy dekódují OSM souřadnice stejně. Nespojujeme blízké hrany.
const pointKey = (p: Coords, i: number) => `${p[i]},${p[i + 1]}`;
const edgeKey = (a: string, b: string) => `${a}|${b}`;
const points = (p: Coords) => Array.from({ length: p.length / 2 }, (_, i) => pointKey(p, 2 * i));

/** Klíče hran orientované s vnitřkem budovy vlevo, i na hraně dvora. */
function edges(p: Coords, hole = false): string[] {
  const ring = points(p), forward = (ringArea(p) > 0) !== hole;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return forward ? edgeKey(a, b) : edgeKey(b, a);
  });
}

function opposite(edge: string): string {
  const i = edge.indexOf('|');
  return edgeKey(edge.slice(i + 1), edge.slice(0, i));
}

/** Uchová jen plné obrysy sousedů s doloženou hranou, nezadrží buffer dlaždice. */
export function collectIprLodEdges(all: readonly Footprint[], selected: readonly Footprint[]): Neighbours {
  const shared = new Map<string, number>();
  for (const b of selected) {
    for (const edge of [...edges(b.p), ...(b.holes ?? []).flatMap(p => edges(p, true))]) {
      shared.set(opposite(edge), shared.has(opposite(edge)) ? -1 : b.id);
    }
  }
  const seen = new Set<number>(), neighbours = new Map<number, Coords>();
  for (const b of all) {
    const key = b.id >>> 0; // ID v lod.bin
    if (seen.has(key)) {
      neighbours.delete(key);
      continue;
    }
    seen.add(key);
    if (key === PROKOP && (b.id !== key || b.holes?.length !== 1)) continue;
    if ((key === VACLAVSKE_NEIGHBOUR || key === TRZISTE_WING || key === DORFLER_BLOCK || key === DORFLER_COURT || key === KOLOWRAT_WING ||
         key === HERZOG_NEIGHBOUR || key === WING || key === COURT) &&
        (b.id !== key || b.holes?.length)) continue;
    // Druhý soused nemá hranu přímo s IPR. Obě opravy tvoří jeden celek.
    if (key === DORFLER_COURT && selected.some(v => v.id === DORFLER)) neighbours.set(key, b.p.slice());
    if (key === COURT && selected.some(v => v.id === NERUDOVA)) neighbours.set(key, b.p.slice());
    if (edges(b.p).some(edge => {
      const owner = shared.get(edge);
      return owner !== undefined && owner !== b.id;
    })) neighbours.set(key, b.p.slice());
  }
  // Také vlastník musí být v podkladu LOD0 jednoznačný po převodu na u32.
  if (selected.some(b => b.id === TRZISTE) && all.filter(b => (b.id >>> 0) === TRZISTE).length !== 1) {
    neighbours.delete(TRZISTE_WING);
    neighbours.delete(PROKOP);
  }
  if (selected.some(b => b.id === VACLAVSKE) && all.filter(b => (b.id >>> 0) === VACLAVSKE).length !== 1) {
    neighbours.delete(VACLAVSKE_NEIGHBOUR);
  }
  return neighbours;
}

export function collectIprLodNeighbours(all: readonly Footprint[], selected: readonly Footprint[]): Neighbours {
  const neighbours = collectIprLodEdges(all, selected);
  collectGroups(all, selected, neighbours);
  return neighbours;
}

// Václavské náměstí. Devět vrcholů po zjednodušení překročilo mez
// pro LOD1. Obdélník souseda překrývá dům 30249560 přes dvě hrany.
export const VACLAVSKE = 30249560, VACLAVSKE_NEIGHBOUR = 30249558;
const vaclavskeLod = Float32Array.of(81.8, 839.4, 95.2, 841, 93.7, 859.6, 79.7, 858.7);
const vaclavskeBox = Float32Array.of(109.2, 860.9, 86.6, 886.2, 69.1, 870.6, 91.7, 845.3);
const vaclavskeNeighbour = Float32Array.of(
  88.5, 884.1, 77.6, 878.2, 79.7, 858.7, 88.6, 859.6, 88.7, 859.3, 90.3, 859.4,
  90.2, 863.2, 90.6, 863.2, 92.3, 864.1, 96.2, 859.8, 104.1, 858.5, 109.2, 860.9,
);

// Tržiště. U 30790266 nahradil celý obrys minRect. Dvě sousední
// tětivy 4440569 zasahují do střechy a do obnoveného křídla.
// Dvůr, výška a pochozí střecha 4440569 zůstanou v detailu beze změny.
const PROKOP = 4440569;
export const TRZISTE = 73785;
export const TRZISTE_WING = 30790266;
const trzisteLod = Float32Array.of(
  -1209.1, 114.3, -1211.1, 114.4, -1211.7, 107.5, -1208.2, 107.1,
  -1209.5, 94, -1238, 84.8, -1230, 121, -1208.8, 119.6,
);
const trzisteBox = Float32Array.of(-1196.8, 116.7, -1193.4, 146.3, -1226.6, 150.2, -1230, 120.6);
const trzisteWing = Float32Array.of(
  -1217, 119.1, -1215.3, 126.7, -1213.3, 126.3, -1212.7, 128.4, -1214.9, 128.7,
  -1212, 141.3, -1200.7, 140, -1203, 119.1, -1208.8, 119.6, -1208.8, 119, -1196.7, 118,
  -1193.4, 146.3, -1223.5, 148.8, -1226.4, 137.1, -1226.8, 136.9, -1227.5, 133.8, -1227.3, 133.1, -1230, 121,
);
const prokop = Float32Array.of(
  -1208.8, 119, -1209.1, 114.3, -1211.1, 114.4, -1211.7, 107.5, -1195, 106.1, -1194.9, 107.1,
  -1191.3, 106.8, -1190.3, 107, -1189.4, 107.5, -1188.8, 108.5, -1188.6, 110.4, -1189, 111.5,
  -1189.7, 112.4, -1191.2, 112.8, -1190.9, 116.9, -1196.7, 118,
);
const prokopLod = Float32Array.of(...prokop.slice(0, 2), ...prokop.slice(6, 10), ...prokop.slice(18, 20), ...prokop.slice(28, 30));

// Nerudova −4/−1. Sedm hran domu 31616970 navazuje na západní křídlo.
// Po jeho obnově by sousední tětiva protínala roh křídla. Vkládáme do ní
// jediný původní bod, který patří i na roh domu 672991905.
const NERUDOVA = 31616970, WING = 672991906, COURT = 430503885, CORNER = 672991905;
const wingDetail = Float32Array.of(
  -1543.3, -30.6, -1544.8, -19.3, -1542.2, -19.2, -1541.9, -21.9, -1536.8, -21.3,
  -1537.1, -18.7, -1534.2, -18.4, -1533.7, -21.4, -1533, -21.3, -1532.1, -27.6, -1534.7, -28.1,
);
const courtDetail = Float32Array.of(
  -1532.1, -34.7, -1519, -31.9, -1520.5, -25.2, -1526.7, -26.6,
  -1534.7, -28.1, -1534.7, -28.8, -1533.7, -29.9, -1532.3, -33.5,
);
const wingLod = Float32Array.of(...wingDetail.subarray(0, 14), ...wingDetail.subarray(18, 20));
const courtLod = Float32Array.of(...courtDetail.subarray(0, 6), ...courtDetail.subarray(8, 10));
const cornerLod = Float32Array.of(-1533, -21.3, -1532.1, -27.6, -1526.7, -26.6, -1527.8, -20.3);

// U Dorflerů. Z opsaného obdélníku zůstala na tříúsekové hraně
// jediná kotva. Obnovujeme jen ověřený protější dům bez otvorů.
export const DORFLER = 173673188;
const DORFLER_BLOCK = 173673111, DORFLER_COURT = 173673076;
const dorflerLod = Float32Array.of(183.2, 276.5, 205.3, 298.4, 195.2, 309.6, 174, 285.9);
const dorflerBox = Float32Array.of(142, 319.8, 174, 285.9, 197.9, 308.5, 165.9, 342.4);
const dorflerBlock = Float32Array.of(
  172.9, 334.3, 173.3, 334.6, 176, 331.5, 175.7, 331.2, 185.5, 320.3, 185.9, 320.6,
  188.8, 317.5, 188.4, 317.2, 195.2, 309.6, 186.3, 299.9, 178, 290.2, 174, 285.9,
  152, 309.2, 160.3, 318.1, 162.8, 315.5, 166.3, 318.8, 164.7, 320.4, 164.5, 322.7,
  163, 324.3, 158.6, 320.3, 155.2, 324.6, 151.4, 328.7, 166.1, 341.8,
);

// Na protější straně bloku má dvůr v LOD1 tětivu místo pěti hran.
// Vracíme jen konec společné zdi (155,2 / 324,6), ne celý výklenek.
const dorflerCourt = Float32Array.of(
  152, 309.2, 160.3, 318.1, 157.2, 322.2, 156.1, 321, 153.9, 323.4, 155.2, 324.6,
  151.4, 328.7, 166.1, 341.8, 161.2, 347.2, 144.8, 332.5, 134.5, 343.6, 128.2, 338.1, 137.3, 326.1,
);
const dorflerCourtLod = Float32Array.of(...dorflerCourt.subarray(0, 4), ...dorflerCourt.subarray(12, 24));

// Kolowratský palác a nízké křídlo mezi ním a domem 93062.
// V LOD1 nahradil minRect celý členitý obrys, nezůstala žádná kotva.
// Porovnáváme přesné dekódované souřadnice. Do sítě jde kopie z detailu.
export const KOLOWRAT = 32119687;
export const KOLOWRAT_WING = 32119682;
const box = Float32Array.of(-1292, -206.7, -1287.5, -234.4, -1256.8, -229.4, -1261.2, -201.7);
const wing = Float32Array.of(
  -1261.3, -203.3, -1261, -203.2, -1261, -204.1, -1261.2, -204.2, -1261, -206.1,
  -1260.7, -206, -1260.6, -207.2, -1260.9, -207.2, -1259.3, -220, -1259.5, -220.1,
  -1259.5, -221.1, -1268.7, -221.5, -1270, -211.1, -1281.5, -212.9, -1280.3, -223.7,
  -1283.7, -225.5, -1281.6, -232, -1286.4, -234.2, -1288, -231.1, -1291.9, -207,
  -1278.6, -204.5, -1261.4, -202.4,
);
// U Herzogů. Po zjednodušení zůstalo sousedovi 13 vrcholů, takže
// minRect ponechal jen jedinou kotvu. Kontrolní souřadnice jsou v dm
// přesnosti světa, pro vlastní síť se použije výhradně skutečný detail.
export const HERZOG = 37075829;
export const HERZOG_NEIGHBOUR = 37075828;
const neighbourBox = Float32Array.of(-241.9, 523.1, -185.6, 498.3, -179.6, 512, -235.9, 536.8);
const neighbourRing = Float32Array.of(
  -239.2, 529.1, -218.8, 519.6, -218.3, 520.4, -211.4, 517.2, -214.1, 510.9,
  -211.5, 509.7, -211.4, 509.9, -208.4, 508.5, -206.4, 513.7, -203.9, 512.8,
  -203.9, 512.4, -201.7, 511.6, -203.4, 506.9, -185.6, 498.3, -182.3, 506,
  -205.3, 514.8, -203.1, 522.3, -209.6, 524.6, -236.4, 535.7,
);

const sameRing = (a: Coords, b: Coords) => a.length === b.length && a.every((v, i) => v === b[i]);

function reversedRing(full: Coords): Float32Array {
  const restored = new Float32Array(full.length);
  for (let i = 0; i < full.length; i += 2) {
    restored[i] = full[full.length - 2 - i];
    restored[i + 1] = full[full.length - 1 - i];
  }
  return restored;
}

function ownership(buildings: readonly Footprint[], withHoles: boolean): Map<string, number> {
  const out = new Map<string, number>();
  for (const { id, p, holes } of buildings) {
    const boundary = withHoles ? [...edges(p), ...(holes ?? []).flatMap(r => edges(r, true))] : edges(p);
    for (const edge of boundary) out.set(edge, out.has(edge) ? -1 : id);
  }
  return out;
}

function simple(p: Coords): boolean {
  const n = p.length, orient = (a: number, b: number, c: number) =>
    (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
  const overlap = (a: number, b: number, c: number, d: number) =>
    Math.min(p[a], p[b]) <= Math.max(p[c], p[d]) && Math.min(p[c], p[d]) <= Math.max(p[a], p[b]);
  for (let a = 0; a < n; a += 2) {
    const b = (a + 2) % n, prev = (a + n - 2) % n;
    if (orient(prev, a, b) === 0 &&
        (p[prev] - p[a]) * (p[b] - p[a]) + (p[prev + 1] - p[a + 1]) * (p[b + 1] - p[a + 1]) > 0) return false;
    for (let c = a + 4; c < n; c += 2) {
      const d = (c + 2) % n;
      if (d === a) continue;
      if (overlap(a, b, c, d) && overlap(a + 1, b + 1, c + 1, d + 1) &&
          orient(a, b, c) * orient(a, b, d) <= 0 && orient(c, d, a) * orient(c, d, b) <= 0) return false;
    }
  }
  return true;
}

/**
 * Běžně obnoví jen tětivu sdílenou oběma zjednodušenými budovami, jejíž
 * celá původní cesta je hranicí téhož aktivního domu IPR. Ostatní hrany,
 * samostatné dvory a nejednoznačné vazby zůstanou v původním LOD. Celý
 * obrys se vrací jen u ověřených sousedů v Nerudově, u Národní, v centru a na Tržišti.
 */
export function restoreIprLodSeams(
  coarse: readonly Pick<LodBuilding, 'id' | 'p'>[],
  neighbours: ReadonlyMap<number, Coords> & Pick<Neighbours, 'groups'>,
  ipr: ReadonlyMap<number, Footprint>,
): Seams {
  const rims = ownership(coarse, false), sources = ownership([...ipr.values()], true);
  const ids = new Set<number>(), duplicates = new Set<number>(), result = new Map<number, Coords>();
  for (const { id } of coarse) {
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }

  if (ipr.get(TRZISTE)?.holes?.length === 1 && !ipr.has(TRZISTE_WING) && !ipr.has(PROKOP) &&
      [TRZISTE, TRZISTE_WING, PROKOP].every(id => ids.has(id) && !duplicates.has(id))) {
    const wing = neighbours.get(TRZISTE_WING), church = neighbours.get(PROKOP);
    const matches = (id: number, ring: Coords) => sameRing(coarse.find(b => b.id === id)!.p, ring);
    if (wing && church && sameRing(wing, trzisteWing) && sameRing(church, prokop) &&
        matches(TRZISTE, trzisteLod) && matches(TRZISTE_WING, trzisteBox) && matches(PROKOP, prokopLod) &&
        sources.get(opposite(edges(wing)[17])) === TRZISTE &&
        edges(church).slice(1, 3).every(e => sources.get(opposite(e)) === TRZISTE)) {
      result.set(TRZISTE_WING, wing.slice());
      // Dva body na začátku a jeden na konci. Úsek 15→0 leží proti 9→10 křídla.
      result.set(PROKOP, Float32Array.of(...church.slice(0, 8), ...prokopLod.slice(4), ...church.slice(30)));
    }
  }
  if (ipr.has(DORFLER) && !ipr.has(DORFLER_BLOCK) && !ipr.has(DORFLER_COURT) &&
      [DORFLER, DORFLER_BLOCK, DORFLER_COURT].every(id => ids.has(id) && !duplicates.has(id))) {
    const block = neighbours.get(DORFLER_BLOCK), court = neighbours.get(DORFLER_COURT);
    const reduced = coarse.find(b => b.id === DORFLER_COURT)!.p;
    if (block && court && sameRing(block, dorflerBlock) && sameRing(court, dorflerCourt) &&
        sameRing(reduced, dorflerCourtLod) && sameRing(coarse.find(b => b.id === DORFLER)!.p, dorflerLod) &&
        sameRing(coarse.find(b => b.id === DORFLER_BLOCK)!.p, dorflerBox) &&
        edges(block).slice(8, 11).every(edge => sources.get(opposite(edge)) === DORFLER)) {
      result.set(DORFLER_BLOCK, reversedRing(block));
      result.set(DORFLER_COURT, Float32Array.of(...reduced.slice(0, 4), ...court.slice(10, 12), ...reduced.slice(4)));
    }
  }
  if (ipr.has(NERUDOVA) && !ipr.has(WING) && !ipr.has(COURT) &&
      [NERUDOVA, WING, COURT, CORNER].every(id => ids.has(id) && !duplicates.has(id))) {
    const wing = neighbours.get(WING), court = neighbours.get(COURT);
    const matches = (id: number, ring: Coords) => sameRing(coarse.find(b => b.id === id)!.p, ring);
    if (wing && court && sameRing(wing, wingDetail) && sameRing(court, courtDetail) &&
        matches(WING, wingLod) && matches(COURT, courtLod) && matches(CORNER, cornerLod) &&
        edges(wing).slice(1, 8).every(edge => sources.get(opposite(edge)) === NERUDOVA)) {
      result.set(WING, wing.slice());
      // Uzavírací tětiva LOD1 zůstává, poslední tři vrcholy detailu nepatří do této cesty.
      result.set(COURT, court.slice(0, 10));
    }
  }
  for (const { id, p } of coarse) {
    if (ipr.has(TRZISTE) && (id === TRZISTE_WING || id === PROKOP)) continue;
    if (ipr.has(DORFLER) && (id === DORFLER_BLOCK || id === DORFLER_COURT)) continue;
    if (ipr.has(NERUDOVA) && (id === WING || id === COURT)) continue;
    const full = neighbours.get(id);
    if (!full || full.length <= p.length || ipr.has(id) || duplicates.has(id)) continue;
    if (id === VACLAVSKE_NEIGHBOUR) {
      const owner = ipr.get(VACLAVSKE);
      if (owner && !owner.holes?.length && ids.has(VACLAVSKE) && !duplicates.has(VACLAVSKE) &&
          sameRing(coarse.find(b => b.id === VACLAVSKE)!.p, vaclavskeLod) &&
          sameRing(p, vaclavskeBox) && sameRing(full, vaclavskeNeighbour) &&
          edges(full).slice(2, 4).every(edge => sources.get(opposite(edge)) === VACLAVSKE)) {
        result.set(id, full.slice());
      }
      continue;
    }
    if (id === HERZOG_NEIGHBOUR) {
      // Oba úseky zlomené společné hrany musí vlastnit právě aktivní
      // dům U Herzogů. Vinutí detailu i obdélníku je shodné.
      if (sameRing(p, neighbourBox) && sameRing(full, neighbourRing) &&
          ids.has(HERZOG) && !duplicates.has(HERZOG) && ipr.has(HERZOG)) {
        const boundary = edges(full);
        if (sources.get(opposite(boundary[14])) === HERZOG && sources.get(opposite(boundary[15])) === HERZOG) {
          result.set(id, full.slice());
        }
      }
      continue;
    }
    if (id === KOLOWRAT_WING && sameRing(p, box) && sameRing(full, wing) &&
        ids.has(KOLOWRAT) && ids.has(93062) && !duplicates.has(KOLOWRAT) && !duplicates.has(93062)) {
      const boundary = edges(full);
      if (sources.get(opposite(boundary[20])) === KOLOWRAT && sources.get(opposite(boundary[10])) === 93062) {
        // Detail má opačné vinutí než obdélník LOD1.
        result.set(id, reversedRing(full));
      }
      continue;
    }
    const ring = points(full), anchors = points(p), indices = new Map(ring.map((v, i) => [v, i]));
    const direction = Math.sign(ringArea(p));
    if (indices.size !== ring.length || new Set(anchors).size !== anchors.length || !direction) continue;
    const step = Math.sign(ringArea(full)) * direction;
    if (!step) continue;
    const positions = anchors.map(a => indices.get(a));
    if (positions.some(i => i === undefined)) continue;
    const n = ring.length, at = (i: number, offset: number) => (i + step * offset + n) % n;
    const offsets = positions as number[];
    const lengths = offsets.map((a, i) => ((offsets[(i + 1) % offsets.length] - a) * step + n) % n);
    if (lengths.reduce((sum, length) => sum + length, 0) !== n) continue;

    const boundary = edges(p), restored: number[] = [];
    for (const [i, a] of offsets.entries()) {
      restored.push(p[2 * i], p[2 * i + 1]);
      const length = lengths[i], edge = boundary[i], owner = rims.get(opposite(edge));
      if (length <= 1 || rims.get(edge) !== id || owner === undefined || !ipr.has(owner) || duplicates.has(owner)) continue;
      const path = Array.from({ length }, (_, j) => at(a, j));
      const owned = path.every((index, j) => {
        const next = ring[at(a, j + 1)];
        const opposed = direction > 0 ? edgeKey(next, ring[index]) : edgeKey(ring[index], next);
        return sources.get(opposed) === owner;
      });
      if (owned) for (const j of path.slice(1)) restored.push(full[2 * j], full[2 * j + 1]);
    }
    if (restored.length === p.length) continue;
    const candidate = Float32Array.from(restored);
    if (Math.sign(ringArea(candidate)) === direction && simple(candidate)) result.set(id, candidate);
  }
  restoreGroups(coarse, neighbours.groups, ipr, result);
  return result;
}
