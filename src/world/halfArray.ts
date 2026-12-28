// Poloviční čísla i tam, kde prohlížeč nemá Float16Array (před rokem 2025): bity leží v Uint16Array a upravené three
// (scripts/patch-three.mjs) je kartě předá jako HALF_FLOAT. BatchedMesh si buffer zakládá stejným konstruktorem,
// značka tak přejde i do dávky. Čtení přes getX tu vrací bity, ne hodnoty.
import * as THREE from 'three';

export class HalfArray extends Uint16Array {
  get isHalfArray(): boolean { return true; }
}

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);

/** bity polovičního čísla zaokrouhleného stejně jako zápis do Float16Array (`DataUtils.toHalfFloat` ořezává) */
export function toHalf(value: number): number {
  f32[0] = value;
  const x = u32[0], sign = x >>> 16 & 0x8000, exp = x >>> 23 & 0xff, e = exp - 112;
  let m = x & 0x7fffff;
  if (e >= 31) return sign | (exp === 255 && m ? 0x7e00 : 0x7c00);
  if (e < -10) return sign;
  let shift = 13, head = e << 10;
  if (e <= 0) { m |= 0x800000; shift = 14 - e; head = 0; }
  const h = head | m >>> shift, rest = m & (1 << shift) - 1, mid = 1 << shift - 1;
  return sign | h + (rest > mid || rest === mid && h & 1 ? 1 : 0);
}

/** atribut v polovičních číslech; hodnoty jako ve Float16Array, i záporné a nad 1 */
export function halfAttribute(values: Float32Array, itemSize: number): THREE.BufferAttribute {
  if (typeof (globalThis as { Float16Array?: unknown }).Float16Array === 'function') return new THREE.Float16BufferAttribute(values, itemSize);
  const out = new HalfArray(values.length);
  for (let i = 0; i < values.length; i++) out[i] = toHalf(values[i]);
  return new THREE.BufferAttribute(out, itemSize);
}

/**
 * Složka barvy z bufferu dávky (skalární čtení pro testy a diagnostiku): bez `Float16Array` v něm leží bity half
 * a `getX` by vrátilo je.
 */
export function readComponent(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: number, component: number): number {
  const value = attribute.getComponent(index, component);
  return (attribute as THREE.BufferAttribute).array instanceof HalfArray ? THREE.DataUtils.fromHalfFloat(value) : value;
}
