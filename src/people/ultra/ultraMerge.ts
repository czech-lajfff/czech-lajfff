import * as THREE from 'three';
import { disposeWith } from './ultraBuild';

// Díly podrobné postavy, které se kreslí jedním voláním: spojená síť si v `aMeta.w` nese, ze kterého dílu vrchol je, a materiál
// podle toho vybere texturu a povrch. Spojovat jde jen díly se stejnými druhy atributů (všechny díly těla z GLB je mají stejné).

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** surové hodnoty atributu; GLB je má prokládané s výplní */
function raw(a: Attribute, i: number, c: number): number {
  const b = a as THREE.InterleavedBufferAttribute;
  return b.isInterleavedBufferAttribute ? b.data.array[i * b.data.stride + b.offset + c] : a.array[i * a.itemSize + c];
}

const known = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
let ids = 0;
const idOf = new WeakMap<THREE.BufferGeometry, number>();
/** stálé číslo geometrie */
export const geometryId = (g: THREE.BufferGeometry): number => { let n = idOf.get(g); if (!n) idOf.set(g, n = ++ids); return n; };

/**
 * Spojí díly v daném pořadí; stejná sada dílů má společnou geometrii. `part[i]` přečísluje díl palety celého dílu `i`
 * (dva díly v jedné barvě palety, které mají mít každý svou).
 */
export function mergeParts(parts: readonly THREE.BufferGeometry[], part: readonly (number | undefined)[] = []): THREE.BufferGeometry {
  let made = known.get(parts[0]);
  if (!made) known.set(parts[0], made = new Map());
  const key = parts.map((g, i) => `${geometryId(g)}/${part[i] ?? ''}`).join();
  let out = made.get(key);
  if (out) return out;
  out = new THREE.BufferGeometry();
  const total = parts.reduce((n, g) => n + g.getAttribute('position').count, 0);
  for (const [name, first] of Object.entries(parts[0].attributes)) {
    const size = first.itemSize, data = new (first.array.constructor as Float32ArrayConstructor)(total * size);
    let at = 0;
    parts.forEach((g, n) => {
      const a = g.getAttribute(name);
      for (let i = 0; i < a.count; i++, at += size) {
        for (let c = 0; c < size; c++) data[at + c] = raw(a, i, c);
        if (name === 'aMeta') { data[at + 3] = n; if (part[n] !== undefined) data[at] = part[n]; }
      }
    });
    out.setAttribute(name, new THREE.BufferAttribute(data, size, first.normalized));
  }
  const index: number[] = [];
  let base = 0;
  for (const g of parts) { const src = g.getIndex()!.array; for (let i = 0; i < src.length; i++) index.push(src[i] + base); base += g.getAttribute('position').count; }
  out.setIndex(index);
  const morphs = Math.max(...parts.map((g) => g.morphAttributes.position?.length ?? 0));
  if (morphs) {
    out.morphTargetsRelative = true;
    out.morphAttributes.position = Array.from({ length: morphs }, (_, m) => {
      const data = new Float32Array(total * 3);
      let at = 0;
      for (const g of parts) { const a = g.morphAttributes.position?.[m]; if (a) data.set(a.array as Float32Array, at); at += g.getAttribute('position').count * 3; }
      return new THREE.BufferAttribute(data, 3);
    });
  }
  out.userData.shared = true;
  made.set(key, out);
  disposeWith(parts[0], out);
  return out;
}
