import { expect, it, vi } from 'vitest';
import { packCoach, packFleet, packShell, weld, type PackedMesh, type PackedShell } from '../../src/vehicles/ultra/shellPack';

function inputs(shells: PackedShell[]) {
  return shells.flatMap(s => [s.solid, s.glass].flatMap(m => Object.values(m).map(a => a.buffer as ArrayBuffer)));
}

/** bajty sloučené kopie (bez `wheels`, ty zůstávají původní), nebo `null`, když se model neslučuje */
function copySize(m: PackedMesh): number | null {
  const w = weld(m);
  return w === m ? null : [w.index, w.position, w.normal, w.uv, w.aInfo].reduce((s, a) => s + a.byteLength, 0);
}

it('ve workeru odpojí původní pole po sloučení a každý atribut před spojením dalšího, výstup i meze zůstanou stejné', () => {
  const shells = [packShell('sedan', 'far'), packShell('hatchback', 'mid'), packCoach('bus-0', 'mid')];
  const buffers = inputs(shells), bytes = () => buffers.reduce((s, b) => s + b.byteLength, 0);
  const original = bytes(), expected = packFleet(shells);
  expect(bytes()).toBe(original);
  // sloučené kopie vznikají uvnitř `packFleet`, jejich velikost se proto spočítá předem z týchž vstupů
  const meshes = shells.flatMap(s => [s.solid, s.glass]), copyOf = new Map<ArrayBufferLike, number>();
  for (const m of meshes) { const size = copySize(m); if (size !== null) copyOf.set(m.position.buffer, size); }
  expect(copyOf.size).toBeGreaterThan(0);
  const sources = new Set<ArrayBufferLike>(buffers);
  const transfer = structuredClone;
  /** při každém spojení atributu: živé vstupy i sloučené kopie */ const live: number[] = [];
  /** při každém sloučení modelu: totéž, hned po vzniku kopie */ const welding: { live: number; joins: number }[] = [];
  let copies = 0;
  const spy = vi.spyOn(globalThis, 'structuredClone').mockImplementation((value, options) => {
    const released = (options?.transfer ?? []) as ArrayBuffer[];
    // sloučení odpojuje pět polí jednoho modelu, spojení jeden atribut všech tří modelů
    if (released.length === 5) {
      copies += copyOf.get(released[0])!;
      welding.push({ live: bytes() + copies, joins: live.length });
    } else {
      live.push(bytes() + copies);
      for (const b of released) if (!sources.has(b)) copies -= b.byteLength;
    }
    return transfer(value, options);
  });
  let actual;
  try { actual = packFleet(shells, true); } finally { spy.mockRestore(); }
  expect(welding).toHaveLength(copyOf.size);
  expect(live).toHaveLength(12);
  expect(bytes()).toBe(0);
  expect(copies).toBe(0);
  expect(actual.models).toEqual(expected.models);
  let i = 0, output = 0, peak = 0;
  for (const kind of ['solid', 'glass'] as const) {
    expect(actual[kind].parts).toEqual(expected[kind].parts);
    const a = actual[kind].mesh, b = expected[kind].mesh;
    for (const name of ['index', 'position', 'normal', 'uv', 'aInfo', 'wheels'] as const) {
      expect(a[name].constructor).toBe(b[name].constructor);
      expect(Buffer.compare(Buffer.from(a[name].buffer as ArrayBuffer), Buffer.from(b[name].buffer as ArrayBuffer))).toBe(0);
      output += a[name].byteLength;
      peak = Math.max(peak, output + live[i++]);
    }
  }
  // skla se slučují až po spojení karoserií, jejich výstup už v tu chvíli existuje
  const solidBytes = Object.values(actual.solid.mesh).reduce((s, a) => s + a.byteLength, 0);
  for (const w of welding) peak = Math.max(peak, w.live + (w.joins >= 6 ? solidBytes : 0));
  expect(output).toBeLessThanOrEqual(original);
  expect(peak).toBeLessThan(original * 1.5);
});

it('bez přenosu bufferů dokončí spojení původní cestou', () => {
  const shells = [packShell('sedan', 'far')];
  const size = shells[0].solid.position.byteLength, welded = weld(shells[0].solid).position.byteLength;
  expect(welded).toBeLessThan(size);
  vi.stubGlobal('structuredClone', undefined);
  try {
    const fleet = packFleet(shells, true);
    expect(fleet.solid.mesh.position.byteLength).toBe(welded);
    expect(shells[0].solid.position.byteLength).toBe(size);
  } finally { vi.unstubAllGlobals(); }
});
