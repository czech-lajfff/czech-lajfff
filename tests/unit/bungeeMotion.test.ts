import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Bungee } from '../../src/attractions/Bungee';
import type { Attractions } from '../../src/attractions/Attractions';
import { wearHarness } from '../../src/attractions/harness';
import { cordSag } from '../../src/attractions/bungeeMotion';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';

/** Celá jízda ve skutečném řízení atrakce nad rovinou, bez prohlížeče. */
function ride() {
  const avatar = new Avatar(), scene = new THREE.Scene();
  scene.add(avatar.root);
  const player = {
    avatar, mode: 'foot', heading: 0, speed: 0, onGround: true, pos: new THREE.Vector3(396, 0, -2231), vel: new THREE.Vector3(), setVisible() {},
    sync() { avatar.root.position.copy(this.pos); avatar.root.rotation.set(0, this.heading, 0); },
    spawn(x: number, z: number) { this.pos.set(x, 0, z); },
  };
  const rig = { yaw: 0, pitch: 0, distance: 5, targetDistance: 5, height: 1, follow: false, followYaw: 0, firstPerson: false, target: new THREE.Vector3(), setMode() {}, snap() {} };
  const ctx = {
    scene, player, rig, gameMode: 'sports', outdoors: true, canTravel: true, camera: new THREE.PerspectiveCamera(), hud: { notify() {}, dialog() {} },
    input: { uiOpen: false, axis: () => 0, bindings: {} }, offerInteraction() {},
    collision: { groundAt: () => ({ y: 0, water: false, level: 0 }), resolve: (x: number, z: number) => ({ x, z, hit: false }), addSegs() {}, removeTile() {} },
  };
  const bungee = new Bungee({
    ctx, day: { y: 2026, m: 7, d: 4 }, hour: 13, deps: { people: null }, ready: () => true, tickCrowd() {},
    crowdOpts: (o = {}) => ({ weather: { temp: 20 }, people: null, fewerVariants: true, ...o }),
  } as unknown as Attractions);
  const inner = bungee as unknown as { build(): void; begin(): void; jump(): void; session: { launched: boolean; elapsed: number; body: { pitch: number; pose: Record<string, number> }; rope: { position: THREE.Vector3 } | null } | null };
  inner.build();
  Object.defineProperty(bungee, 'eventOpen', { value: true });
  inner.begin();
  return { bungee, inner, avatar, player, step: (dt = 1 / 60) => bungee.update(dt) };
}

describe('skok na laně', () => {
  const r = ride(), bones = r.avatar.bones;
  const poses: Record<string, number>[] = [], phases: string[] = [];
  let gap = 0, turn = 0, lowest = Infinity, maxLean = 0, moved = 0, leanUnderLoad = 0;
  const last = bones.map((b) => b.quaternion.clone()), lastRoot = r.avatar.root.quaternion.clone(), lastAt = new THREE.Vector3(), up = new THREE.Vector3(), foot = new THREE.Vector3();
  let launchedAt = -1, first: number | null = null;
  for (let i = 0; i < 90 * 60 && r.bungee.active; i++) {
    r.step();
    if (r.bungee.phase === 'ready') r.inner.jump();
    const s = r.inner.session;
    if (!s) break;
    if (!phases.includes(r.bungee.phase)) phases.push(r.bungee.phase);
    if (r.bungee.phase !== 'jump' && r.bungee.phase !== 'lower') continue;
    gap = Math.max(gap, r.bungee.cordGap);
    if (first !== null) {
      bones.forEach((b, k) => { turn = Math.max(turn, b.quaternion.angleTo(last[k])); });
      turn = Math.max(turn, r.avatar.root.quaternion.angleTo(lastRoot));
      moved = Math.max(moved, r.avatar.root.position.distanceTo(lastAt));
    }
    first ??= i;
    bones.forEach((b, k) => last[k].copy(b.quaternion)); lastRoot.copy(r.avatar.root.quaternion); lastAt.copy(r.avatar.root.position);
    const lean = up.set(0, 1, 0).applyQuaternion(r.avatar.root.quaternion).angleTo(new THREE.Vector3(0, 1, 0));
    maxLean = Math.max(maxLean, lean);
    if (s.body.pose.stretch > 0.95) leanUnderLoad = Math.max(leanUnderLoad, lean);
    if (s.launched && launchedAt < 0) launchedAt = i;
    for (const k of [BONE.L_FOOT, BONE.R_FOOT, BONE.HEAD]) lowest = Math.min(lowest, bones[k].getWorldPosition(foot).y);
    poses.push({ ...s.body.pose, phase: r.bungee.phase === 'jump' ? 0 : 1 });
  }

  it('projde výjezd, skok i spuštění na zem', () => {
    expect(phases).toEqual(['ascent', 'jump', 'lower']);
    expect(r.bungee.active).toBe(false);
  });

  it('konec lana je celou dobu na kroužku postroje, i při naklonění', () => {
    expect(maxLean).toBeGreaterThan(0.9);
    expect(gap).toBeLessThan(0.002);
  });

  it('fáze mají své pózy v pořadí dřep, odraz, let, protažení, houpání, stoj na zemi', () => {
    const at = (k: string) => poses.findIndex((p) => p[k] > 0.75);
    const order = ['crouch', 'push', 'fly', 'stretch', 'hang'].map(at);
    expect(order.every((i) => i >= 0), JSON.stringify(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(poses[poses.length - 1].stand).toBeGreaterThan(0.75);
    expect(leanUnderLoad).toBeLessThan(0.75);
  });

  it('přechody jsou plynulé a skokan se nedotkne země', () => {
    // 0,2 rad za snímek při 60 FPS; kořen se nehne rychleji než volný pád s otočením
    expect(turn).toBeLessThan(0.2);
    expect(moved).toBeLessThan(0.6);
    expect(lowest).toBeGreaterThan(0);
  });

  it('povolené lano visí ve smyčce, napnuté je přímé', () => {
    expect(cordSag(13, 13)).toBe(0);
    expect(cordSag(40, 13)).toBe(0);
    expect(cordSag(1, 13)).toBeGreaterThan(6);
    for (let d = 1; d < 13; d++) expect(cordSag(d, 13)).toBeGreaterThan(cordSag(d + 1, 13) - 1e-9);
  });
});

describe('postroj', () => {
  it('přiléhá k tělu a kroužek je vpředu na hrudi', () => {
    const avatar = new Avatar();
    avatar.root.position.set(3, 2, 1); avatar.root.rotation.y = 0.7;
    avatar.animate(0, 0);
    const { parts, ring } = wearHarness(avatar);
    expect(parts).toHaveLength(4);
    avatar.root.updateMatrixWorld(true);
    const at = avatar.root.worldToLocal(ring.getWorldPosition(new THREE.Vector3())), box = new THREE.Box3(), v = new THREE.Vector3();
    expect(Math.abs(at.x)).toBeLessThan(0.02);
    expect(at.z).toBeGreaterThan(0.09); expect(at.z).toBeLessThan(0.22);
    for (const mesh of parts) {
      const p = mesh.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) box.expandByPoint(avatar.root.worldToLocal(mesh.localToWorld(v.fromBufferAttribute(p, i))));
    }
    const { height, shoulderX, shoulderY, kneeY } = avatar.dims;
    expect(box.max.x).toBeLessThan(shoulderX + 0.05); expect(box.max.z - box.min.z).toBeLessThan(height * 0.24);
    expect(box.max.y).toBeLessThan(shoulderY + 0.12); expect(box.max.y).toBeGreaterThan(shoulderY - 0.02);
    expect(box.min.y).toBeGreaterThan(kneeY);
    avatar.dispose();
  });
});
