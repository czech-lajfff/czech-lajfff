// Stream-local čtečka zdrojů N09. Výběr oken zůstává autoritativně v buildingSheetSources().
// Definice listů 54-2/55-3 v základu mají chybný stem: archiv obsahuje Prah42/Prah53, ne Prah542/Prah553.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { buildingSheetSources } from './building-sheets.mjs';
import { fileDigest } from './sources.mjs';
import { prepareObjects } from './pilot.mjs';
import { krovakBounds } from './projection.mjs';
import { readShapeArchive } from './shapefile.mjs';

const STEMS = new Map([
  ['54-2', 'BD3_Prah42'],
  ['55-2', 'BD3_Prah52'],
  ['55-3', 'BD3_Prah53'],
]);

/** Načte jen listy přesně vybrané pro celé okno včetně lemu 100 m. */
export async function readN09BuildingSheets(rawDirectory, batch, datum) {
  if (!Number.isFinite(datum)) throw new Error('Neplatné výškové datum.');
  const sources = buildingSheetSources(batch);
  const bounds = krovakBounds(batch.bounds), faces = [], owners = new Map();
  for (const source of sources) {
    const stem = STEMS.get(source.sheet);
    if (!stem) throw new Error(`List ${source.sheet} nepatří mezi zdroje proudu N09.`);
    const path = join(rawDirectory, source.file);
    const digest = await fileDigest(path);
    if (digest.bytes !== source.bytes) throw new Error(`Nesouhlasí délka ${source.file}.`);
    if (digest.sha256 !== source.sha256) throw new Error(`Nesouhlasí SHA-256 ${source.file}.`);
    const members = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
    for (const ext of ['dbf', 'shp', 'prj', 'cpg']) {
      const files = members.filter(name => name.toLowerCase().endsWith(`.${ext}`));
      if (files.length !== 1 || files[0] !== `${stem}.${ext}`) {
        throw new Error(`List ${source.sheet}: očekáván právě jeden člen ${stem}.${ext}.`);
      }
    }
    const rows = readShapeArchive(path, stem, bounds);
    for (const face of rows) {
      if (face.sheet !== stem.slice('BD3_'.length)) {
        throw new Error(`List ${source.sheet}: jiné ML v DBF na řádku ${face.record}.`);
      }
      const owner = owners.get(face.id);
      if (owner && owner !== source.sheet) throw new Error(`ID_BUD ${face.id} je na listech ${owner} i ${source.sheet}.`);
      owners.set(face.id, source.sheet);
      faces.push(face);
    }
  }
  return { sources, objects: prepareObjects(faces, datum).map(object => ({ ...object, sheet: owners.get(object.id) })) };
}
