// Kam na čelním skle patří nálepka taxi: `npx vite-node tests/dev/taxi-sticker-spot.ts` vypíše tabulku pro src/vehicles/taxiSticker.ts.
import * as THREE from 'three';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { carBodyGeometry, splitCarGlass } from '../../src/vehicles/carGeometry';
import { carShell } from '../../src/vehicles/ultra/carShell';
import { stickerSpot } from '../lib/sticker-spot';

for (const body of ['hatchback', 'estate', 'sedan', 'suv', 'coupe'] as const) {
  const spec = BODY_SPECS[body], simple = splitCarGlass(carBodyGeometry(spec, 0, '#307ba0', false)).glass, fine = carShell(spec).glass;
  const row = (g: THREE.BufferGeometry) => stickerSpot(g, spec)?.map((v) => Number(v.toFixed(3)));
  console.log(`  ${body}: [${JSON.stringify(row(simple))}, ${JSON.stringify(row(fine))}],`);
}
