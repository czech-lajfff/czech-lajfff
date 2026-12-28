// Předmět na svahu zůstane na místě, i když engine pod ním vymění síť země; pohne s ním až hráč.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { PhysicsProps } from '../../src/physics/PhysicsProps';
import { PlayerCar } from '../../src/physics/car/PlayerCar';
import { cityProbe } from '../../src/physics/car/cityProbe';
import { GRIP } from '../../src/physics/car/carModel';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { Collision } from '../../src/world/Collision';

/** svah 11° s nerovnostmi: sítě 3 m (okno) a 64/21 m (části) se na něm liší o centimetry až decimetry */
const heightAt = (x: number, z: number) => -x * 0.194 + Math.sin(x * 1.3) * 0.12 + Math.cos(z * 1.1) * 0.12;
const BIN = { x: 12, z: 3 };

async function city(home: boolean, bx = BIN.x, bz = BIN.z) {
  const collision = new Collision({ bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt, water: { pool: () => 0 }, isWater: () => false } as never, { walls: [], deckAt: () => null } as never);
  const player = { pos: new THREE.Vector3(0, heightAt(0, 0), 0), heading: 0, ragdollActive: false, mode: 'foot', fallVelocity: null, moveState: 'idle', avatar: { firstPerson: false } };
  const ctx = { scene: new THREE.Scene(), world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: () => {}, manifest: { tileSize: 500 } }, player, collision, simTime: 0, time: { hours: 12, today: { y: 2026, m: 6, d: 15, wd: 1 } }, camera: new THREE.PerspectiveCamera(), offerInteraction: () => {} } as unknown as GameCtx;
  const vehicles = { current: null as unknown, physicalCar: null as unknown, impact: () => {} };
  (ctx as unknown as { audio: unknown }).audio = { crash: () => {} };
  const physics = new PhysicsProps(ctx, vehicles as never);
  await physics.loadAfterFrame();
  const pos = new THREE.Vector3(bx, heightAt(bx, bz) + 0.5, bz), quat = new THREE.Quaternion();
  const bin = { kind: 'bin', spawnId: 'a', tile: '0,0', x: bx, z: bz, active: false, idle: 0, near: false, body: null, pos, quat, home: home ? { pos: pos.clone(), quat: quat.clone() } : null };
  const inner = physics as unknown as { byTile: Map<string, unknown[]>; props: unknown[]; city: { chunksEnabled: boolean } };
  inner.byTile.set('0,0', [bin]); inner.props.push(bin);
  const run = (seconds: number, swap = false) => { for (let i = 0; i < seconds * 60; i++) { if (swap && i % 120 === 0) inner.city.chunksEnabled = i % 240 === 0; physics.update(1 / 60, 4); } };
  const car = (x: number, z: number, speed = 0) => { const v = { kind: 'car', pos: new THREE.Vector3(x, heightAt(x, z), z), heading: Math.PI / 2, speed, spec: { radius: 1.1, water: false } }; vehicles.current = v; player.mode = 'vehicle'; player.pos.copy(v.pos); return v; };
  const moved = () => Math.hypot(bin.pos.x - bx, bin.pos.z - bz);
  return { bin, player, vehicles, physics, run, moved, car };
}

describe('předměty na svém místě', () => {
  it('výměna sítě země koš na svahu nepohne, bez pravidla ano', async () => {
    const kept = await city(true), loose = await city(false);
    kept.run(12, true); loose.run(12, true);
    expect(loose.moved()).toBeGreaterThan(0.05);
    expect(kept.moved()).toBeLessThan(1e-3); expect(kept.bin.quat.w).toBeCloseTo(1, 5); expect(kept.bin.home).not.toBeNull();
  });
  it('hráč do koše strčit může', async () => {
    const { bin, player, run, moved } = await city(true);
    run(2);
    for (let i = 0; i < 90; i++) { const x = BIN.x - 2 + i * 0.03; player.pos.set(x, heightAt(x, BIN.z), BIN.z); run(1 / 60); }
    expect(bin.home).toBeNull(); expect(moved()).toBeGreaterThan(0.2);
  });
  // místa na témže svahu: jestli výměna sítě koš převrátí, záleží na nerovnosti pod ním
  const SPOTS = [[12, 3], [9, -4], [14, 7], [6, 5], [11, -9], [16, 0], [8, 10], [13, -6]] as const;
  // každé místo a případ zvlášť: všech 24 v jednom testu je na vytíženém stroji přes 5 s výpočtu
  it.each(SPOTS.flatMap(([x, z]) => (['foot', 'parked', 'passing'] as const).map((who) => [who, x, z] as const)))('hráč ani auto poblíž koš při výměně sítě neuvolní (%s, %i;%i)', async (who, x, z) => {
    const c = await city(true, x, z);
    if (who === 'foot') { c.player.pos.set(x, heightAt(x, z + 1), z + 1); c.run(12, true); }
    else {
      const v = c.car(who === 'parked' ? x : x - 12, z + 2.6);
      if (who === 'parked') c.run(12, true);
      else for (let i = 0; i < 360; i++) { v.pos.x += 4 / 60; v.pos.y = heightAt(v.pos.x, v.pos.z); c.player.pos.copy(v.pos); c.run(1 / 60, i % 40 === 0); }
    }
    expect(c.bin.home).not.toBeNull(); expect(c.moved()).toBeLessThan(1e-3);
  });
  it.each([[5, 60], [14, 60], [30, 60], [14, 20], [50, 20]])('auto v rychlosti %i m/s při %i snímcích za sekundu do koše narazí', async (speed, fps) => {
    const c = await city(true), v = c.car(BIN.x - 8, BIN.z, speed); c.run(0.5);
    for (let t = 0; t < 16 / speed; t += 1 / fps) { v.pos.x += speed / fps; v.pos.y = heightAt(v.pos.x, v.pos.z); c.player.pos.copy(v.pos); c.physics.update(1 / fps, 4); }
    c.run(1); expect(c.bin.home).toBeNull(); expect(c.moved()).toBeGreaterThan(0.5);
  });
  it('auto s vlastní fyzikou do koše narazí, stojící ho nechá být', async () => {
    for (const speed of [0, 8]) {
      const c = await city(true), v = c.car(BIN.x - 6, BIN.z, speed); c.run(0.5);
      const probe = cityProbe((x, z, _h, out) => { out.y = heightAt(x, z); out.water = false; return out; }, () => GRIP.asphaltDry, () => v.pos.y);
      const car = new PlayerCar(c.physics.core, BODY_SPECS.estate, 0, probe, { x: v.pos.x, y: v.pos.y, z: v.pos.z, heading: v.heading, speed });
      c.vehicles.physicalCar = car; if (!speed) car.input.handbrake = true;
      let pose = { x: v.pos.x, y: v.pos.y, z: v.pos.z, heading: v.heading, speed };
      for (let i = 0; i < 120; i++) { const { to } = car.begin(pose); pose = car.settle(to, to, undefined); v.pos.set(pose.x, pose.y, pose.z); v.speed = pose.speed; c.player.pos.copy(v.pos); c.run(1 / 60, i % 40 === 0); }
      if (speed) { expect(c.bin.home).toBeNull(); expect(c.moved()).toBeGreaterThan(0.3); } else { expect(c.bin.home).not.toBeNull(); expect(c.moved()).toBeLessThan(1e-3); }
      car.dispose();
    }
  });
  it('rozjetý předmět strhne i sousední', async () => {
    const c = await city(true), inner = c.physics as unknown as { byTile: Map<string, unknown[]>; props: unknown[] };
    const x = BIN.x + 0.9, pos = new THREE.Vector3(x, heightAt(x, BIN.z) + 0.5, BIN.z), quat = new THREE.Quaternion();
    const next = { kind: 'bin', spawnId: 'b', tile: '0,0', x, z: BIN.z, active: false, idle: 0, near: false, body: null, pos, quat, home: { pos: pos.clone(), quat: quat.clone() } };
    inner.byTile.get('0,0')!.push(next); inner.props.push(next);
    const v = c.car(BIN.x - 8, BIN.z, 10); c.run(0.5);
    for (let i = 0; i < 50; i++) { v.pos.x += 1 / 6; v.pos.y = heightAt(v.pos.x, v.pos.z); c.player.pos.copy(v.pos); c.run(1 / 60); }
    expect(next.home).toBeNull(); expect(Math.hypot(pos.x - x, pos.z - BIN.z)).toBeGreaterThan(0.2);
  });
  it('na ledu nic svoje místo nedrží, ani předměty postavené až během náledí', async () => {
    const c = await city(true); c.physics.setGodPhysics(9.81, true);
    expect(c.bin.home).toBeNull();
    // dlaždice načtená za ledu a po jeho konci
    const tile = (tx: number) => ({ key: `${tx},0`, tx, tz: 0, rect: { minX: tx * 500, minZ: 0, maxX: tx * 500 + 500, maxZ: 500 }, data: { roads: [{ id: 1, p: new Float32Array([tx * 500 + 5, 200, tx * 500 + 480, 200]), w: 8, t: 'residential' }], pois: [], areas: [], furn: undefined } });
    const added = (tx: number) => { const inner = c.physics as unknown as { addTile(t: unknown): void; props: { kind: string; tile: string; home: unknown }[] }; inner.addTile(tile(tx)); return inner.props.filter((p) => p.tile === `${tx},0`); };
    const icy = added(0); expect(icy.length).toBeGreaterThan(0);
    expect(icy.every((p) => p.home === null)).toBe(true);
    c.physics.setGodPhysics(9.81, false);
    const dry = added(1).filter((p) => p.kind === 'bin'); expect(dry.length).toBeGreaterThan(0);
    expect(dry.every((p) => p.home !== null)).toBe(true);
  });
  it('za hry se nová dlaždice rozmístí po krocích a stejně jako naráz', async () => {
    const tile = { key: '1,0', tx: 1, tz: 0, rect: { minX: 500, minZ: 0, maxX: 1000, maxZ: 500 }, data: { roads: [{ id: 1, p: new Float32Array([505, 200, 980, 200]), w: 8, t: 'residential' }], pois: [], areas: [], furn: undefined } };
    type Inner = { addTile(t: unknown): void; removeTile(t: unknown): void; props: { tile: string; spawnId: string; x: number; z: number }[]; placing: unknown[] };
    const placed = (i: Inner) => i.props.filter((p) => p.tile === '1,0').map((p) => [p.spawnId, p.x, p.z]);
    const now = await city(true), atOnce = now.physics as unknown as Inner;
    atOnce.addTile(tile);
    expect(placed(atOnce).length).toBeGreaterThan(3);
    const later = await city(true), stepped = later.physics as unknown as Inner;
    later.run(1 / 60);
    stepped.addTile(tile);
    expect(placed(stepped)).toEqual([]);
    let frames = 0;
    for (; stepped.placing.length && frames < 200; frames++) later.physics.update(1 / 60, 0);
    expect(frames).toBeGreaterThan(5); // bez rozpočtu jeden krok za snímek
    expect(placed(stepped)).toEqual(placed(atOnce));
    // dlaždice, která zmizí dřív, než se rozmístí, po sobě nic nenechá
    stepped.removeTile(tile); stepped.addTile(tile); later.physics.update(1 / 60, 0); later.physics.update(1 / 60, 0); stepped.removeTile(tile);
    expect([placed(stepped), stepped.placing.length]).toEqual([[], 0]);
    stepped.addTile(tile); for (let i = 0; i < 200; i++) later.physics.update(1 / 60, 0);
    expect(placed(stepped)).toEqual(placed(atOnce));
    // ze dvou čekajících dlaždic přijde první ta u hráče
    const far = { ...tile, key: '4,0', tx: 4, rect: { minX: 2000, minZ: 0, maxX: 2500, maxZ: 500 }, data: { ...tile.data, roads: [{ id: 2, p: new Float32Array([2005, 200, 2480, 200]), w: 8, t: 'residential' }] } };
    stepped.removeTile(tile); stepped.addTile(far); stepped.addTile(tile);
    later.physics.update(1 / 60, 0); later.physics.update(1 / 60, 0);
    expect(placed(stepped).length).toBeGreaterThan(0);
    expect(stepped.props.some((p) => p.tile === '4,0')).toBe(false);
  });
  it('mobiliář přidaný po načtení dlaždice nezmění, které předměty vzniknou', async () => {
    const tile = { key: '1,0', tx: 1, tz: 0, rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, data: { roads: [{ id: 1, p: new Float32Array([5, 200, 480, 200]), w: 8, t: 'residential' }], pois: [], areas: [], furn: undefined } };
    type Inner = { addTile(t: unknown): void; props: { tile: string; spawnId: string; x: number; z: number }[]; placing: unknown[]; ctx: GameCtx };
    const placed = (i: Inner) => i.props.filter((p) => p.tile === '1,0').map((p) => [p.spawnId, p.x, p.z]);
    const probe = (await city(true)).physics as unknown as Inner; probe.addTile(tile);
    const run = async (stepped: boolean) => {
      const c = await city(true), i = c.physics as unknown as Inner;
      if (stepped) c.run(1 / 60);
      i.addTile(tile);
      // jako lavička téže dlaždice: její posluchač běží až po fyzice; hrana těsně vedle každého předmětu
      i.ctx.collision.addSegs('1,0', probe.props.filter((p) => p.tile === '1,0').map((q) => ({ ax: q.x - 0.3, az: q.z + 0.1, bx: q.x + 0.3, bz: q.z + 0.1, base: -1000, top: 1000, id: -1 })));
      for (let k = 0; k < 300 && i.placing.length; k++) c.physics.update(1 / 60, 0);
      return placed(i);
    };
    expect(await run(true)).toEqual(await run(false));
  });
});
