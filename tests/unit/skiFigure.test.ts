import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { SKI_LIFT, SkiFigure } from '../../src/player/skiFigure';
import { makeSkiGeometry } from '../../src/player/skiModel';
import { SkiGround } from '../../src/player/skiSurface';

/** Postava jen s tím, co lyže potřebují: chodidla pod boky a dlaně před tělem. */
function person() {
  const root = new THREE.Group(), bones: THREE.Object3D[] = [], poses: string[] = [];
  for (const [bone, x] of [[BONE.L_FOOT, 0.1], [BONE.R_FOOT, -0.1]]) { const foot = bones[bone] = new THREE.Object3D(); foot.position.set(x, 0.08, 0); root.add(foot); }
  let feet: readonly number[] = [];
  const avatar = { root, bones, setSkis: (_: unknown, f: readonly number[]) => { feet = f; }, animate: (_dt: number, _v: number, pose: string) => poses.push(pose),
    palmAt: (side: number, out: THREE.Vector3) => root.localToWorld(out.set(side ? -0.25 : 0.25, 1, 0.35)) };
  return { avatar: avatar as unknown as Avatar, poses, feet: () => feet };
}
const at = { x: 5, y: SKI_LIFT, z: -3, yaw: 0.4, speed: 2, distance: 1.3, technique: 'classic' } as const;

describe('SkiFigure', () => {
  it('puts skis on the surface under each foot, turned with the skier', () => {
    const scene = new THREE.Scene(), p = person(), figure = new SkiFigure(scene, p.avatar);
    const slope = (x: number) => 0.1 * (x - 5);
    figure.update(0.5, at, slope);
    expect(p.poses).toEqual(['skiClassic']);
    expect(p.avatar.root.position.toArray()).toEqual([5, SKI_LIFT, -3]);
    for (const side of ['left', 'right']) {
      const ski = scene.getObjectByName(`cross-country-ski-${side}`)!;
      expect(ski.visible).toBe(true);
      expect(ski.position.y - slope(ski.position.x)).toBeCloseTo(0.02, 3);
      const nose = ski.localToWorld(new THREE.Vector3(0, 0, 1)).sub(ski.position);
      expect(Math.atan2(nose.x, nose.z)).toBeCloseTo(0.4, 2);
      const pole = scene.getObjectByName(`cross-country-pole-${side}`)!, grip = pole.localToWorld(new THREE.Vector3(0, 0.44, 0));
      expect(grip.distanceTo(p.avatar.palmAt(side === 'left' ? 0 : 1, new THREE.Vector3()))).toBeLessThan(1e-3);
    }
    // na svahu je levá lyže výš a noha s ní
    expect(p.feet()[0]).toBeGreaterThan(p.feet()[1]);
    figure.hide();
    expect(scene.children.some((o) => o.visible)).toBe(false);
    expect(p.feet()).toEqual([0, 0]);
  });

  it('stands the boot on a ski bridging a path edge, not on the snow under it', () => {
    const p = person(), figure = new SkiFigure(new THREE.Scene(), p.avatar);
    // lyže se opře o oba konce, pod botou je prohlubeň
    figure.update(0.5, { ...at, yaw: 0 }, (_x: number, z: number) => (Math.abs(z + 3) > 0.6 ? 0.08 : 0));
    for (const y of p.feet()) expect(y).toBeCloseTo(0.08, 5);
  });

  it('keeps the gear of the others when one person leaves', () => {
    const scene = new THREE.Scene(), a = new SkiFigure(scene, person().avatar), b = new SkiFigure(scene, person().avatar, ':2');
    const left = scene.getObjectByName('cross-country-ski-left:2') as THREE.Mesh;
    expect((scene.getObjectByName('cross-country-ski-left') as THREE.Mesh).geometry).toBe(left.geometry);
    let freed = false;
    left.geometry.addEventListener('dispose', () => { freed = true; });
    a.dispose();
    expect(scene.children).toHaveLength(4);
    expect(freed).toBe(false);
    b.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('SkiGround', () => {
  it('reads the drawn path and forgets it when the road mesh changes', () => {
    const scene = new THREE.Scene(), roads = new THREE.Group();
    roads.name = 'roads';
    scene.add(roads);
    const path = (y: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-2, y, -2, -2, y, 2, 2, y, 2, 2, y, -2], 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1));
      const mesh = new THREE.Mesh(g);
      mesh.name = 'roads:0,0';
      return mesh;
    };
    const tile = { key: '0,0' }, world = { tilesNear: () => [tile], onTileRoads: [] as ((t: unknown) => void)[], onTileUnloaded: [] as ((t: unknown) => void)[] };
    const ground = new SkiGround(scene, { drawnHeightAt: () => 10 }, world as never);
    expect(ground.surfaceAt(0, 0)).toBe(10);
    roads.add(path(10.09));
    expect(ground.surfaceAt(0, 0)).toBeCloseTo(10.09, 5);
    expect(ground.surfaceAt(3, 0)).toBe(10); // vedle cesty terén
    roads.clear();
    roads.add(path(10.2));
    world.onTileRoads[0](tile);
    expect(ground.surfaceAt(0, 0)).toBeCloseTo(10.2, 5);
  });
});

describe('ski model', () => {
  it('has a smoothly curved tip and outward faces', () => {
    const p = makeSkiGeometry().getAttribute('position'), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let volume = 0;
    const base = new Map<number, number>();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      volume += a.dot(b.clone().cross(c)) / 6;
      for (const v of [a, b, c]) if (v.z > 0.7) base.set(+v.z.toFixed(4), Math.min(base.get(+v.z.toFixed(4)) ?? 9, v.y));
    }
    expect(volume).toBeGreaterThan(0.001);
    // spodní hrana: plynule nahoru, mezi sousedními díly nejvýš 6 stupňů
    const line = [...base].sort((u, v) => u[0] - v[0]).filter(([, y], i, all) => !all.some(([z2, y2], k) => k > i && y2 < y && z2 > all[i][0]));
    expect(line.at(-1)![1] - line[0][1]).toBeGreaterThan(0.08);
    const slope = line.slice(1).map(([z, y], i) => Math.atan2(y - line[i][1], z - line[i][0]));
    slope.slice(1).forEach((s, i) => expect(s - slope[i]).toBeLessThan(0.105));
  });
});
