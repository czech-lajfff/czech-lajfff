import { preparedTest } from '../lib/preparedTest';
import { stairX, terraceWest } from '../../src/world/charlesTerrace';
import { floatDepth, reachableBank } from '../../src/player/swim';
import { taxiExit, TOWER_EXIT } from '../../src/activities/taxiExit';
import { closeCharlesGate, charlesPedestrianPaths, fitCharlesTerracePaths } from '../../src/world/charlesTerracePaths';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import { Bridges, chainLines, charlesFarRibbon, type CharlesBody } from '../../src/world/Bridges';
import { Buildings } from '../../src/world/Buildings';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { createLandmarks } from '../../src/world/Landmarks';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { bridge as ultraBridge } from '../../src/world/ultra/landmarks/bridge';
import { Mason, unpack } from '../../src/world/ultra/landmarks/mason';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { charlesShoreFloor, footBox, footSegs, inCharlesFootCut, nearCharlesFootWall, simplifyFootLine } from '../../src/world/charlesFootCut';
import { ShoreWater, shoreWater, houseEdges } from '../../src/world/shoreWater';
import { walledShore } from '../../src/world/embankment';
import { pointInRing } from '../../src/core/util';
import { RoadIndex } from '../../src/roads/workerRoads';
import { raisedOf } from '../../src/world/raisedRoads';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
let riverSide: readonly (readonly [number, number])[] = [];
const terrain = {
  setCharlesFootCut: (_south: unknown, bank: typeof riverSide) => { riverSide = bank; },
  bbox: base.bbox, water, waterLevelAsl: dmr.waterLevelAsl,
  heightAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  bankAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  drawnHeightAt: (x: number, z: number) => terrainSurface(dmr, x, z),
  isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z),
};
const roads = base.bridges.filter((w) => w.name === 'Karlův most');
const bridges = new Bridges({ ...base, bridges: roads, bridgeRails: [] }, terrain as Terrain);
const chain = chainLines(bridges.named.map(l => ({ p: l.pts, heights: l.heights })))!;

function walkY(x: number, z: number) {
  return bridges.deckAt(x, z) ?? terrain.heightAt(x, z);
}

function hitDeck(mesh: THREE.Object3D, x: number, z: number, y: number) {
  const from = new THREE.Vector3(x, y + 0.6, z);
  return new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0), 0, 1.2).intersectObject(mesh, true)[0]?.point.y;
}

type XzBox = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Obálka nájezdu a bodů paprsků; trojúhelníky mimo ni se do hledání zásahu nedostanou. */
function approachBox(): XzBox {
  const pave = bridges.charlesBody!.paving!;
  const n = chain.p.length / 2;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const add = (x: number, z: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  };
  add(chain.p[(n - 1) * 2], chain.p[(n - 1) * 2 + 1]);
  add(pave.p[(pave.heights.length - 1) * 2], pave.p[(pave.heights.length - 1) * 2 + 1]);
  const approach = bridges.charlesBody!.approach;
  if (approach) {
    for (const run of approach.north) for (const [x, z] of run) add(x, z);
    for (const [x, z] of approach.south) add(x, z);
    for (const [x, z] of approach.terrace ?? []) add(x, z);
  }
  add(-541.514, 154.893); add(-530.226, 147.710);
  add(-551.22, 148.92); add(-545.79, 146.55);
  const pad = 8;
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

function overlapsXz(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, box: XzBox) {
  const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
  const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
  return minX <= box.maxX && maxX >= box.minX && minZ <= box.maxZ && maxZ >= box.minZ;
}

function appendTri(positions: number[], indices: number[], ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
  const base = positions.length / 3;
  positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  indices.push(base, base + 1, base + 2);
}

function collectFiltered(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, box: XzBox, positions: number[], indices: number[], indexStart = 0, indexCount = geo.getIndex()?.count ?? geo.getAttribute('position').count) {
  const arr = geo.getAttribute('position').array;
  const idx = geo.getIndex()?.array;
  const e = matrix.elements;
  const end = indexStart + indexCount;
  const world = (i: number, out: [number, number, number]) => {
    const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
    out[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  };
  const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0], c: [number, number, number] = [0, 0, 0];
  for (let i = indexStart; i + 2 < end; i += 3) {
    world(idx ? idx[i] : i, a); world(idx ? idx[i + 1] : i + 1, b); world(idx ? idx[i + 2] : i + 2, c);
    if (!overlapsXz(a[0], a[2], b[0], b[2], c[0], c[2], box)) continue;
    appendTri(positions, indices, a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
}

function materialSide(root: THREE.Object3D): THREE.Side {
  let side: THREE.Side = THREE.FrontSide;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh && !(obj as THREE.BatchedMesh).isBatchedMesh) return;
    const mat = mesh.material;
    const one = Array.isArray(mat) ? mat[0] : mat;
    if (one) side = one.side;
  });
  return side;
}

/** Stejná geometrie ve světě, jen trojúhelníky v obálce nájezdu; paprsek dál jde přes Raycaster. */
function filteredHits(root: THREE.Object3D, box: XzBox) {
  const positions: number[] = [], indices: number[] = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const batch = obj as THREE.BatchedMesh;
    if (batch.isBatchedMesh) {
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < batch.instanceCount; i++) {
        if (!batch.getVisibleAt(i)) continue;
        const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(i))!;
        batch.getMatrixAt(i, matrix).premultiply(batch.matrixWorld);
        collectFiltered(batch.geometry, matrix, box, positions, indices, range.indexStart, range.indexCount);
      }
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    collectFiltered(mesh.geometry, mesh.matrixWorld, box, positions, indices);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: materialSide(root) }));
  mesh.updateMatrixWorld(true);
  return mesh;
}

/** Ultra model ve světě: stejná data i matice jako Landmarks po skrytí běžného kamene. */
function placeBridge() {
  const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as WorldManifest;
  const ground = new Terrain(dmr, base.bbox, water, 1);
  const landmarks = createLandmarks(new THREE.Scene(), new Collision(ground, bridges), new Buildings(manifest), bridges, false);
  return landmarks.placed.get('charlesBridge');
}
// Data ze společné scény používá i měření dlažby, průchodů a zábradlí.
const placed = placeBridge();
let ultraGroup: THREE.Group | undefined;
function placedUltra() {
  if (ultraGroup) return ultraGroup;
  expect(placed?.data, 'Landmarks předá Ultra těleso Karlova mostu').toBeDefined();
  const mason = new Mason(0);
  ultraBridge(mason, placed!.data as CharlesBody);
  const packed = mason.pack();
  const group = new THREE.Group();
  if (packed.base) group.add(new THREE.Mesh(unpack(packed.base), new THREE.MeshBasicMaterial({ side: THREE.FrontSide })));
  if (packed.fine) group.add(new THREE.Mesh(unpack(packed.fine), new THREE.MeshBasicMaterial({ side: THREE.FrontSide })));
  placed!.entry.matrix.decompose(group.position, group.quaternion, group.scale);
  group.updateMatrixWorld(true);
  ultraGroup = group;
  return group;
}

describe('přechod u Staroměstské mostecké věže', () => {
  it('Landmarks umístí Ultra model Karlova mostu do scény', () => {
    expect(placedUltra().children.length).toBeGreaterThan(0);
  });

  preparedTest('dlažba a chůze navazují na mostovku bez mezery nad vodou', 5, function* () {
    const n = chain.p.length / 2;
    const ex = chain.p[(n - 1) * 2], ez = chain.p[(n - 1) * 2 + 1];
    const ix = chain.p[(n - 2) * 2], iz = chain.p[(n - 2) * 2 + 1];
    const len = Math.hypot(ex - ix, ez - iz) || 1, ux = (ex - ix) / len, uz = (ez - iz) / len;
    let previous = walkY(-545.79, 146.55);
    for (let d = 6; d >= 0; d -= 0.5) {
      const x = ex + ux * d, z = ez + uz * d;
      const y = walkY(x, z);
      expect(bridges.deckAt(x, z), `mostovka chybí ${d} m před čelem osy`).not.toBeNull();
      expect(Math.abs(y - previous), `schod ${(y - previous).toFixed(2)} m v ${d} m`).toBeLessThan(0.35);
      previous = y;
    }
    expect(bridges.deckAt(-551.22, 148.92)).not.toBeNull();
    expect(terrain.heightAt(-551.22, 148.92)).toBeLessThan(bridges.deckAt(-551.22, 148.92)! - 0.4);

    const sx = chain.p[0], sz = chain.p[1];
    const sl = Math.hypot(sx - chain.p[2], sz - chain.p[3]) || 1;
    expect(bridges.deckAt(sx + (sx - chain.p[2]) / sl * 6, sz + (sz - chain.p[3]) / sl * 6)).toBeNull();

    const deck = bridges.deckAt(-551.22, 148.92)!;
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    yield;
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    expect(hitDeck(mesh, -551.22, 148.92, deck), 'běžná dlažba nad dírou').toBeGreaterThan(deck - 0.2);

    yield;
    const model = placedUltra();
    yield;
    const ultra = filteredHits(model, box);
    expect(hitDeck(ultra, -551.22, 148.92, deck), 'dlažba Ultra nad dírou').toBeGreaterThan(deck - 0.2);

    const pave = bridges.charlesBody!.paving!;
    const pn = pave.heights.length;
    const px = pave.p[(pn - 1) * 2], pz = pave.p[(pn - 1) * 2 + 1];
    const qx = pave.p[(pn - 2) * 2], qz = pave.p[(pn - 2) * 2 + 1];
    const plen = Math.hypot(px - qx, pz - qz) || 1, pux = (px - qx) / plen, puz = (pz - qz) / plen;
    const nx = -puz, nz = pux;
    const pastEnd = (d: number) => [px + pux * d, pz + puz * d] as const;
    expect(bridges.deckAt(px, pz), 'dlažba na ose sahá na konec nájezdu').not.toBeNull();
    expect(bridges.deckAt(...pastEnd(0.5)), 'kolize nesmí sahat za dlažbu').toBeNull();
    expect(bridges.deckAt(...pastEnd(5.3)), 'zaoblený konec kolize nesmí sahat za čelo').toBeNull();
    expect(hitDeck(mesh, ...pastEnd(0.5), deck), 'paprsek za dlažbou trefil běžnou mostovku').toBeUndefined();
    expect(hitDeck(ultra, ...pastEnd(0.8), deck), 'paprsek za dlažbou trefil mostovku Ultra').toBeUndefined();
    const side = [px + nx * 3 + pux * 0.4, pz + nz * 3 + puz * 0.4] as const;
    expect(bridges.deckAt(...side), 'stranou za čelem dlažby není neviditelná podlaha').toBeNull();

    for (let o = -5; o <= 5; o += 0.5) {
      const x = px - pux * 0.02 + nx * o, z = pz - puz * 0.02 + nz * o, walk = bridges.deckAt(x, z);
      const seam = walkY(px + pux * 0.02 + nx * o, pz + puz * 0.02 + nz * o);
      const past = walkY(px + pux * 0.5 + nx * o, pz + puz * 0.5 + nz * o);
      expect(walk, `dlažba chybí na konci v odsazení ${o}`).not.toBeNull();
      expect(Math.abs(walk! - seam), `přechod dlažby do terénu se liší o ${Math.abs(walk! - seam).toFixed(3)} m v odsazení ${o}`).toBeLessThanOrEqual(0.03 + 1e-9);
      expect(past, `za koncem chůze v odsazení ${o}`).toBe(terrain.heightAt(px + pux * 0.5 + nx * o, pz + puz * 0.5 + nz * o));
      if (Math.abs(o) <= 4.9) {
        const drawn = hitDeck(mesh, x, z, walk!);
        expect(drawn, `běžná dlažba chybí na konci v odsazení ${o}`).toBeDefined();
        expect(Math.abs(drawn! - walk!), `kreslená dlažba se na konci liší o ${Math.abs(drawn! - walk!).toFixed(3)} m v odsazení ${o}`).toBeLessThanOrEqual(0.03);
      }
      if (Math.abs(o) <= 4.9) {
        const fine = hitDeck(ultra, x, z, walk!);
        expect(fine, `dlažba Ultra chybí na konci v odsazení ${o}`).toBeDefined();
        expect(Math.abs(fine! - walk!), `dlažba Ultra se na konci liší o ${Math.abs(fine! - walk!).toFixed(3)} m v odsazení ${o}`).toBeLessThanOrEqual(0.03);
      }
    }
    const northWalk = bridges.deckAt(-530.226, 147.710);
    expect(northWalk, 'severní dlažba u zdi nájezdu').not.toBeNull();
    const northDrawn = hitDeck(ultra, -530.226, 147.710, northWalk!);
    expect(northDrawn, 'Ultra dlažba na severním pásu nájezdu').toBeDefined();
    expect(Math.abs(northDrawn! - northWalk!), `Ultra severní dlažba se liší o ${Math.abs((northDrawn ?? 0) - northWalk!).toFixed(3)} m`).toBeLessThanOrEqual(0.03);
    const parapetFrom = new THREE.Vector3(-541.514, 8, 154.893);
    const parapetHit = new THREE.Raycaster(parapetFrom, new THREE.Vector3(0, -1, 0), 0, 6).intersectObject(ultra, true)[0]?.point.y;
    expect(parapetHit, 'Ultra parapet nájezdu po posunu modelu').toBeCloseTo(5.271, 2);
    expect(hitDeck(mesh, -530.226, 147.710, northWalk!), 'běžná dlažba na severním pásu nájezdu').toBeDefined();
    const passage = bridges.deckAt(-551.22, 148.92)!;
    for (const o of [-3.49, -2.5, 0, 2.5, 3.49]) {
      const x = -551.22 + nx * o, z = 148.92 + nz * o, walk = bridges.deckAt(x, z);
      expect(walk, `dlažba chybí v průchodu v odsazení ${o}`).not.toBeNull();
      expect(Math.abs(walk! - passage), `dlažba se v průchodu propadá o ${Math.abs(walk! - passage).toFixed(3)} m v odsazení ${o}`).toBeLessThan(0.05);
    }
    yield;
    const span = Math.hypot(px - ex, pz - ez);
    const tower = 5.5;
    const southO = (d: number) => {
      const paveSouth = bridges.charlesBody!.paving!.south;
      if (!paveSouth) return -5;
      const i = Math.max(0, Math.min(paveSouth.length - 1, Math.round((chain.heights.length - 1) + d / 0.5)));
      return paveSouth[i] ?? -5;
    };
    for (let d = tower; d <= span - 0.5; d += 0.5) for (const o of [-southO(d) - 0.05, -5]) {
      const x = ex + ux * d + nx * o, z = ez + uz * d + nz * o, walk = bridges.deckAt(x, z), ground = terrain.drawnHeightAt(x, z);
      expect(walk, `dlažba chybí na okraji ${d.toFixed(1)} m v odsazení ${o}`).not.toBeNull();
      expect(walk!, `dlažba leží pod terénem o ${(ground - walk!).toFixed(3)} m ${d.toFixed(1)} m v odsazení ${o}`).toBeGreaterThanOrEqual(ground - 0.005);
    }
    const stations: number[] = [];
    for (let d = tower; d < span - 1e-9; d += 0.5) stations.push(d);
    stations.push(span);
    for (let d = span + 0.5; d < span + 3 - 1e-9; d += 0.5) stations.push(d);
    stations.push(span + 3);
    const offsets = [-3.49, -3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3, 3.49];
    const half = stations[Math.ceil(stations.length / 2)];
    for (const d of stations) for (const o of offsets) {
      if (d === half && o === offsets[0]) yield;
      const x = ex + ux * d + nx * o, z = ez + uz * d + nz * o, y = walkY(x, z);
      if (d <= span + 1e-9) {
        const walk = bridges.deckAt(x, z);
        expect(walk, `kolize chybí ${d.toFixed(2)} m za osou v odsazení ${o.toFixed(2)}`).not.toBeNull();
        if (d <= span - 0.02) {
          const drawn = hitDeck(mesh, x, z, walk!);
          const fine = hitDeck(ultra, x, z, walk!);
          expect(drawn, `běžná dlažba chybí ${d.toFixed(2)} m za osou v odsazení ${o.toFixed(2)}`).toBeDefined();
          expect(fine, `dlažba Ultra chybí ${d.toFixed(2)} m za osou v odsazení ${o.toFixed(2)}`).toBeDefined();
          expect(Math.abs(drawn! - walk!), `běžná síť a kolize se ${d.toFixed(2)} m za osou liší o ${Math.abs(drawn! - walk!).toFixed(3)} m v odsazení ${o.toFixed(2)}`).toBeLessThanOrEqual(0.03 + 1e-9);
          expect(Math.abs(fine! - walk!), `Ultra a kolize se ${d.toFixed(2)} m za osou liší o ${Math.abs(fine! - walk!).toFixed(3)} m v odsazení ${o.toFixed(2)}`).toBeLessThanOrEqual(0.03 + 1e-9);
        }
      }
      if (d > span + 1e-9) {
        expect(bridges.deckAt(x, z), `za koncem dlažby zůstala kolize ${d.toFixed(2)} m v odsazení ${o.toFixed(2)}`).toBeNull();
        expect(y, `za koncem chůze ${d.toFixed(2)} m v odsazení ${o.toFixed(2)}`).toBe(terrain.heightAt(x, z));
      } else if (d >= tower + 0.5 - 1e-9) {
        const prevD = d - 0.5 >= tower - 1e-9 ? d - 0.5 : tower;
        const prev = walkY(ex + ux * prevD + nx * o, ez + uz * prevD + nz * o);
        expect(Math.abs(y - prev), `skok ${Math.abs(y - prev).toFixed(3)} m ${d.toFixed(2)} m za osou v odsazení ${o.toFixed(2)}`).toBeLessThanOrEqual(0.03 + 1e-9);
      }
      if (d <= span + 1e-9 && o > -3.49 + 1e-6) {
        const prevO = o - 0.5 >= -3.49 - 1e-9 ? o - 0.5 : -3.49;
        const prev = walkY(ex + ux * d + nx * prevO, ez + uz * d + nz * prevO);
        expect(Math.abs(y - prev), `příčný skok ${Math.abs(y - prev).toFixed(3)} m ${d.toFixed(2)} m v odsazení ${o.toFixed(2)}`).toBeLessThanOrEqual(0.03 + 1e-9);
      }
    }
    for (const o of offsets) {
      const end = walkY(ex + ux * span + nx * o, ez + uz * span + nz * o);
      const seam = walkY(ex + ux * (span + 0.02) + nx * o, ez + uz * (span + 0.02) + nz * o);
      expect(Math.abs(end - seam), `přechod ${Math.abs(end - seam).toFixed(3)} m na konci v odsazení ${o.toFixed(2)}`).toBeLessThanOrEqual(0.03 + 1e-9);
    }
  });

  it('hráč na okraji nájezdu po půl metru nespadne', () => {
    const n = chain.p.length / 2;
    const ex = chain.p[(n - 1) * 2], ez = chain.p[(n - 1) * 2 + 1];
    const ix = chain.p[(n - 2) * 2], iz = chain.p[(n - 2) * 2 + 1];
    const len = Math.hypot(ex - ix, ez - iz) || 1, ux = (ex - ix) / len, uz = (ez - iz) / len;
    const nx = -uz, nz = ux;
    const pave = bridges.charlesBody!.paving!;
    const pn = pave.heights.length, px = pave.p[(pn - 1) * 2], pz = pave.p[(pn - 1) * 2 + 1];
    const span = Math.hypot(px - ex, pz - ez);
    const dist = (x: number, z: number, w: { ax: number; az: number; bx: number; bz: number }) => {
      const dx = w.bx - w.ax, dz = w.bz - w.az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / l2));
      return Math.hypot(x - w.ax - dx * t, z - w.az - dz * t);
    };
    const buildings = decodeTile(data('world/t_-2_0.bin')).buildings;
    const inBuilding = (x: number, z: number) => buildings.some((b) => {
      let c = false;
      for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) {
        const xi = b.p[i], zi = b.p[i + 1], xj = b.p[j], zj = b.p[j + 1];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi) c = !c;
      }
      return c;
    });
    const edge: number[] = [];
    for (let d = 5.5; d < span - 1e-9; d += 0.5) edge.push(d);
    edge.push(span);
    const southEdge = (d: number) => {
      const paveSouth = pave.south;
      if (!paveSouth) return -5;
      const i = Math.max(0, Math.min(paveSouth.length - 1, Math.round((chain.heights.length - 1) + d / 0.5)));
      return paveSouth[i] ?? -5;
    };
    for (const d of edge) for (const o of [-southEdge(d), -5]) {
      const x = ex + ux * d + nx * o, z = ez + uz * d + nz * o;
      const y = walkY(x, z), ox = x + nx * Math.sign(o) * 0.5, oz = z + nz * Math.sign(o) * 0.5;
      if (inBuilding(ox, oz) || inBuilding(x, z)) continue;
      const drop = y - terrain.heightAt(ox, oz);
      if (drop <= 0.5) continue;
      const wall = bridges.walls.some((w) => dist(x, z, w) <= 0.55 || dist(ox, oz, w) <= 0.4);
      expect(wall, `okraj ${d.toFixed(1)} m odsazení ${o} klesá o ${drop.toFixed(2)} m bez parapetu`).toBe(true);
    }
    expect(bridges.charlesBody!.approach!.north.length, 'severní zdi nájezdu').toBe(2);
    const gate = bridges.charlesBody!.approach!.gate;
    expect(bridges.walls.some((w) => dist((gate.ax + gate.bx) / 2, (gate.az + gate.bz) / 2, w) < 0.2), 'mezera mezi zdmi nemá kolizi branky').toBe(true);
  });

  preparedTest('paty zdí nájezdu leží pod zemí po obou stranách', 5, function* () {
    const approach = bridges.charlesBody!.approach!;
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    yield;
    const model = placedUltra();
    yield;
    const ultra = filteredHits(model, box);
    yield;
    const ground = (x: number, z: number) => Math.min(terrain.heightAt(x, z), terrain.drawnHeightAt(x, z));
    const bottomAt = (root: THREE.Object3D, x: number, z: number) => {
      let y = Infinity;
      root.traverse((obj) => {
        const geo = (obj as THREE.Mesh).geometry;
        if (!geo) return;
        const pos = geo.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) > 0.4) continue;
          y = Math.min(y, pos.getY(i));
        }
      });
      return y;
    };
    const check = (pts: [number, number, number, number][], label: string) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const len = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / len, nz = (bx - ax) / len;
        const n = Math.max(1, Math.round(len / 0.5));
        for (let k = 0; k <= n; k++) {
          const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          for (const side of [-1, 1] as const) {
            const gx = x + nx * side * 0.5, gz = z + nz * side * 0.5, g = ground(gx, gz);
            const mid = bottomAt(mesh, x, z), fine = bottomAt(ultra, x, z);
            expect(mid, `běžná zeď ${label} ${i}+${k} nemá patu`).toBeLessThan(Infinity);
            expect(fine, `Ultra zeď ${label} ${i}+${k} nemá patu`).toBeLessThan(Infinity);
            expect(mid, `běžná pata ${label} je ${(mid - g).toFixed(3)} m nad zemí`).toBeLessThan(g);
            expect(fine, `Ultra pata ${label} je ${(fine - g).toFixed(3)} m nad zemí`).toBeLessThan(g);
          }
        }
      }
    };
    for (const [i, run] of approach.north.entries()) {
      check(run, `sever ${i}`);
      yield;
    }
    check(approach.south, 'jih');
    const span = (pts: [number, number, number, number][], label: string) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
        expect(len, `úsek ${label} ${i} je ${len.toFixed(3)} m`).toBeLessThanOrEqual(0.5 + 1e-6);
      }
    };
    approach.north.forEach((run, i) => span(run, `sever ${i}`));
    span(approach.south, 'jih');
  });

  it('koruna Ultra zdi nájezdu v lomu navazuje', () => {
    const approach = bridges.charlesBody!.approach!;
    const ultra = filteredHits(placedUltra(), approachBox());
    const check = (pts: [number, number, number, number][], label: string) => {
      for (let i = 1; i + 1 < pts.length; i++) {
        const [x, z, y] = pts[i], [u, v] = pts[i - 1], [r, s] = pts[i + 1];
        const l0 = Math.hypot(x - u, z - v) || 1, l1 = Math.hypot(r - x, s - z) || 1;
        const nx = -(z - v) / l0, nz = (x - u) / l0, mx = -(s - z) / l1, mz = (r - x) / l1;
        const gap = Math.hypot(nx - mx, nz - mz) * 0.26;
        if (gap < 0.001) continue;
        const sign = Math.sign(nx * mz - nz * mx) || 1;
        const X = x - sign * (nx + mx) * 0.1, Z = z - sign * (nz + mz) * 0.1;
        const hit = new THREE.Raycaster(new THREE.Vector3(X, y + 2, Z), new THREE.Vector3(0, -1, 0), 0, 1.5).intersectObject(ultra)[0];
        expect(hit, `lom ${label} ${i} má v koruně mezeru ${(gap * 100).toFixed(1)} cm`).toBeDefined();
        expect(hit!.point.y, `lom ${label} ${i} koruna ${hit!.point.y.toFixed(3)} místo ${(y + 1.12).toFixed(3)}`).toBeGreaterThan(y + 1.05);
      }
    };
    approach.north.forEach((run, i) => check(run, `sever ${i}`));
    check(approach.south, 'jih');
  });

  it('u zdí nájezdu neleží dvě svislé plochy blíž než 2 cm', () => {
    const approach = bridges.charlesBody!.approach!;
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    const medium = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    const ultra = filteredHits(placedUltra(), box);
    const walls = [...approach.north, approach.south];
    const nearWall = (x: number, z: number) => walls.some((pts) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
        const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= 1.2) return true;
      }
      return false;
    });
    type Face = { pts: THREE.Vector3[]; n: THREE.Vector3; c: THREE.Vector3 };
    const faces = (root: THREE.Object3D) => {
      const geo = (root as THREE.Mesh).geometry, pos = geo.getAttribute('position'), idx = geo.getIndex()!;
      const out: Face[] = [];
      for (let i = 0; i < idx.count; i += 3) {
        const pts = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(i + k)));
        const n = new THREE.Vector3().crossVectors(pts[1].clone().sub(pts[0]), pts[2].clone().sub(pts[0]));
        if (n.lengthSq() < 1e-10) continue;
        n.normalize();
        if (Math.abs(n.y) >= 0.3) continue;
        const c = pts[0].clone().add(pts[1]).add(pts[2]).multiplyScalar(1 / 3);
        if (!nearWall(c.x, c.z)) continue;
        // Pruty a sloupky branky leží 1 cm od sebe; zeď nájezdu končí na kraji mezery.
        const gate = approach.gate, glen = Math.hypot(gate.bx - gate.ax, gate.bz - gate.az) || 1;
        const gt = Math.max(0, Math.min(1, ((c.x - gate.ax) * (gate.bx - gate.ax) + (c.z - gate.az) * (gate.bz - gate.az)) / (glen * glen)));
        const gd = Math.hypot(c.x - gate.ax - (gate.bx - gate.ax) * gt, c.z - gate.az - (gate.bz - gate.az) * gt);
        if (gd < 0.8 && gt > 0.15 && gt < 0.85) continue;
        out.push({ pts, n, c });
      }
      return out;
    };
    const axis = (n: THREE.Vector3) => Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const project = (face: Face, origin: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3) =>
      face.pts.map((p) => { const d = p.clone().sub(origin); return [d.dot(u), d.dot(v)] as [number, number]; });
    const clip = (poly: [number, number][], a: [number, number], b: [number, number]) => {
      const out: [number, number][] = [];
      const side = (p: [number, number]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
        if (sp >= -1e-9) out.push(p);
        if ((sp >= -1e-9) !== (sq >= -1e-9)) {
          const t = sp / (sp - sq);
          out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      return out;
    };
    const area = (poly: [number, number][]) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        s += p[0] * q[1] - q[0] * p[1];
      }
      return Math.abs(s) / 2;
    };
    const overlap = (a: Face, b: Face) => {
      if (Math.abs(a.n.dot(b.n)) < 0.98) return 0;
      if (Math.abs(a.n.dot(b.c.clone().sub(a.c))) >= 0.02 || Math.abs(b.n.dot(a.c.clone().sub(b.c))) >= 0.02) return 0;
      const u = new THREE.Vector3().crossVectors(a.n, axis(a.n)).normalize();
      const v = new THREE.Vector3().crossVectors(a.n, u).normalize();
      let poly = project(b, a.pts[0], u, v);
      const clipPoly = project(a, a.pts[0], u, v);
      const orient = (clipPoly[1][0] - clipPoly[0][0]) * (clipPoly[2][1] - clipPoly[0][1]) - (clipPoly[1][1] - clipPoly[0][1]) * (clipPoly[2][0] - clipPoly[0][0]);
      const ring = orient < 0 ? [...clipPoly].reverse() : clipPoly;
      for (let i = 0; i < 3 && poly.length; i++) poly = clip(poly, ring[i], ring[(i + 1) % 3]);
      return poly.length >= 3 ? area(poly) : 0;
    };
    const check = (root: THREE.Object3D, label: string) => {
      const list = faces(root);
      expect(list.length, `${label} má svislé plochy u zdí nájezdu`).toBeGreaterThan(8);
      const hits: string[] = [];
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        if (Math.hypot(list[i].c.x - list[j].c.x, list[i].c.z - list[j].c.z) > 2.5) continue;
        const shared = overlap(list[i], list[j]);
        if (shared > 0.002) hits.push(`${label} ${list[i].c.x.toFixed(2)},${list[i].c.z.toFixed(2)} překryv ${shared.toFixed(3)} m²`);
      }
      expect(hits, hits.slice(0, 6).join('; ')).toEqual([]);
    };
    check(medium, 'střední');
    check(ultra, 'Ultra');
  });

  preparedTest('hrana dlažby u konců zdí nájezdu nemá mezeru', 3, function* () {
    const approach = bridges.charlesBody!.approach!;
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    yield;
    (mesh.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
    const paveY = (px: number, pz: number, ux: number, uz: number) => {
      for (const s of [0.4, 0.9, 1.6, 2.4]) {
        const a = bridges.deckAt(px - uz * s, pz + ux * s);
        if (a !== null) return a;
        const b = bridges.deckAt(px + uz * s, pz - ux * s);
        if (b !== null) return b;
      }
      return bridges.deckAt(px, pz);
    };
    const seam = (x: number, z: number, ux: number, uz: number, y: number, foot: number, from: number, to: number, label: string) => {
      const dys = [0.1, 0.7, 1.3].filter((dy) => y - dy >= foot + 0.02);
      expect(dys.length, `${label} má výšku nad patou zdi`).toBeGreaterThan(0);
      for (const dy of dys) {
        const miss: number[] = [];
        let seen = 0;
        for (let i = from; i <= to; i++) {
          const along = i === 0 ? 0.5 : i;
          const px = x + ux * along / 1000, pz = z + uz * along / 1000;
          const deck = paveY(px, pz, ux, uz);
          if (deck === null || deck - dy < foot + 0.02) continue;
          seen++;
          const origin = new THREE.Vector3(px - uz * 0.8, deck - dy, pz + ux * 0.8);
          const hit = new THREE.Raycaster(origin, new THREE.Vector3(uz, 0, -ux), 0, 1.3).intersectObject(mesh)[0];
          if (!hit) miss.push(i);
        }
        if (!seen) continue;
        expect(miss, `${label} ${dy} mezera ${miss[0]} až ${miss.at(-1)} mm`).toEqual([]);
      }
    };
    const pavedEnd = (run: readonly (readonly number[])[], label: string) => {
      const n = run.length - 1;
      const [mux, muz] = along(run[n - 1], run[n]);
      if (paveY(run[n][0], run[n][1], mux, muz) !== null) {
        seam(run[n][0], run[n][1], mux, muz, run[n][2], run[n][3], -20, 80, label);
        return;
      }
      for (let k = n - 1; k >= 1; k--) {
        const [ux, uz] = along(run[k - 1], run[k]);
        if (paveY(run[k][0], run[k][1], ux, uz) === null) continue;
        seam(run[k][0], run[k][1], ux, uz, run[k][2], run[k][3], -20, 80, `${label} u konce dlažby`);
        return;
      }
    };
    const along = (a: readonly number[], b: readonly number[]) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / len, (b[1] - a[1]) / len] as const;
    };
    const south = approach.south, sn = south.length - 1;
    const [sux, suz] = along(south[0], south[1]), [eux, euz] = along(south[sn - 1], south[sn]);
    seam(south[0][0], south[0][1], sux, suz, south[0][2], south[0][3], -80, 20, 'začátek jižní zdi');
    seam(south[sn][0], south[sn][1], eux, euz, south[sn][2], south[sn][3], -20, 80, 'konec jižní zdi');
    yield;
    approach.north.forEach((run, i) => {
      const n = run.length - 1;
      const [nux, nuz] = along(run[0], run[1]), [mux, muz] = along(run[n - 1], run[n]);
      seam(run[0][0], run[0][1], nux, nuz, run[0][2], run[0][3], -80, 20, `začátek severní zdi ${i}`);
      pavedEnd(run, `konec severní zdi ${i}`);
    });
    yield;
    const gate = approach.gate, glen = Math.hypot(gate.bx - gate.ax, gate.bz - gate.az) || 1;
    const gx = (gate.bx - gate.ax) / glen, gz = (gate.bz - gate.az) / glen;
    for (const dy of [0.1, 0.7, 1.3]) {
      const miss: number[] = [];
      for (let s = 0.2; s <= glen - 0.2; s += 0.02) {
        const x = gate.ax + gx * s, z = gate.az + gz * s;
        const deck = paveY(x, z, gx, gz) ?? gate.y;
        const origin = new THREE.Vector3(x - gz * 0.8, deck - dy, z + gx * 0.8);
        const hit = new THREE.Raycaster(origin, new THREE.Vector3(gz, 0, -gx), 0, 1.3).intersectObject(mesh)[0];
        if (!hit) miss.push(Math.round(s * 100));
      }
      expect(miss, `branka ${dy} mezera ${miss[0]} až ${miss.at(-1)} cm`).toEqual([]);
    }
  });

  it('severní bok dlažby před první zdí je vidět zvenku', () => {
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    expect((mesh.material as THREE.MeshBasicMaterial).side, 'herní materiál nájezdu').toBe(THREE.FrontSide);
    const dir = new THREE.Vector3(-0.18, 0, 0.983).normalize();
    for (const x of [-544.10, -544.036, -544.01]) {
      const origin = new THREE.Vector3(x, 4.12, 143.978);
      const hit = new THREE.Raycaster(origin, dir, 0, 0.3).intersectObject(mesh)[0];
      expect(hit, `zvenku před severní zdí x ${x}`).toBeTruthy();
    }
  });

  it('kostky Ultra mají podélnou souřadnici podél mostu a příčnou napříč', () => {
    const mason = new Mason(0);
    ultraBridge(mason, bridges.charlesBody!);
    const packed = mason.pack().base!;
    const pave = bridges.charlesBody!.paving ?? bridges.charlesBody!;
    const cum = [0];
    for (let i = 1; i < pave.heights.length; i++) cum.push(cum[i - 1] + Math.hypot(pave.p[i * 2] - pave.p[i * 2 - 2], pave.p[i * 2 + 1] - pave.p[i * 2 - 1]));
    let worstS = 0, worstO = 0, setts = 0;
    for (let i = 0; i < packed.aTex.length / 2; i++) {
      if (packed.aKind[i * 4] !== 9 || packed.normal[i * 4 + 1] < 100) continue;
      const x = packed.position[i * 3], z = packed.position[i * 3 + 2];
      let best = { d: Infinity, s: 0, o: 0 };
      for (let k = 0; k < pave.heights.length - 1; k++) {
        const ax = pave.p[k * 2], az = pave.p[k * 2 + 1], bx = pave.p[k * 2 + 2], bz = pave.p[k * 2 + 3];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { d, s: cum[k] + len * t, o: ((x - px) * -dz + (z - pz) * dx) / len };
      }
      setts++;
      worstS = Math.max(worstS, Math.abs(packed.aTex[i * 2] - best.s));
      worstO = Math.max(worstO, Math.abs(packed.aTex[i * 2 + 1] - best.o));
    }
    expect(setts, 'mostovka Ultra má kostky').toBeGreaterThan(100);
    expect(worstS, 'podélná souřadnice kostek sleduje osu dlažby').toBeLessThan(0.35);
    expect(worstO, 'příčná souřadnice kostek sleduje odsazení od osy').toBeLessThan(0.05);
  });

  it('jižní pata věže má svislou zeď do vody a dlažba zeď neproráží', () => {
    const south = bridges.charlesBody!.approach!.south;
    expect(south[0][0], 'zeď začíná na jihozápadním nároží věže').toBeCloseTo(-557.30, 1);
    expect(south[0][1], 'zeď začíná na jihozápadním nároží věže').toBeCloseTo(151.80, 1);
    expect(south[0][3], 'pata zdi u věže leží pod hladinou').toBeLessThan(0);
    const waterSide = { x: -552.0, z: 156.4 };
    expect(terrain.heightAt(waterSide.x, waterSide.z), 'svah před patou věže klesá k vodě').toBeLessThan(1.2);
    const wall = south.some((p, i) => i + 1 < south.length && Math.hypot((p[0] + south[i + 1][0]) / 2 - (-552), (p[1] + south[i + 1][1]) / 2 - 153.2) < 1.2);
    expect(wall, 'podél jižní paty věže chybí zeď').toBe(true);

    const pave = bridges.charlesBody!.paving!;
    expect(pave.south, 'jižní okraj dlažby nájezdu').toBeDefined();
    const n = chain.p.length / 2;
    const ex = chain.p[(n - 1) * 2], ez = chain.p[(n - 1) * 2 + 1];
    const ix = chain.p[(n - 2) * 2], iz = chain.p[(n - 2) * 2 + 1];
    const len = Math.hypot(ex - ix, ez - iz) || 1, ux = (ex - ix) / len, uz = (ez - iz) / len;
    const nx = -uz, nz = ux;
    for (let d = 12; d <= 16; d += 0.5) {
      const i = Math.max(0, Math.min(pave.south!.length - 1, Math.round((chain.heights.length - 1) + d / 0.5)));
      const o = pave.south![i];
      expect(o, `jižní dlažba ${d} m sahá za vnitřní líc zdi`).toBeGreaterThan(-4.95);
      const x = ex + ux * d + nx * (-o + 0.2), z = ez + uz * d + nz * (-o + 0.2);
      expect(bridges.deckAt(x, z), `dlažba proráží vnější líc jižní zdi ${d} m`).toBeNull();
    }
  });

  it('mobiliář a lampy na nájezdu stojí na výšce dlažby', () => {
    const collision = new Collision(terrain as never, bridges);
    for (const [x, z, label] of [[-542.20, 154.90, 'koš'], [-540.90, 154.40, 'lampa']] as const) {
      const deck = bridges.deckAt(-542.20, 154.40) ?? 4.15;
      expect(collision.standAt(x, z), `${label} stojí na ${collision.standAt(x, z).toFixed(2)} místo dlažby ${deck.toFixed(2)}`).toBeGreaterThan(terrain.heightAt(x, z) + 1.2);
      expect(collision.standAt(x, z), `${label} není na dlažbě nájezdu`).toBeGreaterThan(3.8);
    }
    expect(collision.standAt(-551.22, 148.92), 'průjezd věží').toBeCloseTo(bridges.deckAt(-551.22, 148.92)!, 2);
  });

  it('severní terasa u věže má zábradlí i kolizi', () => {
    const terrace = bridges.charlesBody!.approach!.terrace;
    expect(terrace.length, 'zábradlí severní terasy').toBeGreaterThan(4);
    const surface = (x: number, z: number) => bridges.deckAt(x, z) ?? terrain.drawnHeightAt(x, z);
    for (const [x, z, y, foot] of terrace) {
      expect(Math.abs(y - surface(x, z)), `pata zábradlí ${x.toFixed(2)},${z.toFixed(2)}`).toBeLessThanOrEqual(0.05);
      expect(foot, `kolize zábradlí ${x.toFixed(2)},${z.toFixed(2)} sahá pod patu`).toBeGreaterThanOrEqual(y - 0.05);
    }
    const mid = terrace[Math.floor(terrace.length / 2)];
    const hit = bridges.walls.some((w) => {
      const dx = w.bx - w.ax, dz = w.bz - w.az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((mid[0] - w.ax) * dx + (mid[1] - w.az) * dz) / l2));
      return Math.hypot(mid[0] - w.ax - dx * t, mid[1] - w.az - dz * t) < 0.4 && w.base >= mid[2] - 0.05;
    });
    expect(hit, 'zábradlí terasy nemá kolizi od paty').toBe(true);
    const old = bridges.walls.filter((w) => Math.hypot((w.ax + w.bx) / 2 + 555.0414, (w.az + w.bz) / 2 - 131.7050) < 1.2);
    expect(old.every((w) => w.base >= 3.5), 'pod zábradlím na svahu zůstala kolize').toBe(true);
  });

  it('parapet ani krycí kámen nekříží nástup na schody k Juditě v obou modelech', () => {
    bridges.updateVisibility(new THREE.Vector3(-556, 6, 141));
    const c = new Collision(terrain as never, bridges);
    const common = bridges.group.getObjectByName('bridges')!;
    for (const root of [common, placedUltra()]) {
      const mesh = filteredHits(root, approachBox());
      // Horní stupeň je ve společné geometrii. Samotné Ultra obsahuje jen dlažbu mostu.
      const rows = root === common ? [140.92, 141.2, 141.5, 142, 143] : [141.6, 142, 143];
      for (const z of rows) for (let i = -36; i <= 36; i++) {
        const x = -556 + i / 40;
        expect(hitDeck(mesh, x, z, 4.25), `spára nad schody ${x},${z}`).toBeDefined();
      }

      for (const x of [-556.6, -556, -555.4]) expect(c.resolve(x, 140.86, 0.3, 4.25).hit).toBe(false);
      for (const x of [-557.5, -554.6]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, 4.84, 138), new THREE.Vector3(0, 0, 1), 0, 5);
        expect(ray.intersectObject(mesh).length, `bok průchodu ${x}`).toBeGreaterThan(0);
      }
      for (const x of [-556.6, -556, -555.4]) for (const y of [4.5, 4.84, 5.38]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 138), new THREE.Vector3(0, 0, 1), 0, 5);
        expect(ray.intersectObject(mesh).length, `schody ${x},${y}`).toBe(0);
      }
    }
  });

  it('od mostovky sejde po schodech na vyhlídku a vyjde zpět', () => {
    const c = new Collision(terrain as never, bridges);
    for (const dir of [-1, 1]) {
      let y = dir === -1 ? 4.25 : 3.55;
      for (let i = 0; i <= 156; i++) {
        const z = 141.9 + dir * (i / 20 - 3.9);
        const x = z > 141 ? -556 - (z - 141) / 6 : stairX(z);
        const sample = c.groundAt(x, z, y);
        expect(sample.bridge, `podlaha ${x},${z}`).toBe(true);
        expect(Math.abs(sample.y - y), `výška ${z}`).toBeLessThan(0.12);
        expect(c.resolve(x, z, 0.35, sample.y).hit, `průchod ${z}`).toBe(false);
        y = sample.y;
      }
    }
    for (const side of [-1, 1]) expect(c.resolve(stairX(139.5) + side, 139.5, 0.35, 3.95).hit).toBe(true);
    for (const [x, z] of [[-551.1, 123.8], [-553.4, 133.2], [-555.8, 138.5]]) {
      expect(c.groundAt(x, z, 4).bridge, `pěšina ${x},${z}`).toBe(true);
    }
  });

  it('obě pěšiny z náměstí plynule přejdou na desku až ke schodům nebo k rozcestí', () => {
    const c = new Collision(terrain as never, bridges);
    const paths = decodeTile(data('world/t_-2_0.bin')).roads.filter(r => [26937453, 30824631].includes(r.id));
    expect(paths).toHaveLength(2);
    for (const { id, p } of paths) {
      let y = 4, samples = 0;
      for (let i = 2; i < p.length; i += 2) {
        const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1];
        const n = Math.ceil(Math.hypot(dx, dz) / 0.1);
        for (let k = 1; k <= n; k++) {
          const x = p[i - 2] + dx * k / n, z = p[i - 1] + dz * k / n;
          if (x > -548) continue;
          const g = c.groundAt(x, z, y);
          const where = id + ' ' + x.toFixed(2) + ',' + z.toFixed(2);
          expect(g.water, where).toBeFalsy();
          expect(Math.abs(g.y - y), where).toBeLessThan(0.18);
          expect(c.resolve(x, z, 0.35, g.y).hit, where).toBe(false);
          y = g.y;
          samples++;
        }
      }
      expect(samples).toBeGreaterThan(50);
    }
  });

  it('chodci na západních koncích pěšin a na schodech zůstanou nad vodou na desce', () => {
    const { roads } = decodeTile(data('world/t_-2_0.bin'));
    const paths = charlesPedestrianPaths('-2,0', roads);
    const c = new Collision(terrain as never, bridges);
    expect(charlesPedestrianPaths('-1,0', roads)).toBe(roads);
    expect(paths.filter((r, i) => r !== roads[i]).map(r => r.id).sort()).toEqual([253791777, 253791778, 26937453, 30824631]);
    for (const [i, r] of paths.entries()) {
      if (r === roads[i]) continue;
      expect(roads[i].bridge).toBeFalsy();
      const j = r.id === 253791778 ? 0 : r.p.length - 2;
      const x = r.p[j], z = r.p[j + 1], deck = bridges.deckAt(x, z);
      expect(deck).not.toBeNull();
      expect(c.feetAt(x, z, r.bridge ? Infinity : terrain.heightAt(x, z) + 0.5)).toBe(deck);
    }
  });

  it('mobiliář pod vysokými oblouky zůstane na terénu, na nájezdu na dlažbě', () => {
    const collision = new Collision(terrain as never, bridges);
    for (const [x, z, ground] of [[-803.184, 96.112, -3], [-960.143, 54.727, -0.11]] as const) {
      expect(terrain.heightAt(x, z), `terén pod mostem ${x}`).toBeCloseTo(ground, 1);
      expect(collision.standAt(x, z), `standAt pod mostem ${x}`).toBeCloseTo(terrain.heightAt(x, z), 2);
      expect(bridges.charlesApproachDeckAt(x, z), `nájezd pod mostem ${x}`).toBeNull();
    }
    const deck = bridges.deckAt(-542.20, 154.40);
    expect(deck, 'dlažba nájezdu').not.toBeNull();
    expect(collision.standAt(-542.20, 154.40), 'nájezd stojí na dlažbě').toBeCloseTo(deck!, 1);
  });

  it('vzdálená dlažba nájezdu má stejný jižní okraj jako nablízku', () => {
    const pave = bridges.charlesBody!.paving!;
    const from = pave.body![1];
    let clipped = -1;
    for (let i = from; i < pave.south!.length; i++) if (pave.south![i] > -4.95) { clipped = i; break; }
    expect(clipped, 'jižní okraj nájezdu se zužuje').toBeGreaterThan(from);
    const far = charlesFarRibbon(pave.p.slice(from * 2), pave.heights.slice(from), 1.4, pave.north?.slice(from), pave.south?.slice(from), true);
    const pos = far.getAttribute('position');
    const i = clipped - from, [nx, nz] = (() => {
      const n = pave.heights.length, dir = (a: number, b: number) => { const dx = pave.p[b * 2] - pave.p[a * 2], dz = pave.p[b * 2 + 1] - pave.p[a * 2 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
      const u = clipped ? dir(clipped - 1, clipped) : dir(0, 1), v = clipped < n - 1 ? dir(clipped, clipped + 1) : u;
      const k = 1 / Math.max(0.67, (1 + u[0] * v[0] + u[1] * v[1]) / 2);
      return [(u[1] + v[1]) / 2 * k, -(u[0] + v[0]) / 2 * k] as const;
    })();
    const sx = pave.p[clipped * 2] + nx * pave.south![clipped], sz = pave.p[clipped * 2 + 1] + nz * pave.south![clipped];
    let near = Infinity, wide = Infinity;
    const wx = pave.p[clipped * 2] + nx * -5, wz = pave.p[clipped * 2 + 1] + nz * -5;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k);
      near = Math.min(near, Math.hypot(x - sx, z - sz));
      wide = Math.min(wide, Math.hypot(x - wx, z - wz));
    }
    expect(near, 'vzdálená dlažba končí na naměřeném jižním okraji').toBeLessThan(0.08);
    expect(wide, 'vzdálená dlažba nesahá do plné pološířky 5 m').toBeGreaterThan(0.2);
  });

  it('pata zdí nájezdu leží pod hladinou, nebo pod terénem', () => {
    const approach = bridges.charlesBody!.approach!;
    const check = (pts: [number, number, number, number][], label: string) => {
      expect(pts.length, `${label} zeď nájezdu`).toBeGreaterThan(1);
      for (let i = 0; i < pts.length; i++) {
        const [x, z, y, foot] = pts[i];
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        const tx = b[0] - a[0], tz = b[1] - a[1], len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len, nz = tx / len;
        const gap = (k: number) => {
          const [px, pz, py] = pts[k];
          const pa = pts[Math.max(0, k - 1)], pb = pts[Math.min(pts.length - 1, k + 1)];
          const ptx = pb[0] - pa[0], ptz = pb[1] - pa[1], plen = Math.hypot(ptx, ptz) || 1;
          const pnx = -ptz / plen, pnz = ptx / plen;
          return [1, -1].some((s) => {
            const ox = px + s * pnx * 0.8, oz = pz + s * pnz * 0.8;
            return terrain.isWater(ox, oz) || terrain.heightAt(ox, oz) < py - 0.5;
          });
        };
        const missing = gap(i) || (i > 0 && gap(i - 1)) || (i + 1 < pts.length && gap(i + 1));
        if (missing) {
          const wl = terrain.waterLevelAt(x, z), bed = Math.min(terrain.heightAt(x + nx * 0.8, z + nz * 0.8), terrain.heightAt(x - nx * 0.8, z - nz * 0.8));
          expect(foot, `${label} ${i} pata ${foot.toFixed(2)} není pod hladinou ani pod dnem`).toBeLessThanOrEqual(Math.min(wl, bed) - 0.5);
        } else {
          expect(foot, `${label} ${i} pata ${foot.toFixed(2)} není pod terénem`).toBeLessThanOrEqual(terrain.heightAt(x, z));
        }
      }
    };
    check(approach.south, 'jih');
    for (const [ri, run] of approach.north.entries()) check(run, `sever ${ri}`);
  });

  describe('hladina sahá k oběma zdem, pod severním zábradlím je souvislá kolize', () => {
    /** yield odděluje kroky, každý má v beforeAll vlastní mez */
    function* prepare() {
      const south = bridges.charlesBody!.approach!.south;
      const line = simplifyFootLine(south.map(([x, z]) => [x, z]));
      const segs = [...footSegs(line), ...footSegs(riverSide)], box = footBox([...line, ...riverSide]);
      const inPoly = (x: number, z: number) => base.water.some((a) => a.k === 'water' && pointInRing(x, z, a.p) && !(a.holes ?? []).some((h) => pointInRing(x, z, h)));
      const floor = (x: number, z: number) => {
        const height = terrain.heightAt(x, z);
        return charlesShoreFloor(height, terrain.waterLevelAt(x, z), inCharlesFootCut(x, z, height, segs, box));
      };
      const shore = new ShoreWater(), rim = new ShoreWater();
      shoreWater(base.water, water, floor, (q, pool) => { shore.add(q, pool); }, walledShore, (q, pool) => { rim.add(q, pool); });
      for (const name of ['world/t_-2_0.bin', 'world/t_-1_0.bin', 'world/t_-2_1.bin', 'world/t_-1_1.bin']) {
        yield;
        const tile = decodeTile(data(name));
        const ways = [...tile.roads, ...tile.rails.map((r) => ({ p: r.p, w: 3 }))];
        shore.trim([...ways, ...houseEdges(tile.buildings, (x, z) => water.isWater(x, z))], floor, water.baseLevels, (x, z) => nearCharlesFootWall(x, z, segs, box));
      }
      yield;
      const drawn = (x: number, z: number) => inPoly(x, z) || shore.pool(x, z) > 0;
      const river = new RiverMask(base.water, readRiver(), base.bbox);
      river.shoreAt = shore.pool;
      river.rimAt = rim.pool;
      const swimmer = new Collision({ ...terrain, water: river,
        inCharlesFoot: (x: number, z: number, y: number) => inCharlesFootCut(x, z, y, segs, box),
      } as never, bridges);
      // Od místa pádu podél zdi až za její severní konec. Původní svah
      // se nesmí stát neviditelnou souší ani na lemu za maskou řeky.
      const level = river.levelAt(-558, 140);
      const before = new Collision({ ...terrain, water: river } as never, bridges);
      const nearby = decodeTile(data('world/t_-2_0.bin'));
      fitCharlesTerracePaths(nearby);
      const index = new RoadIndex(readRoads());
      yield;
      const raised = raisedOf(index.build(nearby, dmr));
      for (const c of [before, swimmer]) c.setRaisedRoads('-2,0', raised, { minX: -1000, minZ: 0, maxX: -500, maxZ: 500 });
      return { before, swimmer, level, river, shore, segs, box, line, drawn, south };
    }
    type Bank = ReturnType<typeof prepare> extends Generator<void, infer T> ? T : never;
    const steps = prepare();
    let scene: Bank | undefined;
    for (let i = 0; i < 7; i++) beforeAll(() => {
      const step = steps.next();
      if (step.done) scene = step.value;
    }, 5000);
    const bank = () => scene!;

    preparedTest('nad hladinou mají přednost chodník a mostovka', 1, function* () {
      const { before, swimmer, level } = bank();
      yield;
      // Od severní terasy k jižnímu nájezdu. Výška chodce i auta na desce
      // má přednost před hladinou stejně jako při hledání nejvyššího povrchu.
      for (const [x, z] of [[-556, 142], [-556, 149], [-549.6, 130], [-556, 151.25]]) {
        const y = before.groundAt(x, z).y;
        for (const hint of [undefined, 1e9, y, y + 0.4]) {
          const g = swimmer.groundAt(x, z, hint);
          expect(g, `${x},${z} výška ${hint}`).toEqual(before.groundAt(x, z, hint));
          expect(g.water).toBe(false);
        }
      }
      for (const [x, z] of [[-552, 130], [-556, 152.5]]) {
        expect(before.groundAt(x, z).water).toBe(false);
        // Na severu vede nad vodou deska terasy. Na jihu zůstává volná hladina.
        expect(swimmer.groundAt(x, z, level + 0.1).water).toBe(true);
        for (const hint of [undefined, 1e9, level + 4]) {
          const g = swimmer.groundAt(x, z, hint);
          expect(g.water).toBe(z === 152.5);
          expect(g.bridge).toBe(z === 130);
        }
        expect(swimmer.groundAt(x, z, -Infinity)).toEqual(before.groundAt(x, z, -Infinity));
      }
    });

    const parts = [0, 1, 2, 3];
    const totals = new Map<number, number>();
    function scan(part: number) {
      const cached = totals.get(part);
      if (cached !== undefined) return cached;
      const { before, swimmer, level, river, shore, segs, box } = bank();
      // Lem doplňuje řeku. Uvnitř její masky nebo okraje (rim) nebývá,
      // a přesto musí jít místem proplout. Lodě dál používají původní masku.
      let riverOnly = 0;
      for (let z = Math.floor(box[1]) + part * 0.25; z <= Math.ceil(box[3]); z += parts.length * 0.25) for (let x = Math.floor(box[0]); x <= Math.ceil(box[2]); x += 0.25) {
        const cut = inCharlesFootCut(x, z, terrain.heightAt(x, z), segs, box);
        const pool = river.swimPool(x, z), edge = shore.pool(x, z);
        const old = before.groundAt(x, z, level + 0.1), now = swimmer.groundAt(x, z, level + 0.1);
        const at = `${x},${z}`;
        expect(swimmer.groundAt(x, z, -Infinity), at).toEqual(before.groundAt(x, z, -Infinity));
        if (!cut || (!pool && !edge)) expect(now, at).toEqual(old);
        if (!edge && now.water !== old.water) {
          expect(cut && now.water && pool > 0, at).toBe(true);
          expect(now.level, at).toBe(river.levelAt(x, z, pool));
          // U lomu rozhoduje nejbližší úsek skutečného líce.
          let distance = Infinity, side = 0;
          for (const [ax, az, bx, bz] of segs) {
            const dx = bx - ax, dz = bz - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
            const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
            if (d < distance) { distance = d; side = (z - az) * dx - (x - ax) * dz; }
          }
          expect(side, at).toBeGreaterThan(0);
          if (x >= -560 && x <= -545 && z >= 119 && z <= 157) riverOnly++;
        }
      }
      totals.set(part, riverOnly);
      return riverOnly;
    }
    it.each(parts)('mřížka řezu po čtvrt metru, díl %i', part => {
      scan(part);
    });
    it('počet bodů přístupných jen díky řezu', () => {
      expect(parts.reduce((sum, part) => sum + scan(part), 0)).toBe(513);
    });

    it('plavec projde zátokou a vystoupí na břeh', () => {
      const { swimmer, level, line } = bank();
      // Plavec drží směr vnějšího líce i u výklenku, nezatáčí dovnitř zdi.
      const [west, corner] = line, slope = (corner[1] - west[1]) / (corner[0] - west[0]);
      for (let x = west[0]; x + 0.35 <= line.at(-1)![0]; x += 0.25) {
        const z = west[1] + 1.2 + (x - west[0]) * slope;
        expect(swimmer.groundAt(x, z, level + 0.1).water, `jih ${x},${z}`).toBe(true);
        expect(swimmer.resolve(x, z, 0.35, level - floatDepth).hit, `jih ${x},${z}`).toBe(false);
      }
      // Od jižní zdi i ze severního zářezu k volné řece.
      for (const z of [130, 154]) {
        for (let x = -551; x >= -562; x -= 0.25) {
          expect(swimmer.groundAt(x, z, level + 0.1).water, `řeka ${x},${z}`).toBe(true);
          expect(swimmer.resolve(x, z, 0.35, level - floatDepth).hit, `zeď ${x},${z}`).toBe(false);
        }
      }
      for (let z = 140; z >= 123; z -= 0.25) {
        for (let x = -557; x <= -551; x += 0.5) expect(swimmer.groundAt(x, z, level + 0.1).water, `plavec ${x},${z}`).toBe(true);
      }
      // Oblouk je pro loď uzavřený, plavec vyplave ven středem zátoky.
      expect(swimmer.hitsBridgeNavigation(terraceWest(130), 130, 0.5, level, 1)).toBe(true);
      for (let x = -551; x >= -559; x -= 0.1) {
        expect(swimmer.resolve(x, 130, 0.35, level - floatDepth).hit).toBe(false);
        expect(swimmer.groundAt(x, 130, level + 0.1).water).toBe(true);
      }
      let exit = false;
      for (let z = 140; z >= 110; z -= 0.1) {
        const x = z > 119 ? -559 : -559 + (119 - z);
        expect(swimmer.resolve(x, z, 0.35, level - floatDepth).hit).toBe(false);
        const g = swimmer.groundAt(x, z, level + 0.1);
        if (g.water) continue;
        expect(z).toBeLessThan(123);
        exit = reachableBank(level - floatDepth, level, g.y);
        break;
      }
      expect(exit).toBe(true);
    });

    it('od taxi přes náměstí vede pěší navigace průjezdem, zavřenou branku obchází', () => {
      const d = readRoads();
      closeCharlesGate(d);
      const graph = new RoadGraph(d);
      const tiles = [-2, -1].map(tx => decodeTile(data(`world/t_${tx}_0.bin`)));
      const { swimmer } = bank();
      const f = taxiExit(TOWER_EXIT.x, TOWER_EXIT.z, tiles, (x, z) => !!swimmer.freeSpot(x, z, .4, 0))!;
      expect(graph.nearest(f.x, f.z, 'car')!.dist).toBeLessThan(12);
      const path = graph.routeXZ(f.x, f.z, -1033.8, 21.41, 'foot')!.points;
      expect(Math.hypot(path[0] - f.x, path[1] - f.z)).toBeLessThan(.1);
      expect(path[2]).toBeLessThan(f.x - 10);
      let y = swimmer.feetAt(f.x, f.z);
      for (let i = 2; i < path.length && path[i - 2] > -557; i += 2) {
        const dx = path[i] - path[i - 2], dz = path[i + 1] - path[i - 1];
        const steps = Math.ceil(Math.hypot(dx, dz) / .2);
        for (let j = 1; j <= steps; j++) {
          const x = path[i - 2] + dx * j / steps, z = path[i - 1] + dz * j / steps;
          if (x < -560) break;
          expect(swimmer.resolve(x, z, .35, y).hit, `${x},${z}`).toBe(false);
          const ground = swimmer.groundAt(x, z, y);
          expect(ground.water).toBe(false);
          expect(Math.abs(ground.y - y)).toBeLessThan(.4);
          y = ground.y;
        }
      }
      const detour = graph.routeXZ(-526.37, 138.87, -1033.8, 21.41, 'foot')!;
      // Od původního výstupu lze jít i přes vyhlídku a schody u věže.
      expect(detour.steps.some(s => d.ways.id[d.edges.way[s.edge]] === 253791778)).toBe(true);
    });

    it('mezi zábradlím výklenku a severním pilířem věže nelze projít k vodě', () => {
      const { swimmer } = bank();
      for (let z = 138.5; z <= 142.21; z += .05) {
        const y = swimmer.groundAt(-549.7, z, 4).y;
        expect(swimmer.resolve(-550.1, z, .35, y).hit, `z = ${z}`).toBe(true);
      }
    });

    it('severní zábradlí a hladina podél obou zdí', () => {
      const { segs, box, drawn, south } = bank();
      expect(riverSide.length).toBeGreaterThan(1);
      const collision = new Collision(terrain as never, bridges);
      for (let z = 123; z <= 141; z += 0.25) {
        expect(inCharlesFootCut(-551, z, terrain.drawnHeightAt(-551, z), segs, box)).toBe(true);
        expect(inCharlesFootCut(-549.6, z, terrain.drawnHeightAt(-549.6, z), segs, box)).toBe(false);
        expect(collision.resolve(-550.1, z, 0.25, 1).hit).toBe(true);
        // Nad zátokou lze z náměstí na desku, zábradlí je až na jejím západním okraji.
        const railX = z <= 138.5 ? terraceWest(z) : -550.1;
        expect(collision.resolve(railX, z, 0.25, 4).hit, `zábradlí ${z}`).toBe(true);
        expect(collision.hitsBridgeNavigation(-559, z, 1, 0, 2)).toBe(false);
        for (let x = -557; x < -550.3; x += 0.25) expect(drawn(x, z), `sever ${x},${z}`).toBe(true);
      }
      for (let i = 0; i < south.length; i++) {
        const [x, z] = south[i];
        const a = south[Math.max(0, i - 1)], b = south[Math.min(south.length - 1, i + 1)];
        const tx = b[0] - a[0], tz = b[1] - a[1], len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len, nz = tx / len;
        const side = terrain.heightAt(x + nx * 0.8, z + nz * 0.8) < terrain.heightAt(x - nx * 0.8, z - nz * 0.8) ? 1 : -1;
        const px = x + side * nx * 0.15, pz = z + side * nz * 0.15;
        expect(drawn(px, pz), `jih ${i} hladina nedosahuje ke zdi`).toBe(true);
      }
    });
  });
});

it('worker ukončí běžné pásy tam, kde přebírá obě pěšiny deska', () => {
  const tile = decodeTile(data('world/t_-2_0.bin'));
  const other = tile.roads.filter(r => ![26937453, 30824631, 253791777, 253791778].includes(r.id));
  fitCharlesTerracePaths(tile);
  const paths = tile.roads.filter(r => !other.includes(r));
  expect(paths.map(r => r.id)).toEqual([26937453, 30824631]);
  const west = Math.max(...riverSide.map(([x]) => x));
  for (const { p, w } of paths) {
    const i = p.length - 2, dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1];
    expect(p[i] - Math.abs(dz) / Math.hypot(dx, dz) * w / 2).toBeGreaterThan(west);
    expect(p[i] - west).toBeLessThan(0.6);
  }
  expect(tile.roads.filter(r => !paths.includes(r))).toEqual(other);
});

it('chodci na trasách nad výřezem mají desku pod nohama a auta do výřezu nezasahují', () => {
  const line = simplifyFootLine(bridges.charlesBody!.approach!.south.map(([x, z]) => [x, z]));
  const segs = [...footSegs(line), ...footSegs(riverSide)], box = footBox([...line, ...riverSide]);
  const hits = new Set<string>();
  const check = (x: number, z: number, label: string, walking = true) => {
    if (inCharlesFootCut(x, z, terrain.heightAt(x, z), segs, box) && (!walking || bridges.deckAt(x, z) === null)) hits.add(label);
  };
  const tile = decodeTile(data('world/t_-2_0.bin'));
  const fullPaths = charlesPedestrianPaths('-2,0', tile.roads);
  const { peds, inner, ctx } = pedRig(-552, 140);
  const graph = new RoadGraph(readRoads()), signals = prepareSignals(graph.d);
  const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(graph.d));
  peds.setRoads(quietRoads(graph, crossings, () => inner.now));
  crossings.ensureTile('-2,0');
  peds.addChunk('-2,0', fullPaths, tile.areas);
  const paths = peds.walkPathsNear(-552, 140, 50);
  expect(paths.length).toBeGreaterThan(0);
  for (const { id, p } of paths) for (let i = 2; i < p.length; i += 2) {
    const x = p[i - 2], z = p[i - 1], dx = p[i] - x, dz = p[i + 1] - z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
    for (let j = 0; j <= steps; j++) check(x + dx * j / steps, z + dz * j / steps, `trasa ${id}`);
  }
  for (let i = 0; i < 30; i++) {
    peds.update(0.1);
    for (const p of peds.list) check(p.x, p.z, `chodec ${p.x},${p.z}`);
  }
  expect(peds.list.length).toBeGreaterThan(0);
  // Spojená trasa od náměstí přes schody na most. Běžné losování nemusí
  // nikoho poslat na terasu, proto jednomu chodci určíme cestu v obou směrech.
  const collision = new Collision(terrain as never, bridges);
  ctx.collision.feetAt = collision.feetAt.bind(collision);
  ctx.collision.resolve = collision.resolve.bind(collision);
  // i desky: atrapa z pedRig má všude desku ve výšce 0 a mostní trasa se ptá na svou vlastní
  Object.assign(ctx.collision, { bridges: collision.bridges });
  const pts = [-547, 133.3, -551, 133.3, -553.4, 133.2, -555.8, 138.5, -556, 141, -556.8, 145.8];
  const cum = [0];
  for (let i = 2; i < pts.length; i += 2) cum.push(cum.at(-1)! + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  const len = cum.at(-1)!;
  const ped = inner.peds.find(p => !p.group && !p.dog && !p.xing)!;
  expect(ped).toBeDefined();
  // Vlastnosti úzkých schodů nesmějí záviset na původní trase vylosovaného chodce.
  const path = { ...ped.path, pts, cum, len, bridge: true, side: 0, loop: false, wide: false, reach: 0.7, bends: [], xs: [], dead: false };
  inner.peds.splice(0, inner.peds.length, ped);
  for (const dir of [1, -1]) {
    const x = dir > 0 ? pts[0] : pts.at(-2)!, z = dir > 0 ? pts[1] : pts.at(-1)!;
    Object.assign(ped, { path, x, z, y: collision.feetAt(x, z), dir, s: dir > 0 ? 0 : len, pause: 0, lat: 0, side: 0, walkSpeed: 1.35 });
    const target = dir > 0 ? len : 0;
    for (let frame = 0; frame < 600 && Math.abs(target - ped.s) > 0.12; frame++) {
      const old = ped.y;
      inner.timer = 100;
      peds.update(0.05);
      expect(Math.abs(old - ped.y)).toBeLessThan(0.15);
      expect(collision.groundAt(ped.x, ped.z, ped.y).water).toBe(false);
      expect(collision.resolve(ped.x, ped.z, 0.3, ped.y, 1.8).hit, `chodec u zábradlí ${ped.x},${ped.z}`).toBe(false);
    }
    expect(Math.abs(target - ped.s)).toBeLessThanOrEqual(0.12);
  }
  const cars = tile.cars ?? [];
  expect(cars.length).toBeGreaterThan(0);
  for (let i = 0; i < cars.length; i += 3) check(cars[i], cars[i + 1], `auto ${i / 3}`, false);
  expect([...hits]).toEqual([]);
});
