import { barrandovDown, barrandovUp } from './iprBarrandov';
import { fitRoadEnds } from './roadEnds';
import { invalidateKosarekSurface } from './kosarekBank';
// Úpravy výškové mřížky před startem: volají se před vytvořením workeru, takže stejnou výšku dostane povrch, kolize i silnice.
// Stejné pořadí používá i tools/build-street-levels.ts, jinak by výšky ulic vyšly z jiné země, než jakou má svět.
import type { BaseData, TerrainData } from '../data/types';
import { fitLetnaPortalTerrain } from '../roads/letnaPortal';
import { levelRailYards } from '../roads/railYards';
import { fitRingUnderpass } from '../roads/ringPortals';
import { fitBrickGateTerrain } from './brickGatePlan';
import { fitQuays, type Quays } from './embankment';
import { fitHlavkuvApproaches } from './hlavkuvProfile';
import { fitSmichovQuayTerrain } from './smichovQuayProfile';
import { STREET_WALLS } from './streetLevels';
import { fitNoveSpojeniPortal } from './noveSpojeniViaduct';
import { fitSeifertovaStreet } from './seifertovaViaduct';
import deckHeights from '../data/bridgeDeckHeights.json';
import footbridgeGround from '../data/footbridgeGround.json';
import approachGround from '../data/bridgeApproachGround.json';

/** místa s vlastním profilem (ústí tunelů, předpolí mostu, brána, kolejiště); výšky ulic je nesmí přepsat */
const before = [fitSmichovQuayTerrain, fitBrickGateTerrain, fitStreleckyBank], after = [fitHlavkuvApproaches, fitLetnaPortalTerrain, fitRingUnderpass, levelRailYards, fitRoadEnds, fitJizniShoulder, fitHabrova, fitDvoreckyWest, fitSeifertovaStreet, fitNoveSpojeniPortal];

/**
 * Výšky uzlů před úpravami zemních nájezdů mostů (index uzlu → výška). Domy vedle náspu podle nich mají patu a
 * střechu, takže se zvednutím země nepohnou.
 */
export const groundBeforeBridges = new WeakMap<TerrainData, Map<number, number>>();
function setBridgeNode(t: TerrainData, i: number, y: number): void {
  let was = groundBeforeBridges.get(t);
  if (!was) groundBeforeBridges.set(t, was = new Map());
  if (!was.has(i)) was.set(i, t.heights[i]);
  t.heights[i] = y;
}

export function fitStartTerrain(terrain: TerrainData, base: Pick<BaseData, 'water' | 'bridges'>, walls: readonly number[] = STREET_WALLS): Quays {
  for (const fit of before) fit(terrain);
  const quays = fitQuays(terrain, base.water, base.bridges, walls);
  for (const fit of after) fit(terrain);
  // Při úpravě břehů už se čte výška, ale mřížka se ještě mění.
  invalidateKosarekSurface(terrain);
  return quays;
}

/** Uzly mřížky, které místa s vlastním profilem posunou. */
export function fittedNodes(terrain: TerrainData): Set<number> {
  const t = { ...terrain, heights: Float32Array.from(terrain.heights) }, nodes = new Set<number>();
  for (const fit of [...before, ...after]) fit(t);
  for (let i = 0; i < t.heights.length; i++) if (Math.abs(t.heights[i] - terrain.heights[i]) > 0.005) nodes.add(i);
  return nodes;
}

// Za opěrami mostu v ulici 5. května zjednodušená mřížka padá do zářezu pod mostem až o 2 m pod skutečnou ulici,
// takže deska ve skutečné výšce končila nad zemí. Uzly za opěrami se zvednou na naměřenou výšku (DMR 5G) a pod
// prvními metry desky těsně pod její líc, aby na konci nevznikl schod; dál pod mostem zůstávají.
after.push(fitFootbridgeGround);
after.push(fitOkruhGround);
// Chaplinovo náměstí: zjednodušený výškopis zarovnal zářez, kterým vede ulice a tramvaj pod lávkou. Uzly v okolí
// lávky se berou z DMR 5G s plynulým přechodem do okolní mřížky. Jen ve jemné mřížce, terrain.bin se nemění.
/** Konce mostu okruhu nad Plzeňskou (highDecks.ts): uzly, kde nájezd ležel hluboko pod DMR 5G, jen zvedá. */
function fitOkruhGround(t: TerrainData): void {
  if (t.cell !== 10) return;
  for (const [x, z, asl] of deckHeights.profiles.okruh.ground) {
    const col = (x - t.x0) / t.cell, row = (z - t.z0) / t.cell;
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col >= t.nx || row >= t.nz) continue;
    setBridgeNode(t, row * t.nx + col, Math.max(t.heights[row * t.nx + col], asl - t.waterLevelAsl));
  }
}

function fitFootbridgeGround(t: TerrainData): void {
  if (t.cell !== 10) return;
  for (const [x, z, y] of footbridgeGround.nodes) {
    const col = (x - t.x0) / t.cell, row = (z - t.z0) / t.cell;
    if (Number.isInteger(col) && Number.isInteger(row) && col >= 0 && row >= 0 && col < t.nx && row < t.nz) setBridgeNode(t, row * t.nx + col, y);
  }
}
after.push(fitBridgeApproaches);
function fitBridgeApproaches(t: TerrainData): void {
  if (t.cell !== 10) return;
  for (const [x, z, y] of approachGround.nodes) {
    const col = (x - t.x0) / t.cell, row = (z - t.z0) / t.cell;
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col >= t.nx || row >= t.nz) continue;
    setBridgeNode(t, row * t.nx + col, Math.max(t.heights[row * t.nx + col], y));
  }
  // Pod Krejcárkem byla zem před mostem příčně nakloněná, tam platí naměřená výška i směrem dolů.
  for (const [x, z, y] of approachGround.exact) {
    const col = (x - t.x0) / t.cell, row = (z - t.z0) / t.cell;
    if (Number.isInteger(col) && Number.isInteger(row) && col >= 0 && row >= 0 && col < t.nx && row < t.nz) setBridgeNode(t, row * t.nx + col, y);
  }
}

// Západní břeh Střeleckého ostrova. Uzel ve Vltavě před schody
// má ve zjednodušené mřížce 1,90 m, hladina zdrže je tu jen 1,15 m.
// Stáhneme ho těsně pod vodu, sousední uzly parku zůstávají na místě.
function fitStreleckyBank(t: TerrainData): void {
  const x = (-840 - t.x0) / t.cell, z = (540 - t.z0) / t.cell;
  if (!Number.isInteger(x) || !Number.isInteger(z) || x < 0 || z < 0 || x >= t.nx || z >= t.nz) return;
  const i = z * t.nx + x;
  t.heights[i] = Math.min(t.heights[i], 1.05);
}

// Západní konec mostu nad Strakonickou. Koleje z křižovatky u Nádražní klesaly po terénu z 15,5 m na 13,4 m a deska
// odtud zase stoupala: prohlubeň 2 m se sklonem 17 %. Sloupec uzlů před deskou se zvedne, koleje pak klesají asi 7 %
// a deska začíná vodorovně (bridgeDeckHeights.json, profiles.dvorecky). Jen ve jemné mřížce, terrain.bin se nemění.
function fitDvoreckyWest(t: TerrainData): void {
  const col = (-830 - t.x0) / t.cell;
  if (t.cell !== 10 || !Number.isInteger(col) || col < 0 || col >= t.nx) return;
  for (const [z, y] of [[4130, 13.6], [4140, 14.8], [4150, 14.9]]) {
    const row = (z - t.z0) / t.cell;
    if (Number.isInteger(row) && row >= 0 && row < t.nz) t.heights[row * t.nx + col] = Math.max(t.heights[row * t.nx + col], y);
  }
}

// Východní čelo mostu Povltavské (134468539). Jižní chodník desky končil 1,4 m nad svahem. Tři uzly vedle
// čela se zvednou, schod zbude asi 0,6 m a svah pod ním zestrmí. Pěšina 302369191 ani domy u uzlů nejsou.
after.push(fitPovltavskaEast);
function fitPovltavskaEast(t: TerrainData): void {
  if (t.cell !== 10) return;
  for (const [x, z, y] of [[3770, -2590, 14.4], [3780, -2590, 14.4], [3780, -2600, 15.2]]) {
    const col = (x - t.x0) / t.cell, row = (z - t.z0) / t.cell;
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col >= t.nx || row >= t.nz) continue;
    t.heights[row * t.nx + col] = Math.max(t.heights[row * t.nx + col], y);
  }
}

// Jižní spojka nad Záběhlickou. Na jižní opěře zasahuje svah za
// krajnicí do pravého pruhu. Pokračuj v podélném profilu osy až ke kraji.
function fitJizniShoulder(t: TerrainData): void {
  if (t.cell !== 10) return;
  const col = (4180 - t.x0) / t.cell;
  if (!Number.isInteger(col) || col < 2 || col >= t.nx) return;
  for (const z of [3590, 3600]) {
    const row: number = (z - t.z0) / t.cell;
    if (!Number.isInteger(row) || row < 0 || row >= t.nz) continue;
    const i = row * t.nx + col;
    t.heights[i] = t.heights[i - 1] = t.heights[i - 2];
  }
}

// Východní opěry K Barrandovu. Před křižovatkou už musí být skutečná
// ulice i s ostrůvky a přechodem. Rovina je napříč čelem vodorovná.
function fitHabrova(t: TerrainData) {
  if (t.cell !== 10) return;
  // Západní chodník přechází do pěšiny 135167614 ještě na opěře.
  for (const x of [-1870, -1860, -1850]) for (const z of [5740, 5750, 5760]) {
    const col = (x - t.x0) / 10, row = (z - t.z0) / 10;
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col >= t.nx || row >= t.nz) continue;
    t.heights[row * t.nx + col] = barrandovUp[18] - 0.0585 * (x + 1847.6) + 0.008 * (z - 5750.6);
  }
  for (let x = -1630; x <= -1520; x += 10) for (let z = 5620; z <= 5700; z += 10) {
    const col = (x - t.x0) / 10, row = (z - t.z0) / 10;
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0 || col >= t.nx || row >= t.nz) continue;
    const s = 0.9 * (x + 1616.8) - 0.436 * (z - 5691.3);
    const d = 0.436 * (x + 1616.8) + 0.9 * (z - 5691.3);
    const u = 0.864 * (x + 1569.3) - 0.504 * (z - 5653);
    const v = 0.504 * (x + 1569.3) + 0.864 * (z - 5653);
    const i = row * t.nx + col;
    if (s >= -13 && s <= 80 && Math.abs(d) <= 16 && (v > 8 || u < -14)) {
      t.heights[i] = barrandovDown[14] - 0.01 - 0.057 * s;
    } else if (u >= -14 && u <= 55 && Math.abs(v) <= 17) {
      t.heights[i] = barrandovUp[0] - 0.01 - 0.0648 * u;
    }
  }
}
