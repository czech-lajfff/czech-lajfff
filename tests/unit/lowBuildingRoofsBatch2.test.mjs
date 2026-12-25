import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { publishedHeights, raise, roofAsl } from '../lib/roof-heights';
import { targets } from '../dev/lib/low-building-batch2.mjs';

const fixture = 'tests/fixtures/pipeline/osm-nizke-domy-2.json';
const approved = new Map([[30619199, 215.8], [30825359, 214], [173673078, 210.5], [34114714, 212.7]]);
// Osm obrysů ruční revize nechala bez kóty, protože by zvedla i nižší křídla. Od #1419 mají kótu převládající střechy.
const rejected = [173673061, 30825360, 31773693, 173673048, 173673111, 173672999, 173673190, 30621925];

function checkBuild(input, check, terrainPath = 'public/data/terrain.bin') {
  const dir = mkdtempSync(join(tmpdir(), 'pl-nizke-domy-2-'));
  try {
    const osm = join(dir, 'osm.json');
    // Otisk #509 čte explicitní vstupy v repozitáři i bez použití kóty.
    // Neexistující DMR mimo něj odhalí právě pokus o čtení kvůli výšce.
    const terrain = terrainPath ?? join(dir, 'neexistujici-dmr.bin');
    writeFileSync(osm, JSON.stringify(input));
    execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${osm}`, `--out=${dir}`, `--terrain=${terrain}`]);
    const read = file => readFileSync(join(dir, 'world', file));
    const { list } = JSON.parse(read('index.json'));
    for (const buildings of [
      list.flatMap(([x, z]) => decodeTile(read(tileFile(x, z))).buildings),
      decodeLod(read('lod.bin')).tiles.flatMap(t => t.buildings),
    ]) {
      expect(buildings).toHaveLength(input.elements.length);
      check(new Map(buildings.map(b => [b.id, b])));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('licenční přehled uvádí všech 16 kót a rozlišuje měřený rastr od odvozené herní výšky', () => {
  const { entries } = JSON.parse(readFileSync('tools/data/surveyed-building-roofs.json', 'utf8'));
  expect(Object.keys(entries)).toHaveLength(16);
  const row = readFileSync('public/data/LICENSE-DATA.md', 'utf8').split('\n')
    .find(line => line.startsWith('| `tools/data/surveyed-building-roofs.json`'));
  expect(row, 'řádek katalogu kót v LICENSE-DATA.md').toBeDefined();
  expect(row).toContain('16 doložených kót');
  expect(row).not.toContain('tří kót');
  expect(row).toContain('Měřenou hodnotou');
  expect(row).toContain('odvozenou herní výškou');
});

it('tabulka původu v docs/IPR-REBUILD.md odpovídá katalogu 16 kót i jeho otisku', () => {
  const raw = readFileSync('tools/data/surveyed-building-roofs.json');
  const { entries } = JSON.parse(raw);
  const doc = readFileSync('docs/IPR-REBUILD.md', 'utf8');
  expect(doc).toContain(createHash('sha256').update(raw).digest('hex'));
  const rows = [...doc.matchAll(/^\| #(495|506|512|1419) \| (\d+) \| (\d+,\d) \| (\d+,\d) \/ (\d+,\d) \|$/gm)];
  expect(rows).toHaveLength(16);
  expect(rows.filter((m) => m[1] === '495')).toHaveLength(3);
  expect(rows.filter((m) => m[1] === '506')).toHaveLength(8);
  expect(rows.filter((m) => m[1] === '512')).toHaveLength(4);
  expect(rows.filter((m) => m[1] === '1419')).toHaveLength(1);
  expect(new Set(rows.map((m) => m[2])).size).toBe(16);
  for (const [, , id, asl] of rows) {
    expect(entries[id], `katalog kót: ${id}`).toBeDefined();
    expect(entries[id].roofAsl, `roofAsl ${id}`).toBe(Number(asl.replace(',', '.')));
  }
  expect(Object.keys(entries).sort()).toEqual(rows.map((m) => m[2]).sort());
  const license = readFileSync('public/data/LICENSE-DATA.md', 'utf8').split('\n')
    .find((line) => line.startsWith('| `tools/data/surveyed-building-roofs.json`'));
  expect(license).toContain('3 z #495, 8 z #506, 4 z #512 a 1 z #1419');
});

it('sjednocený registr neobsahuje duplicitní OSM ID a náhled pokrývá právě schválené kóty druhé dávky', () => {
  const raw = readFileSync('tools/data/surveyed-building-roofs.json', 'utf8');
  // JSON.parse by případnou duplicitní vlastnost přepsal.
  const ids = [...raw.matchAll(/^\s*"(\d+)"\s*:/gm)].map(([, id]) => id);
  expect(new Set(ids).size).toBe(ids.length);
  const { entries } = JSON.parse(raw);
  expect(targets.map(([id]) => id).sort()).toEqual([...approved.keys()].sort());
  for (const [id, asl] of approved) expect(entries[id]?.roofAsl, `${id}`).toBe(asl);
  for (const id of rejected) expect(entries[id], `${id}`).toBeUndefined();
});

it('schválené kóty platí v detailu i LOD; nerozlišené obrysy mají kótu převládající střechy', () => {
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  checkBuild(JSON.parse(readFileSync(fixture, 'utf8')), buildings => {
    // V datech světa kóty nejsou, doplní je až hra.
    for (const id of [...approved.keys(), ...rejected]) expect(buildings.get(id)?.h, `${id}`).toBe(4.3);
    raise([...buildings.values()], terrain);
    const heights = publishedHeights();
    for (const [id, asl] of [...approved, ...rejected.map(id => [id, heights.get(id)?.[0]])])
      expect(Math.abs(roofAsl(buildings.get(id), terrain) - asl), `${id}`).toBeLessThan(0.06);
  });
});

it('stavba světa bere výšku jen ze značek OSM a terén k ní nečte', () => {
  const { elements } = JSON.parse(readFileSync(fixture, 'utf8'));
  const [a, b, c] = [...approved.keys()].map(id => elements.find(el => el.id === id));
  a.tags.height = '22';
  b.tags['ref:ruian:building'] = '1';
  c.tags['building:levels'] = '3';
  checkBuild({ elements: [a, b, c] }, buildings => {
    expect([a, b, c].map(el => buildings.get(el.id)?.h)).toEqual([22, 4.3, 10.9]);
  }, null);
});
