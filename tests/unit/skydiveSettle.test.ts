import { preparedTest } from '../lib/preparedTest';
import { inStages } from '../lib/inStages';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { Avatar } from '../../src/player/Avatar';
import { PACK_AT, PACK_TIMES } from '../../src/sports/chutePacking';
import { LAID } from '../../src/sports/parachuteMesh';
import { Skydive } from '../../src/sports/Skydive';

/** skokan těsně po dosednutí na rovinu */
function landed(tandem = false) {
  const avatar = new Avatar({}), scene = new THREE.Scene(), pos = new THREE.Vector3(0, 200, 0);
  const keys = new Set<string>(); let offer: { label: string; action(): void } | null = null;
  const ctx = {
    offerInteraction(o: { label: string; action(): void }) { offer = o; }, input: { axis: (a: string, b: string) => +keys.has(b) - +keys.has(a), isDown: (k: string) => keys.has(k) },
    scene, outdoors: true, hud: { setMission() {}, notify() {} }, rig: { setMode() {}, snap() {}, target: new THREE.Vector3() }, collision: { groundAt: () => ({ y: 200 }) },
    player: { avatar, pos, heading: 0, lead: null as { yaw: number; pace: number } | null, workPose: null as string | null, mode: 'skydive', speed: 0, swimming: false, onGround: false, godMode: true, spawn() { avatar.root.position.copy(pos); } },
  };
  const jump = new Skydive(ctx as unknown as GameCtx), inner = jump as unknown as { state: object; tandem: boolean; finish(outcome: string): void };
  inner.tandem = tandem;
  inner.state = { x: 0, y: 200, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, elapsed: 60, openFor: 40 };
  inner.finish('ground');
  /** chůzi vede `lead` stejně jako v Player.ts */
  const run = (s: number) => {
    for (let t = 0; t < s; t += 1 / 30) {
      const l = ctx.player.lead; offer = null;
      if (l?.pace) { pos.x += Math.sin(l.yaw) * l.pace / 30; pos.z += Math.cos(l.yaw) * l.pace / 30; ctx.player.heading = l.yaw; avatar.root.position.copy(pos); }
      jump.settle(1 / 30);
    }
  };
  return { ctx, jump, run, keys, helmet: () => !!avatar.root.getObjectByName('kayak-helmet')?.visible, offer: () => offer, sack: () => !!scene.getObjectByName('parachute-sack')?.visible, worn: () => { let n = 0; avatar.root.traverse((o) => { if (o.name === 'body-gear') n++; }); return n > 0; }, chute: () => !!scene.getObjectByName('parachute')?.visible };
}

/** středy poutek řidiček ve světě */
const toggles = (scene: THREE.Scene) => {
  const mesh = scene.getObjectByName('parachute') as THREE.Mesh, at = mesh.geometry.getAttribute('position'), col = mesh.geometry.getAttribute('color'), wide = mesh.geometry.getAttribute('aLine'), grip = new THREE.Color(0xf49b2b), out = [new THREE.Vector3(), new THREE.Vector3()], n = [0, 0];
  mesh.updateMatrixWorld(true);
  for (let i = 0; i < at.count; i++) if (Math.abs(wide.getW(i)) > 0.01 && Math.abs(col.getX(i) - grip.r) < 1e-3) { const side = at.getX(i) > 0 ? 0 : 1; out[side].add(new THREE.Vector3().fromBufferAttribute(at, i)); n[side]++; }
  return out.map((v, i) => v.divideScalar(n[i]).applyMatrix4(mesh.matrixWorld));
};

// Původní časový krok i součet desetinných kroků jako v run(s).
function* pack(j: ReturnType<typeof landed>, seconds: number, halves = false) {
  let t = 0;
  const count = halves ? 8 : 4;
  for (let part = 1; part <= count; part++) {
    const end = seconds * (part / count);
    for (; t < end; t += 1 / 30) j.run(1 / 30);
    if (end !== seconds) yield;
  }
}

describe('po dosednutí seskoku', () => {
  inStages('přilbu sundá před zvednutím vaku a má ji připnutou na batohu, vak se do něj stáhne plynule', 4, function* () {
    const j = landed(), { avatar } = j.ctx.player, scene = j.ctx.scene; j.run(6);
    scene.add(avatar.root);
    j.offer()!.action(); yield* pack(j, PACK_TIMES.closed + 4, true);
    const box = (name: string) => new THREE.Box3().setFromObject(scene.getObjectByName(name)!, true), mid = new THREE.Vector3(), size = new THREE.Vector3(), last = new THREE.Vector3(), big = new THREE.Vector3();
    let seen = 0, morph = 0;
    for (let i = 0; i < 400 && j.chute() !== null && j.ctx.player.workPose !== null || i < 5; i++) {
      j.run(1 / 30); avatar.animate(1 / 30, 0, (j.ctx.player.workPose ?? 'ground') as 'tool'); scene.updateMatrixWorld(true);
      if (scene.getObjectByName('carried-helmet')) {
        box('carried-helmet').getCenter(mid);
        if (seen++) expect(mid.distanceTo(last), `přilba, snímek ${i}`).toBeLessThan(0.12);
        last.copy(mid); expect(j.helmet()).toBe(false);
      }
      if (j.sack()) { box('parachute-sack').getSize(size); if (morph++) expect(size.distanceTo(big)).toBeLessThan(0.09); big.copy(size); }
    }
    expect(seen).toBeGreaterThan(100); expect(j.sack()).toBe(false);
    // vak těsně před výměnou za batoh měl jeho rozměry
    const gear = avatar.root.getObjectByName('body-gear') as THREE.SkinnedMesh, chest = avatar.bones[2];
    expect(big.x).toBeCloseTo(0.36 * avatar.dims.height / 1.75, 1);
    let p: THREE.Object3D | null = scene.getObjectByName('carried-helmet')!; while (p && p !== chest) p = p.parent;
    expect(p).toBe(chest); expect(gear).toBeTruthy();
    const back = avatar.root.worldToLocal(box('carried-helmet').getCenter(mid)); expect(back.z).toBeLessThan(-0.3); expect(back.y).toBeGreaterThan(1);
    j.ctx.outdoors = false; j.run(0.1); expect(scene.getObjectByName('carried-helmet')).toBeUndefined();
  }, { halves: true });

  it('drží poutka řidiček stažená u boků, dokud neodepne postroj nebo nevykročí', () => {
    const j = landed(), a = j.ctx.player.avatar;
    const gaps = () => { for (let i = 0; i < 30; i++) a.animate(0.05, 0, 'tool'); a.root.updateMatrixWorld(true); return toggles(j.ctx.scene).map((v, side) => v.distanceTo(a.palmPoint(side as 0 | 1))); };
    j.run(1.5);
    expect(j.ctx.player.workPose).toBe('tool');
    for (const g of gaps()) expect(g).toBeLessThan(0.03);
    for (const v of toggles(j.ctx.scene)) expect(v.y - 200).toBeLessThan(a.dims.beltY * a.scale + 0.15);
    j.run(2.5); expect(j.ctx.player.workPose).toBeNull();
    j.run(1); for (const v of toggles(j.ctx.scene)) expect(v.y - 200).toBeLessThan(0.3);
    const walks = landed(); walks.run(1); walks.ctx.player.speed = 1.2; walks.run(0.1); expect(walks.ctx.player.workPose).toBeNull();
    // cestující tandemu poutka nedrží a šňůry spadnou hned
    const rider = landed(true); rider.run(0.5); expect(rider.ctx.player.workPose).toBe('sitSupport'); rider.run(1.5); for (const v of toggles(rider.ctx.scene)) expect(v.y - 200).toBeLessThan(0.3);
  });
  it('skokan postroj za chvíli odepne, vrchlík zůstane ležet a zmizí, až odejde', () => {
    const j = landed();
    expect([j.worn(), j.chute()]).toEqual([true, true]);
    j.run(3); expect(j.worn()).toBe(true);
    j.run(1); expect([j.worn(), j.chute()]).toEqual([false, true]);
    expect(j.helmet()).toBe(true); j.ctx.player.mode = 'vehicle'; j.run(0.1); expect(j.helmet()).toBe(false); j.ctx.player.mode = 'foot'; j.run(0.1); expect(j.helmet()).toBe(true);
    j.run(20); expect(j.chute()).toBe(true);
    j.ctx.player.pos.x = LAID.away + 1; j.run(0.03); expect(j.chute()).toBe(false);
  });

  inStages('skokan dojde k látce, vkleče ji shrne do vaku a odnese ho na zádech', 5, function* () {
    const j = landed(), p = j.ctx.player;
    j.run(1); expect(j.offer()).toBeNull();
    j.run(3.5); expect(j.offer()?.label).toBe('Sbalit padák');
    j.offer()!.action(); j.run(4);
    expect(p.pos.z).toBeCloseTo(PACK_AT, 0); expect(p.workPose).toBe('kneel'); expect(Math.abs(Math.cos(p.heading) + 1)).toBeLessThan(0.02);
    yield* pack(j, PACK_TIMES.bag, true); expect([j.chute(), j.sack()]).toEqual([true, true]);
    yield;
    j.run(PACK_TIMES.done - PACK_TIMES.bag + 1);
    expect([j.chute(), j.sack(), j.worn(), p.workPose, p.lead]).toEqual([false, false, true, null, null]);
    yield;
    j.run(5); expect(j.worn()).toBe(true); expect(j.offer()).toBeNull();
    p.mode = 'vehicle'; j.run(0.05); expect(j.worn()).toBe(false);
  }, { halves: true });

  preparedTest('pohyb balení přeruší, shrnutá látka zůstane a jde pokračovat, nebo odejít', 2, function* () {
    const j = landed(), p = j.ctx.player;
    j.run(4.5); j.offer()!.action(); j.run(10);
    yield;
    j.run(10);
    yield;
    expect(j.offer()?.label).toBe('Přestat balit');
    j.keys.add('KeyW'); j.run(0.05); expect([p.workPose, p.lead, j.chute()]).toEqual([null, null, true]);
    j.keys.clear(); j.run(0.05); expect(j.offer()?.label).toBe('Dobalit padák');
    j.offer()!.action(); j.run(1); j.offer()!.action(); j.run(0.05); expect(p.workPose).toBeNull();
    p.pos.x += LAID.away + 3; j.run(0.05); expect(j.chute()).toBe(false);
  });

  inStages('přerušené zvedání nechá vak ležet na zemi', 4, function* () {
    const j = landed(), p = j.ctx.player, bag = () => j.ctx.scene.getObjectByName('parachute-sack')!;
    j.run(4.5); j.offer()!.action();
    let i = 0;
    for (const end of [300, 600, 900, 1200, 1500, 1800, 2100, 4000]) {
      for (; i < end && !(j.sack() && bag().position.y > 200.3); i++) j.run(1 / 30);
      if (end !== 4000) yield;
    }
    expect(bag().position.y).toBeGreaterThan(200.3);
    p.swimming = true; j.run(0.05);
    expect(j.sack()).toBe(true); expect(bag().position.y).toBeCloseTo(200, 2);
  }, { halves: true });

  inStages('instruktor po tandemu nezmizí: odepne cestujícího, vrchlík sbalí sám a odchází až po hráči', 4, function* () {
    const j = landed(true), scene = j.ctx.scene, inner = j.jump as unknown as { instructor: { avatar: Avatar } | null }, pilot = inner.instructor!.avatar, before = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], v = new THREE.Vector3();
    const chest = () => pilot.bones[2].getWorldPosition(v), start = pilot.root.position.clone();
    expect(pilot.root.parent).toBe(scene); expect(start.z).toBeLessThan(-0.15); expect(start.z).toBeGreaterThan(-0.4);
    // poutka drží instruktor
    j.run(0.6); scene.updateMatrixWorld(true);
    toggles(scene).forEach((at, side) => expect(at.distanceTo(pilot.palmPoint(side as 0 | 1))).toBeLessThan(0.05));
    expect(pilot.root.position.y).toBeCloseTo(200, 3); expect(j.worn()).toBe(true);
    let bag = 0, last = 0;
    let i = 0;
    for (const end of [10, 20, 30, 40, 50, 60, 75, 95]) {
      for (; i < 30 * end && (j.chute() || j.sack() || i < 40); i++) {
        j.run(1 / 30); scene.updateMatrixWorld(true);
        const now = [pilot.palmPoint(0).clone(), pilot.palmPoint(1).clone(), chest().clone()];
        if (i) now.forEach((at, k) => expect(at.distanceTo(before[k]), `skok ${k} v čase ${(i / 30).toFixed(2)}`).toBeLessThan(k === 2 ? 0.12 : 0.24));
        now.forEach((at, k) => before[k].copy(at));
        expect(j.offer()).toBeNull(); if (i > 90) expect(j.ctx.player.workPose).toBeNull();
        if (j.sack()) { bag++; last = i / 30; }
        if (i === 40) { expect(j.ctx.player.workPose).toBe('sitSupport'); expect(pilot.bones[0].getWorldPosition(v).y).toBeLessThan(200.3); }
        if (i === 90) expect(j.worn()).toBe(false);
      }
      if (end !== 95) yield;
    }
    expect(bag).toBeGreaterThan(100); expect(last).toBeLessThan(90); expect([j.chute(), j.sack()]).toEqual([false, false]);
    expect(pilot.root.parent).toBe(scene); expect(pilot.root.getObjectByName('body-gear')).toBeTruthy();
    j.run(5); expect(pilot.root.parent).toBe(scene); expect(j.helmet()).toBe(false);
    j.ctx.player.pos.x = LAID.away + 1; j.run(0.05); expect(pilot.root.parent).toBeNull(); expect(inner.instructor).toBeNull();
    // přesune-li se hráč pryč ještě vsedě, nezůstane sedět
    const moved = landed(true); moved.run(1); expect(moved.ctx.player.workPose).toBe('sitSupport'); moved.ctx.player.pos.x = LAID.away + 1; moved.run(1); expect([moved.ctx.player.workPose, moved.chute()]).toEqual([null, false]);
    // odejde-li hráč dřív, zmizí instruktor i s vrchlíkem; dovnitř s ním nejde
    const away = landed(true); away.run(4); away.ctx.player.pos.x = LAID.away + 1; away.run(0.05); expect([away.chute(), away.ctx.scene.getObjectByName('avatar')]).toEqual([false, undefined]);
    const inside = landed(true); inside.run(1); inside.ctx.outdoors = false; inside.run(0.05); expect([inside.chute(), inside.ctx.scene.getObjectByName('avatar')]).toEqual([false, undefined]);
  }, { halves: true });

  it('do interiéru si postroj nevezme, ve vozidle ho odepne hned', () => {
    const inside = landed(); inside.run(1); inside.ctx.outdoors = false; inside.run(0.03);
    expect([inside.worn(), inside.chute()]).toEqual([false, false]);
    const car = landed(); car.run(1); car.ctx.player.mode = 'vehicle'; car.run(0.03);
    expect([car.worn(), car.chute()]).toEqual([false, true]);
  });

  it('smyčka hry ho volá i v interiéru a v metru', () => {
    const game = readFileSync('src/core/Game.ts', 'utf8'), call = game.indexOf('\n    this.vehicles.skydive.settle(dt, '), city = game.indexOf('\n    if (!inInterior && !inMetro) {\n      this.vehicles.update(');
    expect(call).toBeGreaterThan(0); // odsazení na úrovni těla smyčky = mimo podmínku
    expect(city).toBeGreaterThan(call);
    expect(readFileSync('src/vehicles/Vehicles.ts', 'utf8')).not.toContain('skydive.settle(');
  });

  inStages('přilbu má od nástupu do letadla až do sbalení padáku', 4, function* () {
    const j = landed(), p = j.ctx.player;
    j.run(5); expect([j.worn(), j.helmet()]).toEqual([false, true]);
    j.offer()!.action(); yield* pack(j, PACK_TIMES.done + 6, true); expect([j.worn(), j.helmet()]).toEqual([true, false]);
    p.mode = 'vehicle'; Object.assign(j.ctx, { gameMode: 'sports' });
    j.run(0.1); expect(j.helmet()).toBe(false); // jiné vozidlo
    j.jump.settle(0.03, true); expect(j.helmet()).toBe(true);
    j.jump.settle(0.03, false); expect(j.helmet()).toBe(false); // vystoupil
    const away = landed(); away.run(5); away.ctx.player.pos.x = LAID.away + 1; away.run(0.03);
    expect([away.chute(), away.helmet()]).toEqual([false, false]);
  }, { halves: true });
});
