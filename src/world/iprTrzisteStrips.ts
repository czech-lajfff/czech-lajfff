import { Matrix4, PerspectiveCamera, Vector3, type Camera } from 'three';
import type { GeoArrays } from './buildingGeometry';
import type { BuildingStrip } from './buildingStrips';

// Od vnější hrany kvadrantu dovnitř, po obvodu dlaždice vždy o 90°
// pootočené (pořadí kvadrantů x0z0, x1z0, x0z1, x1z1).
const axes = [[1, 0], [0, 1], [0, -1], [-1, 0]] as const;

/** LOD0 ve workeru, po packRoofCaps. Nízký kryt by před stěnami blokoval
 * ořez celého začátku i tehdy, když leží mimo záběr. Spodní čtvrtinu
 * indexů krytů (po celých plochách) proto zařadíme do prostorových pásů.
 * Viditelnost těchto ploch zespodu opět řeší jednostranný materiál. */
export function packTrzisteStrips(g: GeoArrays, quadrant: number): BuildingStrip[] | undefined {
  keepHighCaps(g, 3 / 4);
  return packSlantedStrips(g, quadrant, 32, 1 / 8);
}

/** Bloky Nerudovy podél hranice s Tržištěm. Na východě poběží
 * jemnější příčné pásy i podél náměstí. Kryty řadíme s fasádami. */
export function packNerudovaEast(g: GeoArrays, quadrant: number): BuildingStrip[] {
  return quadrant === 1
    ? packBoundary(g, 1, [-1500, -125, 125, 125], 0, 1)
    : packBoundary(g, 3, [-1375, -125, 187.5, 62.5], 1, -1 / 4, 8, 4);
}

function keepHighCaps({ capLevels }: GeoArrays, fraction: number): void {
  if (capLevels?.length) {
    const limit = capLevels.at(-1)!.end * fraction;
    while (capLevels.length && capLevels.at(-1)!.end > limit) capLevels.pop();
  }
}

// Kvádry pokrývají části bloků a přilehlých ulic po obou stranách
// hranice. Stejnou oblast předává worker hlavnímu průchodu. Stíny
// pracují nezávisle se všemi pásy obou částí.
export type Block = readonly [x: number, z: number, halfX: number, halfZ: number];

export function packBoundary(
  g: Pick<GeoArrays, 'position' | 'index' | 'capLevels' | 'detail' | 'backFaceEnd' | 'backFaceBox'>,
  quadrant: number, box: Block, axis: number, skew: number, width = 8, depth = 8,
  { reverse, minZ }: { reverse?: readonly [axis: number, skew: number]; minZ?: number } = {},
): BuildingStrip[] {
  const centre = new Vector3(box[0], 32, box[1]);
  const halfSize = new Vector3(box[2], 32, box[3]);
  g.backFaceBox = box;
  const { position, index } = g;
  const end = g.detail?.start ?? index.length;
  const a = new Vector3(), u = new Vector3(), v = new Vector3(), n = new Vector3();
  const toEye = new Vector3();
  const radius = halfSize.length(), e = 0.04;
  let split = 0;
  for (let i = 0; i < end; i += 3) {
    if (minZ !== undefined && (position[index[i] * 3 + 2] < minZ ||
      position[index[i + 1] * 3 + 2] < minZ || position[index[i + 2] * 3 + 2] < minZ)) continue;
    a.fromArray(position, index[i] * 3);
    u.fromArray(position, index[i + 1] * 3).sub(a);
    v.fromArray(position, index[i + 2] * 3).sub(a);
    n.crossVectors(u, v);
    toEye.subVectors(centre, a);
    // Maximum n·(oko − a) v celém kvádru. Vycházíme z vinutí skutečných
    // Float32 vrcholů, nikoli ze stínovacích normál. Při chybě polohy
    // každého vrcholu do e se každá hrana změní nejvýše o 2e.
    const maxDot = n.dot(toEye) + Math.abs(n.x)*halfSize.x + Math.abs(n.y)*halfSize.y + Math.abs(n.z)*halfSize.z;
    const normalError = 2*e*(u.length() + v.length()) + 4*e*e;
    const margin = e*n.length() + normalError*(toEye.length() + radius + e);
    if (!(maxDot < -margin)) continue;
    for (let j = 0; j < 3; j++) {
      const t = index[split + j];
      index[split + j] = index[i + j];
      index[i + j] = t;
    }
    split += 3;
  }
  g.capLevels = undefined;
  g.backFaceEnd = split;
  const back = reverse ? packRange(g, 0, split, reverse[0], 4, reverse[1], 4)
    : packRange(g, 0, split, quadrant, 32, 1 / 8);
  return [...(back ?? []), ...(packRange(g, split, end, axis, width, skew, depth) ?? [])];
}

export function packTrzisteEast(g: GeoArrays, quadrant: number): BuildingStrip[] {
  if (quadrant === 2) return packBoundary(g, quadrant, [-1437.5, 0, 62.5, 62.5], 0, 0);
  if (quadrant === 3) return packTrzisteBlock(g, quadrant, 3, -1 / 2);

  const strips = packTrzisteBlock(g, quadrant, 1, 1 / 8);
  const split = g.backFaceEnd!, end = g.detail?.start ?? g.index.length;
  // Severní čtvrtinu ponecháme v pásech podél Nerudovy, zbytek od východu.
  const limit = split + (end - split) / 4;
  const first = strips.findIndex(strip => strip.start >= limit);
  if (first >= 0) {
    const start = strips[first].start;
    strips.length = first;
    strips.push(...(packRange(g, start, end, 3, 4, -1 / 8, 4) ?? []));
  }
  // D125. V severní polovině bloku sledují kratší pásy podélnou
  // zástavbu. Dělicí index leží na hranici pásu za odvrácenými čely.
  const middle = strips.find(strip => strip.start >= split + (end - split) / 2);
  if (!middle) return strips;
  return [
    ...strips.filter(strip => strip.end <= split),
    ...(packRange(g, split, middle.start, 1, 4, -1 / 16, 4) ?? []),
    // Jižní polovina si zachová směr podél ulice. Jemnější
    // dvoumetrové pásy oddělují výplně od sousedních fasád.
    ...(packRange(g, middle.start, end, 3, 2, -1 / 8, 2) ?? []),
  ];
}

// Východní bloky podél rozhraní dlaždic. Odvrácená čela tvoří
// samostatnou část od jihu v Q1 a od západu v Q3. Mimo kvádr i ve stínu se
// prochází i tato část, proto respektuje sklon příčných ulic.
function packTrzisteBlock(g: GeoArrays, q: number, axis: number, skew: number): BuildingStrip[] {
  // Pro vzdálenější jižní blok vyčleníme užší pás podél rozhraní.
  return q === 1
    ? packBoundary(g, q, [-1375, 0, 100, 50], axis, skew, 8, 8, { reverse: [2, 1 / 2] })
    : packBoundary(g, q, [-1375, 0, 87.5, 37.5], axis, skew, 8, 8, { reverse: [0, -1 / 4] });
}

const identity = new Matrix4(), eye = new Vector3();

export function behindTrzisteEast(camera: Camera, world: Matrix4, box?: Block): boolean {
  if (!(camera instanceof PerspectiveCamera) || !world.equals(identity)) return false;
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
  // Jen běžná perspektiva a tuhá kamera. Zrcadlení ani změnu měřítka
  // nepřenášíme do prostorové rezervy spočtené v metrech.
  const view = camera.matrixWorldInverse;
  if (!(Math.abs(camera.matrixWorld.determinant() - 1) < 1e-8 && camera.matrixWorld.getMaxScaleOnAxis() < 1 + 1e-8 && Math.abs(view.determinant() - 1) < 1e-8 && view.getMaxScaleOnAxis() < 1 + 1e-8)) return false;
  // Při nesouladu polohy oka a skutečné matice pohledu čelo ponecháme.
  if (!(eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(view).lengthSq() < 1e-10)) return false;
  return !!box && Math.abs(m[12] - box[0]) <= box[2] && Math.abs(m[13] - 32) <= 32 &&
    Math.abs(m[14] - box[1]) <= box[3] &&
    p[0] > 0 && p[5] > 0 && p[1] === 0 && p[4] === 0 && p[3] === 0 && p[7] === 0 &&
    p[11] === -1 && p[12] === 0 && p[13] === 0 && p[15] === 0;
}

/** Pásy po 8 m od zvolené strany. Zkosení rozloží i dlouhé řady fasád
 * rovnoběžné s osou. Dlouhá stěna patří do nejvnitřnějšího pásu,
 * do kterého zasahuje. */
export function packSlantedStrips(
  g: Pick<GeoArrays, 'position' | 'index' | 'detail' | 'capLevels'>,
  quadrant: number, laneWidth: number, skew: number, order: 'inward' | 'west' | 'slope' = 'inward',
): BuildingStrip[] | undefined {
  return packRange(g, g.capLevels?.at(-1)?.end ?? 0, g.detail?.start ?? g.index.length, quadrant, laneWidth, skew, 8, order);
}

/** Rytířská, LOD0 s IPR. Severní bloky řadíme v šikmých pásech,
 * nízké kryty zůstanou v pásu fasády. Jihozápad si ponechá řazení od západu. */
export function packRytirskaStrips(g: GeoArrays, quadrant: number): BuildingStrip[] | undefined {
  if (quadrant === 2) return packTrzisteStrips(g, 0);
  if (quadrant < 2) {
    // V sestupně řazeném seznamu krytů ponecháme souvislý začátek.
    g.capLevels = g.capLevels?.filter(level => level.y >= 25);
    if (quadrant === 0) return packSlantedStrips(g, 1, 8, 3 / 4);
    // V severovýchodním bloku zasahují dlouhé fasády do sousedních ulic.
    // Řadíme je podle jihozápadního rohu obálky, uvnitř pásu podle západního okraje.
    return packRange(g, g.capLevels?.at(-1)?.end ?? 0, g.detail?.start ?? g.index.length, 0, 6, -5 / 4, 8, 'southwest');
  }

  return packBoundary(g, quadrant, [0, 375, 62.5, 62.5], 2, -1 / 8);
}

export function packRange(
  { position: p, index }: Pick<GeoArrays, 'position' | 'index'>, start: number, end: number,
  quadrant: number, laneWidth: number, skew: number, depth = 8, order: 'inward' | 'southwest' | 'west' | 'slope' = 'inward',
): BuildingStrip[] | undefined {
  if (start === end) return;

  const [dx, dz] = axes[quadrant];
  const across = (v: number) => dx * p[3 * v + 2] - dz * p[3 * v];
  const inward = (v: number) => dx * p[3 * v] + dz * p[3 * v + 2] + across(v) * skew;
  const bins = new Map<number, number[]>();
  for (let i = start; i < end; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    let band, lane;
    if (order === 'west' || order === 'slope') {
      // Senovážné, západní bloky. Metr hluboké pásy podle nejzazší
      // hrany obálky. Na severu kolem obou rohů zahnou, na jihu
      // sledují diagonálu bloku. Výška oddělí přízemí od vysokých střech.
      const east = Math.max(p[3*a], p[3*b], p[3*c]);
      const low = Math.min(p[3*a+1], p[3*b+1], p[3*c+1]);
      const north = Math.min(p[3*a+2], p[3*b+2], p[3*c+2]) - 125;
      if (order === 'west') {
        const south = Math.max(p[3*a+2], p[3*b+2], p[3*c+2]) - 125;
        const high = Math.max(p[3*a+1], p[3*b+1], p[3*c+1]);
        band = Math.floor(east + Math.min(south / 8 + high * 5 / 8,
          110 + 1.5 * south - low / 2, 134 - north - low / 2));
      } else {
        band = Math.floor(east * 7 / 6 - north - low * 9 / 16);
      }
      lane = Math.floor((across(a) + across(b) + across(c)) / (3 * laneWidth));
      if (order === 'slope') lane = 512 * lane + Math.floor(low / 2);
    } else if (order === 'southwest') {
      const west = Math.min(p[3 * a], p[3 * b], p[3 * c]);
      const south = Math.max(p[3 * a + 2], p[3 * b + 2], p[3 * c + 2]);
      band = Math.floor((west + skew * south) / 8);
      lane = Math.floor(west / laneWidth);
    } else {
      band = Math.floor(Math.max(inward(a), inward(b), inward(c)) / depth);
      lane = Math.floor((across(a) + across(b) + across(c)) / (3 * laneWidth));
    }
    const key = band * (order === 'slope' ? 1048576 : 1024) + lane;
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = []);
    bin.push(a, b, c);
  }

  // Klíč určuje jen pořadí. stripCuller v obou průchodech testuje
  // obálku všech skutečných vrcholů, včetně přesahů přes hranice pásů.
  const strips: BuildingStrip[] = [];
  let cursor = start;
  for (const key of [...bins.keys()].sort((a, b) => a - b)) {
    const bin = bins.get(key)!;
    const strip: BuildingStrip = { start: cursor, end: cursor + bin.length,
      min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const v of bin) for (let axis = 0; axis < 3; axis++) {
      const t = p[3 * v + axis];
      strip.min[axis] = Math.min(strip.min[axis], t);
      strip.max[axis] = Math.max(strip.max[axis], t);
    }
    index.set(bin, cursor);
    cursor = strip.end;
    strips.push(strip);
  }
  return strips;
}

/** Užší pruhy podél bloků u Tržiště. Pevná přípona detailů má vlastní pásy. */
export function packNerudovaSouth(g: GeoArrays): BuildingStrip[] | undefined {
  return packRange(g, 0, g.detail?.start ?? g.index.length, 2, 4, 7 / 32, 2);
}
