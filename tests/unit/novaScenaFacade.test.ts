import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingStyle, buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { packProfileRun } from '../../src/world/facade';
import { modernFacadeProfile, PROFILE_FLAG, PROFILE_STYLE_FLAG } from '../../src/world/modernFacadeProfile';
import { NOVA_SCENA_FACADE } from '../../src/world/novaScenaFacade';

const buildings = [-2, -1].flatMap(tx => decodeTile(readFileSync(
  new URL('../../public/data/world/' + tileFile(tx, 1), import.meta.url),
)).buildings);
const parts = buildings.filter(b => b.id >= 1191761312 && b.id <= 1191761323);
const shell = [buildings.find(b => b.id === 542222046)!, ...parts];

it('přiřadí jediný profil jednomu plášti; stejný název podpěr ani blízkost sousedů nestačí', () => {
  expect(parts).toHaveLength(12);
  expect(buildings.filter(b => modernFacadeProfile(b.id) === NOVA_SCENA_FACADE).map(b => b.id).sort())
    .toEqual(shell.map(b => b.id).sort());
  // Historická budova, protější provozní budova, podpěry a sousední spojka.
  for (const id of [7649971, 604257368, 542222507, 542222509, 542223027, 604229089]) {
    expect(buildings.some(b => b.id === id), String(id)).toBe(true);
    expect(modernFacadeProfile(id), String(id)).toBeUndefined();
  }
  expect(modernFacadeProfile(undefined)).toBeUndefined();
  expect(modernFacadeProfile(1036009616)?.code).toBe(1);
  expect(modernFacadeProfile(49340948)?.code).toBe(2);
});

it('odliší plášť od obou pásových dvojic v atributu i po přenosu stylu do fragmentu', () => {
  const profiles = [1036009616, 49340948, 49341163, 24399965, 542222046].map(id => modernFacadeProfile(id)!);
  expect(profiles.map(p => p.code)).toEqual([1, 2, 3, 4, 5]);
  for (const profile of profiles) {
    const packed = Math.fround(packProfileRun(3.2, profile));
    const code = Math.floor(packed / PROFILE_FLAG);
    expect(code).toBe(profile.code);
    expect(Math.round((packed - code * PROFILE_FLAG) * 20)).toBe(64);
    for (const style of [0, 25]) {
      const w = Math.fround(style + code * PROFILE_STYLE_FLAG);
      expect(Math.floor((w - 0.0001 + 0.25) / PROFILE_STYLE_FLAG)).toBe(profile.code);
    }
  }
});

it('mění jen odstín a kód stěny, ne síť, střechu ani volnou výšku pod pláštěm', () => {
  for (const rec of shell) {
    const plain = { ...rec, id: 0 };
    const placed = { base: 10, top: 10 + rec.h };
    const clothed = buildTileGeometry([{ ...placed, rec }], () => false)!;
    const former = buildTileGeometry([{ ...placed, rec: plain }], () => false)!;
    expect(buildingStyle(rec).roofShape).toBe(buildingStyle(plain).roofShape);
    expect(clothed.position).toEqual(former.position);
    expect(clothed.normal).toEqual(former.normal);
    expect(clothed.index).toEqual(former.index);
    expect(Math.min(...clothed.position.filter((_, i) => i % 3 === 1))).toBe(13);
    const wallVertices = 2 * rec.p.length;
    expect(clothed.extra.filter((_, i) => i % 4 === 2).slice(0, wallVertices)
      .every(packed => Math.floor(packed / PROFILE_FLAG) === NOVA_SCENA_FACADE.code)).toBe(true);
    expect(clothed.extra.slice(wallVertices * 4)).toEqual(former.extra.slice(wallVertices * 4));
    const lod = (b: typeof rec) => buildLodGeometry([{ b, base: 10, tx: -1, tz: 1 }], undefined, true)!;
    const far = lod(rec), farPlain = lod(plain);
    expect(far.position).toEqual(farPlain.position);
    expect(far.index).toEqual(farPlain.index);
    expect(far.extra).toEqual(farPlain.extra);
  }
});
