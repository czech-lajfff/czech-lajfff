// Úspora paměti jednoduchých postav beze změny obrazu: geometrie bez nevyužitých a zdvojených vrcholů a shodné
// geometrie (účes schovaný pod čepicí, stejná úroveň dvou střihů) v dávce jen jednou.
import * as THREE from 'three';

const words = (a: THREE.TypedArray): Uint32Array => new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);

function hash(h: number, data: ArrayLike<number>, shift = 0): number {
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ (data[i] - shift), 0x01000193);
  return h >>> 0;
}

/**
 * Stejné trojúhelníky ve stejném pořadí jen z vrcholů, které index opravdu používá; vrcholy shodné na bit se sloučí.
 * Obaly zůstanou původní. Atributy musí být Float32. Vstup uvolní.
 */
export function compactGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // běží pro každou postavu při startu: bez dočasných polí a uzávěrů na vrchol
  const names = Object.keys(g.attributes), from = names.map((n) => g.getAttribute(n) as THREE.BufferAttribute);
  const count = from[0].count, stride = from.reduce((n, a) => n + a.itemSize, 0);
  /** všechny atributy vrcholu za sebou jako celá slova */
  const vertex = new Uint32Array(count * stride);
  for (let k = 0, o = 0; k < from.length; o += from[k++].itemSize) {
    const s = from[k].itemSize, raw = words(from[k].array as Float32Array);
    for (let v = 0; v < count; v++) for (let c = 0; c < s; c++) vertex[v * stride + o + c] = raw[v * s + c];
  }
  const index = g.index!.array, moved = new Int32Array(count).fill(-1), kept = new Int32Array(count), out = new Uint32Array(index.length);
  /** otevřená hašovací tabulka: číslo ponechaného vrcholu + 1 */
  let size = 16;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size);
  let n = 0;
  for (let i = 0; i < index.length; i++) {
    const v = index[i];
    if (moved[v] < 0) {
      const at = v * stride;
      let h = 0x811c9dc5;
      for (let c = 0; c < stride; c++) h = Math.imul(h ^ vertex[at + c], 16777619);
      // dolní bity slov z desetinných čísel bývají nulové, bez promíchání by se hromadily
      h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
      let slot = (h ^ (h >>> 15)) & (size - 1);
      for (;;) {
        const q = table[slot] - 1;
        if (q < 0) { table[slot] = n + 1; kept[n] = v; moved[v] = n++; break; }
        const twin = kept[q] * stride;
        let c = 0;
        while (c < stride && vertex[twin + c] === vertex[at + c]) c++;
        if (c === stride) { moved[v] = q; break; }
        slot = (slot + 1) & (size - 1);
      }
    }
    out[i] = moved[v];
  }
  const to = new THREE.BufferGeometry();
  for (let k = 0, o = 0; k < from.length; o += from[k++].itemSize) {
    const s = from[k].itemSize, data = new Float32Array(n * s), target = words(data);
    for (let q = 0; q < n; q++) for (let c = 0; c < s; c++) target[q * s + c] = vertex[kept[q] * stride + o + c];
    to.setAttribute(names[k], new THREE.BufferAttribute(data, s));
  }
  // stejná šířka indexu, jakou vybere `setIndex` pro obyčejné pole
  to.setIndex(new THREE.BufferAttribute(n > 65535 ? out : new Uint16Array(out), 1));
  g.computeBoundingBox(); if (!g.boundingSphere) g.computeBoundingSphere();
  to.boundingBox = g.boundingBox!.clone(); to.boundingSphere = g.boundingSphere!.clone();
  to.userData = g.userData;
  g.dispose();
  return to;
}

/**
 * `aRig` v dávce jsou celá čísla: kód kloubu po osminách, díl palety po čtvrtinách (obojí beze ztráty) a ztmavení
 * po 1/1024. Shader je těmito čísly dělí.
 */
export const RIG_SCALE = [8, 4, 1024] as const;

/**
 * Síť pro dávku: normála na bajtech a `aRig` v `Int16` (`RIG_SCALE`), vrchol má 24 B místo 36 ve všech prohlížečích
 * (`Float16Array` chybí ve starších i v Node 24). Dávka si data kopíruje, zdrojová geometrie zůstává ve floatech.
 */
export function packedFigure(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const nor = g.getAttribute('normal'), rig = g.getAttribute('aRig'), n = new THREE.BufferAttribute(new Int8Array(nor.count * 4), 4, true), r = new THREE.BufferAttribute(new Int16Array(rig.count * 4), 4);
  for (let i = 0; i < nor.count; i++) {
    n.setXYZ(i, nor.getX(i), nor.getY(i), nor.getZ(i));
    r.setXYZ(i, Math.round(rig.getX(i) * RIG_SCALE[0]), Math.round(rig.getY(i) * RIG_SCALE[1]), Math.round(rig.getZ(i) * RIG_SCALE[2]));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  out.setAttribute('normal', n);
  out.setAttribute('aRig', r);
  out.index = g.index;
  out.boundingBox = g.boundingBox;
  out.boundingSphere = g.boundingSphere;
  return out;
}

/** klíč obsahu geometrie (atributy i index); každý vrchol atributu musí mít celý počet 32bitových slov */
export function geometryKey(g: THREE.BufferGeometry): string {
  let h = hash(0x811c9dc5, g.index!.array);
  for (const a of Object.values(g.attributes)) h = hash(h, words(a.array as Float32Array));
  return `${g.getAttribute('position').count}/${g.index!.count}/${h}`;
}

/**
 * Geometrie jedné dávky postav podle obsahu: shodná dostane id té, která v dávce už je. Do dávky jde zhuštěná
 * (`packedFigure`), volající předávají zdrojovou.
 */
export class GeometryPool {
  private readonly ids = new Map<string, number[]>();
  constructor(private readonly mesh: THREE.BatchedMesh) {}

  /** id shodné zhuštěné geometrie v dávce; klíč sám nestačí, proto se porovná s daty dávky */
  find(g: THREE.BufferGeometry, key?: string): number | undefined {
    const packed = packedFigure(g), id = this.match(packed, key ?? geometryKey(packed));
    packed.dispose();
    return id;
  }

  private match(g: THREE.BufferGeometry, key: string): number | undefined {
    return this.ids.get(key)?.find((id) => {
      const r = this.mesh.getGeometryRangeAt(id)!, batch = this.mesh.geometry;
      const ix = g.index!.array, all = batch.index!.array;
      for (let i = 0; i < ix.length; i++) if (all[r.indexStart + i] !== ix[i] + r.vertexStart) return false;
      return Object.entries(g.attributes).every(([name, a]) => {
        const own = words(a.array as Float32Array), held = words(batch.getAttribute(name).array as Float32Array), at = r.vertexStart * a.itemSize * (a.array as Float32Array).BYTES_PER_ELEMENT / 4;
        for (let i = 0; i < own.length; i++) if (held[at + i] !== own[i]) return false;
        return true;
      });
    });
  }

  add(g: THREE.BufferGeometry): number {
    const packed = packedFigure(g), key = geometryKey(packed);
    let id = this.match(packed, key);
    if (id === undefined) {
      id = this.mesh.addGeometry(packed);
      const list = this.ids.get(key);
      if (list) list.push(id); else this.ids.set(key, [id]);
    }
    // dávka si data zkopírovala, obal se hned uvolní
    packed.dispose();
    return id;
  }

  /** jen ty z `list`, které v dávce ještě nejsou, každou jednou: tolik místa dávka potřebuje */
  missing(list: readonly THREE.BufferGeometry[]): THREE.BufferGeometry[] {
    const seen = new Set<string>();
    return list.filter((g) => {
      const packed = packedFigure(g), key = geometryKey(packed), known = seen.has(key) || this.match(packed, key) !== undefined;
      packed.dispose();
      seen.add(key);
      return !known;
    });
  }
}
