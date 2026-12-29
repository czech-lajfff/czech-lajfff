import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mulberry32 } from '../../src/core/util';
import { MOVE, SKEW, TreeView, TURN } from '../../src/world/treeView';
import { createTreeTile, isBare, lowTreeGeo, partTreeGeo, setTreeSeason, treeGeo, TREE_PART, TreeRings } from '../../src/world/trees';
import { TREE_KINDS } from '../../src/world/treeKinds';

const eye = (x: number, y: number, z: number, yaw: number, pitch = 0, fov = 62) => {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.2, 12000);
  c.position.set(x, y, z);
  c.rotation.set(pitch, yaw, 0, 'YXZ');
  c.updateMatrixWorld();
  return c;
};
const frustum = (c: THREE.Camera) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));

describe('výběr stromů v záběru', () => {
  it('dokud výběr platí, nechybí v něm nic, co kamera vidí', () => {
    const rnd = mulberry32(7), v = new TreeView(), s = new THREE.Sphere();
    let covered = 0, seen = 0, all = 0;
    for (let k = 0; k < 300; k++) {
      const a = eye(10, 80, -5, rnd() * 6.28, rnd() * 1.6 - 0.8);
      v.set(a);
      const b = a.clone();
      b.position.add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).setLength(rnd() * MOVE * 1.1));
      b.rotateOnWorldAxis(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * TURN * 1.1);
      b.updateMatrixWorld();
      if (!v.covers(b)) continue;
      covered++;
      const f = frustum(b);
      for (let i = 0; i < 200; i++) {
        s.center.set(10 + (rnd() - 0.5) * 1100, 60 + rnd() * 60, -5 + (rnd() - 0.5) * 1100);
        s.radius = 20;
        const kept = v.sees(s.center.x, s.center.y, s.center.z, 20);
        all++;
        if (kept) seen++;
        if (f.intersectsSphere(s)) expect(kept).toBe(true);
      }
    }
    expect(covered).toBeGreaterThan(150);
    // a něco opravdu ušetří
    expect(seen / all).toBeLessThan(0.55);
  });
  it('neplatí po větším otočení, posunu, rozšíření záběru ani pro stínovou kameru', () => {
    const v = new TreeView();
    expect(v.covers(eye(0, 2, 0, 0))).toBe(false);
    v.set(eye(0, 2, 0, 0));
    expect(v.covers(eye(0, 2, 0, TURN * 0.95))).toBe(true);
    expect(v.covers(eye(0, 2, 0, TURN * 1.05))).toBe(false);
    expect(v.covers(eye(MOVE + 0.1, 2, 0, 0))).toBe(false);
    expect(v.covers(eye(0, 2, 0, 0, 0, 40))).toBe(true);
    expect(v.covers(eye(0, 2, 0, 0, 0, 75))).toBe(false);
    expect(v.covers(new THREE.OrthographicCamera())).toBe(false);
  });
  it('po posunu středu záběru výběr znovu sestaví, i když se kamera nehne', () => {
    const v = new TreeView(), c = eye(0, 80, 0, 0, -0.05);
    c.aspect = 412 / 915;
    c.updateProjectionMatrix();
    v.set(c);
    expect(v.covers(c)).toBe(true);
    c.setViewOffset(c.aspect, 1, 0, 0.25, c.aspect, 1);
    expect(v.covers(c)).toBe(false);
    v.set(c);
    expect(v.covers(c)).toBe(true);
    c.clearViewOffset();
    expect(v.covers(c)).toBe(false);
  });
  it('při plynulém posunu záběru výběr nepřepočítá každý snímek', () => {
    const v = new TreeView(), c = eye(0, 80, 0, 0, -0.05);
    c.aspect = 412 / 915;
    c.updateProjectionMatrix();
    v.set(c);
    let lens = 0, rebuilds = 0;
    for (let i = 0; i < 90; i++) {
      lens += (0.25 - lens) * (1 - Math.exp(-6 / 60));
      if (lens > 0.001) c.setViewOffset(c.aspect, 1, 0, lens, c.aspect, 1);
      else c.clearViewOffset();
      if (!v.covers(c)) { rebuilds++; v.set(c); }
    }
    expect(rebuilds).toBeGreaterThan(0);
    expect(rebuilds).toBeLessThan(12);
    expect(SKEW).toBeGreaterThan(0.05);
  });
});

describe('TreeRings.cull', () => {
  const kind = TREE_KINDS.indexOf('lipa') < 0 ? 0 : TREE_KINDS.indexOf('lipa');
  let root: THREE.Group, tile: THREE.InstancedMesh, r: TreeRings;
  // 400 stromů v kruhu do 400 m
  beforeEach(() => {
    const n = 400, matrices = new Float32Array(n * 16), infos = new Float32Array(n * 3), m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { m.makeTranslation(Math.sin(i * 2.4) * (i + 1), 0, Math.cos(i * 2.4) * (i + 1)).toArray(matrices, i * 16); infos.set([kind, i / n, i / 100], i * 3); }
    const g = createTreeTile({ count: n, fixed: n, matrices, infos });
    root = new THREE.Group().add(g);
    tile = g.children[0] as THREE.InstancedMesh;
    r = new TreeRings();
    r.update(root, new THREE.Vector3(0, 2, 0));
  });
  /** počet instancí, který by kamera vykreslila; po vykreslení se vrátí */
  const drawn = (m: THREE.InstancedMesh, c: THREE.Camera) => {
    const before = m.count;
    m.onBeforeRender(null!, null!, c, null!, null!, null!);
    const n = m.visible ? m.count : 0;
    m.onAfterRender(null!, null!, c, null!, null!, null!);
    expect(m.count).toBe(before);
    return n;
  };
  const total = (c: THREE.Camera) => [...r.rings, ...r.far, tile].reduce((n, m) => n + drawn(m, c), 0);

  it('hlavní kamera kreslí jen záběr, stíny a jiná kamera všechno', () => {
    const c = eye(0, 2, 0, 1), all = r.rings.map((m) => m.count);
    r.cull(root, c);
    expect(r.rings.map((m) => m.count)).toEqual(all);
    expect(tile.count).toBe(400);
    expect(drawn(tile, c)).toBe(0);
    expect(total(c)).toBeLessThan(250);
    const back = eye(0, 2, 0, 1 + Math.PI);
    expect(total(back)).toBe(all[0] + all[1] + 400);
    expect(r.far.reduce((n, m) => n + drawn(m, back), 0)).toBe(0);
  });
  it('každý strom v záběru se kreslí a žádný dvakrát', () => {
    const c = eye(0, 2, 0, 1), f = frustum(c), ids: number[] = [];
    r.cull(root, c);
    for (const m of [...r.rings, ...r.far]) for (let i = 0; i < drawn(m, c); i++) ids.push(Math.round(m.instanceColor!.getZ(i) * 100));
    const beyond = ids.filter((i) => i + 1 < r.reach.w - 26 || i + 1 > r.reach.w);
    expect(new Set(beyond).size).toBe(beyond.length);
    const has = new Set(ids), s = new THREE.Sphere(new THREE.Vector3(), 14);
    for (let i = 0; i < 400; i++) { s.center.set(Math.sin(i * 2.4) * (i + 1), 9, Math.cos(i * 2.4) * (i + 1)); if (f.intersectsSphere(s)) expect(has.has(i)).toBe(true); }
  });
  it('malé otočení nic nenahrává, změna hustoty a let výběr obnoví nebo zruší', () => {
    const c = eye(0, 2, 0, 1);
    r.cull(root, c);
    const v = () => [...r.rings, ...r.far].map((m) => m.instanceMatrix.version), v0 = v();
    r.cull(root, eye(0, 2, 0, 1.05));
    expect(v()).toEqual(v0);
    tile.count = 300;
    r.cull(root, c);
    expect(v()).not.toEqual(v0);
    r.update(root, new THREE.Vector3(0, 150, 0), 1, 150);
    r.cull(root, eye(0, 150, 0, 1));
    expect(drawn(tile, eye(0, 150, 0, 1))).toBe(300);
    expect(r.far.map((m) => m.visible)).toEqual([false, false]);
  });
  it('když se stromy nevejdou, kreslí se celé dlaždice a výběr se nezkouší každý snímek', () => {
    const n = 9000, matrices = new Float32Array(n * 16), infos = new Float32Array(n * 3), m = new THREE.Matrix4();
    // hustý les před kamerou (dívá se k −z), dál než prstence
    for (let i = 0; i < n; i++) { m.makeTranslation(i % 90 - 45, 0, -300 - Math.floor(i / 90)).toArray(matrices, i * 16); infos.set([kind, 0.5, 9], i * 3); }
    const g = createTreeTile({ count: n, fixed: n, matrices, infos }), forest = g.children[0] as THREE.InstancedMesh;
    root.add(g);
    const at = new THREE.Vector3(0, 2, 0), c = eye(0, 2, 0, 0);
    r.update(root, at);
    r.cull(root, c);
    expect(drawn(forest, c)).toBe(n);
    expect(r.far.map((f) => f.visible)).toEqual([false, false]);
    let reads = 0;
    const src = forest.instanceMatrix.array;
    Object.defineProperty(forest.instanceMatrix, 'array', { configurable: true, get: () => { reads++; return src; } });
    r.cull(root, c);
    r.cull(root, eye(0, 2, 0, 0.05));
    expect(reads).toBe(0);
    // po otočení pryč od lesa se zase vybírá
    const side = eye(0, 2, 0, Math.PI);
    r.cull(root, side);
    expect(drawn(forest, side)).toBe(0);
    // a zpátky u lesa zase celé dlaždice
    r.cull(root, c);
    expect(reads).toBeGreaterThan(0);
    expect(drawn(forest, c)).toBe(n);
  });
  it('skrytá skupina prstenců nechá stromy dlaždicím', () => {
    const c = eye(0, 2, 0, 1);
    r.cull(root, c);
    r.group.visible = false;
    expect(drawn(tile, c)).toBe(400);
    expect(r.rings[0].geometry).toBe(treeGeo);
  });
  describe('holé stromy z dálky', () => {
    afterEach(() => setTreeSeason(195));
    const tris = (f: THREE.InstancedMesh) => f.count * f.geometry.index!.count / 3;
    /** druh a díly každého stromu v dálce, klíč je jeho výška */
    const parts = (f: THREE.InstancedMesh) => {
      const by = new Map<number, number[]>();
      for (let i = 0; i < f.count; i++) { const id = Math.round(f.instanceColor!.getZ(i) * 100), x = f.instanceColor!.getX(i); by.set(id, [...by.get(id) ?? [], x]); }
      return by;
    };
    it('holé jsou z jednoho dílu, jehličnany a ploty ze dvou, trojúhelníků ubude nejméně pětina', () => {
      const info = tile.instanceColor!, pine = TREE_KINDS.indexOf('borovice'), hedge = TREE_KINDS.indexOf('plot');
      for (let i = 0; i < 400; i += 10) { info.setX(i, pine); info.setX(i + 5, i % 20 ? hedge : kind); }
      const c = eye(0, 2, 0, 1), f = r.far[0];
      setTreeSeason(195);
      r.update(root, new THREE.Vector3(0, 2, 0));
      r.cull(root, c);
      expect(f.geometry).toBe(lowTreeGeo);
      const summer = [...parts(f).keys()].sort((a, b) => a - b), full = tris(f);
      setTreeSeason(14);
      r.cull(root, c);
      expect(f.geometry).toBe(partTreeGeo);
      const winter = parts(f);
      expect([...winter.keys()].sort((a, b) => a - b)).toEqual(summer);
      for (const [id, x] of winter) {
        const k = info.getX(id);
        expect(x).toEqual(k === kind ? [k + TREE_PART] : [k + 2 * TREE_PART, k + 3 * TREE_PART]);
        const at = [...Array(f.count).keys()].filter((i) => Math.round(f.instanceColor!.getZ(i) * 100) === id);
        for (const i of at) { expect(f.instanceMatrix.array[i * 16 + 12]).toBe(tile.instanceMatrix.array[id * 16 + 12]); expect(f.instanceColor!.getY(i)).toBe(info.getY(id)); }
      }
      expect(tris(f)).toBeLessThan(full * 0.8);
    });
    it('les z jehličnanů a olistěné období zůstanou beze změny', () => {
      const pine = TREE_KINDS.indexOf('borovice');
      for (let i = 0; i < 400; i++) if (i % 3) tile.instanceColor!.setX(i, pine);
      setTreeSeason(14);
      r.cull(root, eye(0, 2, 0, 1));
      expect(r.far[0].geometry).toBe(lowTreeGeo);
      for (let i = 0; i < r.far[0].count; i++) expect(r.far[0].instanceColor!.getX(i)).toBeLessThan(TREE_PART);
    });
    it('vybrané čtyři větve jsou právě ty, které shader holému stromu nechá', () => {
      const w = [...new Set(Array.from(lowTreeGeo.attributes.aQuad.array as Float32Array).filter((_, i) => i % 4 === 3))].sort((a, b) => a - b), n = w.length;
      expect(n).toBe(6);
      let missing = 0;
      for (let s = 0; s < 1000; s++) {
        const seed = s / 1000, start = Math.ceil((1 - seed) * n - 0.5) % n, kept = w.filter((v) => (v + seed) % 1 <= 0.67);
        const got = [0, 1, 2, 3].map((k) => w[(start + k) % n]);
        for (const v of got) expect(kept).toContain(v);
        missing += kept.length - got.length;
      }
      expect(missing).toBeLessThan(30);
      expect(isBare(TREE_KINDS.indexOf('plot'), 0.5)).toBe(false);
    });
  });
});
