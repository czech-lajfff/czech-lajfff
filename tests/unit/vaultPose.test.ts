import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Input } from '../../src/core/Input';
import { BONE } from '../../src/player/avatarPose';
import { Player } from '../../src/player/Player';
import { VAULT_HAND } from '../../src/player/vaultPose';
import { Collision } from '../../src/world/Collision';

const made: Player[] = [];
afterEach(() => { for (const p of made.splice(0)) p.avatar.dispose(); });

/** překážka 3 m před hráčem: výška a hloubka (m); lavička je 0,9 × 0,5 */
function world(top: number, depth: number): Collision {
  const c = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 0, water: { pool: () => 0, levelAt: () => 0 } } as never, { walls: [], deckAt: () => null } as never);
  const at = depth ? [3, 3 + depth] : [3];
  c.addSegs('bench', at.map((z) => ({ ax: -5, az: z, bx: 5, bz: z, base: 0, top, id: -1 })));
  return c;
}

describe('přeskok v běhu', () => {
  it('nohy jdou nad překážkou po celou dráhu včetně vzestupu a ruka se o ni opírá', () => {
    for (const [top, depth] of [[0.9, 0.5], [1, 0], [0.6, 0.5], [1.2, 0]]) for (const from of [0.65, 0.9, 1.2]) {
      let press = false, vaulted = false, frames = 0, hand = Infinity, last = -Infinity, rise = -Infinity;
      const p = new Player({ uiOpen: false, axis: (_n: string, pos: string) => pos === 'KeyW' ? 1 : 0, isDown: (k: string) => k === 'ShiftLeft',
        pressed: (k: string) => k === 'Space' && press, takeEdges: () => [] } as unknown as Input, world(top, depth));
      made.push(p);
      p.spawn(0, -1);
      let before = 0, after = -1;
      const { bones, dims } = p.avatar, at = new THREE.Vector3(), label = `${top} × ${depth}, odraz ${from}`;
      let deepest = Infinity, where = '';
      for (let i = 0; i < 110; i++) {
        press = !vaulted && p.pos.z > 3 - from && p.onGround;
        if (!vaulted) before = p.speed;
        p.update(1 / 60, 0);
        if (vaulted && after < 0 && p.moveState !== 'vault') after = p.speed;
        if (p.moveState === 'vault') { vaulted = true; frames++; hand = Math.min(hand, p.avatar.palmPoint(0).distanceTo(at.set(VAULT_HAND, top + 0.02, 3.05))); }
        if (!vaulted) continue;
        p.avatar.root.updateMatrixWorld(true);
        const check = (name: string, thick: number) => {
          if (at.z > 3 - thick * 0.5 && at.z < 3 + depth + thick * 0.5 && at.y - thick - top < deepest) { deepest = at.y - thick - top; where = `${name} snímek ${i}, tělo ${p.pos.z.toFixed(2)}, bod ${at.toArray().map((v) => v.toFixed(2))}`; }
        };
        for (const s of [0, 1]) {
          const knee = bones[s ? BONE.R_SHIN : BONE.L_SHIN], foot = bones[s ? BONE.R_FOOT : BONE.L_FOOT];
          for (const t of [0, 0.33, 0.67, 1]) { knee.localToWorld(at.set(0, -(dims.kneeY - dims.ankleY) * t, 0)); check(`holeň ${s} ${t}`, 0.05); }
          for (const z of [-0.05, 0.08, 0.2]) { foot.localToWorld(at.set(0, -dims.ankleY, z)); check(`bota ${s} ${z}`, 0); }
        }
        const pelvis = bones[BONE.PELVIS].getWorldPosition(at).y;
        if (last > -Infinity) rise = Math.max(rise, Math.abs(pelvis - last));
        last = pelvis;
      }
      expect(vaulted, label).toBe(true);
      expect(deepest, `${label}: ${where}`).toBeGreaterThan(0);
      if (top > 0.7) expect(hand, label).toBeLessThan(0.06);
      expect(rise, label).toBeLessThan(0.12);
      expect(after, `${label}: rychlost po dopadu`).toBeGreaterThan(before * 0.95);
      expect(frames / 60, label).toBeLessThan(0.9);
      expect(p.pos.z, label).toBeGreaterThan(3 + depth + 0.5);
      expect(p.onGround, label).toBe(true);
    }
  });

  it('přes člověka na lavičce se neskáče', () => {
    let press = false;
    const p = new Player({ uiOpen: false, axis: (_n: string, pos: string) => pos === 'KeyW' ? 1 : 0, isDown: (k: string) => k === 'ShiftLeft',
      pressed: (k: string) => k === 'Space' && press, takeEdges: () => [] } as unknown as Input, world(0.9, 0.5)), asked: number[][] = [];
    made.push(p);
    p.vaultTaken = (x, z) => { asked.push([x, z]); return true; };
    p.spawn(0, -1);
    for (let i = 0; i < 90; i++) { press = p.pos.z > 2.1; p.update(1 / 60, 0); expect(p.moveState).not.toBe('vault'); }
    for (const [x, z] of asked) { expect(x).toBeCloseTo(0); expect(z).toBeCloseTo(3.25); }
    expect(asked.length).toBeGreaterThan(0);
  });
});
