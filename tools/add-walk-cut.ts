// Do uloženého `streetLevels.json` přidá do masky jen uzly pod dlažbou mezi ulicí a pěšinou uvnitř výřezu; nic jiného
// nemění (tools/lib/walk-cut.ts, úplný přepočet je dělá sám v build-street-levels.ts).
// npx vite-node tools/add-walk-cut.ts --vyrez=x0,z0,x1,z1
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, unpackTerrainSync, unpackWorldSync } from '../src/data/worldCodec.mjs';
import type { TerrainData } from '../src/data/types';
import { RoadIndex } from '../src/roads/workerRoads';
import { fitStartTerrain } from '../src/world/startTerrain';
import { levelStreetGround, STREET_LEVELS } from '../src/world/streetLevels';
import { joinCuts, packCut, unpackCut } from '../src/world/streetCut';
import { readRoads } from './lib/road-files.mjs';
import { addToCut, cityWalkNodes, walkPatches } from './lib/walk-cut';
import { inBox } from './lib/splice-levels';

const only = process.argv.find((a) => a.startsWith('--vyrez='))?.slice(8);
if (!only) throw Error('chybí --vyrez=x0,z0,x1,z1');
const [x0, z0, x1, z1] = only.split(',').map(Number), box = { x0, z0, x1, z1 };
const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin'))) as TerrainData;
fitStartTerrain(terrain, decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))), []);
const raw: TerrainData = { ...terrain, heights: Float32Array.from(terrain.heights) };
levelStreetGround(terrain);
const tiles: [number, number][] = [];
for (let tx = Math.floor(x0 / 500); tx <= Math.floor(x1 / 500); tx++) for (let tz = Math.floor(z0 / 500); tz <= Math.floor(z1 / 500); tz++) tiles.push([tx, tz]);
const index = new RoadIndex(readRoads()), all = cityWalkNodes(tiles, terrain, index), here: number[] = [];
for (let k = 0; k < all.length; k += 2) if (inBox(box, all[k], all[k + 1])) here.push(all[k], all[k + 1]);
const path = 'src/data/streetLevels.json', data = JSON.parse(readFileSync(path, 'utf8'));
const { cut, added } = addToCut(unpackCut(data.cut), here);
const patches = walkPatches(raw, { ...STREET_LEVELS, cut: joinCuts(cut, unpackCut(data.vysehrad.cut)) }, index);
writeFileSync(path, `${JSON.stringify({ ...data, cut: packCut(cut), patches: [...data.patches, ...patches] })}\n`);
console.log(`záplat ${patches.length / 4}`);
const xs = added.filter((_, k) => !(k % 2)), zs = added.filter((_, k) => k % 2);
console.log(`přidáno ${added.length / 2} uzlů masky${added.length ? `, x ${Math.min(...xs)}…${Math.max(...xs)}, z ${Math.min(...zs)}…${Math.max(...zs)}` : ''}`);
