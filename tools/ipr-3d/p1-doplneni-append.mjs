// Doplnění P1 z listu 57-0: nové sloty 16000–16383 jdou do připojené vrstvy IPRA (src/data/iprAppend.mjs),
// protože základ všech tří dlaždic je zmrazený (append-layer.mjs, appendPins). Dva kroky:
//   node tools/ipr-3d/p1-doplneni-append.mjs --layers
//     sloty dávek od začátku bloku připojí za dosavadní sloty vrstvy dlaždice;
//   node tools/build-ipr-3d.mjs --raw=… 2> build.log   (skončí chybou „Neověřený zdroj IPRA: {…}“)
//   node tools/ipr-3d/p1-doplneni-append.mjs --proofs=build.log
//     otisky vstupu a výsledku každého nového slotu zapíše do appendProofs; druhý převod pak projde.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appendedLayers } from '../../src/data/iprAppend.mjs';
import { appendProofs } from './append-layer.mjs';
import { P1_TILES } from './p1-doplneni-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const blockSlot = slot => slot >= 16000 && slot <= 16383;

if (process.argv.includes('--layers')) {
  const path = root + 'src/data/iprAppend.mjs';
  let source = readFileSync(path, 'utf8');
  for (const { tile: [tx, tz] } of P1_TILES) {
    const batch = JSON.parse(readFileSync(root + `tools/ipr-3d/batches/t_${tx}_${tz}.json`, 'utf8'));
    const layer = appendedLayers.find(l => l.tx === tx && l.tz === tz);
    if (!layer) throw new Error(`Dlaždice ${tx}/${tz} nemá vrstvu IPRA.`);
    const frozen = layer.slots.filter(slot => !blockSlot(slot));
    const added = batch.buildings.map(r => r.slot).filter(blockSlot);
    const line = `  { tx: ${tx}, tz: ${tz}, slots: [${layer.slots.join(', ')}] },`;
    if (!source.includes(line)) throw new Error(`Nenalezen řádek vrstvy ${tx}/${tz}.`);
    source = source.replace(line, `  { tx: ${tx}, tz: ${tz}, slots: [${[...frozen, ...added].join(', ')}] },`);
    console.log(`${tx}/${tz}: ${frozen.length} dosavadních + ${added.length} nových slotů`);
  }
  writeFileSync(path, source);
}

const log = arg('proofs');
if (log) {
  const text = readFileSync(log, 'utf8');
  const match = text.match(/Neověřený zdroj IPRA: (\{.*\})/);
  if (!match) throw new Error('V logu převodu chybí seznam nových otisků IPRA.');
  const proofs = JSON.parse(match[1]);
  const slots = Object.keys(proofs).map(Number).sort((a, b) => a - b);
  for (const slot of slots) {
    if (!blockSlot(slot)) throw new Error(`Slot ${slot} není v bloku doplnění P1.`);
    if (appendProofs.has(slot)) throw new Error(`Slot ${slot} už důkaz má.`);
    if (!/^[0-9a-f]{64}$/.test(proofs[slot].source ?? '') || !/^[0-9a-f]{64}$/.test(proofs[slot].decoded ?? '')) {
      throw new Error(`Neúplný otisk slotu ${slot}.`);
    }
  }
  const path = root + 'tools/ipr-3d/append-layer.mjs';
  const source = readFileSync(path, 'utf8');
  const end = source.lastIndexOf('\n]);');
  const rows = slots.map(slot => `  [${slot}, {\n    source: '${proofs[slot].source}',\n    decoded: '${proofs[slot].decoded}',\n  }],`);
  writeFileSync(path, source.slice(0, end) + '\n' + rows.join('\n') + source.slice(end));
  console.log(`Zapsáno ${slots.length} důkazů IPRA.`);
}
