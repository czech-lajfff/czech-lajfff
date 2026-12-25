import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { HORSE_RIG } from '../../src/player/horsePose';
import { Carousel, CAROUSEL_SPEED } from '../../src/attractions/Carousel';
import { COATS, HOOF_Y, horseGeometry, POLE_Z, STIRRUP, type HorseDetail } from '../../src/attractions/carouselHorse';
import { carouselBody, carouselStep, CAROUSEL, chariotGeometry, CHARIOTS, mounts, placeAt, SADDLE_Y, saddleHeight, STROKE } from '../../src/attractions/carouselModel';

const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };

describe('kolotoč s koníky: model', () => {
  it('má koně ve třech podrobnostech se stejnou siluetou', () => {
    const [far, mid, fine] = ([0, 1, 2] as HorseDetail[]).map((d) => horseGeometry(COATS[0], d));
    expect(tris(far)).toBeLessThan(600);
    expect(tris(mid)).toBeLessThan(2000);
    expect(tris(fine)).toBeGreaterThan(8000);
    expect(tris(fine)).toBeLessThan(17000);
    for (const g of [far, mid]) for (const k of ['y', 'z'] as const) {
      expect(Math.abs(box(g).min[k] - box(fine).min[k])).toBeLessThan(0.05);
      expect(Math.abs(box(g).max[k] - box(fine).max[k])).toBeLessThan(0.05);
    }
    for (const g of [far, mid, fine]) for (const v of g.attributes.position.array) if (!Number.isFinite(v)) throw new Error('neplatný vrchol');
  });

  it('drží rozpočet trojúhelníků mimo Ultra', () => {
    expect(tris(carouselBody(1)) + tris(carouselStep(1)) + 2 * tris(chariotGeometry(1)) + mounts().length * tris(horseGeometry(COATS[0], 1))).toBeLessThan(40_000);
    expect(tris(carouselBody(2))).toBeLessThan(85_000);
  });

  it('kopyta se nedotknou podlahy a uši stropu ani v krajní poloze', () => {
    const horse = box(horseGeometry(COATS[1], 2));
    expect(horse.min.y).toBeGreaterThan(HOOF_Y);
    expect(SADDLE_Y - STROKE + horse.min.y).toBeGreaterThan(0.03);
    expect(CAROUSEL.floorY + SADDLE_Y + STROKE + horse.max.y).toBeLessThan(CAROUSEL.rimY - 0.5);
  });

  it('koně ani kočárky do sebe nezasahují a zůstanou na podlaze', () => {
    const list = [...mounts().map((m) => ({ ...m, l: 0.95, w: 0.28 })), ...CHARIOTS.map((c) => ({ ...c, l: 1.02, w: 0.68 }))].map((p) => {
      const m = placeAt(p.r, p.a, 0, new THREE.Matrix4());
      return [-1, -0.5, 0, 0.5, 1].flatMap((u) => [-1, 0, 1].map((v) => new THREE.Vector3(v * p.w, 0, u * p.l).applyMatrix4(m)));
    });
    for (const [i, a] of list.entries()) {
      for (const p of a) { const r = Math.hypot(p.x, p.z); expect(r).toBeLessThan(CAROUSEL.floorR); expect(r).toBeGreaterThan(CAROUSEL.drumR + 0.3); }
      for (const b of list.slice(i + 1)) for (const p of a) for (const q of b) expect(p.distanceTo(q)).toBeGreaterThan(0.12);
    }
  });
});

describe('kolotoč s koníky: jízda', () => {
  const view = { camera: new THREE.Vector3(0, 2, 12), open: true, night: 0, ultra: false };

  it('rozjede se a dobrzdí plynule, koně míří po směru jízdy a zvedají se proti sobě', () => {
    const c = new Carousel(0, 0, 0), a = new THREE.Vector3(), b = new THREE.Vector3();
    c.run = true;
    c.update(1, view);
    expect(c.speed).toBeGreaterThan(0); expect(c.speed).toBeLessThan(CAROUSEL_SPEED);
    for (let i = 0; i < 100; i++) c.update(0.05, view);
    expect(c.speed).toBe(CAROUSEL_SPEED);
    const heading = c.saddle(0, a);
    c.update(0.02, view); c.saddle(0, b);
    b.sub(a).setY(0).normalize();
    expect(b.x * Math.sin(heading) + b.z * Math.cos(heading)).toBeGreaterThan(0.999);
    const outer = c.mounts.filter((m) => m.r === Math.max(...c.mounts.map((q) => q.r)));
    expect(saddleHeight(outer[0], 1) + saddleHeight(outer[1], 1)).toBeCloseTo(2 * (CAROUSEL.floorY + SADDLE_Y), 6);
    c.run = false;
    for (let i = 0; i < 100; i++) c.update(0.05, view);
    expect(c.speed).toBe(0);
  });

  it('kreslí se jednou dávkou a v Ultra připraví nejvýš jeden díl za snímek', () => {
    const c = new Carousel(0, 0, 0), geometries = () => (c as unknown as { geometry: Map<string, number> }).geometry.size;
    expect(c.object.children).toHaveLength(1);
    const before = geometries();
    c.update(0.016, view); expect(geometries()).toBe(before);
    for (let i = 1; i <= 7; i++) { c.update(0.016, { ...view, ultra: true }); expect(geometries()).toBe(before + i); }
    c.update(0.016, { ...view, ultra: true }); expect(geometries()).toBe(before + 7);
  });
});

describe('jezdec na koni', () => {
  it('má míry shodné s modelem koně', () => {
    expect(HORSE_RIG.pole).toBe(POLE_Z);
    expect(HORSE_RIG.stirrup).toEqual(STIRRUP);
  });

  it('drží tyč oběma rukama, sedí rozkročmo a chodidla má ve třmenech', () => {
    const avatar = new Avatar({});
    for (let i = 0; i < 40; i++) avatar.animate(0.05, 0, 'horse');
    avatar.root.updateMatrixWorld(true);
    const at = (bone: number, down = 0) => new THREE.Vector3(0, -down, 0).applyMatrix4(avatar.bones[bone].matrixWorld);
    const { dims: d, scale } = avatar;
    for (const [side, shin, foot] of [[1, BONE.L_SHIN, BONE.L_FOOT], [-1, BONE.R_SHIN, BONE.R_FOOT]] as const) {
      const palm = avatar.palmAt(side > 0 ? 0 : 1, new THREE.Vector3());
      // dlaň je vedle tyče o poloviční tloušťku ruky, klouby prstů jsou před ní
      expect(Math.hypot(palm.x, palm.z - POLE_Z)).toBeLessThan(0.06);
      expect(palm.y).toBeCloseTo(HORSE_RIG.hands[side > 0 ? 0 : 1], 1);
      // koleno vně trupu koně (půlšířka 0,17 m), chodidlo ve třmenu
      expect(at(shin).x * side).toBeGreaterThan(0.19);
      const ankle = at(foot);
      expect(ankle.x * side).toBeGreaterThan(0.17); expect(ankle.x * side).toBeLessThan(STIRRUP[0]);
      expect(ankle.y - d.ankleY * scale).toBeCloseTo(STIRRUP[1], 1);
    }
    avatar.dispose();
  });
});
