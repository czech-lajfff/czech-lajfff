import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { BatchedMesh, BoxGeometry, Color, Float32BufferAttribute, Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3, type BufferGeometry } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { Bridges, mergeGeos } from '../../src/world/Bridges';
import { coarseGeometry, withoutUndersides } from '../../src/world/coarseGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { bridgeLevel } from '../../src/world/viewLod';
import { readRiver } from '../../tools/lib/river-files.mjs';

describe('výběr úrovně mostu', () => {
  it('blízko zůstává plná a střední úroveň, od 1,5 a 2,5 km hrubší', () => {
    expect([0, 450, 451, 1500, 1501, 2500, 2501, 6000].map((d) => bridgeLevel(d))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
  it('delší dohled hrubší úrovně oddálí, kratší je nepřiblíží', () => {
    expect([1501, 1951].map((d) => bridgeLevel(d, 1.3))).toEqual([1, 2]);
    expect(bridgeLevel(1400, 0.7)).toBe(1);
  });
  it('kamera na prahu nepřepíná sem a tam', () => {
    expect([1510, 1490, 1400, 1380].map((d) => bridgeLevel(d, 1, 2))).toEqual([2, 2, 2, 1]);
    expect(bridgeLevel(2490, 1, 3)).toBe(3);
    expect(bridgeLevel(440, 1, 3)).toBe(0);
  });
});

describe('hrubá geometrie', () => {
  const paint = (g: BufferGeometry) => {
    const c = new Color('#808080'), n = g.attributes.position.count;
    return g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => c.toArray()).flat(), 3));
  };
  const deck = mergeGeos(Array.from({ length: 40 }, (_, i) => paint(new BoxGeometry(3, 1.2, 14).translate(i * 3 + 1.5, 8, 0))));

  it('z krátkých dílů udělá souvislou desku ve stejné výšce', () => {
    const g = coarseGeometry(deck, 10, 3), pos = g.attributes.position, index = g.index!.array;
    expect(index.length).toBeLessThan(deck.index!.count / 2);
    let area = 0;
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < index.length; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(pos, index[i + k]));
      const n = b.sub(a).cross(c.sub(a));
      if (n.y > 0.5 * n.length()) area += n.y / 2;
    }
    expect(area).toBeGreaterThan(0.75 * 120 * 14);
    for (let i = 0; i < pos.count; i++) expect(Math.abs(pos.getY(i) - 8)).toBeLessThan(1.3);
  });
  it('umí vynechat spodní plochy', () => {
    const g = withoutUndersides(coarseGeometry(deck, 5, 0.5)), n = g.attributes.normal, index = g.index!.array;
    expect(index.length).toBeGreaterThan(0);
    for (let i = 0; i < index.length; i += 3) expect([0, 1, 2].some((k) => n.getY(index[i + k]) > -0.7)).toBe(true);
  });
  it('lávka široká 3 m zůstane souvislá a vysoká v každé poloze vůči mřížce', () => {
    const p = [new Vector3(), new Vector3(), new Vector3()];
    for (const angle of [0, 0.4, Math.PI / 4]) for (const shift of [0, 2.5, 5, 7.5, 9, 12, 17]) {
      const walk = mergeGeos(Array.from({ length: 40 }, (_, i) => paint(new BoxGeometry(3, 1, 3).translate(i * 3, 0, 0))));
      walk.rotateY(angle).translate(shift, 8 + shift / 5, shift * 0.7);
      const mid = coarseGeometry(walk, 10, 3);
      for (const [g, xMax] of [[mid, 105], [coarseGeometry(mid, 20, 4), 105], [coarseGeometry(mid, 25, 5), 100]] as const) {
        const clean = withoutUndersides(g);
        const back = clean.translate(-shift, -8 - shift / 5, -shift * 0.7).rotateY(-angle), pos = back.attributes.position, index = back.index!.array;
        back.computeBoundingBox();
        expect(back.boundingBox!.max.y - back.boundingBox!.min.y, `výška ${angle} ${shift}`).toBeGreaterThan(0.9);
        // plocha shora v řezech po 1 m napříč lávkou: na ose musí být deska všude mimo zaoblené konce
        for (let x = 12; x <= xMax; x++) {
          let covered = false;
          for (let i = 0; i < index.length && !covered; i += 3) {
            p.forEach((v, k) => v.fromBufferAttribute(pos, index[i + k]));
            const s = [0, 1, 2].map((k) => (p[(k + 1) % 3].x - p[k].x) * (0.05 - p[k].z) - (p[(k + 1) % 3].z - p[k].z) * (x + 0.05 - p[k].x));
            covered = s.every((v) => v < 0);
          }
          expect(covered, `úhel ${angle}, posun ${shift}, ${x} m`).toBe(true);
        }
      }
    }
  });
});

describe('mosty ve vydaných datech', () => {
  const data = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
  const water = new RiverMask(base.water, readRiver(), base.bbox);
  const terrain = {
    bbox: base.bbox, water, data: dmr, streetTop: () => undefined, heightAt: (x: number, z: number) => sampleHeight(dmr, x, z), bankAt: (x: number, z: number) => sampleHeight(dmr, x, z), isWater: (x: number, z: number) => water.isWater(x, z),
    waterLevelAt: (x: number, z: number) => water.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl,
  } as unknown as Terrain;
  const bridges = new Bridges(base, terrain), mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
  const sphere = new Sphere();
  const palacky = toLocal(50.0726, 14.4136);
  /** úroveň a geometrie všech oblastí při pohledu z místa Palackého mostu a z dálky */
  const shown = (b: Bridges, m: BatchedMesh, x: number, y: number, z: number) => {
    b.updateVisibility(new Vector3(x, y, z), 1, 1);
    return Array.from({ length: m.instanceCount }, (_, id) => (m.getVisibleAt(id) ? m.getGeometryRangeAt(m.getGeometryIdAt(id))!.indexCount / 3 : 0));
  };
  const total = (n: number[]) => n.reduce((a, b) => a + b, 0);

  // Druhá stavba vedle `bridges`, najednou dostavěná: srovnání pro postupnou stavbu i čerstvý pohled z Petřína.
  let direct: Bridges;
  beforeAll(() => { direct = new Bridges(base, terrain); }, 5000);
  /** Vrátí úrovně jako před prvním pohledem; viditelnost i geometrii další updateVisibility nastaví znovu. */
  const unviewed = (b: Bridges) => {
    for (const c of (b as unknown as { cells: { level: number }[] }).cells) c.level = 0;
    return b;
  };

  describe('postupná a jednorázová stavba mostů', () => {

    preparedTest('hrubé úrovně přibývají po krocích, do té doby je z dálky vidět vzdálená geometrie a skryté těleso zůstane skryté', 1, function* () {
      const far = [palacky[0] + 3000, 200, palacky[1]] as const, before = shown(bridges, mesh, ...far);
      bridges.showBody('palackeho', false);
      let steps = 1;
      while (!bridges.buildCoarse(0)) steps++;
      expect(steps).toBeGreaterThan(500);
      const after = shown(bridges, mesh, ...far);
      expect(after.map((n) => n > 0)).toEqual(before.map((n) => n > 0));
      expect(total(after)).toBeLessThan(total(before) / 2);

      yield;
      const whole = unviewed(direct).group.getObjectByName('bridges') as BatchedMesh;
      expect(direct.buildCoarse(Infinity)).toBe(true);
      expect(after).toEqual(shown(direct, whole, ...far));
      const positions = (m: BatchedMesh) => m.geometry.attributes.position.array as Float32Array;
      const same = () => { const [a, b] = [positions(mesh), positions(whole)]; let diff = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++; return diff; };
      expect(same()).toBeGreaterThan(0);
      direct.showBody('palackeho', false);
      expect(same()).toBe(0);
      direct.showBody('palackeho', true);
      bridges.showBody('palackeho', true);
      expect(same()).toBe(0);
    });
  });

  preparedTest('hrubé úrovně severního vjezdu na Kampu nepřesáhnou nad vodu o víc než 0,5 m', 4, function* () {
    bridges.buildCoarse(Infinity);
    yield;
    const [ax, az] = base.bridges.find((r) => r.id === 28702005)!.p, step = 0.25, points = mesh.geometry.attributes.position, index = mesh.geometry.index!;
    const { cells } = bridges as unknown as { cells: { levels: number[] }[] };
    /** půdorys úrovně do 40 m od vjezdu v bodech po 0,25 m */
    const plan = (level: number) => {
      const out = new Set<string>();
      for (const c of cells) {
        if (c.levels[level] < 0) continue;
        const { indexStart, indexCount } = mesh.getGeometryRangeAt(c.levels[level])!;
        for (let k = indexStart; k < indexStart + indexCount; k += 3) {
          const t = [0, 1, 2].map((n) => [points.getX(index.getX(k + n)) / step, points.getZ(index.getX(k + n)) / step]);
          if (Math.hypot(t[0][0] * step - ax, t[0][1] * step - az) > 40) continue;
          const [xs, zs] = [t.map((v) => v[0]), t.map((v) => v[1])];
          for (let x = Math.ceil(Math.min(...xs)); x <= Math.max(...xs); x++) for (let z = Math.ceil(Math.min(...zs)); z <= Math.max(...zs); z++) {
            const side = t.map((v, n) => { const w = t[(n + 1) % 3]; return (w[0] - v[0]) * (z - v[1]) - (w[1] - v[1]) * (x - v[0]); });
            if (side.every((v) => v >= 0) || side.every((v) => v <= 0)) out.add(`${x},${z}`);
          }
        }
      }
      return out;
    };
    const fine = plan(1), near = [-2, -1, 0, 1, 2].flatMap((x) => [-2, -1, 0, 1, 2].filter((z) => Math.hypot(x, z) <= 2).map((z) => [x, z]));
    for (const level of [2, 3]) {
      yield;
      let wet = 0;
      for (const key of plan(level)) {
        const [x, z] = key.split(',').map(Number);
        if (!water.isWater(x * step, z * step)) continue;
        wet++;
        expect(near.some(([dx, dz]) => fine.has(`${x + dx},${z + dz}`)), `úroveň ${level}, ${x * step}, ${z * step}`).toBe(true);
      }
      expect(wet).toBeGreaterThan(100);
    }
    yield;
  });

  describe('pohled z Petřínské rozhledny', () => {
    preparedTest('z Petřínské rozhledny k východu mají nejvýš 25 700 trojúhelníků z obou výchozích stavů a žádný nezmizí', 2, function* () {
      const [x, z] = toLocal(50.08353, 14.39508), y = terrain.heightAt(x, z) + 58;
      const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 9000);
      camera.position.set(x, y, z);
      camera.lookAt(x + 1000, y - 40, z);
      camera.updateMatrixWorld();
      const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const countView = (b: Bridges, m: BatchedMesh) => {
        b.updateVisibility(camera.position, 1, 1);
        let triangles = 0;
        const ids: number[] = [];
        for (let id = 0; id < m.instanceCount; id++) {
          if (!m.getVisibleAt(id)) continue;
          const geometry = m.getGeometryIdAt(id);
          m.getBoundingSphereAt(geometry, sphere);
          if (!view.intersectsSphere(sphere)) continue;
          triangles += m.getGeometryRangeAt(geometry)!.indexCount / 3;
          ids.push(id);
        }
        return { triangles, ids };
      };

      const freshMesh = direct.group.getObjectByName('bridges') as BatchedMesh;
      direct.buildCoarse(Infinity);
      yield;

      const fromFresh = countView(unviewed(direct), freshMesh);
      expect(fromFresh.triangles, 'čerstvý stav (level=0)').toBeLessThanOrEqual(25_700);
      expect(fromFresh.ids.length, 'čerstvý stav').toBeGreaterThan(150);

      bridges.buildCoarse(Infinity);
      yield;

      bridges.updateVisibility(new Vector3(palacky[0] + 3000, 200, palacky[1]), 1, 1);
      const fromFar = countView(bridges, mesh);
      expect(fromFar.triangles, 'po pohledu z dálky (level=3)').toBeLessThanOrEqual(25_700);
      expect(fromFar.ids, 'stejná sada viditelných buněk v obou stavech').toEqual(fromFresh.ids);
    });
  });
});
