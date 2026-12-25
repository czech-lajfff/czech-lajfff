import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { bodyOf, furGeometry, hairySkin } from '../../src/people/ultra/ultraAssets';
import { HAIR_LOSS, SHIRT_TURN } from '../../src/people/ultra/ultraMaterials';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { earOutline, earPlanes, insideEar, onEar, skullSide } from '../../src/people/ultra/ultraScalp';
import { BONE } from '../../src/player/avatarPose';

vi.stubGlobal('self', globalThis);
const load = async (id: string) => { const f = readFileSync(`public/people-ultra/${id}.glb`); return bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(f).buffer, '')); };

describe('hlava pod účesem', () => {
  it.each(BODIES.map((b) => b.id))('%s: ucho je bez vlasů a účes jde přimknout k lebce', async (id) => {
    const body = await load(id), eye = body.bones[ultraBone('L_EYE')], u = eye[0], skin = body.parts.get('skin')!, p = skin.geometry.getAttribute('position'), ear = earOutline(p, eye)!;
    // obrys má velikost ucha a uvnitř leží jeho střed
    const y = ear.map((v) => (v[1] - eye[1]) / u), z = ear.map((v) => (v[0] - eye[2]) / u);
    expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(1.1); expect(Math.max(...y) - Math.min(...y)).toBeLessThan(3);
    expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(0.7); expect(Math.max(...z) - Math.min(...z)).toBeLessThan(1.9);
    expect(insideEar(ear, eye[2] - 2.7 * u, eye[1] - 0.7 * u)).toBeGreaterThan(0); expect(insideEar(ear, eye[2], eye[1])).toBeLessThan(0);
    // šestnáct tečen obrysu pro shader se od celého obrysu neliší o víc než 2,5 mm
    const planes = earPlanes(ear), inside = (zz: number, yy: number) => Math.min(...planes.map((q) => q.x * zz + q.y * yy + q.z)), side = skullSide(p, eye);
    for (const [zz, yy] of ear) expect(Math.abs(inside(zz, yy))).toBeLessThan(0.0025);
    expect(inside(eye[2] - 2.7 * u, eye[1] - 0.7 * u)).toBeGreaterThan(0.004); expect(inside(eye[2], eye[1])).toBeLessThan(0);
    for (const hair of ['hair-short', 'hair-crop']) {
      const part = body.parts.get(hair);
      if (!part) continue;
      const cover = hairySkin(id, body, hair, 0, eye).getAttribute('aHair');
      let above = 0;
      for (let i = 0; i < p.count; i++) {
        const x = Math.abs(p.getX(i)), up = (p.getY(i) - eye[1]) / u, back = (eye[2] - p.getZ(i)) / u, on = onEar(ear, x, p.getY(i), p.getZ(i), side);
        if (x < 0.12 && up > -3.6 && on) expect(cover.getX(i)).toBe(0);
        // těsně nad uchem je lebka porostlá, holý pruh kolem ucha tam být nesmí
        if (up > 0.8 && up < 1.6 && back > 2.4 && back < 3.6) { above++; expect(on).toBe(false); }
      }
      expect(above).toBeGreaterThan(5);
      const g = furGeometry(id, hair, part, 0, skin, eye), at = g.getAttribute('position'), to = g.getAttribute('aSkull'), idx = g.getIndex()!;
      // síť účesu zůstává celá, ucho odkrývá až shader
      expect(idx.count / 6).toBe(part.index.length);
      // vzdálenost od skutečného povrchu hlavy, ne jen od vrcholů
      const tris: THREE.Triangle[] = [], spot = new THREE.Vector3(), hit = new THREE.Vector3(), vert = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
      for (let i = 0; i < skin.index.length; i += 3) if (p.getY(skin.index[i]) > eye[1]) tris.push(new THREE.Triangle(vert(skin.index[i]), vert(skin.index[i + 1]), vert(skin.index[i + 2])));
      const near = (x: number, yy: number, zz: number) => { spot.set(x, yy, zz); let d = 1; for (const t of tris) d = Math.min(d, t.closestPointToPoint(spot, hit).distanceTo(spot)); return d; };
      let worst = 0;
      for (let i = 0; i < part.geometry.getAttribute('position').count; i += 7) {
        const q = [0, 1, 2].map((c) => at.getComponent(i, c) + to.getComponent(i, c));
        expect(Math.hypot(to.getX(i), to.getY(i), to.getZ(i)), hair).toBeLessThan(0.045);
        if (q[1] > eye[1] + u) worst = Math.max(worst, near(q[0], q[1], q[2]));
      }
      expect(worst, hair).toBeLessThan(0.004);
    }
  }, 30_000);
  it.each(['woman', 'man'])('%s: drdol sedí na hlavě', async (id) => {
    const body = await load(id), eye = body.bones[ultraBone('L_EYE')], u = eye[0], p = body.parts.get('hair-bun')!.geometry.getAttribute('position'), s = body.parts.get('skin')!.geometry.getAttribute('position');
    let skull = 0, bun = 0;
    for (let i = 0; i < s.count; i++) if (Math.abs((s.getY(i) - eye[1]) / u - 1.6) < 1) skull = Math.min(skull, s.getZ(i));
    for (let i = 0; i < p.count; i++) bun = Math.min(bun, p.getZ(i));
    // celý drdol (5,8 cm) nevyčnívá od lebky víc než o svou velikost
    expect(skull - bun).toBeLessThan(0.055); expect(skull - bun).toBeGreaterThan(0.02);
  });
});

describe('ustupující vlasy', () => {
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const js = HAIR_LOSS.slice(HAIR_LOSS.indexOf('{') + 1, HAIR_LOSS.lastIndexOf('}')).replace(/\bfloat /g, 'let ').replace(/(?<![.\w])(abs|max)\(/g, 'Math.$1(');
  const loss = new Function('h', 'loss', 'smoothstep', 'mix', 'step', js) as (...a: unknown[]) => number;
  it.each(['man', 'senior-man'])('%s: kouty jsou souměrné a pramen uprostřed čela zůstává', async (id) => {
    const body = await load(id), eye = body.bones[ultraBone('L_EYE')], u = eye[0], skin = body.parts.get('skin')!.geometry.getAttribute('position');
    const at = (x: number, y: number, z: number, recede: number, crown = 0) => loss({ x: (x - eye[0]) / u, y: (y - eye[1]) / u, z: (z - eye[2]) / u }, { x: recede, y: crown }, smooth, (a: number, b: number, t: number) => a + (b - a) * t, (e: number, x: number) => (x < e ? 0 : 1));
    let middle = 0, temple = 0;
    for (let i = 0; i < skin.count; i++) {
      const x = skin.getX(i), y = skin.getY(i), z = skin.getZ(i), up = (y - eye[1]) / u, front = (z - eye[2]) / u;
      if (up < 0 || front < -6) continue;
      expect(at(x, y, z, 0.36)).toBeCloseTo(at(-x, y, z, 0.36), 6); expect(at(x, y, z, 0.85, 0.9)).toBeCloseTo(at(-x, y, z, 0.85, 0.9), 6);
      if (up > 2.8 && front < 0 && Math.abs(x) < 0.5 * u) { middle++; expect(at(x, y, z, 0.36)).toBeLessThan(0.3); }
      if (up > 1.5 && up < 3 && front > -0.9 && Math.abs(x) > 1.4 * u) { temple++; expect(at(x, y, z, 0.36)).toBeGreaterThan(0.7); }
    }
    expect(middle).toBeGreaterThan(3); expect(temple).toBeGreaterThan(3);
  });
});

describe('proužky košile', () => {
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const scalars = (glsl: string) => glsl.replace(/\bfloat /g, 'let ').replace(/\batan\(/g, 'Math.atan2(').replace(/(?<![.\w])(abs|max|sqrt)\(/g, 'Math.$1(');
  const inside = (name: string) => { const from = SHIRT_TURN.indexOf('{', SHIRT_TURN.indexOf(`float ${name}(`)); return SHIRT_TURN.slice(from + 1, SHIRT_TURN.indexOf('\n}', from)); };
  /** výpočty přímo z textu shaderu, vektorové řádky rozepsané ručně */
  const swap = (glsl: string, line: string, js: string) => { expect(glsl).toContain(line); return glsl.replace(line, js); };
  const build = (top: V, end: V, scale: number) => {
    const names = ['uArmTop', 'uArmEnd', 'uShirt', 'smoothstep', 'mix', 'step'], values = [top, end, { z: scale }, smooth, mix, (edge: number, x: number) => +(x >= edge)];
    const seam = new Function(...names, 'p', scalars(inside('shirtSeam'))).bind(null, ...values) as (p: V) => number;
    let body = swap(inside('shirtTurn'), 'vec3 axis = normalize(uArmEnd - uArmTop), d = vec3(abs(p.x), p.yz) - uArmTop;', `let l = Math.hypot(uArmEnd.x - uArmTop.x, uArmEnd.y - uArmTop.y, uArmEnd.z - uArmTop.z), axis = { x: (uArmEnd.x - uArmTop.x) / l, y: (uArmEnd.y - uArmTop.y) / l, z: (uArmEnd.z - uArmTop.z) / l }, d = { x: Math.abs(p.x) - uArmTop.x, y: p.y - uArmTop.y, z: p.z - uArmTop.z };`);
    body = swap(body, 'd -= axis * dot(d, axis);', 'const k = d.x * axis.x + d.y * axis.y + d.z * axis.z; d = { x: d.x - axis.x * k, y: d.y - axis.y * k, z: d.z - axis.z * k };');
    body = swap(body, 'dot(d, normalize(vec3(-axis.y, axis.x, 0.0)))', '(d.y * axis.x - d.x * axis.y) / Math.hypot(axis.x, axis.y)');
    const turn = new Function(...names, 'shirtSeam', 'p', 'onArm', 'n', scalars(body)).bind(null, ...values, seam) as (p: V, arm: number, n: { x: number; y: number }) => number;
    return { seam, turn: (x: number, y: number, z: number, arm: number) => turn({ x, y, z }, arm, { x: 0.0135, y: 22 }) };
  };
  type V = { x: number; y: number; z: number };
  it.each(['man', 'woman'])('%s: na rukávu jdou podél paže a rovnoměrně kolem ní, na trupu svisle', async (id) => {
    const body = await load(id), v = (b: readonly number[]): V => ({ x: b[0], y: b[1], z: b[2] }), top = v(body.bones[BONE.L_UPPER_ARM]), end = v(body.bones[ultraBone('L_HAND')]), k = BODIES.find((b) => b.id === id)!.height / 1.78;
    const { seam, turn } = build(top, end, k), l = Math.hypot(end.x - top.x, end.y - top.y, end.z - top.z), axis = [(end.x - top.x) / l, (end.y - top.y) / l, (end.z - top.z) / l];
    const flat = Math.hypot(axis[0], axis[1]), out = [-axis[1] / flat, axis[0] / flat, 0], side = [axis[1] * out[2] - axis[2] * out[1], axis[2] * out[0] - axis[0] * out[2], axis[0] * out[1] - axis[1] * out[0]];
    const around = (t: number, angle: number) => { const q = [top.x, top.y, top.z].map((c, d) => c + axis[d] * l * t + 0.05 * (Math.cos(angle) * out[d] + Math.sin(angle) * side[d])); return { at: turn(q[0], q[1], q[2], 1), seam: seam({ x: q[0], y: q[1], z: q[2] }) }; };
    for (let n = 0; n < 24; n++) {
      const angle = (n / 24) * 2 * Math.PI, a = around(0.5, angle), next = around(0.5, angle + Math.PI / 12);
      expect(a.seam).toBeGreaterThan(0);
      // 22 pruhů na obvod, přeskok ±π je celý počet pruhů
      const step = Math.abs(next.at - a.at); expect(Math.min(step, Math.abs(22 - step))).toBeCloseTo(22 / 24, 4);
      // podél paže se pruh nevlní (kresba se opakuje po celých pruzích)
      const drift = around(0.85, angle).at - a.at; expect(Math.abs(drift - Math.round(drift / 22) * 22)).toBeLessThan(1e-4);
    }
    for (const x of [0.02, 0.05]) for (const y of [0.15, 0.3, 0.4]) expect(turn(x, top.y - y, 0.12, 0)).toBeCloseTo(turn(x, top.y - 0.1, 0.12, 0), 6);
    // šev: ramenní kloub leží na trupu, vnější strana paže už na rukávu
    expect(seam(top)).toBeLessThan(0); expect(seam({ ...top, x: top.x + 0.08 * k })).toBeGreaterThan(0);
  });
});
