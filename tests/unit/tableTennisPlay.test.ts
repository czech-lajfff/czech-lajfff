import { preparedTest } from '../lib/preparedTest';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FURN } from '../../src/city/furnitureModels';
import { Avatar } from '../../src/player/Avatar';
import { BLADE_AT, paddleAim } from '../../src/player/tableTennisPose';
import { TableTennis } from '../../src/sports/TableTennis';
import { advanceBall, deadBallWinner, readyBall, serveSpeed, TOSS_TIME, tossHeight, SERVE_Y } from '../../src/sports/tableTennisLogic';

/** Zápas bez prohlížeče: skutečné postavy, pálky a fyzika míčku, vstup a okolí jsou náhradní. */
export function tennisMatch(level = 2, scale = 1) {
  const pressed = new Set<string>(), avatar = new Avatar({ scale }), pos = new THREE.Vector3(0, 0, 2.5), scene = new THREE.Scene();
  let choices: { action: () => void }[] = [], offers: { key: string; action: () => void }[] = [];
  const player = {
    pos, heading: Math.PI, speed: 0, mode: 'foot', avatar,
    spawn(x: number, z: number, h: number) { pos.set(x, 0, z); this.heading = h; },
    sync() { avatar.root.position.copy(pos); avatar.root.rotation.set(0, this.heading, 0); },
  };
  const rig = { yaw: 0, pitch: 0, distance: 0, targetDistance: 0, follow: false, firstPerson: false, target: new THREE.Vector3(), snap() {} };
  const ctx = {
    scene, player, rig, canTravel: true, simTime: 0, terrain: { heightAt: () => 0 }, sky: { night: 0 },
    world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: unknown) => void) => f({ key: 'a', data: { furn: [0, 0, FURN.indexOf('table_tennis'), 0] } }) },
    renderer: { domElement: { addEventListener() {} } }, time: { date: new Date(2026, 6, 1) },
    city: { weather: { p: { rain: 0, snow: 0 }, temp: 20, wet: 0 }, lamps: { isLitNear: () => true } },
    input: { uiOpen: false, axis: () => 0, isDown: () => false, pressed: (k: string) => pressed.delete(k) },
    hud: { dialog: (_t: string, _b: string, o: typeof choices) => { choices = o; }, notify() {} },
    offerInteraction: (o: (typeof offers)[number]) => offers.push(o),
  };
  scene.add(avatar.root);
  const game = new TableTennis(ctx as never);
  const step = (dt = 1 / 60) => { offers = []; game.update(dt); scene.updateMatrixWorld(true); };
  const key = (k: string) => offers.find((o) => o.key === k)?.action();
  step(); key('KeyE'); choices[level].action(); step();
  const paddle = (who: 0 | 1) => {
    const bodies = scene.children.filter((o) => o.children.some((c) => c.name === 'table-tennis-paddle')), mesh = bodies[who].getObjectByName('table-tennis-paddle')!;
    return { mesh, blade: mesh.localToWorld(new THREE.Vector3(0, BLADE_AT, 0)) };
  };
  return { game, step, key, paddle, avatar, scene, press: () => pressed.add('Space') };
}

describe('stolní tenis: pálka v ruce', () => {
  it('rukojeť leží v dlani a list je na jejím konci, ne kolmo na ní', () => {
    for (const turn of [-1, 0, 1]) {
      const { palm, axis, fingers } = paddleAim(turn);
      expect(Math.hypot(...axis)).toBeCloseTo(1, 6);
      expect(axis[0] * palm[0] + axis[1] * palm[1] + axis[2] * palm[2]).toBeCloseTo(0, 6);
      expect(axis[0] * fingers[0] + axis[1] * fingers[1] + axis[2] * fingers[2]).toBeLessThan(0.7);
    }
    const { avatar, paddle, step } = tennisMatch();
    for (let i = 0; i < 60; i++) step();
    const at = avatar.root.localToWorld(avatar.batAt[1].clone()), l = avatar.dims.forearm + avatar.dims.handLen / 2;
    const hand = avatar.bones[7].localToWorld(new THREE.Vector3(-Math.sin(avatar.dims.armTilt) * l, -Math.cos(avatar.dims.armTilt) * l, 0));
    expect(hand.distanceTo(at)).toBeLessThan(0.01);
    expect(paddle(0).mesh.getWorldPosition(new THREE.Vector3()).distanceTo(at)).toBeLessThan(1e-6);
    const size = new THREE.Box3().setFromBufferAttribute((paddle(0).mesh as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.15, 3);
    expect(size.y).toBeGreaterThan(0.24);
    expect(size.z).toBeLessThan(0.03);
  });

  preparedTest('list se míčku dotkne při podání i ve výměně, u hráče i soupeře', 1, function* () {
    const touches = [[], []] as number[][];
    for (const level of [1, 2]) {
      if (level === 2) yield;
      const m = tennisMatch(level);
      let hitter = m.game.ballState!.lastHitter, moving = false;
      for (let i = 0; i < 60 * 90 && m.game.active; i++) {
        const b = m.game.ballState!, before = { ...b };
        m.key('KeyE');
        if (b.lastBounceSide === 0 && b.lastHitter === 1 && Math.abs(b.z) > 0.6) m.press();
        m.step();
        const now = m.game.ballState;
        if (!now) break; // po konci zápasu E otevře novou volbu
        const going = Math.abs(now.vz) > 0.1;
        if (going && (now.lastHitter !== hitter || !moving)) {
          const at = m.paddle(now.lastHitter).blade;
          touches[now.lastHitter].push(Math.hypot(at.x - before.x, at.y - before.y, at.z - before.z));
        }
        hitter = now.lastHitter; moving = going;
      }
    }
    for (const list of touches) {
      expect(list.length).toBeGreaterThan(8);
      expect(Math.max(...list), list.map((v) => v.toFixed(2)).join(' ')).toBeLessThan(0.14);
    }
  });

  it('bez míčku drží pálku před tělem u pasu až hrudníku', () => {
    const { game, step, paddle, avatar } = tennisMatch();
    (game as unknown as { match: { server: number } }).match.server = 1;
    for (let i = 0; i < 20; i++) step();
    const p = avatar.root.worldToLocal(paddle(0).blade);
    expect(p.y).toBeGreaterThan(0.95); expect(p.y).toBeLessThan(1.25);
    expect(p.z).toBeGreaterThan(0.25); expect(p.z).toBeLessThan(0.55);
    expect(Math.abs(p.x)).toBeLessThan(0.3);
  });

  it('podání po výhozu dopadne na vlastní a potom na soupeřovu polovinu', () => {
    expect(tossHeight(TOSS_TIME)).toBeCloseTo(SERVE_Y, 6);
    for (const z of [1.1, 1.42, 1.84]) {
      let ball = { ...readyBall(0), z, vy: 2.4, vz: -serveSpeed(z), spinX: -22 };
      const sides: number[] = [];
      for (let i = 0; i < 120 && sides.length < 2; i++) {
        const s = advanceBall(ball, 1 / 60);
        ball = s.ball;
        for (const e of s.events) { expect(e.type, `${z}`).toBe('bounce'); if (e.type === 'bounce') sides.push(e.side); }
      }
      expect(sides).toEqual([0, 1]);
    }
  });

  it('kdo dobrý míček netrefí, prohraje bod; míček zahraný mimo stůl prohraje ten, kdo ho zahrál', () => {
    const ball = { ...readyBall(1), lastHitter: 1 as const };
    expect(deadBallWinner({ ...ball, lastBounceSide: 0, bouncesSinceHit: 1 }, 'out')).toBe(1);
    expect(deadBallWinner({ ...ball, lastBounceSide: null }, 'out')).toBe(0);
    expect(deadBallWinner({ ...ball, lastBounceSide: 0, bouncesSinceHit: 1 }, 'net')).toBe(0);
    // míček za koncem stolu se dá ve výšce pasu ještě odehrát
    expect(advanceBall({ ...ball, y: 1, z: 1.7, vz: 2, vy: 0.5 }, 1 / 60).events).toEqual([]);
  });
});
