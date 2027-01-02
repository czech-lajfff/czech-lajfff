// Dávka mostů po dostavění hrubých úrovní uvolní normály a indexy: pozdější zápis nebo čtení musí skončit chybou.
import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferAttribute, Color, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { sphereOf } from '../../src/core/batchCulling';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { isReleased } from '../../src/render/releaseBatch';
import { Bridges } from '../../src/world/Bridges';
import type { ColorBatch } from '../../src/world/colorBatch';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (f: string) => readFileSync('public/data/' + f);

describe('uvolnění kopií dávky mostů', () => {
  let bridges: Bridges, batch: ColorBatch;
  beforeAll(() => {
    const base = decodeBase(read('world/base.bin')), dmr = decodeTerrain(read('terrain.bin'));
    const water = new RiverMask(base.water, readRiver(), base.bbox);
    const ground = (x: number, z: number) => sampleHeight(dmr, x, z);
    const terrain = {
      bbox: base.bbox, water, data: dmr, streetTop: () => undefined, heightAt: ground, bankAt: ground, isWater: (x: number, z: number) => water.isWater(x, z),
      waterLevelAt: (x: number, z: number) => water.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl,
    } as unknown as Terrain;
    bridges = new Bridges(base, terrain);
    bridges.dropCopies = true;
    bridges.buildCoarse(Infinity);
    batch = bridges.landmarkBatch;
    // v prohlížeči to udělá three.js po nahrání na kartu
    const { attributes, index } = batch.mesh.geometry;
    for (const a of [attributes.normal, index!]) (a as BufferAttribute).onUploadCallback();
  }, 120_000);

  it('uvolní jen normály a indexy', () => {
    const { attributes, index } = batch.mesh.geometry;
    expect([attributes.normal, index!, attributes.position, attributes.color].map((a) => isReleased(a as BufferAttribute))).toEqual([true, true, false, false]);
  });

  it('do dávky už nejde přidat ani přepsat model', () => {
    const box = new BoxGeometry();
    expect(() => batch.addGeometry(box, new Color())).toThrow(/jen na grafické kartě/);
    expect(() => batch.mesh.setGeometryAt(0, box)).toThrow();
    expect(() => batch.mesh.setGeometrySize(1e7, 1e7)).toThrow();
    expect(() => batch.trim()).not.toThrow();
  });

  it('výběr podle záběru, úrovně, skrytí tělesa a kolejnice Ultra fungují bez indexů', () => {
    const count = (batch.mesh as unknown as { _geometryInfo: unknown[] })._geometryInfo.length;
    for (let id = 0; id < count; id++) expect(sphereOf(batch.mesh, id).radius).toBeGreaterThanOrEqual(0);
    expect(() => {
      bridges.updateVisibility(new Vector3(0, 900, 0));
      bridges.updateVisibility(new Vector3(0, 5, 0));
      for (const on of [false, true]) bridges.showBody('palackeho', on);
      for (const on of [true, false, true]) bridges.setUltraRails(on);
    }).not.toThrow();
  });
});
