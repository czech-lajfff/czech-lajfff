import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { UltraFigure, type UltraLookInput } from '../../src/people/ultra/UltraFigure';
import { bodyOf, hairySkin, lidRims } from '../../src/people/ultra/ultraAssets';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE } from '../../src/player/avatarPose';
import { BODIES } from '../../src/people/archetypes';
import { PLAIN_FACE } from '../../src/people/features';
import { Avatar } from '../../src/player/Avatar';
import { DEFAULT_LOOK, HAIR_STYLES, lookArch, lookPalette, type PlayerLook } from '../../src/player/playerLook';

const used = new Set<string>();
const file = (url: string): string => { const f = `public/${url.slice(url.indexOf('people-'))}`; used.add(f); return f; };
vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(file(url))).buffer, ''); });
vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async (url: string) => { statSync(file(url)); return new THREE.Texture() as THREE.Texture<HTMLImageElement>; });

async function figure(over: Partial<PlayerLook>, light = true, more: Partial<UltraLookInput> = {}): Promise<{ f: UltraFigure; meshes: THREE.Mesh[]; triangles: number }> {
  const l = { ...DEFAULT_LOOK, sleeves: 'short' as const, ...over }, a = new Avatar({ arch: lookArch(l) }), palette = lookPalette(l);
  const f = (await UltraFigure.create({ arch: lookArch(l), hair: l.hair === 'shaved' ? 'crop' : l.hair, palette, swim: false, light, ...more }, a.bones, palette.map((c) => new THREE.Color(c)), a.dims, () => true))!;
  const meshes: THREE.Mesh[] = [];
  f.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  return { f, meshes, triangles: meshes.reduce((n, m) => n + m.geometry.getIndex()!.count / 3, 0) };
}

describe('zjednodušená podrobná postava hráče', () => {
  it('se všemi účesy se vejde do 8 000 trojúhelníků a 5 volání a nevrhá stín', async () => {
    for (const body of ['man', 'woman']) for (const hair of HAIR_STYLES) for (const legs of ['covered', 'bare'] as const) {
      const { meshes, triangles } = await figure({ body, hair, legs }), name = `${body} ${hair} ${legs}`;
      expect(triangles, name).toBeLessThanOrEqual(8000);
      expect(meshes.length, name).toBeLessThanOrEqual(5);
      expect(meshes.some((m) => m.castShadow), name).toBe(false);
    }
  }, 60_000);

  it('stáhne nejvýš 1 MB a nic z dat Ultra', async () => {
    for (const body of ['man', 'woman']) {
      used.clear(); vi.resetModules();
      const fresh = await import('../../src/people/ultra/UltraFigure'), l = { ...DEFAULT_LOOK, body, sleeves: 'short' as const }, a = new Avatar({ arch: lookArch(l) }), palette = lookPalette(l);
      await fresh.UltraFigure.create({ arch: lookArch(l), hair: 'long', palette, swim: false, light: true }, a.bones, palette.map((c) => new THREE.Color(c)), a.dims, () => true);
      expect([...used].every((f) => f.startsWith('public/people-light/'))).toBe(true);
      expect([...used].reduce((n, f) => n + statSync(f).size, 0)).toBeLessThan(1024 * 1024);
    }
  }, 60_000);

  it('drží tvar Ultra: výška, šířka a výrazy tváře', async () => {
    for (const body of ['man', 'woman']) {
      const box = async (light: boolean) => {
        const { meshes } = await figure({ body }, light), g = meshes.find((m) => m.name === 'ultra-skin')!.geometry, b = new THREE.Box3(), v = new THREE.Vector3();
        // kůže pod oděvem končí jinde, obrys celé postavy bez vlasů ale musí sedět
        for (const m of meshes) if (!m.name.includes('hair')) for (const i of new Set(m.geometry.getIndex()!.array)) b.expandByPoint(v.fromBufferAttribute(m.geometry.getAttribute('position'), i));
        const morph = g.morphAttributes.position!.map((m) => { let far = 0; for (let i = 0; i < m.count; i++) far = Math.max(far, Math.hypot(m.getX(i), m.getY(i), m.getZ(i))); return far; });
        return { b, morph };
      };
      const [full, light] = [await box(false), await box(true)];
      expect(light.b.min.distanceTo(full.b.min)).toBeLessThan(0.012); expect(light.b.max.distanceTo(full.b.max)).toBeLessThan(0.012);
      expect(light.morph).toHaveLength(full.morph.length);
      full.morph.forEach((d, i) => expect(light.morph[i]).toBeGreaterThan(d * 0.8));
    }
  }, 60_000);

  it('vousy kreslí jen shader kůže a oděv, který v datech není, postavu nesestaví', async () => {
    const { meshes } = await figure({}, true, { face: { ...PLAIN_FACE, beard: 1 } });
    expect(meshes.some((m) => m.name === 'ultra-beard')).toBe(false);
    await expect(figure({ cut: 'coat-winter' })).rejects.toThrow('nemá díl');
  }, 60_000);

  it('kolem čela a spánků neprosvítá mezi vlasy holá hlava', async () => {
    const ray = new THREE.Raycaster(), mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), D = Math.PI / 180, bald: string[] = [];
    for (const id of ['woman', 'man']) {
      const read = async (dir: string) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/${dir}/${id}.glb`)).buffer, ''));
      const full = await read('people-ultra'), light = await read('people-light'), eye = full.bones[ultraBone('L_EYE')], c = new THREE.Vector3(0, eye[1] + 0.03, eye[2] - 0.09);
      const mesh = (g: THREE.BufferGeometry, index: ArrayLike<number>) => { const p = g.getAttribute('position'), n = new THREE.BufferGeometry(); n.setAttribute('position', p); n.setIndex(Array.from(index).filter((_, i, a) => [0, 1, 2].some((c) => p.getY(a[i - (i % 3) + c]) > eye[1] - 0.03 && p.getZ(a[i - (i % 3) + c]) > eye[2] - 0.13))); return new THREE.Mesh(n, mat); };
      for (const hair of ['long', 'bob', 'ponytail', 'bun', 'short', 'crop']) {
        const sides = [full, light].map((b, k) => { const s = hairySkin(k ? `light:${id}` : id, b, `hair-${hair}`, 0, eye), h = b.parts.get(`hair-${hair}`)!; return [mesh(s, s.getIndex()!.array), mesh(h.geometry, h.index)]; }), tint = hairySkin(`light:${id}`, light, `hair-${hair}`, 0, eye).getAttribute('aHair');
        const at = sides[1][0].geometry.getAttribute('position');
        for (let az = -60; az <= 60; az += 2) for (let el = 4; el <= 30; el += 2) {
          const d = new THREE.Vector3(Math.sin(az * D) * Math.cos(el * D), Math.sin(el * D), Math.cos(az * D) * Math.cos(el * D));
          ray.set(c.clone().addScaledVector(d, 0.4), d.negate());
          const [skin, over] = sides[1].map((m) => ray.intersectObject(m)[0]);
          // kraj vlasů smí být o pár milimetrů jinde, kůže ale nesmí vystupovat nad vlasy
          if (!skin || !over || over.distance < skin.distance || over.distance - skin.distance > 0.012) continue;
          const f = skin.face!, w = THREE.Triangle.getBarycoord(skin.point, ...([f.a, f.b, f.c].map((i) => new THREE.Vector3().fromBufferAttribute(at, i)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]), new THREE.Vector3())!;
          if (w.x * tint.getX(f.a) + w.y * tint.getX(f.b) + w.z * tint.getX(f.c) > 0.5) continue;
          const [skin0, over0] = sides[0].map((m) => ray.intersectObject(m)[0]);
          if (over0 && (!skin0 || over0.distance < skin0.distance)) bald.push(`${id} ${hair} ${az}/${el}`);
        }
      }
    }
    // jeden paprsek může projít škvírou užší než milimetr, skvrna jich má víc (síť bez `lift` jich měla 28)
    expect(bald.length, bald.join(', ')).toBeLessThanOrEqual(1);
  }, 60_000);

  it('víčka i rty mají stejné okraje jako v Ultra: oko se dovře a hrana dolního víčka je označená ke ztmavení', async () => {
    for (const id of ['woman', 'man']) {
      const [{ bones, parts: whole }, { parts: thin }] = await Promise.all(['people-ultra', 'people-light'].map(async (dir) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/${dir}/${id}.glb`)).buffer, '')))), full = whole.get('skin')!, light = thin.get('skin')!;
      const p = light.geometry.getAttribute('position'), q = full.geometry.getAttribute('position'), rims = lidRims(full.geometry), eye = [...rims].filter(Boolean).length;
      const at = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i), near = (v: THREE.Vector3) => { let best = Infinity, k = -1; for (let i = 0; i < p.count; i++) { const d = at(p, i).distanceTo(v); if (d < best) { best = d; k = i; } } return [best, k] as const; };
      expect(eye).toBeGreaterThan(40);
      rims.forEach((side, i) => {
        if (!side) return;
        const [d, k] = near(at(q, i));
        expect(d, `${id} víčko ${i}`).toBeLessThan(0.0002);
        expect(light.geometry.getAttribute('aMeta').getW(k) > 0).toBe(side === 2);
      });
      // linie rtů: místa, kde se dva sousední vrcholy při otevření úst rozejdou, má zjednodušená síť všechna a posunou se stejně
      const open = full.geometry.morphAttributes.position![2], fu = Math.abs(bones[ultraBone('L_EYE')][0]), [, ey, ez] = bones[ultraBone('L_EYE')], mouth = [...rims.keys()].filter((i) => Math.abs(q.getX(i)) < 1.3 * fu && q.getY(i) < ey - 1.3 * fu && q.getY(i) > ey - 3.2 * fu && q.getZ(i) > ez - 3 * fu);
      const parting = mouth.filter((i) => mouth.some((j) => at(q, i).distanceTo(at(q, j)) < 0.0015 && at(open, i).distanceTo(at(open, j)) > 0.004));
      expect(parting.length).toBeGreaterThan(50);
      const moved = new Set([...Array(p.count).keys()].map((i) => at(p, i).toArray().concat(at(light.geometry.morphAttributes.position![2], i).toArray()).map((v) => Math.round(v * 2000)).join()));
      const same = (i: number) => { const v = [...at(q, i).toArray(), ...at(open, i).toArray()].map((v) => v * 2000); for (let m = 0; m < 64; m++) if (moved.has(v.map((w, c) => (m >> c & 1 ? Math.ceil(w) : Math.floor(w))).join())) return true; return false; };
      expect(parting.filter((i) => !same(i)), id).toEqual([]);
    }
  }, 60_000);

  it('tváře v Ultra se neztmavují: skvrny pod nosem a u očí by viděli všichni', async () => {
    for (const id of BODIES.map((b) => b.id)) {
      const w = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/people-ultra/${id}.glb`)).buffer, '')).parts.get('skin')!.geometry.getAttribute('aMeta');
      let marked = 0;
      for (let i = 0; i < w.count; i++) if (w.getW(i) !== 0) marked++;
      expect(marked, id).toBe(0);
    }
  }, 60_000);

  it('sukně drží stehna stejně jako v Ultra: první dvě kosti jsou stehna a jejich podíl přechází přes osu těla', async () => {
    const read = async (dir: string) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/${dir}/woman.glb`)).buffer, '')).parts.get('skirt')!.geometry;
    for (const dir of ['people-ultra', 'people-light']) {
      const g = await read(dir), p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
      let held = 0;
      for (let i = 0; i < p.count; i++) {
        const [l, r, a, b] = [0, 1, 2, 3].map((c) => weight.getComponent(i, c)), at = `${dir} ${i}`;
        expect([bone.getX(i), bone.getY(i)], at).toEqual([BONE.L_THIGH, BONE.R_THIGH]);
        expect(l + r + a + b, at).toBeCloseTo(1, 2);
        if (l + r < 0.1) continue;
        held++;
        // levá noha má kladné x: látka na její straně se jí drží víc
        if (Math.abs(p.getX(i)) > 0.02) expect(Math.sign(l - r), at).toBe(Math.sign(p.getX(i)));
      }
      expect(held, dir).toBeGreaterThan(p.count / 2);
    }
  }, 60_000);

  it('složka obsahuje jen data, která nástroj vyrábí', () => {
    const list = readdirSync('public/people-light');
    expect(list.filter((f) => f.endsWith('.glb')).sort()).toEqual(['man.glb', 'woman.glb']);
    for (const f of list) if (f.endsWith('.webp')) expect(statSync(`public/people-light/${f}`).size, f).toBeLessThanOrEqual(statSync(`public/people-ultra/${f}`).size);
  });
});
