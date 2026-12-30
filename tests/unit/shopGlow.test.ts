// Záře výloh na chodníku: podle otevřených provozoven, v Ultra se skutečnými hodinami a jinde s nejbližšími z šestnácti.
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { WorldManifest } from '../../src/data/types';
import { ultraMode } from '../../src/render/ultraMode';
import { Buildings } from '../../src/world/Buildings';
import { lampUniforms, type LampMap, type ShopFront } from '../../src/world/lampLight';
import type { Collision } from '../../src/world/Collision';

vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceArrays: async () => ({ a: new THREE.DataArrayTexture(), b: new THREE.DataArrayTexture() }) }));
vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ids: [], codes: [] }), { status: 200 }));

const front: ShopFront = { ax: 0, az: 0, bx: 20, bz: 0, nx: 0, nz: 1 }, wednesday = { y: 2026, m: 11, d: 11, wd: 3 };
afterEach(() => ultraMode.set(false));

describe('záře výloh na chodníku', () => {
  it('Ultra svítí jen u otevřených a seznam se mění po šesti minutách, po vypnutí platí zase kód výlohy', async () => {
    const b = new Buildings({ tileSize: 500 } as WorldManifest);
    b.addTile('0,0', 0, 0, [], null, [{ id: 1, x: 3, z: -2, k: 'shop' }, { id: 2, x: 17, z: -2, k: 'bar' }], [front]);
    expect(b.shopGlow).toBeNull();
    b.setShopTime(20, wednesday);
    // bez Ultra: první pole obchod (doba 0), zbytek bar (doba 12)
    const simple = b.shopGlow!, coded = { ...front, rooms: 12 * 16 };
    expect(simple.open(coded)).toHaveLength(1);
    expect(simple.open(coded)[0].ax).toBeGreaterThan(2);
    b.setShopTime(20.5, wednesday);
    expect(b.shopGlow).not.toBe(simple);
    b.setShopTime(20.6, wednesday);
    b.setShopTime(20, wednesday);
    ultraMode.set(true);
    await ultraMode.settled();
    await vi.waitFor(() => { b.setShopTime(20, wednesday); expect(b.shopGlow!.key).toMatch(/\|/); });
    const evening = b.shopGlow!, lit = evening.open(front);
    // obchod má v osm zavřeno, bar otevřeno
    expect(lit).toHaveLength(1);
    expect(lit[0].ax).toBeGreaterThan(5);
    expect(lit[0].bx).toBeCloseTo(20);
    b.setShopTime(20.05, wednesday);
    expect(b.shopGlow).toBe(evening);
    b.setShopTime(17, wednesday);
    expect(b.shopGlow).not.toBe(evening);
    expect(b.shopGlow!.open(front)).toHaveLength(1);
    expect(b.shopGlow!.open(front)[0].ax).toBe(0);
    ultraMode.set(false);
    b.setShopTime(17, wednesday);
    expect(b.shopGlow!.key).toMatch(/^bity /);
  });

  it('mapa světla se překreslí jen při změně otevřených a bez Ultra dostane původní průčelí', () => {
    const lamps = new StreetLamps({} as Collision), invalidate = vi.spyOn(lamps.light, 'invalidate');
    let drawn: ShopFront[] = [];
    vi.spyOn(lamps.light, 'update').mockImplementation(((...[, , , shops]: Parameters<LampMap['update']>) => { drawn = shops(0, 0, 100); return false; }));
    lamps.addChunk('0,0', [], [], [front]);
    invalidate.mockClear();
    lamps.on.value = 1;
    const draw = () => lamps.updateLight({} as THREE.WebGLRenderer, new THREE.Vector3(), true, 0);
    lamps.setShopLight(0.12, null); draw();
    expect(drawn).toEqual([front]);
    expect(drawn[0]).toBe(front);
    expect(lampUniforms.uLampK.value.y).toBeCloseTo(0.12);
    expect(invalidate).not.toHaveBeenCalled();
    const glow = { open: () => [] };
    lamps.setShopLight(0.12, glow); lamps.setShopLight(0.12, glow);
    expect(invalidate).toHaveBeenCalledTimes(1);
    draw();
    // jiný čas, ale stejné otevřené provozovny: mapa zůstane; teprve skutečná změna ji překreslí
    lamps.setShopLight(0.12, { open: () => [] });
    expect(invalidate).toHaveBeenCalledTimes(1);
    draw();
    expect(drawn).toEqual([]);
    lamps.setShopLight(0.12, { open: (f) => [f] });
    expect(invalidate).toHaveBeenCalledTimes(2);
    lamps.setShopLight(0.12, { open: (f) => [{ ...f, bx: 10 }] });
    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(lampUniforms.uLampK.value.y).toBeCloseTo(0.55);
  });
});
