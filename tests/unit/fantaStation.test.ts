import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';
import { footDatum, roofDatum } from '../../src/world/terminalFacade';

it('Fantova budova nahrazuje jen historické části, nikoli novou halu; kolejovou halu má na starosti vlastní památka', () => {
  const site = TOWERS.find((t) => t.key === 'fantaStation')!;
  const hidden = new Set<number>(), retained = new Set<number>();
  for (const x of [1, 2]) for (const z of [0, 1]) {
    const data = readFileSync(new URL(`../../public/data/world/t_${x}_${z}.bin`, import.meta.url));
    for (const b of decodeTile(data).buildings) {
      if (site.ids.includes(b.id) && isHiddenBuilding(b)) hidden.add(b.id);
      if (!isHiddenBuilding(b)) retained.add(b.id);
    }
  }
  expect(hidden).toEqual(new Set(site.ids));
  for (const id of [4257415, 1228037902]) expect(retained.has(id)).toBe(true);
  for (const id of [446087193, 446087195]) expect(site.ids).not.toContain(id);
});

it('i vzdálený zástupce zachová celé průčelí a výšku věží', () => {
  const counts = [0, 1, 2].map((lod) => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.fantaStation(k);
    const box = new Box3().setFromObject(k.group);
    expect(box.max.x - box.min.x).toBeCloseTo(218, 0);
    expect(box.max.y).toBeCloseTo(42, 0);
    expect(k.walls.length).toBe(10);
    return k.group.children.reduce((sum, mesh) => {
      const g = (mesh as Mesh).geometry;
      return sum + (g.index?.count ?? g.attributes.position.count) / 3;
    }, 0);
  });
  console.log('Fantova budova, trojúhelníky LOD0/1/2:', counts.join(' / '));
  expect(counts[0]).toBeLessThan(8000);
  expect(counts[1]).toBeLessThan(counts[0]);
  expect(counts[2]).toBeLessThan(counts[1]);
});

it.each([0, 1])('terasa nízké lodi má v LOD%i jedinou plochu, ne dvě v téže výšce', (lod) => {
  const k = new TowerKit(); k.lod = lod; TOWER_MODELS.fantaStation(k); k.group.updateMatrixWorld(true);
  for (const x of [-60, -30, 40, 65]) {
    const [first, second] = new Raycaster(new Vector3(x, 60, -8), new Vector3(0, -1, 0)).intersectObjects(k.group.children);
    expect(first.point.y).toBeCloseTo(8.9, 2);
    expect(first.point.y - second.point.y).toBeGreaterThan(0.25);
  }
});

it('střecha nové haly je těsně pod vozovkou Wilsonovy po celé délce a nezakrývá markýzu Fantovy budovy', () => {
  const read = (file: string) => readFileSync(new URL(`../../public/data/${file}`, import.meta.url));
  const t = decodeTerrain(read('terrain.bin')), at = (x: number, z: number) => {
    const u = (x - t.x0) / t.cell, v = (z - t.z0) / t.cell, i = Math.floor(u), j = Math.floor(v), h = (a: number, b: number) => t.heights[b * t.nx + a];
    return (h(i, j) * (i + 1 - u) + h(i + 1, j) * (u - i)) * (j + 1 - v) + (h(i, j + 1) * (i + 1 - u) + h(i + 1, j + 1) * (u - i)) * (v - j);
  };
  const tile = decodeTile(read('world/t_1_0.bin')), hall = tile.buildings.find((b) => b.id === 4257415)!, p = hall.p, levels: number[] = [];
  for (let i = 0; i < p.length; i += 2) levels.push(at(p[i], p[i + 1]));
  const top = roofDatum(hall.id, Math.min(...levels), Math.max(...levels)) + hall.h;
  const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  // čtyři úseky Wilsonovy a obslužná komunikace nad halou
  for (const id of [275410720, 590285246, 590283520, 121249691, 199212244]) {
    const q = tile.roads.find((r) => r.id === id)!.p, gaps: number[] = [];
    for (let i = 0; i + 3 < q.length; i += 2) { const n = Math.ceil(Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]) * 2); for (let k = 0; k <= n; k++) { const x = q[i] + (q[i + 2] - q[i]) * k / n, z = q[i + 1] + (q[i + 3] - q[i + 1]) * k / n; if (inside(x, z)) gaps.push(at(x, z) - top); } }
    expect(gaps.length, `úsek ${id}`).toBeGreaterThan(40);
    expect(Math.min(...gaps), `úsek ${id}`).toBeGreaterThan(0.15);
    expect(Math.max(...gaps), `úsek ${id}`).toBeLessThan(0.8);
  }
  // prosklené kopule vyrůstají ze střechy haly nebo z parkoviště, nevisí ve vzduchu
  for (const id of [839316634, 839316635, 839316636, 839316637]) {
    const b = tile.buildings.find((x) => x.id === id)!; let deck = Infinity;
    for (let i = 0; i < b.p.length; i += 2) deck = Math.min(deck, Math.max(top, at(b.p[i], b.p[i + 1])));
    const foot = footDatum(id, 0) + b.minH!;
    expect(foot, `kopule ${id}`).toBeLessThan(deck); expect(foot, `kopule ${id}`).toBeGreaterThan(deck - 1);
    expect(roofDatum(id, 0, 0) + b.h, `kopule ${id}`).toBeCloseTo(33.1, 5);
  }
  expect(footDatum(1, 10)).toBe(10);
  // ostatní budovy počítají výšku od nejvyššího terénu
  expect(roofDatum(1, 10, 14)).toBe(14);
});

/** Jen trojúhelníky, které může zasáhnout paprsek z oka do obdélníku od (x0, y0) do (x1, y1) v rovině z. Vynechá ty, jejichž
 * všechny vrcholy leží vně téže stěny jehlanu z oka, takže zásahy se nezmění, jen se neprochází 88 tisíc trojúhelníků pro každý paprsek. */
function inView(position: Float32Array, index: ArrayLike<number>, eye: Vector3, [x0, y0, x1, y1]: number[], z: number): Uint32Array {
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new Vector3(x, y, z).sub(eye));
  const middle = new Vector3((x0 + x1) / 2, (y0 + y1) / 2, z).sub(eye);
  const planes = corners.map((c, i) => { const n = c.clone().cross(corners[(i + 1) % 4]).normalize(); return n.dot(middle) < 0 ? n.negate() : n; });
  const outside = (n: Vector3, i: number) => n.x * (position[3 * i] - eye.x) + n.y * (position[3 * i + 1] - eye.y) + n.z * (position[3 * i + 2] - eye.z) < 0;
  const kept: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if (!planes.some((n) => outside(n, a) && outside(n, b) && outside(n, c))) kept.push(a, b, c);
  }
  return new Uint32Array(kept);
}

it.each(['LOD0', 'LOD1', 'LOD2', 'Ultra'])('dvorana je v %s shora zepředu i ze země zavřená: paprsek nejdřív nenarazí na rub střechy ani stěny', async (level) => {
  const material = new MeshBasicMaterial({ side: DoubleSide }), meshes: Mesh[] = [];
  let look = (_eye: Vector3) => {};
  if (level === 'Ultra') {
    const raw = inflateSync(readFileSync(`public/models/ultra/sochy-${MODELS.fantaStation.statues}.bin`)), m = new Mason(1);
    MODELS.fantaStation.build(m, parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer)); const base = m.pack().base!;
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(base.position, 3)); meshes.push(new Mesh(g, material));
    look = (eye) => { g.setIndex(new BufferAttribute(inView(base.position, base.index, eye, [-13.1, 22.5, 13.1, 30.5], -9.5), 1)); };
  } else {
    const k = new TowerKit(); k.lod = +level.slice(3); TOWER_MODELS.fantaStation(k); k.group.updateMatrixWorld(true);
    k.group.traverse((o) => { if (o instanceof Mesh) { o.material = material; meshes.push(o); } });
  }
  const bad: string[] = [], ray = new Raycaster(), target = new Vector3(); let hits = 0;
  for (const eye of [[0, 60, -106], [45, 60, -95], [0, 1.7, -136], [-50, 1.7, -120]]) {
    await setImmediate();
    look(new Vector3(...eye));
  for (let x = -13; x <= 13; x += 1.3) for (let y = 22.6; y <= 30.4; y += 0.6) {
      const from = new Vector3(...eye); ray.set(from, target.set(x, y, -9.5).sub(from).normalize());
      const all = ray.intersectObjects(meshes, false), hit = all[0]; if (!hit) continue;
      hits++; if (hit.face!.normal.dot(ray.ray.direction) <= 1e-4) continue;
      // otevřený rub tenké ozdoby je v pořádku, když hned za ním stojí líc; díra je, když je za rubem prázdno
      const face = all.find((h) => h.face!.normal.dot(ray.ray.direction) <= 1e-4);
      if (level !== 'Ultra' || !face || face.distance - hit.distance > 1) bad.push(`${eye} → ${hit.point.toArray().map((v) => v.toFixed(1))}, líc ${face ? (face.distance - hit.distance).toFixed(1) : 'žádný'}`);
    }
  }
  expect(hits).toBeGreaterThan(300); expect(bad).toEqual([]);
}, 60_000);

it('nárožní dům u Rašínova nábřeží stojí na úrovni nové ulice', () => {
  expect(footDatum(142323344, 7.45)).toBe(7.65);
});
