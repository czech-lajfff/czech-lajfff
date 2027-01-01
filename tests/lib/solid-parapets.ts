// Svět pro výpočet pevných zábran parapetů, sdílí ho generátor (tools/build-solid-parapets.ts) i test.
import { readFileSync } from 'node:fs';
import { loadHlavkuvIpr } from '../../src/data/ipr3dBridge';
import { decodeBase, decodeTerrain, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { iprDigest } from '../../src/data/iprDigest';
import { Bridges } from '../../src/world/Bridges';
import { canalOf, groundBefore, raiseBanks } from '../../src/world/canal';
import { gameTerrain } from '../../src/world/gameTerrain';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { computeSolidParapets } from '../../src/world/solidParapets';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';

const read = (file: string) => new Uint8Array(readFileSync(new URL('../../public/data/' + file, import.meta.url))).buffer;
const json = (file: string) => JSON.parse(readFileSync(new URL('../../public/data/' + file, import.meta.url), 'utf8'));

/** Mosty a terén připravené stejně jako při startu hry (main.ts, WorldStream, Game) a pravidlo nad nimi. */
export async function builtSolidParapets() {
  const raw = unpackTerrainSync(read('terrain.bin')), baseBytes = read('world/base.bin');
  const base = decodeBase(baseBytes), grid = decodeTerrain(raw);
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const hlavkuv = await hlavkuvSurvey(grid.waterLevelAsl, (await iprDigest(raw))!, baseBytes);
  const canal = canalOf(base.water);
  const heightBefore = groundBefore(grid, canal ? raiseBanks(grid, canal, base.water) : null);
  const { terrain } = gameTerrain(grid, base, json('world/index.json').bbox, canal, heightBefore,
    joinRiver(json('river.json'), json('river-levels.json')), 1);
  const bridges = new Bridges(base, terrain, hlavkuv);
  return { bridges, terrain, spans: computeSolidParapets(bridges, terrain) };
}

/** Zaměření Hlávkova mostu mění jeho desku; hra ho stahuje přes fetch, tady se čte ze souborů. */
async function hlavkuvSurvey(datum: number, terrainSha: string, baseBytes: ArrayBuffer) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => new Response(read(String(url).replace(/^x\//, '')))) as typeof fetch;
  try {
    const survey = await loadHlavkuvIpr('x/', datum, terrainSha, baseBytes);
    if (!survey) throw Error('Zaměření Hlávkova mostu se nenačetlo, předpočet by neodpovídal hře.');
    return survey;
  } finally { globalThis.fetch = original; }
}

/** Obsah src/data/solidParapets.json. */
export function solidParapetFile(spans: ReturnType<typeof computeSolidParapets>): string {
  const rows = Object.entries(spans).map(([key, pieces]) => `${JSON.stringify(key)}:${JSON.stringify(pieces)}`);
  return `{"generatedBy":"npm run data:parapets (tools/build-solid-parapets.ts), neupravovat ručně",
"license":"ODbL 1.0, © přispěvatelé OpenStreetMap; výběr míst používá i výškopis ČÚZK DMR 5G, výšky v souboru nejsou",
"spans":{
${rows.join(',\n')}
}}
`;
}
