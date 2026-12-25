import { bindIprBuildingTile, decodeIprTile } from './ipr3dCodec.mjs';
import { tileFile } from './worldCodec.mjs';

// Rozhoduje schválený rozsah mostu, nikoli přítomnost souboru na disku nebo v manifestu.
// Klíč výběru a podkladu OSM zůstává vždy tileFile(tx, tz).
export function iprBuildingFile(tx, tz, bridgeTiles) {
  const name = checkedTileFile(tx, tz);
  return bridgeTiles.some(t => t.tx === tx && t.tz === tz) ? name.replace('.bin', '.roofs.bin') : name;
}

// V prohlížeči odmítnout nejednoznačnost jen u požadovaného souboru.
export function iprTileRecord(tiles, file) {
  const matches = tiles.filter(t => t?.file === file);
  return matches.length === 1 ? matches[0] : null;
}

function unique(rows, key, label) {
  const map = new Map(rows.map(row => [row[key], row]));
  if (map.size !== rows.length) throw new Error(`Kolize IPR3: ${label}.`);
  return map;
}

// Výsledky dvou samostatných encodeTiles. Bajty ani pořadí slotů uvnitř neměníme.
export function joinIprTiles(buildings, bridges, bridgeTiles) {
  for (const { file, tx, tz } of [...buildings, ...bridges]) {
    if (file !== checkedTileFile(tx, tz)) throw new Error(`Neplatné jméno vstupu IPR3: ${file}.`);
  }
  const files = [...buildings.map(t => ({ ...t, file: iprBuildingFile(t.tx, t.tz, bridgeTiles) })), ...bridges];
  unique(files, 'file', 'jméno souboru');
  return files.sort((a, b) => a.file < b.file ? -1 : 1);
}

function checkedTileFile(tx, tz) {
  if (![tx, tz].every(n => Number.isInteger(n) && n >= -32768 && n <= 32767)) {
    throw new Error('Neplatné souřadnice dlaždice IPR3.');
  }
  return tileFile(tx, tz);
}

function coordinates(file) {
  const parts = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(file);
  const tx = Number(parts?.[1]), tz = Number(parts?.[2]);
  if (!parts || checkedTileFile(tx, tz) !== file) {
    throw new Error(`Neplatná dlaždice světa IPR3: ${file}.`);
  }
  return { tx, tz };
}

const same = (a, b) => Array.isArray(a) && a.length === b.length && b.every((v, i) => a[i] === v);

// Offline, před prvním zápisem. Očekávání odvodit z registrů, ne z kontrolovaného manifestu.
// world obsahuje původní bajty pod klíči terrain.bin, world/base.bin a world/t_…bin.
// objectParts: ID_BUD → vzestupné sloty dílů jednoho objektu (tools/ipr-3d/object-parts.mjs, D183).
// Jen tam smí být totéž ID ve více slotech, a to právě ve všech jmenovaných, bez druhého objektu.
export function validateIprFiles({ approved, bridgeTiles, bridges, files, manifest, links, world, digest, objectParts = new Map() }) {
  const roofs = Object.values(approved).flat();
  unique(roofs.flatMap(r => r.secondOsmId === undefined ? [r] : [r, { id: r.secondOsmId }]), 'id', 'obrys OSM');
  const bound = unique(links.buildings, 'slot', 'vazba střechy');
  const selected = unique([...roofs, ...bridges], 'slot', 'slot objektu');
  const objects = unique(manifest.objects, 'slot', 'slot manifestu');
  const branches = unique(links.bridges, 'slot', 'slot vazby mostu');
  if (objects.size !== selected.size || links.buildings.length !== roofs.length || branches.size !== bridges.length) {
    throw new Error('Nesouhlasí počet objektů nebo vazeb IPR3.');
  }
  for (const { slot, secondOsmId } of roofs) {
    const members = objects.get(slot)?.members;
    if (bound.get(slot)?.secondOsmId !== secondOsmId ||
        (secondOsmId === undefined ? members !== undefined : !same(members, ['id', 'secondOsmId']))) {
      throw new Error(`Nesouhlasí členové společné střechy ${slot}.`);
    }
  }
  for (const [slot, { iprId, secondIprId }] of selected) {
    if (!objects.has(slot) || objects.get(slot).second?.id !== secondIprId || (iprId !== undefined && objects.get(slot).id !== iprId)) {
      throw new Error(`Nesouhlasí vazba IPR3 pro slot ${slot}.`);
    }
  }
  const held = new Map();
  for (const { slot } of roofs) {
    const object = objects.get(slot);
    for (const { id } of object.second ? [object, object.second] : [object]) held.set(id, [...(held.get(id) ?? []), slot]);
  }
  for (const [id, slots] of held) {
    const group = objectParts.get(id);
    if (slots.length > 1 && !(same(group, [...slots].sort((a, b) => a - b)) && slots.every(slot => !objects.get(slot).second))) {
      throw new Error('Kolize IPR3: budova IPR.');
    }
  }
  for (const [id, group] of objectParts) {
    if (!same(group, [...(held.get(id) ?? [])].sort((a, b) => a - b))) throw new Error(`Neúplné díly objektu IPR ${id}.`);
  }
  for (const { slot, ids } of bridges) {
    if (!same(branches.get(slot)?.ids, ids) || !bridgeTiles.some(t => t.slots.includes(slot))) {
      throw new Error(`Neplatná vazba mostu IPR3 pro slot ${slot}.`);
    }
  }

  const expected = bridgeTiles.map(({ tx, tz, slots }) => {
    const file = checkedTileFile(tx, tz);
    if (!slots.every(slot => branches.has(slot))) throw new Error(`Neznámý slot mostu: ${file}.`);
    return { file, tx, tz, slots };
  });
  for (const [name, rows] of Object.entries(approved)) {
    const { tx, tz } = coordinates(name);
    expected.push({ file: iprBuildingFile(tx, tz, bridgeTiles), tx, tz, rows, slots: rows.map(r => r.slot) });
  }
  unique(expected, 'file', 'výběr dlaždic');
  const data = unique(files, 'file', 'jméno souboru');
  const catalog = unique(manifest.tiles, 'file', 'jméno v manifestu');
  if (data.size !== expected.length || catalog.size !== expected.length) throw new Error('Neúplná nebo nadbytečná sada IPR3.');
  for (const { file, tx, tz, rows, slots } of expected) {
    const tile = catalog.get(file), entry = data.get(file);
    if (!tile || !entry || entry.tx !== tx || entry.tz !== tz || !same(entry.slots, tile.slots)) {
      throw new Error(`Nesouhlasí soubor IPR3: ${file}.`);
    }
    const { bytes } = entry;
    if (tile.bytes !== bytes.byteLength || tile.sha256 !== digest(bytes)) throw new Error(`Délka nebo SHA-256 IPR3: ${file}.`);
    const faces = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
    if (tile.triangles !== entry.triangles || tile.vertices !== entry.vertices ||
        !same(tile.slots, [...faces.keys()]) || !same(tile.slots, [...slots].sort((a, b) => a - b)) ||
        [...faces.values()].reduce((sum, group) => sum + group.length, 0) !== tile.triangles) {
      throw new Error(`Neplatný katalog ploch nebo slotů: ${file}.`);
    }
    if (rows) {
      const bySlot = new Map(rows.map(({ slot, id }) => [slot, id]));
      if (!bindIprBuildingTile(faces, bySlot, links.buildings)) throw new Error(`Neplatné vazby střech: ${file}.`);
    } else if (![...faces.values()].every(group => group.every(f => f.kind === 3))) {
      throw new Error(`Neplatné plochy mostu: ${file}.`);
    }
  }
  if (manifest.terrainSha256 !== digest(world['terrain.bin'])) throw new Error('Nesouhlasí SHA-256 terénu.');
  const sources = ['world/base.bin', ...Object.keys(approved).map(name => 'world/' + name)];
  if (Object.keys(links.sources).length !== sources.length ||
      sources.some(name => links.sources[name] !== digest(world[name]))) throw new Error('Nesouhlasí zdroje nebo SHA-256 světa.');
}
