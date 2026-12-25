import type * as THREE from 'three';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** Váhy kostí vrcholu `i` složené z vrcholů `[index, podíl]` sítě `from`; zůstanou čtyři nejsilnější kosti se součtem 1. */
export function mixWeights(bone: Attribute, weight: Attribute, i: number, parts: readonly { bone: Attribute; weight: Attribute; from: number; share: number }[]): void {
  const sum = new Map<number, number>();
  for (const { bone: b, weight: w, from, share } of parts) for (let c = 0; c < 4; c++) { const v = w.getComponent(from, c) * share; if (v > 0) sum.set(b.getComponent(from, c), (sum.get(b.getComponent(from, c)) ?? 0) + v); }
  setWeights(bone, weight, i, sum);
}

/**
 * Podíly se součtem přesně 1 i po zaokrouhlení. Váhy tělesných sítí jsou v bajtech: každý podíl zaokrouhlený zvlášť by dal součet
 * třeba 0,99 a vrchol by se při pohybu kostí posunul až o centimetr, proto zbytek dostane největší z nich.
 */
export function evenShares(weight: Attribute, shares: readonly number[]): number[] {
  const unit = !weight.normalized ? 0 : weight.array instanceof Uint8Array ? 255 : weight.array instanceof Uint16Array ? 65535 : 0;
  const out = shares.map((w) => (unit ? Math.round(w * unit) / unit : w)), top = out.indexOf(Math.max(...out));
  if (top >= 0) out[top] += 1 - out.reduce((s, w) => s + w, 0);
  return out;
}

/** Čtyři nejsilnější kosti ze `sum` se součtem přesně 1 (`evenShares`). */
export function setWeights(bone: Attribute, weight: Attribute, i: number, sum: ReadonlyMap<number, number>): void {
  const most = [...sum].filter((e) => e[1] > 0).sort((u, v) => v[1] - u[1]).slice(0, 4), all = most.reduce((s, e) => s + e[1], 0);
  const share = evenShares(weight, most.map((e) => e[1] / all));
  for (let c = 0; c < 4; c++) { bone.setComponent(i, c, most[c]?.[0] ?? 0); weight.setComponent(i, c, share[c] ?? 0); }
}
