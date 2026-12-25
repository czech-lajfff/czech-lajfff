import { gzipSync } from 'node:zlib';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
import { validateIprFiles } from '../../src/data/iprTileFiles.mjs';
import { packIprFile } from './file-pack.mjs';
// Vydané katalogy oddílů bez odsazení (D189): stejná data JSON, méně bajtů po gzip.
const json = value => JSON.stringify(value) + '\n';

// Stejný vstup jako validateIprFiles + obsah iprCatalogParts.json v parts.
// Nejprve ověřit celou sadu včetně jedinečnosti slotů napříč oddíly.
// Pořadí objektů, vazeb a zdrojů určuje převodník jako u původního katalogu.
// Zdroje (inputs) nese jen výchozí manifest.json, oddíly je neopakují (D189). inputsByPart
// může pro oddíl uvést vlastní připnuté listy IPR, pokud se od výchozích liší.
export function splitIprCatalog({ parts, inputsByPart = {}, ...input }) {
  validateIprFiles(input);
  const { approved, manifest, links, files } = input;
  const bySlot = new Map();
  for (const [file, part] of Object.entries(parts)) {
    if (!Object.hasOwn(approved, file)) throw new Error(`Neznámá dlaždice oddílu IPR3: ${file}.`);
    for (const { slot } of approved[file]) bySlot.set(slot, part);
  }

  // Bez záznamu v registru zůstávají střechy i všechny části mostů ve výchozí dvojici.
  const groups = new Map();
  for (const part of [undefined, ...new Set(Object.values(parts).sort())]) {
    const [catalog, bindings] = iprCatalogFiles(part);
    const { inputs, ...shared } = manifest;
    groups.set(part, {
      catalog, bindings,
      manifest: part === undefined ? { ...manifest, objects: [], tiles: [] } : { ...shared, objects: [], tiles: [] },
      links: { ...links, sources: {}, buildings: [], bridges: part === undefined ? links.bridges : [] },
    });
  }
  for (const [part, inputs] of Object.entries(inputsByPart)) {
    if (!groups.has(part)) throw new Error(`Vstupy pro neznámý oddíl IPR3: ${part}.`);
    groups.get(part).manifest.inputs = inputs;
  }
  for (const row of manifest.objects) groups.get(bySlot.get(row.slot)).manifest.objects.push(row);
  for (const row of links.buildings) groups.get(bySlot.get(row.slot)).links.buildings.push(row);
  for (const [source, sha] of Object.entries(links.sources)) {
    const file = source.slice('world/'.length);
    groups.get(parts[file]).links.sources[source] = sha;
  }
  // Po validaci obsahuje bin právě jednu dlaždici jedné vrstvy, i v souběhu s mostem.
  for (const tile of manifest.tiles) groups.get(bySlot.get(tile.slots[0])).manifest.tiles.push(tile);

  const binary = new Map(files.map(f => [f.file, f.bytes]));
  const content = new Map(), sizes = [], partSizes = [];
  for (const { catalog, bindings, manifest, links } of groups.values()) {
    let gzipBytes = 0;
    function add(file, bytes) {
      const size = gzipSync(bytes, { level: 9 }).length;
      if (file.endsWith('.bin') && size > 16 * 1024) throw new Error(`Překročen rozpočet IPR3: ${file}, ${size} B gzip.`);
      gzipBytes += size;
      sizes.push({ file, bytes: Buffer.byteLength(bytes), gzipBytes: size });
      content.set(file, bytes);
    }
    // Dlaždice se vydávají v obalu IPRZ (D190); katalog drží délku a SHA-256 rozbalených bajtů.
    for (const { file } of manifest.tiles) add(file, packIprFile(binary.get(file)));
    add(bindings, json(links));
    add(catalog, json(manifest));
    if (gzipBytes > 48 * 1024) throw new Error(`Překročen rozpočet oddílu IPR3: ${catalog}, ${gzipBytes} B gzip.`);
    partSizes.push({ catalog, gzipBytes });
  }
  return { content, sizes, partSizes };
}
