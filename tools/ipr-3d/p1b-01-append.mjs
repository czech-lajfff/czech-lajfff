// Přesune sloty P1B-01 do připojené vrstvy IPRA za vydaným prefixem.
// Kódování vrstev je již podporováno; skript pouze aktualizuje katalog dat a důkazy slotů.
// Použití: node tools/ipr-3d/p1b-01-append.mjs --layers
//          node tools/ipr-3d/p1b-01-append.mjs --proofs=/…/build-first.log
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appendedLayers } from '../../src/data/iprAppend.mjs';
import { appendProofs } from './append-layer.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const released = new Map([
  ['-5/0', [4630, 4631, 4655, 4656, 4717, 4718, 4719, 4720, 4721, 4722, 4723]],
  ['1/2', [4672, 4673, 4674]],
]);
const tiles = [[-5, 0], [1, 2]];
const keyOf = ([tx, tz]) => `${tx}/${tz}`;
const batches = new Map(tiles.map(tile => [keyOf(tile), JSON.parse(readFileSync(
  `${root}tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`, 'utf8'))]));
const additions = new Map([...batches].map(([key, batch]) => [key,
  batch.buildings.map(row => row.slot).filter(slot => slot >= 23000 && slot <= 23010)]));
if (JSON.stringify(additions.get('-5/0')) !== JSON.stringify(Array.from({ length: 10 }, (_, i) => 23000 + i)) ||
    JSON.stringify(additions.get('1/2')) !== '[23010]') {
  throw new Error('Dávky P1B-01 nemají schválené sloty 23000–23010.');
}

if (process.argv.includes('--layers')) {
  const path = `${root}src/data/iprAppend.mjs`;
  let source = readFileSync(path, 'utf8');
  for (const tile of tiles) {
    const key = keyOf(tile), [tx, tz] = tile, prior = released.get(key);
    const layer = appendedLayers.find(row => row.tx === tx && row.tz === tz);
    if (!layer || JSON.stringify(layer.slots.slice(0, prior.length)) !== JSON.stringify(prior) ||
        JSON.stringify(layer.slots.slice(prior.length)) !== JSON.stringify(additions.get(key))) {
      // Opakované spuštění je povolené, pokud už je katalog přesně v cílovém stavu.
      if (!layer || JSON.stringify(layer.slots) !== JSON.stringify([...prior, ...additions.get(key)])) {
        throw new Error(`Jiný vydaný prefix IPRA nebo obsah vrstvy pro ${key}.`);
      }
    }
    const before = `  { tx: ${tx}, tz: ${tz}, slots: [${prior.join(', ')}] },`;
    const after = `  { tx: ${tx}, tz: ${tz}, slots: [${[...prior, ...additions.get(key)].join(', ')}] },`;
    if (source.includes(before)) source = source.replace(before, after);
    else if (!source.includes(after)) throw new Error(`Nenalezen přesný řádek IPRA pro ${key}.`);
    console.log(`${key}: vydaný prefix ${prior.length}, nové sloty ${additions.get(key).join(', ')}`);
  }
  writeFileSync(path, source);
  process.exit(0);
}

const proofsLog = process.argv.find(arg => arg.startsWith('--proofs='))?.slice(9);
if (!proofsLog) throw new Error('Zadejte --layers nebo --proofs=/cesta/k/build-first.log.');
const log = readFileSync(proofsLog, 'utf8');
const match = log.match(/Neověřený zdroj IPRA: (\{.*\})/);
if (!match) throw new Error('V logu převodu chybí otisky nových slotů IPRA.');
const proofs = JSON.parse(match[1]);
const expectedSlots = [...additions.values()].flat().sort((a, b) => a - b);
const actualSlots = Object.keys(proofs).map(Number).sort((a, b) => a - b);
if (JSON.stringify(actualSlots) !== JSON.stringify(expectedSlots)) {
  throw new Error(`Převod nedoložil přesně sloty P1B-01: ${actualSlots.join(', ')}.`);
}
for (const slot of expectedSlots) {
  if (appendProofs.has(slot) || !/^[0-9a-f]{64}$/.test(proofs[slot]?.source ?? '') ||
      !/^[0-9a-f]{64}$/.test(proofs[slot]?.decoded ?? '')) {
    throw new Error(`Neplatný nebo již existující důkaz IPRA pro slot ${slot}.`);
  }
}
const path = `${root}tools/ipr-3d/append-layer.mjs`;
const source = readFileSync(path, 'utf8');
const end = source.lastIndexOf('\n]);');
if (end < 0) throw new Error('V append-layer.mjs chybí konec appendProofs.');
const rows = expectedSlots.map(slot => `  [${slot}, {\n    source: '${proofs[slot].source}',\n    decoded: '${proofs[slot].decoded}',\n  }],`);
writeFileSync(path, source.slice(0, end) + '\n' + rows.join('\n') + source.slice(end));
console.log(`Zapsáno ${expectedSlots.length} důkazů IPRA.`);
