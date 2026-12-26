import { expect, it, vi } from 'vitest';
import { packCoach, packFleet, packShell, type PackedShell } from '../../src/vehicles/ultra/shellPack';

function inputs(shells: PackedShell[]) {
  return shells.flatMap(s => [s.solid, s.glass].flatMap(m => Object.values(m).map(a => a.buffer as ArrayBuffer)));
}

it('ve workeru odpojí každý atribut před spojením dalšího, výstup i meze zůstanou stejné', () => {
  const shells = [packShell('sedan', 'far'), packShell('hatchback', 'mid'), packCoach('bus-0', 'mid')];
  const buffers = inputs(shells), bytes = () => buffers.reduce((s, b) => s + b.byteLength, 0);
  const original = bytes(), expected = packFleet(shells);
  expect(bytes()).toBe(original);
  const transfer = structuredClone;
  const live: number[] = [];
  const spy = vi.spyOn(globalThis, 'structuredClone').mockImplementation((value, options) => {
    live.push(bytes());
    return transfer(value, options);
  });
  let actual;
  try { actual = packFleet(shells, true); } finally { spy.mockRestore(); }
  expect(live).toHaveLength(16);
  expect(bytes()).toBe(0);
  expect(actual.models).toEqual(expected.models);
  let i = 0, output = 0, peak = 0;
  for (const kind of ['solid', 'glass'] as const) {
    expect(actual[kind].parts).toEqual(expected[kind].parts);
    const a = actual[kind].mesh, b = expected[kind].mesh;
    for (const name of ['index', 'position', 'normal', 'uv', 'aMat', 'aLamp', 'aWindow', 'aWheel'] as const) {
      expect(a[name].constructor).toBe(b[name].constructor);
      expect(Buffer.compare(Buffer.from(a[name].buffer as ArrayBuffer), Buffer.from(b[name].buffer as ArrayBuffer))).toBe(0);
      output += a[name].byteLength;
      peak = Math.max(peak, output + live[i++]);
    }
  }
  expect(output).toBe(original);
  expect(peak).toBeLessThan(original * 1.5);
});

it('bez přenosu bufferů dokončí spojení původní cestou', () => {
  const shells = [packShell('sedan', 'far')];
  const size = shells[0].solid.position.byteLength;
  vi.stubGlobal('structuredClone', undefined);
  try {
    const fleet = packFleet(shells, true);
    expect(fleet.solid.mesh.position.byteLength).toBe(size);
    expect(shells[0].solid.position.byteLength).toBe(size);
  } finally { vi.unstubAllGlobals(); }
});
