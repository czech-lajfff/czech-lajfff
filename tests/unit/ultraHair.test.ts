import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { archetypeIndex, BODIES, CUT } from '../../src/people/archetypes';
import { PALETTE_SIZE, PART } from '../../src/people/rig';
import { frameDepth, glassesMesh, templeLine, type GlassesFace, type GlassesKind } from '../../src/people/ultra/ultraGlasses';
import { featureMaterial, hairMaterial, skinMaterial } from '../../src/people/ultra/ultraMaterials';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { PLAIN_FACE } from '../../src/people/features';
import { flattenSkirtFront, hairCover, hairEdge } from '../../src/people/ultra/ultraAssets';
import { BONE } from '../../src/player/avatarPose';
import { HAIR_CONTRAST, okLab, ultraHairColor, ultraOutfit } from '../../src/people/ultra/ultraLook';
import { DEFAULT_LOOK, HAIR_COLORS, SKIN_TONES, lookPalette } from '../../src/player/playerLook';

// barvy generátoru chodců a nabídky vzhledu
const SKIN = [...SKIN_TONES, 0xeac0a0], HAIR = [...HAIR_COLORS, 0x2e2018, 0x8a6a42, 0x9a9a9a, 0xd8d6d0, 0x6e6a66, 0xc8c2b8];
const far = (a: number, b: number) => { const p = okLab(a), q = okLab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** vrcholy dílu z vydaných dat (m) */
function points(id: string, name: string): THREE.BufferAttribute {
  const b = readFileSync(`public/people-ultra/${id}.glb`), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(28 + n), node = j.nodes.find((o: { name?: string; mesh?: number }) => o.name === name && o.mesh !== undefined);
  const a = j.accessors[j.meshes[node.mesh].primitives[0].attributes.POSITION], v = j.bufferViews[a.bufferView], s = node.scale ?? [1, 1, 1], t = node.translation ?? [0, 0, 0], signed = a.componentType === 5122, out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count * 3; i++) { const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + Math.floor(i / 3) * (v.byteStride ?? 6) + (i % 3) * 2; out[i] = (signed ? bin.readInt16LE(at) : bin.readUInt16LE(at)) / (a.normalized ? (signed ? 32767 : 65535) : 1) * s[i % 3] + t[i % 3]; }
  return new THREE.BufferAttribute(out, 3);
}
/** kůže i s trojúhelníky */
function skinOf(id: string): THREE.BufferGeometry {
  const b = readFileSync(`public/people-ultra/${id}.glb`), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(28 + n), node = j.nodes.find((o: { name?: string; mesh?: number }) => o.name === 'skin' && o.mesh !== undefined);
  const a = j.accessors[j.meshes[node.mesh].primitives[0].indices], v = j.bufferViews[a.bufferView], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), wide = a.componentType === 5125;
  const g = new THREE.BufferGeometry().setAttribute('position', points(id, 'skin'));
  g.setIndex(Array.from({ length: a.count }, (_, i) => (wide ? bin.readUInt32LE(at + i * 4) : bin.readUInt16LE(at + i * 2))));
  g.computeVertexNormals();
  return g;
}
const eyeOf = (id: string): number[] => { const b = readFileSync(`public/people-ultra/${id}.glb`); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones[ultraBone('L_EYE')]; };

describe('hlava podrobných postav', () => {
  it.each(BODIES.map((b) => b.id))('%s: stranice brýlí vede nad kůží od obruby až k uchu', (id) => {
    const p = points(id, 'skin'), eye = eyeOf(id), u = eye[0], l = templeLine(p, eye);
    for (let i = 0; i < p.count; i++) {
      const y = (p.getY(i) - eye[1]) / u, back = (eye[2] - p.getZ(i)) / u;
      if (back > 0 && back < 1.7 && Math.abs(y - 0.1) < 0.3) expect(l.x0 + l.slope * back - Math.abs(p.getX(i)) / u).toBeGreaterThan(0.03);
    }
    expect(l.x0).toBeLessThan(2.4); expect(l.x0 + l.slope * 2.3).toBeLessThan(2.9);
    expect(l.ear).toBeGreaterThan(-0.2); expect(l.ear).toBeLessThan(0.6);
  });
  it.each(BODIES.map((b) => b.id))('%s: obruba brýlí je celá před kůží i s krajními rysy', (id) => {
    const b = readFileSync(`public/people-ultra/${id}.glb`), bones = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones as number[][], geometry = skinOf(id), eye = eyeOf(id), u = eye[0];
    // jen obličej, ať paprsky neprocházejí celé tělo
    const all = geometry.index!, p = geometry.getAttribute('position'), face: number[] = [];
    for (let i = 0; i < all.count; i += 3) if (p.getZ(all.getX(i)) > eye[2] - 0.6 * u && Math.abs(p.getY(all.getX(i)) - eye[1]) < 2 * u) face.push(all.getX(i), all.getX(i + 1), all.getX(i + 2));
    const mesh = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', p).setIndex(face), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), head = bones[BONE.HEAD];
    for (const kind of ['round', 'square', 'wire', 'sun'] as const satisfies readonly GlassesKind[]) {
      const skin = { position: p, normal: geometry.getAttribute('normal'), index: geometry.index }, depth = (f?: GlassesFace) => frameDepth(kind, skin, eye, f), v = glassesMesh(kind, { bones, parts: new Map([['skin', { geometry }]]) } as never).geometry.getAttribute('position');
      for (let i = 0; i < v.count; i += 3) {
        const x = v.getX(i) + head[0], y = v.getY(i) + head[1], z = v.getZ(i) + head[2];
        if (z < eye[2] + 0.45 * u || Math.abs(x) > 1.8 * u) continue;
        ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 0, 1));
        expect(ray.intersectObject(mesh), `${kind} ${(x / u).toFixed(2)} ${((y - eye[1]) / u).toFixed(2)}`).toHaveLength(0);
      }
      // brýle neodstávají a s výraznějším nosem se posunou jen o kus
      expect(depth(), kind).toBeGreaterThan(0.75); expect(depth(), kind).toBeLessThan(1.2);
      const far = depth({ nose: 1, noseWidth: 1, noseLength: 1, cheeks: 1 });
      expect(far).toBeGreaterThanOrEqual(depth()); expect(far, kind).toBeLessThan(depth() + 0.08);
    }
  });
  it('pihy a hustota obočí mají neutrální hodnotu a do materiálu se předají', () => {
    const uniforms = (m: THREE.Material) => { const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }; m.onBeforeCompile(sh as never, null as never); return sh.uniforms; };
    const pal = Array.from({ length: PALETTE_SIZE }, () => new THREE.Color()), tex = new THREE.Texture(), eye = [0.03, 1.6, 0.08];
    const skin = (freckles?: number) => uniforms(skinMaterial(pal, tex, new THREE.Color(), tex, null, { ...PLAIN_FACE, freckles, eye, female: false, cap: false })).uFreckles.value;
    expect([PLAIN_FACE.freckles, PLAIN_FACE.browDensity]).toEqual([0, 0]);
    expect([skin(), skin(0.6)]).toEqual([0, 0.6]);
    const brows = (dense?: number) => uniforms(featureMaterial(pal, { eye: tex, brows: tex, lashes: tex }, new THREE.Color(), eye, 0, dense)).uDense.value;
    expect([brows(), brows(-1)]).toEqual([0, -1]);
    expect(uniforms(hairMaterial(pal, tex, 'fur', eye)).uDense).toBeUndefined();
  });
  it('kůže pod vlasy se pod čepicí stáhne stejnou funkcí jako vlasy', () => {
    const shader = (m: THREE.Material) => { const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }; m.onBeforeCompile(sh as never, null as never); return sh.vertexShader; };
    const pal = Array.from({ length: PALETTE_SIZE }, () => new THREE.Color()), tex = new THREE.Texture(), eye = [0.03, 1.6, 0.08];
    const skin = shader(skinMaterial(pal, tex, new THREE.Color(), tex, null, { ...PLAIN_FACE, eye, female: false, cap: true })), hair = shader(hairMaterial(pal, tex, 'fur', eye));
    expect(skin).toContain('underCap(transformed.xz, position.y - uEyeAt.y, max(aHair, '); expect(hair).toContain('underCap(transformed.xz, position.y - uCapEye.y, 1.0)');
    for (const v of [skin, hair]) expect(v.match(/vec2 underCap\(/g)).toHaveLength(1);
  });
});

describe('vlasy podrobných postav', () => {
  it('se vždy liší od kůže a výrazně odlišné barvy zůstávají', () => {
    for (const s of SKIN) for (const h of HAIR) {
      const out = ultraHairColor(h, s), name = `${h.toString(16)} na ${s.toString(16)}`;
      expect(far(out, s), name).toBeGreaterThanOrEqual(HAIR_CONTRAST - 0.01);
      if (far(h, s) >= HAIR_CONTRAST) expect(out, name).toBe(h); else expect(okLab(out)[0], name).toBeLessThan(okLab(h)[0]);
    }
  });
  it('vlasy v barvě kůže znamenají pleš', () => {
    const man = archetypeIndex(BODIES.findIndex((b) => b.id === 'senior-man'), CUT.CASUAL), pal = lookPalette(DEFAULT_LOOK);
    expect(ultraOutfit(man, undefined, pal).bald).toBe(false);
    pal[PART.HAIR] = pal[PART.SKIN];
    expect(ultraOutfit(man, undefined, pal).bald).toBe(true);
  });
  it('pod účesem se obarví lebka, ne tvář, krk ani místo bez vlasů', () => {
    const points = (list: number[][]) => ({ count: list.length, getX: (i: number) => list[i][0], getY: (i: number) => list[i][1], getZ: (i: number) => list[i][2] });
    const eye = [0.03, 1.68, 0.12], skin = [[0, 1.8, 0.02], [0, 1.68, -0.07], [0.05, 1.62, 0.1], [0, 1.5, -0.05], [0, 1.78, 0.06]];
    const hair = [[0, 1.806, 0.02], [0, 1.68, -0.075], [0.055, 1.62, 0.1], [0, 1.5, -0.055], [0.04, 1.8, 0.06]];
    expect([...hairCover(points(skin), points(hair), eye)]).toEqual([255, 255, 0, 0, 0]);
    // zátylek pod dolním okrajem účesu: 3 mm ještě zakryté, 12 mm holá kůže; vedle účesu ve stejné výšce se nic nemění
    expect([...hairCover(points([[0, 1.609, -0.07], [0, 1.6, -0.07]]), points([[0, 1.612, -0.07]]), eye)]).toEqual([255, 0]);
    expect(hairCover(points([[0, 1.612, -0.082]]), points([[0, 1.612, -0.07]]), eye)[0]).toBeGreaterThan(100);
  });
  it('stažené vlasy řídnou jen na okraji nad čelem, ne na švu textury ani na zátylku', () => {
    // pás 4 × 1: vrcholy 4 a 5 opakují polohu 2 a 3 (šev textury)
    const list = [[0, 1.75, 0.1], [0.02, 1.75, 0.1], [0, 1.77, 0.08], [0.02, 1.77, 0.08], [0, 1.77, 0.08], [0.02, 1.77, 0.08], [0, 1.78, -0.08], [0.02, 1.78, -0.08]];
    const p = { count: list.length, getX: (i: number) => list[i][0], getY: (i: number) => list[i][1], getZ: (i: number) => list[i][2] };
    const ring = [0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6], eye = [0.03, 1.68, 0.12];
    expect([...hairEdge(p, ring, eye)]).toEqual([0, 0, 0, 0, 0, 0, 255, 255]);
    // uzavřená síť okraj nemá
    expect([...hairEdge(p, [0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2], eye)]).toEqual(Array(8).fill(255));
  });
});

describe('sukně', () => {
  it('přední osa nevybíhá dolů do špičky a zadní díl zůstává', () => {
    const p = new THREE.BufferAttribute(new Float32Array([0.04, 0.95, 0.12, 0, 0.95, 0.125, 0.035, 0.56, 0.105, 0.035, 0.55, 0.102, 0, 0.56, 0.127, 0, 0.541, 0.124, 0, 0.541, -0.12]), 3);
    const g = new THREE.BufferGeometry().setAttribute('position', p), n = p.count;
    // sousední sloupec jde se stehnem, osa původně s pánví
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => (i % 4 === 0 && (i === 8 || i === 12) ? BONE.L_THIGH : 0)), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => (i % 4 === 0 ? 255 : 0)), 4, true));
    flattenSkirtFront(g);
    const w = (i: number) => [0, 1, 2, 3].map((c) => +g.getAttribute('skinWeight').getComponent(i, c).toFixed(1));
    expect(w(5)).toEqual([0, 0.5, 0.5, 0]); expect(w(1)).toEqual([1, 0, 0, 0]); expect(w(6)).toEqual([1, 0, 0, 0]);
    expect([0, 1, 2].map((c) => g.getAttribute('skinIndex').getComponent(5, c))).toEqual([BONE.PELVIS, BONE.L_THIGH, BONE.R_THIGH]);
    expect(p.getZ(1)).toBeCloseTo(0.125); expect(p.getZ(4)).toBeCloseTo(0.11); expect(p.getZ(5)).toBeCloseTo(0.107);
    expect(p.getY(5)).toBeCloseTo(0.549); expect(p.getY(6)).toBeCloseTo(0.541);
  });
});

describe('vousy', () => {
  /** `beardZone` přímo z textu shaderu kůže, přepsaná do JS (skaláry, `vec2` jen v `length`) */
  const zone = (() => {
    const m = skinMaterial(Array.from({ length: PALETTE_SIZE }, () => new THREE.Color()), new THREE.Texture(), new THREE.Color(), new THREE.Texture(), null, { ...PLAIN_FACE, beard: 0.95, beardCut: 'moustache', eye: [0.03, 1.6, 0.08], female: false, cap: false });
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    const body = /float beardZone\(vec2 fp, float back, float cut\) \{([\s\S]*?)\n\}/.exec(sh.fragmentShader)![1];
    expect(sh.vertexShader).toContain(body);
    const js = body.replace(/\bfloat /g, 'let ').replace(/length\(vec2\(/g, 'hypot((').replace(/\b(abs|max|min)\(/g, 'Math.$1(').replace(/\bhypot\(\(([^;]*?)\)\)/g, 'Math.hypot($1)');
    const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const run = new Function('fp', 'back', 'cut', 'smoothstep', js) as (fp: { x: number; y: number }, back: number, cut: number, s: typeof smoothstep) => number;
    return (x: number, y: number, back: number, cut: number) => run({ x, y }, back, cut, smoothstep);
  })();
  const CUTS = [['plnovous', 0], ['bradka', 1], ['knír', 2]] as const;

  it.each(['man', 'man-broad', 'senior-man'])('%s: mezi nosem a rtem jsou husté u každého střihu, rty a nos zůstávají holé', (id) => {
    const geometry = skinOf(id), eye = eyeOf(id), u = eye[0], all = geometry.index!, p = geometry.getAttribute('position'), face: number[] = [];
    // jen spodek obličeje, ať paprsky neprocházejí celé tělo
    for (let i = 0; i < all.count; i += 3) { const v = all.getX(i); if (p.getZ(v) > eye[2] - 1.5 * u && Math.abs(p.getY(v) - eye[1] + 2.2 * u) < 1.7 * u) face.push(v, all.getX(i + 1), all.getX(i + 2)); }
    const mesh = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', p).setIndex(face), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
    /** hloubka kůže za okem v místě obličeje (v polovičních roztečích očí) */
    const back = (x: number, y: number) => { ray.set(new THREE.Vector3(x * u, eye[1] + y * u, 1), new THREE.Vector3(0, 0, -1)); return (eye[2] - ray.intersectObject(mesh)[0].point.z) / u; };
    // štěrbina úst je nejhlubší místo mezi rty
    let mouth = 0, deep = -9;
    for (let y = -2.2; y > -2.6; y -= 0.01) { const b = back(0.02, y); if (b > deep) { deep = b; mouth = y; } }
    expect(mouth).toBeGreaterThan(-2.52); expect(mouth).toBeLessThan(-2.36);
    for (const [name, cut] of CUTS) {
      for (const x of [0.02, 0.2, 0.4, 0.6]) expect(zone(x, -2.0, back(x, -2.0), cut), `${name} nad rtem ${x}`).toBeGreaterThan(0.85);
      for (const x of [0.02, 0.3, 0.6]) for (const y of [mouth + 0.15, mouth, mouth - 0.15]) expect(zone(x, y, back(x, y), cut), `${name} rty ${x} ${y.toFixed(2)}`).toBeLessThan(0.05);
      for (const y of [-1.2, -1.4, -1.55]) expect(zone(0.02, y, back(0.02, y), cut), `${name} nos ${y}`).toBeLessThan(0.2);
    }
    // samotný knír nemá vousy na bradě ani na tvářích
    for (const [x, y] of [[0.02, -3.2], [0.6, -3.1], [1.4, -2.4], [1.6, -2.9]]) expect(zone(x, y, back(x, y), 2)).toBeLessThan(0.02);
    expect(zone(0.02, -3.3, back(0.02, -3.3), 0)).toBeGreaterThan(0.85);
  }, 20_000);
  it('knír nezasahuje na krk ani na zátylek', () => { for (const back of [0.7, 2, 4, 6]) expect(zone(0.2, -2, back, 2)).toBe(0); });
});
