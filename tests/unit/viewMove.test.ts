import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../../src/core/Input';
import { installGamepad } from '../../src/core/gamepad';
import { CameraRig } from '../../src/player/CameraRig';
import { Player } from '../../src/player/Player';
import { slideGrip } from '../../src/player/ledges';
import { BmxMotion } from '../../src/player/bmxMotion';
import { SkateMotion } from '../../src/player/skateMotion';
import { glideStep } from '../../src/player/heroMotion';
import { viewMove } from '../../src/core/viewMove';
import { Collision } from '../../src/world/Collision';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const YAWS = [0, 0.7, Math.PI / 2, Math.PI, -2.1, -Math.PI / 2];

/** vodorovná poloha bodu na obrazovce skutečné kamery (kladná = vpravo) */
function screenX(yaw: number, from: THREE.Vector3, to: THREE.Vector3): number {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 500);
  const input = { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false };
  const rig = new CameraRig(camera, input as never, { rayDistance3d: () => null, groundAt: () => ({ y: 0, water: false }) });
  rig.yaw = yaw; rig.target.copy(from); rig.snap(); rig.update(1 / 60);
  camera.updateMatrixWorld();
  return to.clone().setY(1).project(camera).x - from.clone().setY(1).project(camera).x;
}

const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const collision = () => new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
afterEach(() => { vi.unstubAllGlobals(); vi.stubGlobal('matchMedia', () => ({ matches: false })); });

describe('směr pohybu na obrazovce', () => {
  it('vpravo je vpravo při každém natočení kamery', () => {
    for (const yaw of YAWS) for (const [forward, right] of [[0, 1], [1, 1], [0, -1], [1, -1]]) {
      const [x, z] = viewMove(yaw, forward, right);
      expect(Math.sign(screenX(yaw, new THREE.Vector3(), new THREE.Vector3(x, 0, z))), `yaw ${yaw}`).toBe(right);
    }
  });

  it('D (i páčka na 60 %) posune postavu na obrazovce vpravo, A vlevo; na zemi, ve vzduchu, na bruslích i ve vodě', ({ onTestFinished }) => {
    for (const yaw of YAWS) for (const [key, side] of [['KeyD', 1], ['KeyA', -1]] as const) for (const amount of [1, 0.6])
      for (const state of ['země', 'vzduch', 'brusle', 'voda'] as const) {
        const value = (code: string) => code === key ? amount : 0;
        const input = { uiOpen: false, axis: (n: string, p: string) => value(p) - value(n), isDown: (c: string) => value(c) > 0.5, pressed: () => false } as unknown as Input;
        const player = new Player(input, collision());
        onTestFinished(() => player.avatar.dispose());
        player.spawn(0, 0);
        player.skating = state === 'brusle';
        if (state === 'vzduch') { player.pos.y = 40; player.onGround = false; }
        if (state === 'voda') {
          vi.spyOn(player.collision, 'groundAt').mockReturnValue({ y: -4, water: true, level: 0, bridge: false } as never);
          player.pos.y = -0.9; player.swimming = true; player.onGround = false; player.godMode = true; // bez proudu řeky
        }
        const from = player.pos.clone();
        for (let i = 0; i < 40; i++) player.update(1 / 60, yaw);
        expect(from.distanceTo(player.pos.clone().setY(from.y)), state).toBeGreaterThan(0.1);
        expect(Math.sign(screenX(yaw, from, player.pos)), `${key}, yaw ${yaw}, ${state}`).toBe(side);
      }
  });

  it('ručkování s kladnou vzdáleností vede vpravo z pohledu na zeď', () => {
    const c = collision();
    c.addSegs('zeď', [{ ax: -5, az: 1, bx: 5, bz: 1, base: 0, top: 3, id: -1 }]);
    const seg = c.gripSegmentsNear(0, 0.64, 0.75)[0]!;
    const grip = { seg, top: 3, nx: 0, nz: -1, x: 0, z: 0.64, y: 1.2 };
    const moved = slideGrip(c, grip, 0.1)!;
    expect(moved).not.toBeNull();
    // čelem ke zdi = heading 0
    expect(screenX(0, new THREE.Vector3(0, 0, 0.64), new THREE.Vector3(moved.x, 0, moved.z))).toBeGreaterThan(0);
  });

  it('kladné řízení kola, prkna a plachtění zatáčí doleva, ovladače proto předávají A − D', () => {
    const bmx = new BmxMotion(0, 0, 0, 0), skate = new SkateMotion(0, 0, 0, 0);
    const flat = { ground: () => ({ y: 0, water: false }), blocked: () => false, edges: () => [], pumpTrack: () => false };
    for (let i = 0; i < 60; i++) {
      bmx.step({ pedal: true, brake: false, steer: 1, jump: false, wheelie: false, pump: false }, flat as never);
      skate.step({ push: true, brake: false, steer: 1, jump: false }, flat as never);
    }
    const glide = glideStep({ x: 0, y: 0, z: 10, heading: 0 }, 1, { x: 0, z: 0, speed: 0 }, 1, 0.1);
    for (const h of [bmx.h, skate.h, glide.heading]) {
      expect(h).toBeGreaterThan(0.05);
      expect(screenX(0, new THREE.Vector3(), new THREE.Vector3(Math.sin(h), 0, Math.cos(h)))).toBeLessThan(0);
    }
  });

  it('levá páčka gamepadu vpravo posune postavu na obrazovce vpravo', ({ onTestFinished }) => {
    let frame: ((t: number) => void) | undefined;
    const win = new EventTarget(), pad = { index: 0, mapping: 'standard', axes: [1, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hasFocus: () => true }));
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frame = f; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const input = new Input(new EventTarget() as HTMLElement);
    installGamepad(input, () => 'foot');
    for (let t = 0; t < 3; t++) frame?.(t * 16);
    expect(input.axis('KeyA', 'KeyD')).toBeGreaterThan(0.9);
    const player = new Player(input, collision());
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    for (let i = 0; i < 40; i++) player.update(1 / 60, 0.7);
    expect(screenX(0.7, new THREE.Vector3(), player.pos)).toBeGreaterThan(0);
  });
});
