import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { iprBuildingFile, iprTileRecord, joinIprTiles, validateIprFiles } from '../../src/data/iprTileFiles.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { IprFetchError, readIprFile } from '../../src/data/ipr3d';
import { IprTileCache } from '../../src/world/iprTileCache';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const name = 't_2_-2.bin', suffix = 't_2_-2.roofs.bin', next = 't_2_-3.bin';
const face = (kind, z) => ({ kind, points: [[1030, 7, z], [1040, 8, z], [1040, 7, z + 10]] });
const roofs = [{ slot: 1, faces: [face(1, -520), face(2, -550)] }];
const arms = [{ slot: 21, faces: [face(3, -730)] }, { slot: 22, faces: [face(3, -1005)] }];
const bridgeTiles = [{ tx: 2, tz: -2, slots: [21, 22] }, { tx: 2, tz: -3, slots: [22] }];
const info = ({ file, bytes, slots, vertices, triangles }) => ({
  file, bytes: bytes.length, slots: [...slots], vertices, triangles, sha256: digest(bytes),
});

function example() {
  const files = joinIprTiles(encodeTiles(roofs), encodeTiles(arms), bridgeTiles);
  const world = { 'terrain.bin': Buffer.of(1), 'world/base.bin': Buffer.of(2), ['world/' + name]: Buffer.of(3) };
  return {
    approved: { [name]: [{ slot: 1, id: 101, iprId: 201 }] },
    bridges: [{ slot: 21, iprId: 221, ids: [121] }, { slot: 22, iprId: 222, ids: [122, 123] }],
    bridgeTiles: structuredClone(bridgeTiles), world, digest, files,
    manifest: {
      objects: [{ slot: 1, id: 201 }, { slot: 21, id: 221 }, { slot: 22, id: 222 }],
      terrainSha256: digest(world['terrain.bin']), tiles: files.map(info),
    },
    links: {
      sources: { 'world/base.bin': digest(world['world/base.bin']), ['world/' + name]: digest(world['world/' + name]) },
      buildings: [{ slot: 1, id: 101 }], bridges: [{ slot: 21, ids: [121] }, { slot: 22, ids: [122, 123] }],
    },
  };
}

describe('souběh souborů IPR3', () => {
  it('ponechá svět a most na místě, jen střechám v souběhu přidá příponu', () => {
    expect(iprBuildingFile(2, -2, [])).toBe(name);
    expect(iprBuildingFile(-4, -1, bridgeTiles)).toBe('t_-4_-1.bin');
    expect(iprBuildingFile(2, -2, bridgeTiles)).toBe(suffix);
    expect(iprBuildingFile(2, -3, bridgeTiles)).toBe('t_2_-3.roofs.bin');
    const data = example();
    expect(data.files.map(t => t.file)).toEqual([name, suffix, next]);
    expect(data.files.filter(t => t.file !== suffix)).toEqual(encodeTiles(arms));
    expect(data.files).toEqual(joinIprTiles(encodeTiles(roofs), encodeTiles([...arms].reverse()).reverse(), [...bridgeTiles].reverse()));
    validateIprFiles(data);
  });

  it('zachová mez 128 na soubor, nikoli součet vrstev', () => {
    // Syntetické sloty mimo registr IPRP, aby se test dostal ke kontrole počtu objektů.
    const dense = Array.from({ length: 128 }, (_, i) => ({ slot: 60000 + i, faces: [face(1, -520)] }));
    expect(() => encodeTiles([...dense, ...arms])).toThrow('130 objektů');
    const files = joinIprTiles(encodeTiles(dense), encodeTiles(arms), bridgeTiles);
    expect(files.map(t => t.slots.length)).toEqual([2, 128, 1]);
    expect(() => encodeTiles([...dense, ...roofs])).toThrow('129 objektů');
  });

  it('při čtení nevybere první ani poslední duplicitu a nehledá náhradu v jiné vrstvě', () => {
    const { tiles } = example().manifest;
    const broken = [...tiles, { ...tiles[1], sha256: tiles[0].sha256 }];
    expect(iprTileRecord(broken, suffix)).toBeNull();
    expect(iprTileRecord([tiles[0]], suffix)).toBeNull();
    expect(iprTileRecord(broken, name)).toBe(tiles[0]);
    expect(iprTileRecord(broken, next)).toBe(tiles[2]);
  });

  it('zastaví kolizi už při spojení a nenechá podvrhnout cestu', () => {
    const [building] = encodeTiles(roofs);
    expect(() => joinIprTiles([building], encodeTiles(arms), [])).toThrow('Kolize');
    expect(() => joinIprTiles([{ ...building, file: '../' + name }], [], [])).toThrow('jméno');
    expect(() => iprBuildingFile(32768, 0, [])).toThrow('souřadnice');
  });

  it.each([
    ['duplicitní soubor', d => { d.files[1].file = name; }, /Kolize/],
    ['duplicitní záznam', d => { d.manifest.tiles[1].file = name; }, /Kolize/],
    ['duplicitní výběr', d => d.bridgeTiles.push(d.bridgeTiles[0]), /Kolize/],
    ['slot obou vrstev', d => { d.approved[name][0].slot = 21; }, /Kolize/],
    ['jiná budova', d => { d.links.buildings[0].id++; }, /vazby střech/],
    ['jiný objekt IPR', d => { d.manifest.objects[0].id++; }, /vazba IPR3/],
    ['jiná větev mostu', d => d.links.bridges[1].ids.reverse(), /vazba mostu/],
    ['chybějící část', d => d.files.pop(), /sada/],
    ['jiná souřadnice', d => { d.files[1].tx++; }, /soubor/],
    ['záměna SHA-256 vrstev', ({ manifest: { tiles: [a, b] } }) => {
      [a.sha256, b.sha256] = [b.sha256, a.sha256];
    }, /SHA-256/],
    ['záměna SHA-256 světa', ({ links: { sources: s } }) => {
      [s['world/base.bin'], s['world/' + name]] = [s['world/' + name], s['world/base.bin']];
    }, /SHA-256/],
    ['záměna OSM za příponu', ({ links: { sources: s } }) => {
      s['world/' + suffix] = s['world/' + name];
      delete s['world/' + name];
    }, /zdroje/],
  ])('odmítne před zápisem: %s', (_, change, error) => {
    const data = example();
    change(data);
    expect(() => validateIprFiles(data)).toThrow(error);
  });

  it.each([
    ['smíšené sloty', 0, t => Object.assign(t, encodeTiles([...roofs, ...arms])[0]), /slotů/],
    ['most v budově', 1, t => { t.bytes[t.bytes.length - 1] = 3; }, /vazby střech/],
    ['střecha v mostu', 0, t => { t.bytes[t.bytes.length - 1] = 1; }, /plochy mostu/],
    ['neplatná hlavička', 1, t => { t.bytes[6]++; }, /hlavička/],
    ['překročená mez', 1, t => { t.bytes.writeUInt16LE(129, 10); }, /počet objektů/],
    ['nadbytečný bajt', 0, t => { t.bytes = Buffer.concat([t.bytes, Buffer.of(0)]); }, /Nadbytečná/],
  ])('ani po přepočtu otisku neprojde: %s', (_, index, change, error) => {
    const data = example();
    change(data.files[index]);
    data.manifest.tiles[index] = info(data.files[index]);
    expect(() => validateIprFiles(data)).toThrow(error);
  });
});

describe('nezávislost žádostí IPR3', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Dvě sousední střechy nad dvěma částmi mostu. Zkoušíme směrování a skutečnou
  // cache střech, ne osazení do scény. Most jako ve hře čte oba soubory jednorázově.
  it.each([404, 'hash', 503])('izoluje výpadek %s i při návratu', async fault => {
    vi.useFakeTimers();
    const neighbor = { slot: 2, faces: [face(1, -1040)] };
    const files = joinIprTiles(encodeTiles([...roofs, neighbor]), encodeTiles(arms), bridgeTiles);
    const catalog = files.map(info);
    for (const failed of [name, suffix]) {
      const attempts = new Map();
      vi.stubGlobal('fetch', async url => {
        const file = url.split('/').pop();
        attempts.set(file, (attempts.get(file) ?? 0) + 1);
        const bytes = Buffer.from(files.find(t => t.file === file).bytes);
        if (file === failed && attempts.get(file) === 1) {
          if (fault !== 'hash') return new Response(null, { status: fault });
          bytes[bytes.length - 1] ^= 1;
        }
        return new Response(bytes);
      });
      const read = async file => {
        const bytes = new Uint8Array(await readIprFile('/data/', file));
        return digest(bytes) === iprTileRecord(catalog, file).sha256 ? file : null;
      };
      const cache = new IprTileCache((x, z) => read(iprBuildingFile(x, z, bridgeTiles)), vi.fn(), vi.fn());
      const [bridge] = await Promise.all([
        Promise.all([read(name), read(next)]).catch(error => {
          expect(error).toBeInstanceOf(IprFetchError);
          expect(error.status).toBe(fault);
          return null;
        }),
        cache.request(2, -2), cache.request(2, -3),
      ]);
      expect(bridge?.every(Boolean) ?? false).toBe(failed !== name);
      expect(cache.get(2, -2)).toBe(failed === name ? suffix : undefined);
      expect(cache.get(2, -3)).toBe('t_2_-3.roofs.bin');
      const retry = failed === suffix && fault === 503;
      expect(cache.canRecover(2, -2)).toBe(retry);
      await cache.request(2, -2);
      await vi.runAllTimersAsync();
      expect(cache.get(2, -2)).toBe(failed === name || retry ? suffix : undefined);
      for (const { file } of files) expect(attempts.get(file)).toBe(retry && file === suffix ? 2 : 1);
    }
  });
});
