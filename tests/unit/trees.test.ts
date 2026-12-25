// Geometrie stromů a textura listí (#208).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { ATLAS_CELL, ATLAS_CUT, atlasMips, drawAtlas } from '../../src/world/treeAtlas';
import { createTreeTile, farTreeGeo, lowTreeGeo, midTreeGeo, setTreeDensity, treeGeo, TreeRings, ringScale } from '../../src/world/trees';
import { TREE_KINDS } from '../../src/world/treeKinds';
import { TREE_SHAPE } from '../../src/world/treeShapes';

const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;

describe('geometrie stromu', () => {
  it('plný model ≤ 32 trojúhelníků, střední ≤ 18, dlaždice ≤ 12 a vzdálená ≤ 8', () => {
    expect(tris(treeGeo)).toBeLessThanOrEqual(32);
    expect(tris(midTreeGeo)).toBeLessThanOrEqual(18);
    expect(tris(lowTreeGeo)).toBeLessThanOrEqual(12);
    expect(tris(farTreeGeo)).toBeLessThanOrEqual(8);
  });
  it('pořadí opadu pokrývá celou korunu rovnoměrně', () => {
    const q = treeGeo.attributes.aQuad, ranks = new Set<number>();
    for (let i = 0; i < q.count; i++) if (q.getW(i) >= 0) ranks.add(Math.round(q.getW(i) * 1000));
    expect(ranks.size).toBe(13);
    expect(Math.max(...ranks)).toBeLessThan(1000);
  });
  it('obalová koule geometrie stačí nejvyššímu i nejširšímu druhu', () => {
    const s = treeGeo.boundingSphere!;
    for (const k of TREE_KINDS) {
      const h = TREE_SHAPE[k];
      expect(s.containsPoint(new THREE.Vector3(0, h.height, 0)), k).toBe(true);
      expect(s.containsPoint(new THREE.Vector3(h.radius + h.clump * 0.4, (h.base + h.height) / 2, 0)), k).toBe(true);
    }
  });
});

describe('dlaždice stromů', () => {
  const group = createTreeTile({ matrices: new Float32Array(10 * 16).map((_, i) => (i % 5 === 0 ? 1 : 0)), infos: new Float32Array(30), count: 10, fixed: 4 });
  const mesh = group.children[0] as THREE.InstancedMesh;
  it('hustota ubírá jen náhodné stromy', () => {
    setTreeDensity(group, 0.5);
    expect(mesh.count).toBe(7);
    setTreeDensity(group, 0);
    expect(mesh.count).toBe(4);
    setTreeDensity(group, 1);
    expect(mesh.count).toBe(10);
  });
});

describe('prstence stromů kolem kamery', () => {
  // 600 stromů v řadě po metru podél osy x
  const n = 600, matrices = new Float32Array(n * 16), infos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { for (const c of [0, 5, 10, 15]) matrices[i * 16 + c] = 1; matrices[i * 16 + 12] = i; infos[i * 3 + 2] = i; }
  const tile = createTreeTile({ matrices, infos, count: n, fixed: n }), mesh = tile.children[0] as THREE.InstancedMesh, root = new THREE.Group();
  root.add(tile);
  it('zblízka plný model, dál střední, zbytek v dlaždici; každý strom právě jednou', () => {
    const r = new TreeRings();
    r.update(root, new THREE.Vector3(0, 0, 0));
    expect(r.rings.map((m) => m.count)).toEqual([70, 130]);
    const xs = r.rings.flatMap((m) => Array.from({ length: m.count }, (_, i) => m.instanceColor!.getZ(i)));
    expect(new Set(xs).size).toBe(200);
    expect(Math.max(...xs)).toBe(199);
    expect(mesh.geometry).toBe(lowTreeGeo);
  });
  it('z výšky prázdné, vzdálená dlaždice nejhrubší', () => {
    const r = new TreeRings();
    r.update(root, new THREE.Vector3(300, 250, 0));
    expect(r.rings.map((m) => m.count)).toEqual([0, 0]);
    r.update(root, new THREE.Vector3(2000, 5, 0));
    expect(mesh.geometry).toBe(farTreeGeo);
  });
  it('dlaždice, jejíž stromy kreslí prstence všechny, se nekreslí', () => {
    const r = new TreeRings();
    r.update(root, new THREE.Vector3(0, 0, 0));
    expect(mesh.visible).toBe(true);
    r.update(root, new THREE.Vector3(300, 0, 0), 4);
    expect(r.rings[0].count + r.rings[1].count).toBe(n);
    expect(mesh.visible).toBe(false);
    r.update(root, new THREE.Vector3(0, 0, 0));
    expect(mesh.visible).toBe(true);
  });
  it('za letu se prstence s výškou zmenšují, od 60 m se nic nepřepisuje a dlaždice nevrhají stín', () => {
    expect([0, 30, 45, 59, 60, 250].map(ringScale)).toEqual([1, 1, 0.5, 0.25, 0, 0]);
    const r = new TreeRings();
    r.update(root, new THREE.Vector3(300, 0, 0), 1, 150);
    const v = r.rings[0].instanceMatrix.version;
    r.update(root, new THREE.Vector3(200, 0, 0), 1, 150);
    expect(r.rings.map((m) => m.count)).toEqual([0, 0]);
    expect(r.rings[0].instanceMatrix.version).toBe(v);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.visible).toBe(true);
  });
  it('krok kamery do 6 m nic nepřepisuje, změna hustoty ano; přeplněný prstenec se zmenší', () => {
    const r = new TreeRings(), v = r.rings[0].instanceMatrix.version;
    r.update(root, new THREE.Vector3(0, 0, 0));
    r.update(root, new THREE.Vector3(3, 0, 0));
    expect(r.rings[0].instanceMatrix.version).toBe(v + 1);
    mesh.count = 50;
    r.update(root, new THREE.Vector3(3, 0, 0));
    expect(r.rings.map((m) => m.count)).toEqual([50, 0]);
    mesh.count = n;
    r.update(root, new THREE.Vector3(300, 0, 0), 6);
    expect(r.rings[0].count).toBeLessThanOrEqual(420);
    expect(r.rings[0].count + r.rings[1].count).toBe(600);
  });
});

describe('textura listí', () => {
  const base = drawAtlas(), mips = atlasMips(base);
  const share = (d: Uint8Array, n: number, q: number) => {
    const c = n / 2;
    let k = 0;
    for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) if (d[(((q >> 1) * c + y) * n + (q & 1) * c + x) * 2 + 1] > ATLAS_CUT * 255) k++;
    return k / (c * c);
  };
  it('listí je husté, větve řídké, plná plocha bez mezer', () => {
    const [leaves, twigs, needles, solid] = [0, 1, 2, 3].map((q) => share(base, ATLAS_CELL * 2, q));
    expect(leaves).toBeGreaterThan(0.45);
    expect(leaves).toBeLessThan(0.8);
    expect(twigs).toBeGreaterThan(0.06);
    expect(twigs).toBeLessThan(0.35);
    expect(needles).toBeGreaterThan(0.3);
    expect(solid).toBe(1);
  });
  it('zmenšeniny drží podíl kreslených bodů: koruna z dálky nezmizí ani neztuhne', () => {
    expect(mips.length).toBe(Math.log2(ATLAS_CELL * 2) + 1);
    for (const m of mips.slice(1, 5)) for (const q of [0, 1, 2]) expect(Math.abs(share(m.data, m.width, q) - share(base, ATLAS_CELL * 2, q)), `${m.width}/${q}`).toBeLessThan(0.08);
  });
});
