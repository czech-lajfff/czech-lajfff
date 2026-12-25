// Bez sítě. --raw=/… navíc zopakuje původní převod. --probe=/… čte pouze výstup kopie z #633 a #640.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { iprBuildingFile, joinIprTiles, validateIprFiles } from '../../src/data/iprTileFiles.mjs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { BRIDGES } from '../../tools/ipr-3d/pilot.mjs';
import { borderProofs } from '../../tools/ipr-3d/border-roofs.mjs';
import { objectParts } from '../../tools/ipr-3d/object-parts.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { packIprFile } from '../../tools/ipr-3d/file-pack.mjs';
import { readCatalogs } from '../lib/ipr-catalog.mjs';
import { publishedIpr } from '../lib/ipr-published.mjs';
import { checkPublished } from './ipr-rebuild.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const data = join(root, 'public/data'), issued = join(data, 'ipr-3d');
const read = (...parts) => readFileSync(join(...parts));
const json = (...parts) => JSON.parse(read(...parts));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const opt = key => process.argv.find(arg => arg.startsWith('--' + key + '='))?.slice(key.length + 3);
const bridgeTiles = json(root, 'src/data/iprBridgeTiles.json');

function check(dir, probe = false) {
  const groups = readCatalogs(dir);
  const [{ manifest, links }] = groups;
  for (const group of groups.slice(1)) {
    manifest.objects.push(...group.manifest.objects);
    manifest.tiles.push(...group.manifest.tiles);
    links.buildings.push(...group.links.buildings);
    Object.assign(links.sources, group.links.sources);
  }
  const approved = json(root, 'src/data/iprBuildingTiles.json');
  const shared = tileFile(2, -2), extra = iprBuildingFile(2, -2, bridgeTiles);
  if (probe) {
    // Pouze testovací očekávání, nikoli výběr pro převodník.
    const rows = links.buildings.filter(row => row.slot >= 65534);
    assert.deepEqual(rows.map(({ slot, id }) => [slot, id, manifest.objects.find(o => o.slot === slot)?.id]),
      [[65534, 158483014, 73826], [65535, 520045816, 73719]]);
    approved[shared] = rows;
    assert.equal(digest(publishedIpr(read(dir, extra))), '3491ab51e6d7ee4b28ba657763342cda0bfa543bfbcfecb485f4b024b7a5d55e');
  }
  const world = Object.fromEntries(['terrain.bin', 'world/base.bin', ...Object.keys(approved).map(n => 'world/' + n)]
    .map(name => [name, read(data, name)]));
  for (const [file, selection] of Object.entries(approved)) {
    const { buildings } = decodeTile(world['world/' + file]);
    for (const { id } of selection) assert(buildings.some(b => b.id === id), 'Chybí OSM ' + id);
  }

  // Spojit i rozříznutý slot 22 a znovu ho nechat projít ořezem. Nespoléhat na pořadí adresáře.
  const buildings = new Map(), bridges = new Map();
  function unpack(file, tx, tz, objects) {
    const bytes = Uint8Array.from(read(dir, file)).buffer;
    for (const [slot, faces] of decodeIprTile(bytes, tx, tz)) {
      if (!objects.has(slot)) objects.set(slot, { slot, faces: [] });
      objects.get(slot).faces.push(...faces);
    }
  }
  for (const { tx, tz } of bridgeTiles) unpack(tileFile(tx, tz), tx, tz, bridges);
  for (const name of Object.keys(approved)) {
    const { tx, tz } = decodeTile(world['world/' + name]);
    unpack(iprBuildingFile(tx, tz, bridgeTiles), tx, tz, buildings);
  }
  // Znovu dělíme už kvantované plochy. Původní otisk PolygonZ je kontrolován
  // při převodu z archivu. Tady musí po ořezu souhlasit každý bajt obalu i obou dílů.
  const borders = new Map(borderProofs.map(({ owner, neighbour, ipr, slot, osm }) => {
    assert(approved[owner].some(row => row.slot === slot && row.iprId === ipr && row.id === osm));
    const obj = buildings.get(slot);
    obj.id = ipr;
    return [slot, { owner, neighbour, ipr, input: digest(JSON.stringify(obj.faces)) }];
  }));
  const pack = (a, b) => joinIprTiles(encodeTiles(a, { borders, compactAbove: 16 * 1024 }), encodeTiles(b), bridgeTiles);
  const files = pack([...buildings.values()], [...bridges.values()]);
  assert.deepEqual(pack([...buildings.values()].reverse(), [...bridges.values()].reverse()), files);
  assert.deepEqual(readdirSync(dir).sort(), [...groups.flatMap(g => g.names), ...files.map(f => f.file)].sort());
  for (const { file, bytes } of files) {
    // Vydaný soubor je obal IPRZ (D190) téhož obsahu: porovnat obal i rozbalené bajty.
    const published = packIprFile(bytes);
    assert(published.equals(read(dir, file)), 'Jiný výsledek po ořezu: ' + file);
    assert(bytes.equals(publishedIpr(published)), 'Obal IPRZ nevrátí bajty: ' + file);
    if (!probe || file !== extra) assert(published.equals(read(issued, file)), 'Změna vydaných bajtů: ' + file);
  }
  validateIprFiles({ approved, bridgeTiles, bridges: BRIDGES, manifest, links, world, files, digest, objectParts: objectParts() });
  console.log(`Ověřeno ${files.length} souborů IPR3 včetně obou částí mostu, vazeb a otisků.`);
}

function rebuild(raw) {
  const tmp = mkdtempSync(join(tmpdir(), 'ipr-same-tile-'));
  try {
    for (const run of ['a', 'b']) {
      const out = join(tmp, run);
      execFileSync(process.execPath, ['tools/build-ipr-3d.mjs', '--raw=' + raw, '--out=' + out,
        '--report=' + out + '.json'], { cwd: root });
      assert.deepEqual(readdirSync(out).sort(), readdirSync(issued).sort());
      for (const file of readdirSync(issued)) assert(read(out, file).equals(read(issued, file)), file);
    }
    assert(read(tmp, 'a.json').equals(read(tmp, 'b.json')));
    console.log('Oba převody odpovídají vydání po bajtech, shodné reporty:', digest(read(tmp, 'a.json')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

checkPublished(); // včetně #509
check(issued);
if (opt('raw')) rebuild(opt('raw'));
if (opt('probe')) check(opt('probe'), true);
