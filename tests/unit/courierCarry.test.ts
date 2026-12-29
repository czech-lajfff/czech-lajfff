import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BAG_HANDLE, PARCEL_BOTTOM, courierParcel, layHandle, type ParcelKind } from '../../src/activities/courierBag';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { FINGER_ENDS, ultraBone } from '../../src/people/ultra/ultraRig';
import { Courier } from '../../src/activities/Courier';
import { BONE } from '../../src/player/avatarPose';
import { BODIES, CUT, archetypeIndex } from '../../src/people/archetypes';
import { Avatar, type AvatarOpts } from '../../src/player/Avatar';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

const settle = (a: Avatar, speed: number, frames = 60) => { for (let i = 0; i < frames; i++) a.animate(1 / 60, speed); a.root.updateMatrixWorld(true); };

describe('taška kurýra v ruce', () => {
  it.each([['bag', false], ['bag', true], ['box', false], ['box', true]] as [ParcelKind, boolean][])('%s (Ultra %s): ucho je nejvýš a vede jím dlaň, dno je v domluvené výšce', (kind, fine) => {
    const { geometry } = courierParcel(kind, fine);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(Math.abs(max.y - BAG_HANDLE)).toBeLessThan(0.01);
    expect(min.y).toBeCloseTo(-PARCEL_BOTTOM, 2);
    expect(Math.max(max.z, -min.z)).toBeLessThan(0.12);
    const p = geometry.attributes.position, normal = geometry.attributes.normal;
    for (let i = 0; i < p.count; i++) expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i) + normal.getX(i))).toBe(true);
    expect(p.count / 3).toBeLessThan(fine ? 2000 : 400);
  });

  it('krabice nesená oběma rukama má ucho položené na víku, jinde stojí', () => {
    const mesh = courierParcel('box'), p = mesh.geometry.attributes.position, standing = p.array.slice();
    const bounds = () => { mesh.geometry.computeBoundingBox(); return mesh.geometry.boundingBox!; };
    layHandle(mesh, 1);
    expect(bounds().max.y).toBeLessThan(0.115);
    expect(bounds().max.x).toBeLessThan(0.18); // smyčka nepřesahuje víko (půl délky 17 cm, půl hloubky 10 cm)
    expect(bounds().max.z).toBeLessThan(0.105);
    // popruh zůstává stejně dlouhý, jen se rozloží
    const length = (from: number, to: number, a: ArrayLike<number>) => { let sum = 0; for (let i = from + 72; i < to; i += 72) sum += Math.hypot(a[i] - a[i - 72], a[i + 1] - a[i - 71], a[i + 2] - a[i - 70]); return sum; };
    const start = mesh.userData.handle.start as number, up = length(start, p.array.length, standing), flat = length(start, p.array.length, p.array);
    expect(Math.abs(flat / up - 1), `${up} a ${flat} m`).toBeLessThan(0.15);
    layHandle(mesh, 0);
    expect([...p.array]).toEqual([...standing]);
    const bag = courierParcel('bag'), before = bag.geometry.attributes.position.array.slice();
    layHandle(bag, 1);
    expect(bag.geometry.attributes.position.array).toEqual(before);
  });

  it('taška je vyšší než širší a stěny míří ven', () => {
    const { geometry } = courierParcel('bag'), p = geometry.attributes.position, n = geometry.attributes.normal;
    let wide = 0, front = 0;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0.18) continue;
      wide = Math.max(wide, Math.abs(p.getX(i)));
      if (p.getY(i) < 0.05 && p.getZ(i) > 0.07 && Math.abs(n.getZ(i)) > 0.9) { front++; expect(n.getZ(i)).toBeGreaterThan(0); }
    }
    expect(front).toBeGreaterThan(0);
    expect(0.175 + PARCEL_BOTTOM).toBeGreaterThan(wide * 2);
  });

  it('při chůzi visí podél těla: nad zemí, mimo nohy a skoro bez kývání', () => {
    const a = new Avatar();
    a.setCarry('side');
    settle(a, 1.4);
    const hand = new THREE.Vector3(), box = new THREE.Box3();
    for (let i = 0; i < 80; i++) { a.animate(1 / 60, 1.4); a.root.updateMatrixWorld(true); box.expandByPoint(a.carryPoint(hand)); }
    const k = a.root.scale.x;
    expect(box.max.z - box.min.z).toBeLessThan(0.2 * k);
    expect(box.min.y - BAG_HANDLE - 0.14).toBeGreaterThan(0.2);
    // vnitřní stěna tašky (půl hloubky 12 cm) je vně kyčle
    expect(-box.max.x - 0.12).toBeGreaterThan(0.12 * k);
    a.dispose();
  });

  it('sezení, plavání ani úder nesená taška nepřepíše', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.3); // stejná fáze pohybu obou postav
    for (const state of ['sit', 'swim', 'punch'] as const) {
      const free = new Avatar(), loaded = new Avatar();
      loaded.setCarry('side'); settle(loaded, 0);
      settle(free, 0);
      for (let i = 0; i < 60; i++) { free.animate(1 / 60, 0, state, undefined, 0.5); loaded.animate(1 / 60, 0, state, undefined, 0.5); }
      expect(loaded.canCarry).toBe(false);
      expect(loaded.holding).toBe(false);
      free.root.updateMatrixWorld(true); loaded.root.updateMatrixWorld(true);
      expect(loaded.carryPoint().distanceTo(free.carryPoint())).toBeLessThan(0.01);
      free.dispose(); loaded.dispose();
    }
    random.mockRestore();
  });

  it('při podání je dlaň před hrudníkem a po předání se paže vrátí', () => {
    const a = new Avatar(), hand = new THREE.Vector3(), free = new THREE.Vector3();
    settle(a, 0); a.carryPoint(free);
    a.setCarry('offer'); settle(a, 0); a.carryPoint(hand);
    expect(hand.z).toBeGreaterThan(0.35);
    expect(hand.y).toBeGreaterThan(0.95);
    a.setCarry(null); settle(a, 0); a.carryPoint(hand);
    expect(hand.distanceTo(free)).toBeLessThan(0.03);
    a.dispose();
  });
});

it('odložený nákup při úderu za chůze stojí na místě a dál než na krok nezůstane', () => {
  const player = { pos: new THREE.Vector3(5, 0, 5), heading: 0, onGround: true, swimming: false, skating: false, speed: 1.4 };
  const parcel = new THREE.Object3D();
  const c = Object.assign(Object.create(Courier.prototype) as object, { ctx: { player, collision: { groundAt: () => ({ y: 0 }) } }, putAt: null, ensureParcel: () => parcel }) as unknown as { putAt: THREE.Vector3 | null; canPutDown: boolean; putDown(): void };
  expect(c.canPutDown).toBe(true);
  c.putDown();
  const at = parcel.position.clone();
  expect(at.y).toBeCloseTo(PARCEL_BOTTOM);
  player.pos.x += 0.6; c.putDown();
  expect(parcel.position.equals(at)).toBe(true);
  expect(c.canPutDown).toBe(true);
  player.pos.x += 1;
  expect(c.canPutDown).toBe(false);
  c.putAt = null; player.skating = true;
  expect(c.canPutDown).toBe(false);
});

describe('podrobná postava (Ultra) s taškou', () => {
  const HAND = new Set((['R_HAND', 'R_FINGERS', 'R_FINGERTIPS', 'R_THUMB'] as const).map(ultraBone)), ARM = new Set([...HAND, ultraBone('R_FOREARM'), ultraBone('R_UPPER_ARM')]);
  const LEFT_ARM = new Set((['L_HAND', 'L_FINGERS', 'L_FINGERTIPS', 'L_THUMB', 'L_FOREARM', 'L_UPPER_ARM', 'L_ELBOW_HALF', 'R_ELBOW_HALF'] as const).map(ultraBone).concat(FINGER_ENDS));
  /** skutečná síť těla ze souboru, textury nejsou potřeba */
  async function detailed(opts?: AvatarOpts): Promise<Avatar> {
    const parse = GLTFLoader.prototype.parseAsync;
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
      return parse.call(this, new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra/'))}`)).buffer, '');
    });
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => new THREE.DataTexture(new Uint8Array(4), 1, 1) as never);
    setUltraPeople(true);
    const a = new Avatar(opts);
    await vi.waitFor(() => { if (!a.detailed) throw Error('postava se nenačetla'); }, 20_000);
    return a;
  }
  /** vrcholy postavy vůči uchu; u každého kost s největší vahou */
  type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  // V jedné postavě jsou vazby vrcholů na kosti stejné pro všechny snímky.
  // Ponecháme pořadí sčítání i volbu první kosti při rovnosti vah.
  function influences(index: Attribute, weight: Attribute) {
    const main = new Uint16Array(index.count), start = new Uint32Array(index.count + 1);
    const bones: number[] = [], weights: number[] = [];
    for (let i = 0; i < index.count; i++) {
      let best = -Infinity;
      for (let j = 0; j < 4; j++) {
        const w = weight.getComponent(i, j), bone = index.getComponent(i, j);
        if (w > best) { main[i] = bone; best = w; }
        if (w) { bones.push(bone); weights.push(w); }
      }
      start[i + 1] = bones.length;
    }
    return { main, start, bones, weights, index, weight };
  }
  const bindings = new WeakMap<THREE.SkinnedMesh, ReturnType<typeof influences>>();
  function vertices(a: Avatar, each: (v: THREE.Vector3, bone: number) => void): void {
    a.root.updateMatrixWorld(true);
    const grip = a.carryPoint(), v = new THREE.Vector3();
    a.detailed!.group.traverse(o => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      const index = m.geometry.attributes.skinIndex, weight = m.geometry.attributes.skinWeight;
      m.skeleton.update();
      let binding = bindings.get(m);
      if (!binding || binding.index !== index || binding.weight !== weight) {
        binding = influences(index, weight);
        bindings.set(m, binding);
      }
      const { main, start, bones, weights } = binding;
      const all = m.skeleton.boneMatrices!, pos = m.geometry.attributes.position, morphed = m.morphTargetInfluences?.some(x => x !== 0);
      // Matice jsou afinní: přepočet vrcholu do světa nepotřebuje dělení homogenní souřadnicí.
      const mats = m.skeleton.bones.map((_, b) => new THREE.Matrix4().fromArray(all, b * 16)
        .premultiply(m.bindMatrixInverse).premultiply(m.matrixWorld).multiply(m.bindMatrix).elements);
      for (let i = 0; i < index.count; i++) {
        if (morphed) { each(m.localToWorld(m.getVertexPosition(i, v)).sub(grip), main[i]); continue; }
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        v.set(0, 0, 0);
        for (let j = start[i]; j < start[i + 1]; j++) {
          const w = weights[j], e = mats[bones[j]];
          v.x += (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
          v.y += (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
          v.z += (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
        }
        each(v.sub(grip), main[i]);
      }
    });
  }

  /** Mezera mezi nákladem a tělem i oblečením při chůzi a běhu; krabice ±17 × ±10 cm, taška ±13 × ±7,8 cm. */
  function clearOfLegs(a: Avatar, what: string, least: number, most: number): void {
    for (const kind of ['bag', 'box'] as const) {
      const front = kind === 'box' && a.boxInFront, [half, deep] = kind === 'box' ? [0.17, 0.1] : [0.13, 0.078];
      a.setCarry(front ? 'front' : 'side');
      for (const [speed, frames] of [[1.4, 24], [4, 16]]) {
        settle(a, speed);
        let gap = 1, lean = 0, near = '', sunk = 0;
        for (let i = 0; i < frames; i++) {
          a.animate(1 / 20, speed);
          a.root.updateMatrixWorld(true);
          const down = a.carryPoint().sub(a.bones[BONE.R_UPPER_ARM].getWorldPosition(new THREE.Vector3()));
          if (!front) lean = Math.max(lean, Math.atan2(-down.x, -down.y) * 180 / Math.PI);
          vertices(a, (v, bone) => {
            const arm = ARM.has(bone) || LEFT_ARM.has(bone);
            if (front && arm && Math.abs(v.z) < deep && v.y < -0.155 && v.y > -BAG_HANDLE - PARCEL_BOTTOM) sunk = Math.max(sunk, half - Math.abs(v.x));
            if (arm || v.y > -0.05 || v.y < -BAG_HANDLE - PARCEL_BOTTOM) return;
            if (front ? Math.abs(v.x) < half && v.y < -0.15 : Math.abs(v.z) < half) { const now = (front ? -v.z : v.x) - deep; if (now < gap) { gap = now; near = `kost ${bone} v ${v.toArray().map(x => x.toFixed(2))}`; } }
          });
          // obě dlaně leží na bocích krabice i při kroucení trupu
          if (front) for (const side of [0, 1] as const) {
            const palm = a.palmPoint(side).sub(a.carryPoint());
            expect(Math.abs(Math.abs(palm.x) - half), `${what}: dlaň ${side} na boku krabice`).toBeLessThan(0.05);
            expect(Math.abs(palm.z), `${what}: dlaň ${side} u středu`).toBeLessThan(0.06);
          }
        }
        if (process.env.MEZERA) console.log('M', what, kind, front ? 'před tělem' : 'u boku', speed, gap.toFixed(3), lean.toFixed(1), front ? `${near}, ruka v krabici ${sunk.toFixed(3)}` : '');
        // prsty se o stěnu opřou, do lepenky nezajedou
        expect(sunk, `${what}: ruka v krabici`).toBeLessThan(0.012);
        expect(gap, `${what} ${kind}, rychlost ${speed}: ${near}`).toBeGreaterThan(least);
        expect(gap, `${what} ${kind}, rychlost ${speed}`).toBeLessThan(most);
        // paže sama visí 6–7° od svislice; dál než 23° by vypadala jako křídlo
        expect(lean, `odklon paže: ${what} ${kind}, rychlost ${speed}`).toBeLessThan(23);
      }
    }
  }

  // aspoň 1 cm vzduchu i s tím, o co látku odsadí shader (nejvýš 1,8 cm); děti nosí tašku pro dospělé, látka u nich odstává méně
  it.each(BODIES.flatMap((b, body) => b.cuts.map(cut => [b.id, Object.keys(CUT)[cut], body, cut] as const)))('taška ani krabice neprochází oblečením (%s, %s)', async (id, name, body, cut) => {
    const a = await detailed({ arch: archetypeIndex(body, cut) });
    try { clearOfLegs(a, `${id} ${name}`, BODIES[body].kind === 'child' ? 0.01 : 0.028, 0.25); } finally { a.dispose(); setUltraPeople(false); vi.restoreAllMocks(); }
  }, 60_000);

  it('ruce i náklad přecházejí mezi způsoby nesení plynule', async () => {
    const a = await detailed({ arch: archetypeIndex(BODIES.findIndex(b => b.id === 'senior-woman'), CUT.COAT_WINTER) });
    const hands = (['L_HAND', 'R_HAND'] as const).map(ultraBone), bones = () => { a.root.updateMatrixWorld(true); let s: THREE.Skeleton | undefined; a.detailed!.group.traverse(o => { s ??= (o as THREE.SkinnedMesh).skeleton; }); return hands.map(i => s!.bones[i]); };
    const pose = () => bones().map(b => ({ at: b.getWorldPosition(new THREE.Vector3()), turn: b.getWorldQuaternion(new THREE.Quaternion()) }));
    try {
      expect(a.boxInFront).toBe(true);
      for (const [from, to] of [['offer', 'front'], ['front', 'offer'], [null, 'front'], ['front', null], ['offer', 'side'], ['side', 'offer'], [null, 'side']] as const) {
        a.setCarry(from); settle(a, 0, 90);
        const start = a.carryAlong;
        a.setCarry(to);
        const last = [0, 0], row: string[][] = [[], []];
        let was = pose(), load = from ? a.carryPoint() : null, along = from ? start : a.carryAlong, moved = [0, 0], turned = [0, 0], path = [0, 0], jump = [0, 0], loadMoved = 0, loadTurned = 0;
        for (let f = 0; f < 30; f++) {
          a.animate(1 / 60, 0);
          const now = pose();
          for (const i of [0, 1]) {
            const step = now[i].at.distanceTo(was[i].at);
            path[i] += step; jump[i] = Math.max(jump[i], Math.abs(step - last[i])); last[i] = step;
            if (process.env.MEZERA) row[i].push((step * 100).toFixed(1));
            moved[i] = Math.max(moved[i], now[i].at.distanceTo(was[i].at));
            turned[i] = Math.max(turned[i], now[i].turn.angleTo(was[i].turn) * 180 / Math.PI);
          }
          if (to) {
            const at = a.carryPoint();
            if (load) loadMoved = Math.max(loadMoved, at.distanceTo(load));
            loadTurned = Math.max(loadTurned, Math.abs(a.carryAlong - along) * 90);
            load = at; along = a.carryAlong;
          }
          was = now;
        }
        const what = `${from} → ${to}: zápěstí ${moved.map(x => (x * 100).toFixed(1))} cm, ${turned.map(x => x.toFixed(0))}°, náklad ${(loadMoved * 100).toFixed(1)} cm, ${loadTurned.toFixed(1)}°`;
        if (process.env.MEZERA) console.log('P', what, '| dráha', path.map(x => (x * 100).toFixed(0)), 'skok', jump.map(x => (x * 100).toFixed(1)), '\nR', row[0].join(' '), '\nR', row[1].join(' '));
        // přechod trvá 18 snímků: ruka se rozjede i zastaví pozvolna a nikdy nejede o moc rychleji než v průměru
        for (const i of [0, 1]) {
          expect(moved[i], what).toBeLessThan(Math.max(0.01, 2.2 * path[i] / 18));
          expect(jump[i], what).toBeLessThan(0.015);
        }
        expect(Math.max(...turned), what).toBeLessThan(18);
        expect(loadMoved, what).toBeLessThan(0.07);
        expect(loadTurned, what).toBeLessThan(8);
        if (to === 'front' || from === 'front') expect(a.carryAlong, what).toBe(0); // krabice zůstává napříč
      }
    } finally { a.dispose(); setUltraPeople(false); vi.restoreAllMocks(); }
  }, 60_000);

  it('prsty svírají ucho kolem dokola a taška ani krabice při chůzi nezasáhne do nohou', async () => {
    const a = await detailed();
    try {
      for (const kind of ['side', 'offer'] as const) {
        a.setCarry(kind); settle(a, 0);
        // ucho vede podél těla (osa z), při podání napříč (osa x)
        const slices = [-0.02, 0, 0.02].map(slice => ({ slice, angles: [] as number[], near: 1 }));
        vertices(a, (v, bone) => {
          if (!HAND.has(bone)) return;
          const across = kind === 'side' ? v.x : v.z, along = kind === 'side' ? v.z : v.x;
          const length = Math.hypot(across, v.y);
          if (length > 0.055) return;
          for (const sample of slices) {
            if (Math.abs(along - sample.slice) > 0.012) continue;
            sample.angles.push(Math.atan2(v.y, across));
            sample.near = Math.min(sample.near, length);
          }
        });
        for (const { slice, angles, near } of slices) {
          angles.sort((p, q) => p - q);
          const gaps = angles.map((x, i) => ({ from: x, size: (i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI) - x })), open = gaps.reduce((p, q) => (q.size > p.size ? q : p));
          const deg = (x: number) => (x * 180 / Math.PI).toFixed(0), note = `${kind} ${slice}: mezera ${deg(open.size)}° od ${deg(open.from)}°, nejblíž ${(near * 1000).toFixed(0)} mm`;
          expect(open.size, note).toBeLessThan(Math.PI * 0.75);
          // ucho leží na prstech: zespodu (−90° ± 40°) mezera není
          expect(angles.some(x => Math.abs(x + Math.PI / 2) < 0.7), note).toBe(true);
        }
      }
      clearOfLegs(a, 'bez kabátu', 0.05, 0.2);
    } finally { a.dispose(); setUltraPeople(false); vi.restoreAllMocks(); }
  }, 60_000);
});
