import { expect, it, vi } from 'vitest';
import { farPlinth, legsMesh } from '../../src/city/furnitureBase';
import { furnitureMeshes } from '../../src/city/furnitureModels';

it('stavba přístřešku včetně prodloužených sloupků nic nevypíše (smoke bere varování jako chybu)', () => {
  const warn = vi.spyOn(console, 'warn'), error = vi.spyOn(console, 'error');
  furnitureMeshes(0);
  furnitureMeshes(1);
  // hloubky se ukládají do mezipaměti, proto hodnota, kterou nikdo před testem nestavěl
  expect(farPlinth(legsMesh(0.65)).verts).toBeGreaterThan(0);
  expect([...warn.mock.calls, ...error.mock.calls]).toEqual([]);
  vi.restoreAllMocks();
});
