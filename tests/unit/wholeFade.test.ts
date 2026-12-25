import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { obstacleCovers, WholeFades, type Obstacle } from '../../src/world/wholeFade';
import { treeObstacle } from '../../src/world/trees';
import { TREE_KINDS } from '../../src/world/treeKinds';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** kamera 4,5 m za postavou, 2,6 m vysoko */
const eye = V(0, 2.6, 0), feet = V(0, 0, 4.5);
const pole = (x: number, z: number): Obstacle => ({ x, y: 0, z, trunk: 0.15, height: 5 });
const tree = (x: number, z: number, base = 4): Obstacle => ({ x, y: 0, z, trunk: 0.3, height: 14, crown: { base, radius: 4, cone: 0 } });

describe('celé schovávání stromů a lamp', () => {
  it('schová kmen u kamery a mezi ní a postavou, vedle výhledu a za postavou ho nechá', () => {
    for (const o of [pole(0.5, 0), pole(0.2, 2), pole(0, -0.5)]) expect(obstacleCovers(o, eye, feet)).toBe(true);
    for (const o of [pole(1.5, 1), pole(0.6, 4), pole(0, 5.5), pole(0, -2)]) expect(obstacleCovers(o, eye, feet)).toBe(false);
    expect(obstacleCovers({ ...pole(0, 2), height: 0.4 }, eye, feet)).toBe(false);
  });

  it('korunu schová, jen když je v ní kamera; pod vysokou korunou strom zůstane', () => {
    expect(obstacleCovers(tree(2.5, 0), eye, feet)).toBe(false);
    expect(obstacleCovers(tree(2.5, 0), V(0, 7, 0), feet)).toBe(true);
    expect(obstacleCovers(tree(8, 0), V(0, 7, 0), feet)).toBe(false);
  });

  it('zmizí i se vrátí celý do 0,2 s, na hraně nebliká a poloha platí i po přestavbě seznamu', () => {
    const f = new WholeFades(), slots = Array.from({ length: 16 }, () => new THREE.Vector4()), dt = 1 / 60;
    expect(f.update([pole(0.2, 2)], eye, feet, dt, slots)).toBe(1);
    expect(slots[0].x).toBe(0.2); expect(slots[0].z).toBeGreaterThan(0); expect(slots[0].z).toBeLessThan(1);
    for (let i = 0; i < 12; i++) f.update([pole(0.2, 2)], eye, feet, dt, slots);
    expect(slots[0].z).toBe(1);
    // těsně mimo výhled, ale v rezervě
    const side = V(-0.6, 2.6, 0), sideFeet = V(-0.6, 0, 4.5);
    expect(obstacleCovers(pole(0.2, 2), side, sideFeet)).toBe(false);
    expect(f.update([pole(0.2, 2)], side, sideFeet, dt, slots)).toBe(1); expect(slots[0].z).toBe(1);
    let n = 1, frames = 0;
    while (n && frames < 60) { n = f.update([], eye, null, dt, slots); frames++; }
    expect(frames).toBeLessThanOrEqual(13);
  });

  it('víc než 16 zakrytých předmětů nepřeteče pole v shaderu', () => {
    const f = new WholeFades(), slots = Array.from({ length: 16 }, () => new THREE.Vector4());
    expect(f.update(Array.from({ length: 30 }, (_, i) => pole(i * 0.01, 2)), eye, feet, 0.1, slots)).toBe(16);
  });

  it('rozměry stromu bere z instance, živý plot vynechá', () => {
    const m = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 2);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([TREE_KINDS.indexOf('lipa'), 0, 0, TREE_KINDS.indexOf('plot'), 0, 0]), 3);
    m.setMatrixAt(0, new THREE.Matrix4().compose(V(10, 2, -5), new THREE.Quaternion(), V(0.5, 0.8, 0.5)));
    const o = treeObstacle({ d2: 0, m, i: 0 })!;
    expect([o.x, o.y, o.z]).toEqual([10, 2, -5]);
    expect(o.height).toBeCloseTo(14 * 0.8); expect(o.trunk).toBeCloseTo(0.15); expect(o.crown!.base).toBeCloseTo(2.8 * 0.8);
    expect(treeObstacle({ d2: 0, m, i: 1 })).toBeNull();
  });
});
