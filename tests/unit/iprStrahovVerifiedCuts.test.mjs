import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { asPolygon } from '../../tools/ipr-3d/geometry.mjs';
import { verifyStrahovFit, verifyStrahovSlot } from '../../tools/ipr-3d/strahov-verified-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const file = 't_-5_0.bin';
const faces = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -5, 0).get(4627);

it('Strahov: oba původní díly, stejných deset hran včetně detailů a celý IPRB slotu 4627', () => {
  verifyStrahovSlot(faces);
  expect(() => verifyStrahovSlot(faces.slice(0, -1))).toThrow(/Jiný díl/);
});

it('OSM 34686710: ořez na severní fasádě zachová všechny měřené roviny v obou LOD', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === 34686710);
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]);
  const footprint = asPolygon(ring);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  // U společné hrany 25 a 27 se dva výpočty téhož průsečíku s OSM
  // liší v posledních bitech. Samostatně ořezané díly nešly sjednotit.
  const roof = fitIprRoof(rec, faces, base);
  expect(roof).not.toBeNull();
  // Překryv na severu se nesmí ztratit sjednocením před ořezem.
  expect(fitIprRoof(rec, [...faces, faces[25]], base)).toBeNull();
  for (const surface of [roof.near, roof.far]) {
    verifyStrahovFit(faces, surface, footprint);
    expect(surface.flat().some(p => p[2] < 0)).toBe(true);
    expect(surface.flat().some(p => p[2] > 0)).toBe(true);
    const raised = surface.map(t => t.map(([x, y, z]) => [x, y + .001, z]));
    expect(() => verifyStrahovFit(faces, raised, footprint)).toThrow(/výška/);
  }
});
