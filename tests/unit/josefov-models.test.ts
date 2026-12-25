import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, Group, Mesh } from 'three';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { pointInRing } from '../../src/core/util';
import { toLocal } from '../../src/geo/proj';
import { edges, facets, KLAUS, MAISEL, PINKAS, roofAt, TOWN_HALL, type Mass } from '../../src/world/josefovPlan';
import { jewishClockAngles, jewishClockNumeralPositions } from '../../src/world/jewishTownHallClock';

const tile = decodeTile(readFileSync('public/data/world/t_-1_-1.bin'));
const josefovKeys = ['pinkasSynagogue', 'klausSynagogue', 'maiselSynagogue', 'jewishTownHall'] as const;

describe('Josefov landmarks (#203)', () => {
  it('replaces only synagogue and town hall outlines from the local OSM tile', () => {
    for (const key of josefovKeys) {
      const site = TOWERS.find((tower) => tower.key === key)!;
      expect(site).toBeDefined();
      for (const id of site.ids) {
        const building = tile.buildings.find((b) => b.id === id);
        expect(building, `${key}: ${id}`).toBeDefined();
        expect(isHiddenBuilding(building!), `${key}: ${id}`).toBe(true);
      }
    }
    // The High Synagogue is physically joined to the town hall and must remain part of the same model.
    expect(TOWERS.find((tower) => tower.key === 'jewishTownHall')!.ids).toContain(27376007);
  });

  it('uses the union of all three Klaus Synagogue parts for its model frame', () => {
    const site = TOWERS.find((tower) => tower.key === 'klausSynagogue')!;
    const parts = tile.buildings.filter((building) => site.ids.includes(building.id));
    const xs = parts.flatMap((building) => Array.from({ length: building.p.length / 2 }, (_, i) => building.p[i * 2]));
    const zs = parts.flatMap((building) => Array.from({ length: building.p.length / 2 }, (_, i) => building.p[i * 2 + 1]));
    expect(site.ref).toBeUndefined();
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(site.c[0], 1);
    expect((Math.min(...zs) + Math.max(...zs)) / 2).toBeCloseTo(site.c[1], 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(site.w, 1);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(site.d, 1);
  });

  it.each(josefovKeys)('%s has three LODs in the existing landmark batches', (key) => {
    const site = TOWERS.find((tower) => tower.key === key)!;
    const counts = [0, 1, 2].map((lod) => {
      const kit = new TowerKit();
      kit.lod = lod;
      TOWER_MODELS[key](kit);
      let triangles = 0;
      kit.group.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        const mesh = object as Mesh;
        expect(Array.isArray(mesh.material)).toBe(false);
        triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
      });
      expect(kit.walls.length).toBeGreaterThan(0);
      expect(new Set(site.ids).size).toBe(site.ids.length);
      return triangles;
    });
    expect(counts[0]).toBeLessThan(8_000);
    expect(counts[0]).toBeGreaterThan(counts[1]);
    expect(counts[1]).toBeGreaterThan(counts[2]);
  });

  it.each(josefovKeys)('%s closes every wall at an eave or gable', (key) => {
    const site = TOWERS.find((tower) => tower.key === key)!;
    const kit = new TowerKit();
    TOWER_MODELS[key](kit);
    const distance = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
      const dx = bx - ax, dz = bz - az, d2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / d2));
      return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    };
    const onBoundary = (x: number, z: number, p: number[]) => {
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        if (distance(x, z, p[i], p[i + 1], p[j], p[j + 1]) < 0.08) return true;
      }
      return false;
    };
    expect(kit.walls.length, key).toBeGreaterThan(0);
    for (const wall of kit.walls) {
      const roof = kit.roofEaves.find((candidate) => Math.abs(candidate.y - wall.top) < 0.03
        && Array.from({ length: wall.p.length / 2 }, (_, i) => [wall.p[2 * i], wall.p[2 * i + 1]])
          .every(([x, z], i, points) => {
            const [nx, nz] = points[(i + 1) % points.length];
            return onBoundary(x, z, candidate.p) && onBoundary((x + nx) / 2, (z + nz) / 2, candidate.p);
          }));
      expect(roof, `${key}: zeď bez návaznosti na střechu, výška ${wall.top}`).toBeDefined();
    }
    expect(site.ids.length).toBeGreaterThan(0);
  });

  it('Pinkasova synagoga má tvar L: nádvoří se vstupem na Starý židovský hřbitov zůstává volné', () => {
    const { c, a } = TOWERS.find((t) => t.key === 'pinkasSynagogue')!, [x, z] = toLocal(50.0891893, 14.4171011), dx = x - c[0], dz = z - c[1];
    const u = dx * Math.cos(a) + dz * Math.sin(a), v = -dx * Math.sin(a) + dz * Math.cos(a);
    for (const lod of [0, 1, 2]) {
      const kit = new TowerKit(); kit.lod = lod; TOWER_MODELS.pinkasSynagogue(kit);
      const hit = (px: number, pz: number) => kit.walls.some((w) => pointInRing(px, pz, w.p));
      for (const [i, j] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [0, 5]]) expect(hit(u + i, v + j), `LOD${lod}`).toBe(false);
      expect(hit(-6, 8)).toBe(true); expect(hit(5, 0)).toBe(true); // křídlo k Široké a loď
    }
  });

  it('Pinkasovy opěráky leží mezi okny, nikoli přes jejich ostění', () => {
    const kit = new TowerKit();
    TOWER_MODELS.pinkasSynagogue(kit);
    kit.group.updateMatrixWorld(true);
    const buttresses: Mesh[] = [], windows: Mesh[] = [];
    kit.group.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      if (object.userData.josefovButtress) buttresses.push(object);
      if (object.userData.josefovWindow) windows.push(object);
    });
    expect(buttresses.length).toBeGreaterThan(0);
    expect(windows.length).toBeGreaterThan(0);
    for (const buttress of buttresses) for (const window of windows) {
      if (buttress.userData.josefovFace !== window.userData.josefovFace) continue;
      expect(new Box3().setFromObject(buttress).intersectsBox(new Box3().setFromObject(window)),
        `opěrák a okno na stěně ${buttress.userData.josefovFace}`).toBe(false);
    }
  });

  it('zobrazuje 3.30 i 11.59 bez dvojího přičtení zlomku hodiny', () => {
    const atThreeThirty = jewishClockAngles(3.5);
    expect(atThreeThirty.hour).toBeCloseTo(3.5 * Math.PI / 6);
    expect(atThreeThirty.minute).toBeCloseTo(Math.PI);
    const atElevenFiftyNine = jewishClockAngles(11 + 59 / 60);
    expect(atElevenFiftyNine.hour).toBeCloseTo((11 + 59 / 60) * Math.PI / 6);
    expect(atElevenFiftyNine.minute).toBeCloseTo(59 * Math.PI / 30);
    expect(jewishClockAngles(15).hour).toBeCloseTo(jewishClockAngles(3).hour);
  });

  it('umisťuje všech dvanáct hebrejských i běžných číslic kolem vlastního středu ciferníku', () => {
    const kit = new TowerKit();
    TOWER_MODELS.jewishTownHall(kit);
    const byFace = new Map<string, Map<number, { sumX: number; sumY: number; count: number }>>();
    kit.group.traverse((object) => {
      if (!(object instanceof Mesh) || !object.userData.clockFace || object.userData.clockNumeral === undefined) return;
      const face = object.userData.clockFace as string;
      const index = object.userData.clockNumeral as number;
      const [cx, cy, cz] = object.userData.clockCenter as number[];
      const facing = object.userData.clockFacingY as number;
      const target = byFace.get(face) ?? new Map();
      const acc = target.get(index) ?? { sumX: 0, sumY: 0, count: 0 };
      const pos = object.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const dx = pos.getX(i) - cx, dz = pos.getZ(i) - cz;
        acc.sumX += dx * Math.cos(facing) - dz * Math.sin(facing);
        acc.sumY += pos.getY(i) - cy;
        acc.count++;
      }
      target.set(index, acc);
      byFace.set(face, target);
    });
    for (const [face, hebrew, radius] of [['roman', false, 0.78], ['hebrew', true, 0.9]] as const) {
      const actual = byFace.get(face)!;
      expect([...actual.keys()].sort((a, b) => a - b), face).toEqual(Array.from({ length: 12 }, (_, i) => i));
      const expected = jewishClockNumeralPositions(radius, hebrew);
      for (let i = 0; i < 12; i++) {
        const point = actual.get(i)!;
        expect(Math.hypot(point.sumX / point.count - expected[i][0], point.sumY / point.count - expected[i][1]),
          `${face}, číslice ${i === 0 ? 12 : i}`).toBeLessThan(0.25);
      }
    }
  });

  it('okapy a hřebeny sedí s výškami střech v IPR 3D (světové výšky)', () => {
    for (const [mass, x, z, y] of [
      [PINKAS.nave, 2, -4.2, 17.8], [PINKAS.wing, -6, 4, 17.9], [KLAUS.hall, 0, 2.6, 22], [KLAUS.west, -9.5, 0, 21],
      [MAISEL.nave, 0, -1.2, 24.8], [MAISEL.north, -12, -8.9, 17.6], [TOWN_HALL.main, -6.1, 12, 24.6], [TOWN_HALL.wing, -4.5, -6, 20.2],
      [TOWN_HALL.temple, 5, -14.4, 21.4], [TOWN_HALL.hall, 6, -4, 19.8],
    ] as const) expect(Math.abs(roofAt(mass, x, z) - y), `${x}, ${z}`).toBeLessThan(0.7);
  });

  it('každá hmota je shora zakrytá celá a stěny končí u krytiny', () => {
    for (const mass of [PINKAS, KLAUS, MAISEL, TOWN_HALL].flatMap((group) => Object.values(group) as Mass[])) {
      const area = (p: number[]) => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(a / 2); };
      const roof = facets(mass).reduce((sum, f) => sum + area(f.flatMap(([x, , z]) => [x, z])), 0);
      expect(roof).toBeCloseTo(area([...mass.p]), 1);
      for (const e of edges(mass)) for (const [t, y] of e.top) expect(roofAt(mass, e.a[0] + (e.b[0] - e.a[0]) * t / e.len, e.a[1] + (e.b[1] - e.a[1]) * t / e.len)).toBeCloseTo(y, 5);
    }
  });

  it('oba ciferníky mají vlastní pohyblivou hodinovou a minutovou ručičku', () => {
    const kit = new TowerKit();
    TOWER_MODELS.jewishTownHall(kit);
    const hands = new Map<string, number>();
    kit.group.traverse((object) => {
      if (!(object instanceof Group) || !object.userData.part) return;
      const mesh = object.children.find((child) => child instanceof Mesh) as Mesh | undefined;
      expect(mesh, String(object.userData.part)).toBeDefined();
      mesh!.geometry.computeBoundingBox();
      hands.set(object.userData.part, mesh!.geometry.boundingBox!.max.y - mesh!.geometry.boundingBox!.min.y);
    });
    for (const face of ['hebrew', 'roman']) {
      expect(hands.has(face + 'HourHand')).toBe(true);
      expect(hands.has(face + 'MinuteHand')).toBe(true);
      expect(hands.get(face + 'HourHand')!).toBeLessThan(hands.get(face + 'MinuteHand')!);
    }
  });

});
