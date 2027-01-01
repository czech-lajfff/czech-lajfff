import { describe, expect, it } from 'vitest';
import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { GameCtx } from '../../src/core/ctx';
import type { LoadedTile } from '../../src/world/WorldStream';
import { Polyline } from '../../src/core/util';
import { ultraMode } from '../../src/render/ultraMode';
import { TramOverhead } from '../../src/transit/tramOverhead';
import supports from '../../src/transit/tramSupports.json';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';

// Dvě rovnoběžné koleje, jedna v tunelu a most nad svahem. Samostatná dlaždice bez kotev.
function fixture() {
  const unload: ((t: LoadedTile) => void)[] = [];
  const tile = {
    key: '100,0', tx: 100, tz: 0,
    data: { rails: [
      { t: 'tram', p: [50001, 0, 50001, 20] },
      { t: 'tram', p: [50004, 0, 50004, 20], bridge: 1 },
      { t: 'tram', p: [50008, 0, 50008, 20], tunnel: 1 },
    ] },
  } as unknown as LoadedTile;
  const ctx = {
    terrain: { heightAt: (_x: number, z: number) => z / 10 },
    collision: { groundAt: () => ({ y: 8 }) },
    world: { onTileLoaded: [], onTileUnloaded: unload, forEachTile: (f: (t: LoadedTile) => void) => f(tile), tilesNear: () => [tile] },
  } as unknown as GameCtx;
  return { oh: new TramOverhead(ctx), unload: () => unload.forEach(f => f(tile)) };
}

describe('tramvajové vedení po kolejích OSM', () => {
  it('jeden drát na kolej, výška podle svahu a mostu, v tunelu nic', () => {
    const { oh } = fixture();
    oh.update(new Vector3(50001, 2, 10));
    const g = oh.wire.geometry, p = g.getAttribute('position');
    expect(g.drawRange.count).toBe(8); // dvě úsečky na každou kolej v jedné dávce čar
    for (let i = 0; i < g.drawRange.count; i++) {
      const x = p.getX(i);
      expect([50001, 50004]).toContain(x);
      expect(p.getY(i)).toBeCloseTo(CONTACT_HEIGHT + (x === 50004 ? 8 : p.getZ(i) / 10), 4);
    }
    // osa pod vozem vede po koleji ve výšce vozu: na mostě 8 m, pod ním 1 m
    const track = new Polyline([50003.2, 0, 50003.2, 20]);
    for (const [y, x] of [[8, 50004], [1, 50001]]) {
      const axis = oh.trackAxis({}, track, 10, 7.1, new Vector3(50003.2, y, 10), 0);
      expect(axis.y).toBeCloseTo(y, 6);
      for (const z of [-3.2, 0, 3.2]) { expect(axis.at(z).x).toBeCloseTo(x, 6); expect(axis.at(z).z).toBeCloseTo(10 + z, 6); }
    }
  });

  it('průlet 150 m bez dávky a po uvolnění dlaždice bez drátů', () => {
    const { oh, unload } = fixture();
    oh.update(new Vector3(50001, 152, 10)); expect(oh.group.visible).toBe(false);
    oh.update(new Vector3(50001, 2, 10)); expect(oh.wire.visible).toBe(true);
    unload(); oh.update(new Vector3(50001, 2, 10)); expect(oh.wire.visible).toBe(false);
  });

  it('stojící vůz přebírá polohu, dokud se nepohne, nedokončí přechod nebo se nezmění koleje', () => {
    const { oh, unload } = fixture(), track = new Polyline([50003.2, 0, 50003.2, 20]), car = {}, at = new Vector3(50003.2, 8, 10);
    const seat = (s: number, to = track) => { oh.trackAxis(car, to, s, 7.1, at, 0); };
    oh.update(new Vector3(50001, 2, 10));
    expect(oh.still(car, track, 10, at)).toBe(false);
    seat(10);
    expect(oh.still(car, track, 10, at)).toBe(true);
    expect(oh.still(car, track, 10.1, at)).toBe(false);
    expect(oh.still(car, new Polyline([50003.2, 0, 50003.2, 20]), 10, at)).toBe(false);
    unload(); oh.update(new Vector3(50001, 2, 10));
    expect(oh.still(car, track, 10, at)).toBe(false);
  });

  it('stožár u lampy stojí na jejím místě, lampa se nehne', () => {
    const mounts = supports as Record<string, number[]>, key = Object.keys(mounts).find((k) => !(mounts[k][8] & 1))!, [tx, tz] = key.split(',').map(Number), m = mounts[key];
    const tile = { key, tx, tz, data: { rails: [] } } as unknown as LoadedTile;
    const ctx = {
      terrain: { heightAt: () => 0 }, collision: { groundAt: () => ({ y: 0 }) },
      world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: LoadedTile) => void) => f(tile), tilesNear: () => [tile] },
    } as unknown as GameCtx;
    const oh = new TramOverhead(ctx), x = tx * 500 + m[4] / 10, z = tz * 500 + m[5] / 10, cam = new Vector3(x, 2, z), at = new Matrix4(), p = new Vector3();
    const poles = oh.group.getObjectByName('tram-wire-supports') as InstancedMesh;
    const stands = (px: number, pz: number) => Array.from({ length: poles.count }, (_, i) => { poles.getMatrixAt(i, at); p.setFromMatrixPosition(at); return Math.hypot(p.x - px, p.z - pz) < 0.01; }).some(Boolean);
    oh.update(cam); expect(stands(x, z)).toBe(true);
    const lamps = { revision: 1, mastLamp: (ax: number, _y: number, az: number) => Math.hypot(ax - x, az - z) < 0.01 ? { x: x + 1.2, z: z - 0.7 } : null };
    oh.lamps = lamps;
    // nová lampa vedení přestaví i bez pohybu kamery
    oh.update(cam); expect(stands(x + 1.2, z - 0.7)).toBe(true); expect(stands(x, z)).toBe(false);
    // v Ultra přibude na každém společném sloupu manžeta ze tří kusů, přepnutí se projeví hned a jde vrátit
    const plain = poles.count;
    ultraMode.set(true); oh.update(cam); expect(poles.count).toBeGreaterThan(plain); expect((poles.count - plain) % 3).toBe(0);
    ultraMode.set(false); oh.update(cam); expect(poles.count).toBe(plain);
  });
});

it('patky příčníku na Klárově sahají na obě strany podchodu, závěs zůstává nahoře', () => {
  const tile = { key: '-2,-1', tx: -2, tz: -1, data: { rails: [] } } as unknown as LoadedTile;
  const ground = (_x: number, z: number) => z < -250 ? 3 : 1;
  const ctx = {
    terrain: { heightAt: ground, drawnHeightAt: ground }, collision: { groundAt: () => ({ y: 3.26 }) },
    world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: LoadedTile) => void) => f(tile), tilesNear: () => [tile] },
  } as unknown as GameCtx;
  const oh = new TramOverhead(ctx);
  oh.update(new Vector3(-701, 2, -253));
  const poles = oh.group.getObjectByName('tram-wire-supports') as InstancedMesh;
  const matrix = new Matrix4();
  for (const [x, z] of [[-700.6, -262.8], [-706.8, -244]]) {
    let found = false;
    for (let i = 0; i < poles.count; i++) {
      poles.getMatrixAt(i, matrix);
      const m = matrix.elements;
      if (Math.hypot(m[12] - x, m[14] - z) > 0.01 || m[5] < 3) continue;
      expect(m[13] - m[5] / 2).toBeLessThanOrEqual(ground(x,z));
      expect(m[13] + m[5] / 2).toBeCloseTo(3.26 + CONTACT_HEIGHT + 1.15, 3);
      found = true;
    }
    expect(found).toBe(true);
  }
});

  it('stožár přisazený k lampě pod mostem okruhu končí u spodního líce desky', () => {
    const mounts = supports as Record<string, number[]>, key = Object.keys(mounts).find((k) => !(mounts[k][8] & 1))!, [tx, tz] = key.split(',').map(Number), m = mounts[key];
    const tile = { key, tx, tz, data: { rails: [] } } as unknown as LoadedTile;
    const x = tx * 500 + m[4] / 10, z = tz * 500 + m[5] / 10, lx = x + 1.2, lz = z - 0.7;
    // deska začíná až u lampy: na původním místě stožáru není
    let slab: { id: number; y: number } = { id: 95598759, y: 6.5 };
    const ctx = {
      terrain: { heightAt: () => 0 },
      collision: { groundAt: () => ({ y: 0 }), bridges: { deckAt: (px: number, pz: number, _max: unknown, id?: number) => id === slab.id && Math.hypot(px - lx, pz - lz) < 0.5 ? slab.y : null } },
      world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: LoadedTile) => void) => f(tile), tilesNear: () => [tile] },
    } as unknown as GameCtx;
    const oh = new TramOverhead(ctx), cam = new Vector3(x, 2, z), at = new Matrix4(), p = new Vector3(), scale = new Vector3(), q = new Quaternion();
    oh.lamps = { revision: 1, mastLamp: (ax: number, _y: number, az: number) => Math.hypot(ax - x, az - z) < 0.01 ? { x: lx, z: lz } : null };
    const poles = oh.group.getObjectByName('tram-wire-supports') as InstancedMesh;
    const top = () => {
      for (let i = 0; i < poles.count; i++) {
        poles.getMatrixAt(i, at); at.decompose(p, q, scale);
        if (Math.hypot(p.x - lx, p.z - lz) < 0.01 && scale.y > 2) return p.y + scale.y / 2;
      }
      return NaN;
    };
    // špička původně nad spodním lícem i nad deskou, pata pod ní: 95598759 má desku 1,4 m, 4700780 1 m, 1331094278 0,5 m
    for (const [id, y, soffit] of [[95598759, 6.5, 5.1], [95598759, 5.9, 4.5], [4700780, 6.5, 5.5], [1331094278, 6.5, 6], [95598759, 8.15, 6.75]] as const) {
      slab = { id, y };
      oh.lamps = { revision: oh.lamps!.revision + 1, mastLamp: oh.lamps!.mastLamp };
      oh.update(cam);
      expect(top(), `${id} ${y}`).toBeCloseTo(Math.min(soffit, CONTACT_HEIGHT + 1.15), 3);
      // ani v Ultra nesmí do desky zasáhnout žádný díl u stožáru (objímka končí 0,2 m nad ním)
      ultraMode.set(true); oh.update(cam);
      for (let i = 0; i < poles.count; i++) {
        poles.getMatrixAt(i, at); at.decompose(p, q, scale);
        // svislé díly (osa nahoru) i šikmá ramena: nejvyšší bod kteréhokoli dílu u stožáru
        const up = new Vector3(0, 1, 0).applyQuaternion(q), high = p.y + Math.abs(up.y) * scale.y / 2;
        const reach = Math.abs(up.x * scale.y / 2), reachZ = Math.abs(up.z * scale.y / 2);
        if (Math.hypot(Math.max(0, Math.abs(p.x - lx) - reach), Math.max(0, Math.abs(p.z - lz) - reachZ)) < 0.01) expect(high, `ultra ${id} ${y}`).toBeLessThanOrEqual(soffit + 1e-3);
      }
      ultraMode.set(false);
    }
  });
