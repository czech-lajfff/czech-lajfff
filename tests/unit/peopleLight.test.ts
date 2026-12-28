import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { UltraFigure, type UltraLookInput } from '../../src/people/ultra/UltraFigure';
import { LIGHT_BODIES, bodyOf, hairySkin, lidRims, looseHair } from '../../src/people/ultra/ultraAssets';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE } from '../../src/player/avatarPose';
import { BODIES } from '../../src/people/archetypes';
import { garmentMask } from '../../src/people/ultra/ultraLook';
import { PLAIN_FACE } from '../../src/people/features';
import { Avatar } from '../../src/player/Avatar';
import { DEFAULT_LOOK, HAIR_STYLES, PLAYER_BODIES, lookArch, lookPalette, type PlayerLook } from '../../src/player/playerLook';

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
  it('tělo bez zjednodušených dat odmítne jako chybějící díl a nic nestahuje', async () => {
    used.clear();
    expect(LIGHT_BODIES).toEqual(readdirSync('public/people-light').filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).sort());
    for (const body of PLAYER_BODIES.filter((b) => !LIGHT_BODIES.includes(b))) await expect(figure({ body }), body).rejects.toMatchObject({ name: 'MissingPart' });
    expect([...used]).toEqual([]);
  });

  it('se všemi účesy se vejde do 8 500 trojúhelníků a 5 volání a nevrhá stín', async () => {
    for (const body of ['man', 'woman']) for (const hair of HAIR_STYLES) for (const legs of ['covered', 'bare'] as const) {
      const { meshes, triangles } = await figure({ body, hair, legs }), name = `${body} ${hair} ${legs}`;
      expect(triangles, name).toBeLessThanOrEqual(8500);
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

  it('ohnutý loket drží tvar Ultra', async () => {
    for (const id of ['woman', 'man']) {
      const read = async (dir: string) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/${dir}/${id}.glb`)).buffer, ''));
      const full = await read('people-ultra'), light = await read('people-light');
      for (const side of ['L', 'R'] as const) {
        const joint = new THREE.Vector3().fromArray(full.bones[BONE[`${side}_FOREARM`]]), bend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -110 * Math.PI / 180);
        // trojúhelníky paže v klidu (pro výběr míst) a po ohnutí předloktí
        const arm = (b: typeof full, far: number) => {
          const part = b.parts.get('skin')!, p = part.geometry.getAttribute('position'), bone = part.geometry.getAttribute('skinIndex'), share = part.geometry.getAttribute('skinWeight'), out: { rest: THREE.Vector3[]; bent: THREE.Triangle }[] = [];
          for (let t = 0; t < part.index.length; t += 3) {
            const rest = [0, 1, 2].map((c) => new THREE.Vector3().fromBufferAttribute(p, part.index[t + c]));
            if (!rest.some((v) => v.distanceTo(joint) < far)) continue;
            const [x, y, z] = rest.map((v, c) => {
              const i = part.index[t + c];
              let w = 0, all = 0;
              for (let k = 0; k < 4; k++) { const n = bone.getComponent(i, k), s = share.getComponent(i, k); all += s; if (n === BONE[`${side}_FOREARM`] || n === ultraBone(`${side}_HAND`)) w += s; }
              return v.clone().lerp(v.clone().sub(joint).applyQuaternion(bend).add(joint), w / all);
            });
            out.push({ rest, bent: new THREE.Triangle(x, y, z) });
          }
          return out;
        };
        const want = arm(full, 0.25), at = new THREE.Vector3(), still = new THREE.Vector3(), near = new THREE.Vector3();
        let off = 0, all = 0;
        for (const { rest, bent } of arm(light, 0.2)) for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4 - a; b++) {
          const k = [a / 4, b / 4, (4 - a - b) / 4];
          still.set(0, 0, 0); rest.forEach((v, c) => still.addScaledVector(v, k[c]));
          if (still.distanceTo(joint) > 0.07) continue;
          at.set(0, 0, 0).addScaledVector(bent.a, k[0]).addScaledVector(bent.b, k[1]).addScaledVector(bent.c, k[2]);
          all++;
          if (!want.some((w) => w.bent.closestPointToPoint(at, near).distanceToSquared(at) < 0.004 ** 2)) off++;
        }
        expect(all, `${id} ${side}`).toBeGreaterThan(20);
        expect(off / all, `${id} ${side}`).toBeLessThan(0.1);
      }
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

  it('ztmavený je jen vnitřek úst: pod nosem a nad bradou nic, za otevřenými rty všechno', async () => {
    for (const id of ['man', 'woman']) {
      const { bones, parts } = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/people-light/${id}.glb`)).buffer, '')), { geometry: g, index } = parts.get('skin')!, eye = bones[ultraBone('L_EYE')], fu = Math.abs(eye[0]);
      const p = g.getAttribute('position'), open = g.morphAttributes.position![2], dark = g.getAttribute('aMeta'), ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1)), hit = new THREE.Vector3(), w = new THREE.Vector3();
      // tmavost toho, co je zepředu vidět v bodě x, y (v šířkách oka od očí)
      const look = (wide: number) => {
        const at = (i: number) => new THREE.Vector3(p.getX(i) + wide * open.getX(i), p.getY(i) + wide * open.getY(i), p.getZ(i) + wide * open.getZ(i)), faces: { v: THREE.Vector3[]; f: number[] }[] = [];
        for (let t = 0; t < index.length; t += 3) { const f = [index[t], index[t + 1], index[t + 2]], v = f.map(at); if (v.some((q) => q.y < eye[1] - fu && q.y > eye[1] - 5 * fu && Math.abs(q.x) < 2 * fu)) faces.push({ v, f }); }
        return (x: number, y: number): { dark: number; z: number } => {
          ray.origin.set(x * fu + 1e-5, eye[1] + y * fu, eye[2] + 9 * fu);
          let best = { dark: 0, z: -Infinity };
          for (const { v: [a, b, c], f } of faces) if (ray.intersectTriangle(a, b, c, true, hit) && hit.z > best.z) { THREE.Triangle.getBarycoord(hit, a, b, c, w); best = { dark: w.x * dark.getW(f[0]) + w.y * dark.getW(f[1]) + w.z * dark.getW(f[2]), z: hit.z }; }
          return best;
        };
      };
      const shut = look(0), wide = look(1), spots: string[] = [];
      // zavřená ústa: jen sama linka rtů smí být tmavá
      const lips = [...Array(p.count).keys()].filter((i) => dark.getW(i) > 0 && p.getY(i) < eye[1] - 1.2 * fu).length;
      expect(lips, id).toBeGreaterThan(40);
      let line = 0, inside = 0, light = 0;
      for (let x = -1.2; x <= 1.2; x += 0.06) for (let y = -1.35; y >= -3.6; y -= 0.06) if (shut(x, y).dark > 0.35 * 255) { line++; if (y > -1.95 || y < -2.65) spots.push(`${x.toFixed(2)}/${y.toFixed(2)}`); }
      expect(spots, id).toEqual([]);
      expect(line, id).toBeLessThan(25);
      // otevřená ústa: kde je vidět aspoň 12 mm za rty, je tma
      const front = Math.max(shut(0, -2).z, shut(0, -2.6).z);
      for (let x = -0.6; x <= 0.6; x += 0.05) for (let y = -2; y >= -2.85; y -= 0.05) { const s = wide(x, y); if (s.z > front - 0.4 * fu - 0.012) continue; if (s.dark > 0.9 * 255) inside++; else light++; }
      expect(inside, id).toBeGreaterThan(100);
      expect(light, id).toBeLessThanOrEqual(2);
    }
  }, 60_000);

  it('rukávem neprostupuje paže, ani když ruka drží tácek', async () => {
    for (const body of ['man', 'woman'] as const) {
      const l = { ...DEFAULT_LOOK, sleeves: 'short' as const, body }, a = new Avatar({ arch: lookArch(l) }), palette = lookPalette(l), colors = palette.map((c) => new THREE.Color(c));
      const f = (await UltraFigure.create({ arch: lookArch(l), hair: 'short', palette, swim: false, light: true }, a.bones, colors, a.dims, () => true))!; a.root.add(f.group);
      // póza podrobného těla, jako po načtení
      (a as unknown as { ultra: UltraFigure }).ultra = f;
      a.setSnack({ item: 'tray', bite: 1 }); for (let i = 0; i < 40; i++) a.animate(1 / 30, 0); a.root.updateMatrixWorld(true);
      const [skin, tee] = ['ultra-skin', 'ultra-tee'].map((name) => {
        let mesh: THREE.SkinnedMesh | undefined; f.group.traverse((o) => { if (o.name === name) mesh = o as THREE.SkinnedMesh; });
        const g = mesh!.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), meta = g.getAttribute('aMeta'), v = new THREE.Vector3(), points: THREE.Vector3[] = [];
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i);
          // zakrytá kůže v shaderu ustoupí o 9 mm (skinMaterial)
          if (name === 'ultra-skin' && ((meta.getY(i) | meta.getZ(i) << 8) & garmentMask(['tee'])) !== 0) v.addScaledVector(new THREE.Vector3().fromBufferAttribute(n, i), -0.009);
          points.push(mesh!.applyBoneTransform(i, v).applyMatrix4(mesh!.matrixWorld).clone());
        }
        const h = new THREE.BufferGeometry().setFromPoints(points); h.setIndex(Array.from(g.getIndex()!.array).filter((_, i, all) => [0, 1, 2].every((c) => points[all[i - (i % 3) + c]].x > 0.1)));
        return new THREE.Mesh(h, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      });
      const box = new THREE.Box3().setFromObject(tee), ray = new THREE.Raycaster(), D = Math.PI / 180, spots: string[] = [];
      for (const az of [30, 60, 90, 120]) for (let y = box.max.y - 0.17; y < box.max.y - 0.05; y += 0.005) for (let s = -0.1; s <= 0.1; s += 0.005) {
        const d = new THREE.Vector3(Math.sin(az * D), 0, Math.cos(az * D)); ray.set(box.getCenter(new THREE.Vector3()).setY(y).add(new THREE.Vector3(d.z, 0, -d.x).multiplyScalar(s)).addScaledVector(d, 0.8), d.negate());
        const [k, t] = [skin, tee].map((m) => ray.intersectObject(m)[0]);
        if (k && t && k.distance < t.distance && t.distance - k.distance < 0.012) spots.push(`${az}° ${y.toFixed(3)}`);
      }
      expect(spots, body).toEqual([]);
    }
  }, 60_000);

  it('okraj vlasů u obličeje je plný, konce končí v pramíncích a rub trička není černý; Ultra má obojí po svém', async () => {
    const read = async (dir: string) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/${dir}/woman.glb`)).buffer, ''));
    for (const [dir, light] of [['people-light', true], ['people-ultra', false]] as const) for (const hair of ['hair-bob', 'hair-long']) {
      const b = await read(dir), eye = b.bones[ultraBone('L_EYE')], chin = eye[1] - 0.1, g = looseHair(`${light ? 'light:' : ''}woman`, hair, b.parts.get(hair)!, 0, b.parts.get('skin')!, eye, chin), p = g.getAttribute('position'), edge = g.getAttribute('aEdge');
      let low = Infinity; for (let i = 0; i < p.count; i++) if (p.getY(i) > chin) low = Math.min(low, edge.getX(i));
      if (light) expect(low, hair).toBeGreaterThanOrEqual(0.78); else expect(low, hair).toBe(0);
    }
    for (const light of [true, false]) {
      const { meshes } = await figure({ body: 'woman', hair: 'long' }, light), shader = (name: string) => {
        const m = meshes.find((q) => q.name === name)!.material as THREE.MeshStandardMaterial, sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
        m.onBeforeCompile(sh as never, null as never); return { ...sh, key: m.customProgramCacheKey() };
      };
      expect(shader('ultra-hair-long').uniforms.uPlain.value).toBe(light ? 1 : 0);
      const tee = shader('ultra-tee');
      expect(tee.fragmentShader.includes('diffuseColor.rgb *= 0.7; ultraAo = 1.0;')).toBe(light); expect(tee.fragmentShader.includes('diffuseColor.rgb *= 0.45;')).toBe(!light); expect(tee.key.includes('-back')).toBe(light);
      expect(tee.fragmentShader.includes('if (!gl_FrontFacing) normal = -normal;')).toBe(light);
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
