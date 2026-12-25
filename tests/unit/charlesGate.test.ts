import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import { Bridges, chainLines, type CharlesBody } from '../../src/world/Bridges';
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

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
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
function placedUltra() {
  const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as WorldManifest;
  const ground = new Terrain(dmr, base.bbox, water, 1);
  const landmarks = createLandmarks(new THREE.Scene(), new Collision(ground, bridges), new Buildings(manifest), bridges, false);
  const placed = landmarks.placed.get('charlesBridge');
  expect(placed?.data, 'Landmarks předá Ultra těleso Karlova mostu').toBeDefined();
  const mason = new Mason(0);
  ultraBridge(mason, placed!.data as CharlesBody);
  const packed = mason.pack();
  const group = new THREE.Group();
  if (packed.base) group.add(new THREE.Mesh(unpack(packed.base), new THREE.MeshBasicMaterial({ side: THREE.FrontSide })));
  if (packed.fine) group.add(new THREE.Mesh(unpack(packed.fine), new THREE.MeshBasicMaterial({ side: THREE.FrontSide })));
  placed!.entry.matrix.decompose(group.position, group.quaternion, group.scale);
  group.updateMatrixWorld(true);
  return group;
}

describe('přechod u Staroměstské mostecké věže', () => {
  it('dlažba a chůze navazují na mostovku bez mezery nad vodou', () => {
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
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    expect(hitDeck(mesh, -551.22, 148.92, deck), 'běžná dlažba nad dírou').toBeGreaterThan(deck - 0.2);

    const ultra = filteredHits(placedUltra(), box);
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
    const span = Math.hypot(px - ex, pz - ez);
    const tower = 5.5;
    for (let d = tower; d <= span - 0.5; d += 0.5) for (const o of [-5, 5]) {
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
    for (const d of stations) for (const o of offsets) {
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
    for (const d of edge) for (const o of [-5, 5]) {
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

  it('paty zdí nájezdu leží pod zemí po obou stranách', () => {
    const approach = bridges.charlesBody!.approach!;
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
    const ultra = filteredHits(placedUltra(), box);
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
    approach.north.forEach((run, i) => check(run, `sever ${i}`));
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

  it('hrana dlažby u konců zdí nájezdu nemá mezeru', () => {
    const approach = bridges.charlesBody!.approach!;
    const box = approachBox();
    bridges.updateVisibility(new THREE.Vector3(-541.5, 6, 149));
    const mesh = filteredHits(bridges.group.getObjectByName('bridges')!, box);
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
    approach.north.forEach((run, i) => {
      const n = run.length - 1;
      const [nux, nuz] = along(run[0], run[1]), [mux, muz] = along(run[n - 1], run[n]);
      seam(run[0][0], run[0][1], nux, nuz, run[0][2], run[0][3], -80, 20, `začátek severní zdi ${i}`);
      pavedEnd(run, `konec severní zdi ${i}`);
    });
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
});
