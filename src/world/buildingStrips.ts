import { Box3, Frustum, Matrix4, Vector3, type Camera } from 'three';
import type { GeoArrays } from './buildingGeometry';

export interface BuildingStrip {
  start: number;
  end: number;
  min: [number, number, number];
  max: [number, number, number];
}

// Ve workeru rozdělíme těla domů do pásů. Pořadí uvnitř úseku,
// počáteční rozsahy vodorovných střech a koncové detaily zůstanou stejné.
export function packBuildingStrips(g: Pick<GeoArrays, 'index' | 'position' | 'sphere' | 'capLevels' | 'detail'>): BuildingStrip[] | undefined {
  const { index, position } = g;
  const start = g.capLevels?.at(-1)?.end ?? 0;
  const end = g.detail?.start ?? index.length;
  if (end - start < 3 * 512) return;
  const [x, , z, radius] = g.sphere;
  if (!(radius > 0)) return;
  // Dlouhý pás podél Z může zasahovat do záběru jen na jednom konci.
  // Ponecháme pořadí pásů X, takže ořez nikdy nevrátí dříve vynechaný pás.
  const columns = 16, rows = 4;
  const bins = columns * rows;
  const cell = (offset: number, n: number) =>
    Math.min(n - 1, Math.max(0, Math.floor((1 + offset / radius) * n / 2)));
  const ids = new Uint8Array((end - start) / 3);
  const offsets = new Uint32Array(bins);
  for (let i = start, k = 0; i < end; i += 3, k++) {
    const a = index[i] * 3, b = index[i+1] * 3, c = index[i+2] * 3;
    const col = cell((position[a] + position[b] + position[c]) / 3 - x, columns);
    const row = cell((position[a+2] + position[b+2] + position[c+2]) / 3 - z, rows);
    const bin = col * rows + row;
    ids[k] = bin;
    offsets[bin] += 3;
  }
  const spans: BuildingStrip[] = [];
  let cursor = start;
  for (let bin = 0; bin < bins; bin++) {
    const size = offsets[bin];
    if (!size) continue;
    offsets[bin] = cursor;
    spans.push({ start: cursor, end: cursor + size, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    cursor += size;
  }
  if (spans.length < 2) return;
  const original = index.slice(start, end);
  for (let i = 0, k = 0; i < original.length; i += 3, k++) {
    const bin = ids[k], j = offsets[bin];
    index[j] = original[i];
    index[j+1] = original[i+1];
    index[j+2] = original[i+2];
    offsets[bin] += 3;
  }
  // Rozhoduje obálka všech skutečných vrcholů, i přes hranice pásů.
  for (const span of spans) for (let i = span.start; i < span.end; i++) {
    const v = 3 * index[i];
    for (let axis = 0; axis < 3; axis++) {
      span.min[axis] = Math.min(span.min[axis], position[v + axis]);
      span.max[axis] = Math.max(span.max[axis], position[v + axis]);
    }
  }
  return spans;
}

const frustum = new Frustum(), matrix = new Matrix4();

/** Ořez z obou stran souvislého rozsahu. Jen hlavní průchod může
 * před testem obálek přeskočit ověřený odvrácený začátek. */
export function stripCuller(strips: BuildingStrip[], backFaceEnd = 0, bands?: GeoArrays['backBands']) {
  const spans = strips.map(({ start, end, min, max }) => ({
    start, end, box: new Box3(new Vector3(...min), new Vector3(...max)).expandByScalar(0.1),
  }));
  const firstFront = backFaceEnd ? spans.findIndex(span => span.start === backFaceEnd) : 0;
  const jumps = bands?.map(({ y, end }) => ({ y, first: spans.findIndex(s => s.start === end) }));
  return (camera: Camera, world: Matrix4, range: { start: number; count: number }, skipBack = false,
    mesh?: Pick<GeoArrays, 'position' | 'index'>) => {
    let end = range.start + range.count;
    if (range.start !== spans[0].start && end !== spans[spans.length - 1].end) return;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world);
    frustum.setFromProjectionMatrix(matrix);
    let first = skipBack && firstFront > 0 && range.start === 0 && backFaceEnd <= end ? firstFront : 0;
    if (first) {
      // Nejvýše sedm přechodů ze stejného kvádru. Neúplný rozsah
      // ani stín nikdy nepřeskočí další část podle oka hráče.
      if (jumps) for (const { y, first: next } of jumps) {
        if (camera.matrixWorld.elements[13] > y) break;
        if (next > first && spans[next].start <= end) first = next;
      }
      range.start = spans[first].start;
    }
    for (let i = first; i < spans.length; i++) {
      const span = spans[i];
      if (range.start !== span.start || frustum.intersectsBox(span.box)) break;
      range.start = span.end;
    }
    for (let i = spans.length - 1; i >= 0 && end > range.start; i--) {
      const span = spans[i];
      if (end !== span.end || frustum.intersectsBox(span.box)) break;
      end = span.start;
    }
    // Jen uvnitř krajních pevných pásů. Víka před prvním pásem ani
    // pohyblivá přípona za posledním nepatří do jejich obálek.
    if (mesh && range.start < end && world.equals(identity)) {
      const limit = Math.min(end, spans[spans.length - 1].end, range.start + 3 * 48);
      const floor = Math.max(range.start, spans[first].start, end - 3 * 48);
      const e = camera.matrixWorld.elements;
      const origin = Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]);
      if (range.start >= spans[first].start)
        while (range.start < limit && outside(mesh, range.start, origin)) range.start += 3;
      if (end <= spans[spans.length - 1].end)
        while (end > Math.max(range.start, floor) && outside(mesh, end - 3, origin)) end -= 3;
    }
    range.count = end - range.start;
  };
}

const identity = new Matrix4();

// Stejná rezerva jako u Box3 v každé ose, navíc rezerva na převod
// do kamery a projekci v highp. Všechny tři body musí vyloučit táž
// rovina. Rovnost, NaN nebo hrana protínající záběr zůstávají.
function outside({ position, index }: Pick<GeoArrays, 'position' | 'index'>, start: number, origin: number): boolean {
  // První čtyři roviny Three.js jsou boční. V hloubce necháme
  // rozhodovat GPU (odečtení téměř stejných z a w na vzdálené rovině).
  for (let side = 0; side < 4; side++) {
    const plane = frustum.planes[side];
    const { x, y, z } = plane.normal;
    const margin = 0.1 * (Math.abs(x) + Math.abs(y) + Math.abs(z));
    let i = start;
    for (; i < start + 3; i++) {
      const k = index[i] * 3;
      const a = position[k], b = position[k + 1], c = position[k + 2];
      const scale = 1 + origin + Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(plane.constant);
      if (!(a*x + b*y + c*z + plane.constant < -margin - scale * 2 ** -18)) break;
    }
    if (i === start + 3) return true;
  }
  return false;
}
