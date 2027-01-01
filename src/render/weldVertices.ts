// Sloučení vrcholů, které se shodují na bit ve všech atributech. Ploché díly z generátorů mají každý vrchol pro sebe;
// trojúhelníky zůstávají ve stejném pořadí se stejnými daty rohů, obraz se proto nemění ani o pixel.
import * as THREE from 'three';

export type VertexArray = Float32Array | Uint32Array | Int32Array | Uint16Array | Int16Array | Uint8Array | Int8Array;
/** atribut s `itemSize` prvky na vrchol, v poli od začátku bez prokládání */
export interface VertexStream { array: VertexArray; itemSize: number }
export interface Weld {
  /** počet vrcholů po sloučení */ count: number;
  /** nový vrchol → první starý se stejnými bajty; pořadí prvních výskytů zůstává */ first: Uint32Array;
  /** starý vrchol → nový */ remap: Uint32Array;
}

/** Najde shodné vrcholy; `null`, když není co sloučit. Porovnává bajty, takže −0 a 0 se neslučují. */
export function findWeld(streams: readonly VertexStream[], vertexCount: number): Weld | null {
  // po 32bitových slovech, kde to zarovnání dovolí, jinak po bajtech
  const views = streams.map(({ array, itemSize }) => {
    const bytes = itemSize * array.BYTES_PER_ELEMENT, wide = bytes % 4 === 0 && array.byteOffset % 4 === 0;
    const stride = wide ? bytes / 4 : bytes;
    return { data: wide ? new Uint32Array(array.buffer, array.byteOffset, vertexCount * stride) : new Uint8Array(array.buffer, array.byteOffset, vertexCount * stride), stride };
  });
  let size = 16;
  while (size < vertexCount * 2) size *= 2;
  const table = new Int32Array(size), remap = new Uint32Array(vertexCount), first = new Uint32Array(vertexCount);
  let count = 0;
  // otisky po jednotlivých polích naráz: souvislé čtení je výrazně rychlejší než skákání mezi poli po vrcholech
  const hashes = new Uint32Array(vertexCount).fill(0x811c9dc5);
  for (const { data, stride } of views) {
    for (let i = 0, k = 0; i < vertexCount; i++) {
      let h = hashes[i];
      for (let c = 0; c < stride; c++) h = Math.imul(h ^ data[k++], 0x01000193);
      hashes[i] = h;
    }
  }
  for (let i = 0; i < vertexCount; i++) {
    let h = Math.imul(hashes[i] ^ (hashes[i] >>> 15), 0x85ebca6b);
    h = (h ^ (h >>> 13)) & (size - 1);
    for (;; h = (h + 1) & (size - 1)) {
      const found = table[h] - 1;
      if (found < 0) { table[h] = count + 1; first[count] = i; remap[i] = count++; break; }
      const j = first[found];
      let same = true;
      for (let s = 0; same && s < views.length; s++) {
        const { data, stride } = views[s];
        for (let k = 0; k < stride; k++) if (data[i * stride + k] !== data[j * stride + k]) { same = false; break; }
      }
      if (same) { remap[i] = found; break; }
    }
  }
  return count === vertexCount ? null : { count, first: first.slice(0, count), remap };
}

/** data atributu jen pro zachované vrcholy, ve stejném typu pole */
export function weldStream<T extends VertexArray>(array: T, itemSize: number, { count, first }: Weld): T {
  const out = new (array.constructor as new (length: number) => T)(count * itemSize);
  const bytes = itemSize * array.BYTES_PER_ELEMENT;
  // po slovech: jeden typ pole pro všechny atributy je proti obecnému kopírování několikrát rychlejší
  if (bytes % 4 === 0 && array.byteOffset % 4 === 0) {
    const stride = bytes / 4, from = new Uint32Array(array.buffer, array.byteOffset, array.byteLength >>> 2), to = new Uint32Array(out.buffer);
    for (let v = 0, o = 0; v < count; v++) for (let k = first[v] * stride, end = k + stride; k < end; k++) to[o++] = from[k];
  } else for (let v = 0; v < count; v++) for (let k = 0, from = first[v] * itemSize; k < itemSize; k++) out[v * itemSize + k] = array[from + k];
  return out;
}

/** index s čísly vrcholů po sloučení */
export function weldIndex(index: Uint32Array, { remap }: Weld): Uint32Array {
  const out = new Uint32Array(index.length);
  for (let k = 0; k < index.length; k++) out[k] = remap[index[k]];
  return out;
}

/**
 * Sloučená kopie geometrie, nebo tatáž geometrie, když by se neušetřil ani bajt (nebo má prokládané atributy či morfy).
 * Pořadí a počet rohů trojúhelníků zůstávají, `groups` i `drawRange` proto platí dál. Čísla vrcholů se mění: volá se
 * dřív, než si někdo zapamatuje rozsah vrcholů (dávka, poškození, přebarvování). Původní geometrii neuvolňuje.
 */
export function weldGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const entries = Object.entries(geometry.attributes);
  const position = geometry.getAttribute('position');
  if (!position || Object.keys(geometry.morphAttributes).length || entries.some(([, a]) => !(a instanceof THREE.BufferAttribute))) return geometry;
  const streams = entries.map(([name, a]) => ({ name, attribute: a as THREE.BufferAttribute, array: a.array as VertexArray, itemSize: a.itemSize }));
  const weld = findWeld(streams, position.count);
  if (!weld) return geometry;
  const old = geometry.index?.array, corners = old ? old.length : position.count;
  const Index = weld.count > 65535 ? Uint32Array : Uint16Array;
  const vertexBytes = streams.reduce((sum, s) => sum + s.itemSize * s.array.BYTES_PER_ELEMENT, 0);
  const saved = (position.count - weld.count) * vertexBytes + (old ? old.byteLength : 0) - corners * Index.BYTES_PER_ELEMENT;
  if (saved <= 0) return geometry;
  const out = new THREE.BufferGeometry();
  out.name = geometry.name;
  out.userData = { ...geometry.userData };
  for (const { name, attribute, array, itemSize } of streams) {
    const copy = new THREE.BufferAttribute(weldStream(array, itemSize, weld), itemSize, attribute.normalized);
    copy.name = attribute.name; copy.usage = attribute.usage; copy.gpuType = attribute.gpuType;
    out.setAttribute(name, copy);
  }
  const index = new Index(corners);
  for (let k = 0; k < corners; k++) index[k] = weld.remap[old ? old[k] : k];
  out.setIndex(new THREE.BufferAttribute(index, 1));
  for (const g of geometry.groups) out.addGroup(g.start, g.count, g.materialIndex);
  out.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
  out.boundingBox = geometry.boundingBox?.clone() ?? null;
  out.boundingSphere = geometry.boundingSphere?.clone() ?? null;
  return out;
}
