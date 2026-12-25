import { packBoundary, packRange, packSlantedStrips } from './iprTrzisteStrips';
import type { GeoArrays } from './buildingGeometry';
import type { BuildingStrip } from './buildingStrips';
import type { IprWallReduction } from './iprWallReduction';

export function packJosefovStrips(g: GeoArrays, walls: IprWallReduction, midX: number, midZ: number, quadrant: number) {
  // Západní polovina. Sever sdílí oblast nábřeží s protějším blokem,
  // na jihu zůstávají kryty oddělené od krátkých příčných pásů.
  if (quadrant === 0) return packBoundary(g, 0, [-500, 0, 62.5, 62.5], 0, 0, 4, 4);
  if (quadrant === 2) return packSlantedStrips(g, 1, 4, 0);
  if (quadrant === 1) {
    // Odvrácenou předponu řadíme příčně po 4 m. Mimo oblast nábřeží
    // ji tak lze ořezat i shora, bez změny hranice nebo testu viditelnosti.
    const strips = packBoundary(g, quadrant, [-500, 0, 62.5, 62.5], 0, 0, 8, 8, { reverse: [0, -1 / 4] });
    // Posledních pět procent pásů podle počtu indexů dělíme i po výšce,
    // ať přízemí nedrží v záběru vysoké vzdálené hřebeny. Začínáme
    // na celé hranici pásu za předponou odvrácených stěn.
    const start = g.backFaceEnd ?? g.capLevels?.at(-1)?.end ?? 0;
    const end = g.detail?.start ?? g.index.length;
    const first = strips.findIndex(s => s.start >= start + (end - start) * 0.95);
    if (first < 0) return strips;
    const { position: p, index } = g;
    const layers = new Map<number, number[]>();
    let cursor = strips[first].start;
    for (let i = cursor; i < end; i += 3) {
      const a = index[i], b = index[i + 1], c = index[i + 2];
      const key = Math.floor(2 * Math.min(p[3*a + 1], p[3*b + 1], p[3*c + 1]));
      let layer = layers.get(key);
      if (!layer) layers.set(key, layer = []);
      layer.push(a, b, c);
    }
    strips.length = first;
    for (const key of [...layers.keys()].sort((a, b) => a - b)) {
      const layer = layers.get(key)!;
      index.set(layer, cursor);
      const packed = packRange(g, cursor, cursor + layer.length, 0, 8, 0)!;
      for (const strip of packed) strips.push(strip);
      cursor += layer.length;
    }
    return strips;
  }
  return packJosefovLevels(g, walls, midX, midZ, quadrant, 104, 176, true);
}

/** Ve východní polovině Josefova jsou vysoké střechy rozptýlené mezi
 * nižší zástavbou. V půdorysném pásu drží i vzdálenou střechu v záběru
 * její přízemí. Za těla domů proto řadíme ještě patra vyšších ploch.
 * Římsy a fasádní detaily zůstanou za nimi na svých původních indexech. */
export function packJosefovLevels(g: GeoArrays, walls: IprWallReduction, midX: number, midZ: number, quadrant: number, xSpan = 104, zSpan = 176, spatial = false) {
  const { position: p, index } = g;
  const end = g.detail?.start ?? index.length;
  const high = 24;
  const caps = g.capLevels ?? [];
  const capEnd = caps.at(-1)?.end ?? 0;
  // Vodorovné kryty jsou už seřazené shora. Přesuneme celé úrovně,
  // u nižších krytů zůstane funkční i ořez při pohledu zdola.
  const count = caps.findIndex(c => c.y < high);
  const levels = count < 0 ? caps.length : count;
  const cut = caps[levels - 1]?.end ?? 0;
  const bins = new Map<number, number[]>();
  let cursor = 0;
  for (let i = 0; i < end; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const y = Math.min(p[3*a + 1], p[3*b + 1], p[3*c + 1]);
    if (i < capEnd ? i >= cut : y < high) {
      index[cursor++] = a;
      index[cursor++] = b;
      index[cursor++] = c;
      continue;
    }
    // Půlmetrové vrstvy s mírným sklonem podél úhlopříčky, příčně
    // dělené po 32 m. Řadíme podle krajů obálky, ne podle těžiště.
    const x = Math.max(p[3*a], p[3*b], p[3*c]);
    const z = Math.min(p[3*a + 2], p[3*b + 2], p[3*c + 2]);
    const diagonal = x - z;
    // Na jihovýchodě oddělíme blízké okapy od vzdálených hřebenů
    // po čtvrtmetrech s menším sklonem podél osy Z. Mění se jen řazení.
    const layer = quadrant === 3 ? Math.floor(4 * (y + x / xSpan - z / zSpan))
      : Math.floor(2 * (y + diagonal / 128));
    const key = (layer * 1024 + Math.floor(diagonal / 32)) * 1024 + Math.floor(x / 32);
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = []);
    bin.push(a, b, c);
  }
  if (cut) g.capLevels = caps.slice(levels).map(c => ({ y: c.y, end: c.end - cut }));
  const lower = { ...g, index: index.subarray(0, cursor), detail: undefined };
  // Na jihovýchodě patří i nízké kryty do příčných pásů od jihu.
  // Přiřazení celých trojic zachová vrchní vrstvy i začátek detailů.
  if (spatial) g.capLevels = lower.capLevels = undefined;
  const strips = (spatial ? packSlantedStrips(lower, 2, 4, -3 / 4) : walls.pack(lower, midX, midZ)) ?? [];
  for (const key of [...bins.keys()].sort((a, b) => a - b)) {
    const bin = bins.get(key)!;
    const strip: BuildingStrip = { start: cursor, end: cursor + bin.length,
      min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const v of bin) for (let axis = 0; axis < 3; axis++) {
      const t = p[3*v + axis];
      strip.min[axis] = Math.min(strip.min[axis], t);
      strip.max[axis] = Math.max(strip.max[axis], t);
    }
    index.set(bin, cursor);
    cursor = strip.end;
    strips.push(strip);
  }
  return strips.length ? strips : undefined;
}
