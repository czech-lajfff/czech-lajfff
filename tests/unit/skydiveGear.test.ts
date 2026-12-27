import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { BodySurface, TORSO } from '../../src/player/bodyStraps';
import { canopyToggle, riserPoints } from '../../src/player/canopyPose';
import { skydiveGear, SkydiveOutfit } from '../../src/sports/skydiveGear';
import { canopyMaterial } from '../../src/sports/canopyMaterial';
import { gather, PACK_TIMES, PACKING, packPose, sackRing, UNPACKED } from '../../src/sports/chutePacking';
import { canopyFill, FILL_SECONDS, LAID, laidPoint, ParachuteMesh } from '../../src/sports/parachuteMesh';

const bounds = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);

describe('výstroj parašutisty', () => {
  it('instruktor tandemu stahuje poutka oběma i jednou rukou, cestující je nedrží', () => {
    const avatar = new Avatar({}), scene = new THREE.Scene(), chute = new ParachuteMesh();
    for (let i = 0; i < 40; i++) avatar.animate(0.05, 0, 'canopy', undefined, 1);
    avatar.root.updateMatrixWorld(true);
    const skin = new THREE.Color(0xbe8765), grip = new THREE.Color(0xf49b2b);
    for (const pull of [[0, 0], [0.45, 0.45], [0.9, 0.9], [0.1, 0.7]] as const) {
      chute.update(scene, avatar, true, true, 3, pull);
      const g = (scene.getObjectByName('parachute') as THREE.Mesh).geometry, at = g.getAttribute('position'), col = g.getAttribute('color'), wide = g.getAttribute('aLine'), v = new THREE.Vector3();
      const same = (i: number, c: THREE.Color) => Math.abs(col.getX(i) - c.r) + Math.abs(col.getY(i) - c.g) + Math.abs(col.getZ(i) - c.b) < 0.01;
      for (const side of [0, 1] as const) {
        const mid = new THREE.Vector3(); let n = 0, near = 9;
        for (let i = 0; i < at.count; i++) if (Math.abs(wide.getW(i)) > 0.01 && same(i, grip) && at.getX(i) > 0 === (side === 0)) { mid.add(v.fromBufferAttribute(at, i)); n++; }
        mid.divideScalar(n);
        for (let i = 0; i < at.count; i++) if (same(i, skin)) near = Math.min(near, v.fromBufferAttribute(at, i).distanceTo(mid));
        expect(near, `ruka instruktora ${side} při ${pull}`).toBeLessThan(0.06);
        expect(avatar.palmPoint(side).distanceTo(mid)).toBeGreaterThan(0.25);
        if (pull[side] > 0.85) expect(mid.y).toBeLessThan(avatar.dims.beltY + 0.45);
      }
    }
  });

  it('ruce při brzdění stáhnou poutka řidiček k bokům a dlaně je drží celou dráhu', () => {
    const avatar = new Avatar({ scale: 1.03 }), d = avatar.dims;
    for (const pull of [0, 0.25, 0.5, 0.75, 1]) {
      avatar.setToggles([pull, pull * 0.5]);
      for (let i = 0; i < 40; i++) avatar.animate(0.05, 0, 'canopy');
      avatar.root.updateMatrixWorld(true);
      for (const side of [0, 1] as const) {
        const at = new THREE.Vector3(...canopyToggle(d, side, side ? pull * 0.5 : pull)).multiplyScalar(avatar.scale);
        expect(avatar.palmPoint(side).distanceTo(at)).toBeLessThan(0.01);
      }
    }
    expect(canopyToggle(d, 0, 1)[1]).toBeLessThan(d.beltY + 0.1);
  });

  it('sbalený padák je na zádech, popruhy leží na těle a váhy kostí se sečtou na jedničku', () => {
    const avatar = new Avatar({}), body = new BodySurface(avatar.root), packed = skydiveGear(avatar.root, avatar.dims, 'solo', false).geometry;
    const back = body.hit([0, avatar.dims.chestY, 0], [0, 0, -1], TORSO)!.t, box = bounds(packed);
    expect(-box.min.z - back).toBeGreaterThan(0.1);
    expect(-box.min.z - back).toBeLessThan(0.25);
    expect(box.max.x).toBeLessThan(0.3);
    const p = packed.getAttribute('position'), w = packed.getAttribute('skinWeight');
    let front = 0;
    for (let i = 0; i < p.count; i++) {
      expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 4);
      if (p.getZ(i) > 0.05 && p.getY(i) > avatar.dims.beltY && p.getY(i) < avatar.dims.shoulderY) front = Math.max(front, p.getZ(i));
    }
    const chest = body.hit([0, avatar.dims.chestY, 0], [0, 0, 1], TORSO)!.t;
    expect(front).toBeLessThan(chest + 0.08);
    const open = bounds(skydiveGear(avatar.root, avatar.dims, 'solo', true).geometry), student = bounds(skydiveGear(avatar.root, avatar.dims, 'student', false).geometry);
    expect(open.min.z).toBeGreaterThan(box.min.z + 0.01);
    expect(-student.min.z).toBeLessThan(back + 0.05);
  });

  it('postroj zůstává na těle při pádu i pod vrchlíkem a po seskoku zmizí', () => {
    const avatar = new Avatar({}), outfit = new SkydiveOutfit(), count = () => { let n = 0; avatar.root.traverse((o) => { if (o.name === 'body-gear') n++; }); return n; };
    outfit.wear(avatar, 'solo', false);
    outfit.wear(avatar, 'solo', false);
    expect(count()).toBe(1);
    outfit.wear(avatar, 'solo', true);
    expect(count()).toBe(1);
    outfit.remove(avatar);
    expect(count()).toBe(0);
    const scene = new THREE.Scene();
    new ParachuteMesh().update(scene, avatar, true, false);
    expect(scene.getObjectByName('parachute')?.visible).toBe(true);
  });

  it('ruce drží řidičky a nosné popruhy vycházejí z ramen, i u jinak vysoké postavy', () => {
    for (const scale of [0.92, 1, 1.08]) {
      const avatar = new Avatar({ scale }), d = avatar.dims, scene = new THREE.Scene(), chute = new ParachuteMesh();
      for (let i = 0; i < 40; i++) avatar.animate(0.05, 0, 'canopy');
      chute.update(scene, avatar, true, false);
      avatar.root.updateMatrixWorld(true);
      const p = (scene.getObjectByName('parachute') as THREE.Mesh).geometry.getAttribute('position'), v = new THREE.Vector3(), q = new THREE.Vector3(), l = d.forearm + d.handLen / 2;
      const nearest = (at: THREE.Vector3) => { let best = 9; for (let i = 0; i < p.count; i++) best = Math.min(best, q.fromBufferAttribute(p, i).distanceTo(at)); return best; };
      for (const side of [0, 1] as const) {
        const s = side ? -1 : 1;
        avatar.bones[side ? 7 : 5].localToWorld(v.set(s * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0));
        expect(v.distanceTo(new THREE.Vector3(...canopyToggle(d, side)).multiplyScalar(scale))).toBeLessThan(0.005);
        expect(nearest(v)).toBeLessThan(0.07);
        // popruh začíná v ramenním popruhu postroje, ne vedle trupu
        expect(nearest(new THREE.Vector3(...riserPoints(d, side, true)[0]).multiplyScalar(scale))).toBeLessThan(0.03);
        expect(Math.abs(riserPoints(d, side, true)[0][0])).toBeLessThan(d.shoulderX);
      }
    }
  });

  it('vrchlík se po otevření plní postupně, popruhy v rukou se přitom nehnou', () => {
    let last = canopyFill(0);
    for (let t = 0.1; t <= FILL_SECONDS + 0.05; t += 0.1) { const f = canopyFill(t); expect(f.width).toBeGreaterThanOrEqual(last.width); expect(f.length).toBeGreaterThanOrEqual(last.length); last = f; }
    expect(last).toEqual({ length: 1, width: 1 });
    for (const tandem of [false, true]) {
      const avatar = new Avatar({}), scene = new THREE.Scene(), chute = new ParachuteMesh();
      const shape = (t: number) => { chute.update(scene, avatar, true, tandem, t); const g = (scene.getObjectByName('parachute') as THREE.Mesh).geometry; return { size: bounds(g).getSize(new THREE.Vector3()), at: Float32Array.from(g.getAttribute('position').array) }; };
      const full = shape(9), start = shape(0.02), half = shape(0.8), again = shape(FILL_SECONDS);
      expect(start.size.x).toBeLessThan(1.2); expect(half.size.x).toBeGreaterThan(start.size.x); expect(half.size.x).toBeLessThan(full.size.x);
      expect(again.at).toEqual(full.at);
      const top = riserPoints(avatar.dims, 0, true)[1][1];
      for (let i = 1; i < full.at.length; i += 3) if (full.at[i] <= top) expect([start.at[i - 1], start.at[i], start.at[i + 1]]).toEqual([full.at[i - 1], full.at[i], full.at[i + 1]]);
    }
  });

  it('po dosednutí si vrchlík plynule lehne za skokana a zůstane rozložený na zemi i ve svahu', () => {
    const avatar = new Avatar({}), scene = new THREE.Scene(), chute = new ParachuteMesh(), slope = (_x: number, z: number) => 200 + (z - 5) * 0.15;
    avatar.root.position.set(3, 200, 5); avatar.root.rotation.set(0, 0, 0);
    chute.land(scene, avatar, slope);
    const mesh = scene.getObjectByName('parachute') as THREE.Mesh, at = mesh.geometry.getAttribute('position'), points = () => Array.from({ length: at.count }, (_, i) => [at.getX(i) + 3, at.getY(i) + 200, at.getZ(i) + 5]);
    let last = points();
    const cloth = last.flatMap((p, i) => p[1] > 203.7 ? [i] : []), here = { x: 3, z: 5 };
    for (let t = 0; t < 8; t += 1 / 30) {
      expect(chute.settle(1 / 30, here, () => true)).toBe(true);
      const now = points();
      const above = now.map((p) => p[1] - slope(p[0], p[2]));
      expect(Math.min(...above)).toBeGreaterThan(0);
      expect(Math.max(...now.map((p, i) => Math.hypot(p[0] - last[i][0], p[1] - last[i][1], p[2] - last[i][2])))).toBeLessThan(0.5);
      if (t > LAID.fall + 0.1) { expect(Math.max(...cloth.map((i) => above[i]))).toBeLessThan(0.4); expect(Math.max(...cloth.map((i) => now[i][2]))).toBeLessThan(5); }
      if (Math.abs(t % 0.5) < 1 / 30) for (let i = 0; i < at.count; i++) if (!mesh.geometry.boundingSphere!.containsPoint(new THREE.Vector3().fromBufferAttribute(at, i))) throw new Error(`bod ${i} je mimo obálku v ${t.toFixed(2)} s`);
      last = now;
    }
    const from = (far: number, unseen: boolean) => chute.settle(0.1, { x: 3, z: 5 + far }, () => unseen);
    expect(from(LAID.away - 0.5, true)).toBe(true); expect(from(LAID.far - 0.5, false)).toBe(true); expect(mesh.visible).toBe(true);
    expect(from(LAID.away + 0.5, true)).toBe(false); expect(mesh.visible).toBe(false);
    chute.land(scene, avatar, slope); chute.settle(LAID.fall + 0.1, here, () => false);
    expect(from(LAID.far + 0.5, false)).toBe(false); expect(mesh.visible).toBe(false);
    chute.update(scene, avatar, true, false); // další seskok má zase plný vrchlík
    expect(new THREE.Box3().setFromBufferAttribute(at as THREE.BufferAttribute).max.y).toBeGreaterThan(4.5);
    expect(laidPoint(0, 4.6, 0, 0, () => 0)).toEqual([0, 4.6, 0]);
  });

  it('šňůry po dosednutí visí z ramen k látce, po odepnutí leží na zemi', () => {
    const avatar = new Avatar({}), scene = new THREE.Scene(), chute = new ParachuteMesh(), here = { x: 0, z: 0 };
    chute.land(scene, avatar, () => 0);
    const mesh = scene.getObjectByName('parachute') as THREE.Mesh, g = mesh.geometry, at = g.getAttribute('position'), what = g.getAttribute('aCloth'), dir = g.getAttribute('aLine');
    const cords = Array.from({ length: at.count }, (_, i) => i).filter((i) => what.getZ(i) < 0);
    const top = () => Math.max(...cords.map((i) => at.getY(i)));
    const run = (s: number, worn: boolean, from = here) => { for (let t = 0; t < s; t += 1 / 30) chute.settle(1 / 30, from, () => false, worn); };
    run(LAID.fall + 0.5, true);
    const shoulder = riserPoints(avatar.dims, 0, true)[0];
    expect(Math.min(...cords.map((i) => Math.hypot(at.getX(i) - shoulder[0], at.getY(i) - shoulder[1], at.getZ(i) - shoulder[2])))).toBeLessThan(0.05);
    run(1, false);
    expect(top()).toBeLessThan(0.5);
    run(5, false);
    expect(top()).toBeLessThan(0.5); expect(Math.min(...cords.map((i) => at.getY(i)))).toBeGreaterThan(0.01);
    // každá šňůra má jednotkový směr, z něj se ve shaderu natočí ke kameře
    for (const i of cords) { expect(Math.hypot(dir.getX(i), dir.getY(i), dir.getZ(i))).toBeCloseTo(1, 4); expect(dir.getW(i)).not.toBe(0); }
    const normal = g.getAttribute('normal');
    for (let i = 0; i < at.count; i++) expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeGreaterThan(0.9);
    // kdo hned odejde, šňůry za sebou netáhne
    chute.land(scene, avatar, () => 0); run(LAID.fall, true); run(LAID.drop + 0.1, true, { x: 1, z: 0 });
    expect(top()).toBeLessThan(0.5);
  });

  it('ruce látku stáhnou k sobě, celá se vejde do vaku a pohyb nikde neskočí', () => {
    expect(PACK_TIMES.done).toBeGreaterThan(60); expect(PACK_TIMES.done).toBeLessThan(120);
    // body ležící látky po celé ploše i na šňůrách
    const spots: [number, number, number][] = [];
    for (let x = -3.1; x <= 3.1; x += 0.31) for (let z = -4.7; z <= -2.5; z += 0.2) spots.push([x, z, 1]);
    for (let z = -2.4; z <= 0; z += 0.2) spots.push([0.2, z, 0]);
    let last = packPose(0), before = spots.map(([x, z, c]) => gather(x, z, 0.12, c, last.packed));
    spots.forEach(([x, z], i) => expect(before[i]).toEqual([x, z, 0.12]));
    expect(gather(1, -3, 0.1, 1, UNPACKED)).toEqual([1, -3, 0.1]);
    for (let t = 1 / 30; t < PACK_TIMES.done; t += 1 / 30) {
      const p = packPose(t), now = spots.map(([x, z, c]) => gather(x, z, 0.12, c, p.packed)), far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (far(p.left, last.left) > 0.12 || far(p.right, last.right) > 0.12) throw new Error(`ruka skočila v ${t.toFixed(2)} s`);
      now.forEach((q, i) => { if (far(q, before[i]) > 0.12) throw new Error(`látka skočila v ${t.toFixed(2)} s u ${spots[i]}: ${before[i]} → ${q}`); if (!(q[2] > 0)) throw new Error(`látka v ${t} s u ${spots[i]} má výšku ${q[2]}`); });
      if (p.sack && last.sack && far(p.sack, last.sack) > 0.09) throw new Error(`vak skočil v ${t.toFixed(2)} s`);
      for (const h of [p.left, p.right]) expect(h[1]).toBeGreaterThan(0.02);
      // při zvedání a přehození leží dlaně na povrchu vaku, ne v látce
      if (p.sack && !p.snug && t > PACK_TIMES.lift + 0.1) for (const h of [p.left, p.right]) {
        const v = (h[1] - p.sack[1]) / sackRing(1, 1, 1)[1];
        if (v < 1) expect(Math.hypot(h[0] - p.sack[0], h[2] - p.sack[2]) - 1.08 * sackRing(Math.max(0, v), 1, p.packed.close)[0], `dlaň v ${t.toFixed(2)} s`).toBeGreaterThan(0.01);
      }
      if (p.helmet && last.helmet && (far(p.helmet.at, last.helmet.at) > 0.09 || Math.abs(p.helmet.tilt - last.helmet.tilt) > 0.12)) throw new Error(`přilba skočila v ${t.toFixed(2)} s`);
      // připnutá přilba leží na vaku, i když se při přehození stáhne
      if (p.helmet && p.sack && !p.snug && t > PACK_TIMES.lift) { const gap = Math.hypot(p.helmet.at[0] - p.sack[0], p.helmet.at[2] - p.sack[2]) - sackRing(0.5, 1, p.packed.close)[0]; expect(gap).toBeGreaterThan(0); expect(gap).toBeLessThan(0.06); }
      // přilbu nesou obě ruce, dokud není na vaku
      if (p.helmet && t < PACK_TIMES.lift) for (const h of [p.left, p.right]) expect(far(h, p.helmet.at)).toBeLessThan(0.18);
      last = p; before = now;
    }
    // ruka vede vak až na záda, u popruhu na rameni skončí a teprve pak sjede dolů
    const worn = packPose(PACK_TIMES.slung - 0.01), end = packPose(PACK_TIMES.done - 0.01);
    expect(worn.sack![2]).toBeLessThan(-0.25); expect(worn.right[1]).toBeGreaterThan(1.2); expect(worn.right[2]).toBeLessThan(0.2);
    expect(end.right[1]).toBeLessThan(1.05); expect(end.sack).toBeNull();
    const heap = packPose(PACK_TIMES.bag - 0.01).packed, full = packPose(PACK_TIMES.bag + PACKING.bag + PACKING.close * 0.65).packed;
    const [wide] = sackRing(0.4, 1, 1);
    for (const [x, z, c] of spots) {
      const h = gather(x, z, 0.12, c, heap), q = gather(x, z, 0.12, c, full);
      expect(Math.hypot(h[0], h[1] + 2.4)).toBeLessThan(0.9);
      expect(Math.hypot(q[0], q[1] + 2.4)).toBeLessThan(wide); expect(q[2]).toBeLessThan(sackRing(1, 1, 1)[1]);
    }
  });

  it('vak sedí na zádech a má popruhy přes ramena, přilba s ním není', () => {
    const avatar = new Avatar({}), box = bounds(skydiveGear(avatar.root, avatar.dims, 'bag', true).geometry), d = avatar.dims, outfit = new SkydiveOutfit();
    const back = new BodySurface(avatar.root).hit([0, d.chestY, 0], [0, 0, -1], TORSO)!.t;
    expect(-box.min.z - back).toBeGreaterThan(0.15); expect(-box.min.z - back).toBeLessThan(0.35);
    expect(box.max.z).toBeGreaterThan(0.08); expect(box.max.y).toBeLessThan(d.shoulderY + 0.12); expect(box.max.x).toBeLessThan(0.3);
    outfit.wear(avatar, 'bag', true); expect(avatar.root.getObjectByName('body-gear')).toBeTruthy(); outfit.remove(avatar);
  });

  it('vrchlík vrhá i přijímá stín a obě varianty látky mají všechny úpravy shaderu', () => {
    const avatar = new Avatar({}), scene = new THREE.Scene();
    new ParachuteMesh().update(scene, avatar, true, true);
    const mesh = scene.getObjectByName('parachute') as THREE.Mesh;
    expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
    for (const ultra of [false, true]) {
      const { vertexShader, fragmentShader } = THREE.ShaderLib.physical, sh = { uniforms: {}, vertexShader, fragmentShader };
      const mat = canopyMaterial(ultra);
      mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
      for (const part of ['vCloth = aCloth', 'vDirectionalShadowCoord[1].z -=', 'vLampL']) expect(sh.vertexShader).toContain(part);
      for (const part of ['float folds', 'float seam =', 'normal = nonPerturbedNormal', '#define RE_Direct RE_Direct_Canopy', 'vLampL']) expect(sh.fragmentShader).toContain(part);
      expect('NYLON' in (mat.defines ?? {})).toBe(ultra);
    }
    expect(canopyMaterial(true).customProgramCacheKey()).not.toBe(canopyMaterial(false).customProgramCacheKey());
  });
});
