// Po nárazu zůstává vnitřek auta Ultra na místě: ruce řidiče se drží volantu, který promáčklina jinak posune k němu.
import { carInfo } from './carInfo';
import { ShaderLib, type BatchedMesh, type MeshStandardMaterial } from 'three';
import { expect, it, vi } from 'vitest';
import { INNER } from '../../src/vehicles/ultra/parts';
import { packFleet, packShell, wheelValue } from '../../src/vehicles/ultra/shellPack';
import { UltraCars } from '../../src/vehicles/ultra/UltraCars';
vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ width: 1 }) }) }) });

it('promáčklina vynechá díly vnitřku a volant mezi ně patří', () => {
  const shell = packShell('ambulance', 'near'), cars = new UltraCars(packFleet([shell])), { aInfo } = shell.solid, aMat = carInfo(aInfo, 0);
  for (const mesh of cars.group.children as BatchedMesh[]) {
    const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    const material = mesh.material as MeshStandardMaterial;
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain('carFlags.w > 0.0 && !(CAR_RIGID)');
    expect(material.defines!.CAR_RIGID).toBe(`(aMat >= ${INNER}.0)`);
  }
  // volant pozná shader podle poslední složky středu otáčení (2,5–3,5)
  let wheel = 0;
  for (let i = 0; i < aMat.length; i++) { const code = wheelValue(shell.solid, i, 3) / 32767 * 8; if (code > 2.5 && code < 3.5) { wheel++; expect(aMat[i]).toBeGreaterThanOrEqual(INNER); } }
  expect(wheel).toBeGreaterThan(500);
}, 30_000);
