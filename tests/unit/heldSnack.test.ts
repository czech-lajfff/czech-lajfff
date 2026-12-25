import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HeldSnack, type SnackDeps } from '../../src/city/HeldSnack';
import { Meal, PORTIONS, readSnack } from '../../src/city/snackMeal';
import { morselGeometry, snackGeometry } from '../../src/city/snackModel';
import { Avatar } from '../../src/player/Avatar';
import type { Interaction } from '../../src/core/ctx';
import { caffeineAlertness, drinkCaffeine, readCaffeine } from '../../src/player/caffeine';
import { advanceAlcohol, drinkAlcohol } from '../../src/player/alcohol';
import type { SnackItem, SnackPose } from '../../src/player/snackPose';

const KEYS = Object.keys(PORTIONS), ITEMS: SnackItem[] = ['mug', 'cup', 'trdelnik', 'tray'];
/** sní celou porci po krocích `dt`; vrací dobu a součet podílů */
function eat(m: Meal, dt = 0.05) {
  let time = 0, sum = 0, jump = 0, was = m.pose();
  while (!m.done && time < 3600) { sum += m.update(dt); time += dt; const p = m.pose(); jump = Math.max(jump, Math.abs(p.bite - was.bite), Math.abs(p.left! - was.left!)); was = p; }
  return { time, sum, jump };
}

describe('jídlo a pití v ruce', () => {
  it('jí se skutečné minuty, porce dá dohromady celek a ruka se hýbe plynule', () => {
    for (const key of KEYS) {
      const m = new Meal(key), { time, sum, jump } = eat(m), min = PORTIONS[key].minutes;
      expect(time / 60).toBeGreaterThan(min * 0.85); expect(time / 60).toBeLessThanOrEqual(min);
      expect(sum).toBeCloseTo(1, 6);
      expect(jump).toBeLessThan(0.12);
      // dojedený obal zůstane v klidu v ruce
      for (let i = 0; i < 200; i++) expect(m.update(0.05)).toBe(0);
      expect(m.pose()).toMatchObject({ bite: 0 }); expect(m.pose().left).toBeCloseTo(0, 6);
    }
  });
  it('odložení nic nesní a rozdělané sousto vrátí na tácek', () => {
    const m = new Meal('item.sausage');
    while (!m.morsel) m.update(0.05);
    expect(m.visible).toBeLessThan(m.left);
    m.pause();
    expect([m.morsel, m.eaten, m.pose().bite]).toEqual([false, 0, 0]);
    expect(m.visible).toBe(m.left);
  });
  it('čaj po doušcích dá stejně kofeinu jako najednou a v hrnku se liší od svařáku i punče', () => {
    const none = readCaffeine(), whole = drinkCaffeine(none, 1000, 'item.tea');
    let sips = none; for (let i = 0; i < 20; i++) sips = drinkCaffeine(sips, 1000, 'item.tea', 1 / 20);
    expect(caffeineAlertness(sips, 4000)).toBeCloseTo(caffeineAlertness(whole, 4000), 9); expect(caffeineAlertness(whole, 4000)).toBeGreaterThan(0.3);
    expect(readCaffeine(JSON.parse(JSON.stringify(sips))).events).toHaveLength(20);
    const looks = ['item.mulledWine', 'item.punch', 'item.tea'].map((key) => Array.from(snackGeometry('mug', 0.8, false, key).getAttribute('color').array).join());
    expect(new Set(looks).size).toBe(3);
  });
  it('uložení přečte jen známé položky a rozumný postup', () => {
    expect(readSnack({ key: 'item.trdelnik', eaten: 3 })).toEqual({ key: 'item.trdelnik', eaten: 3 });
    for (const bad of [undefined, null, 5, {}, { key: 'toString', eaten: 0 }, { key: 'item.beer', eaten: 0 }, { key: 'item.trdelnik', eaten: 99 }, { key: 'item.trdelnik', eaten: -1 }, { key: 'item.trdelnik', eaten: 0.5 }]) expect(readSnack(bad)).toBeUndefined();
  });
  it('svařák po doušcích dá stejně alkoholu jako najednou', () => {
    const none = { at: 0, level: 0, doses: [] }, whole = drinkAlcohol(none, 'item.mulledWine', 'man', 1000);
    let sips = none as ReturnType<typeof drinkAlcohol>;
    for (let i = 0; i < 20; i++) sips = drinkAlcohol(sips, 'item.mulledWine', 'man', 1000, 1 / 20);
    expect(advanceAlcohol(sips, 3e6).level).toBeCloseTo(advanceAlcohol(whole, 3e6).level, 9);
  });
});

describe('modely do ruky', () => {
  const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
  it('drží dohodnuté rozměry kolem úchopu a jsou úsporné', () => {
    const want: Record<SnackItem, [number, number, number]> = { mug: [-0.05, 0.045, 0.08], cup: [-0.07, 0.07, 0.095], trdelnik: [-0.022, 0.108, 0.07], tray: [0, 0.035, 0.2] };
    for (const item of ITEMS) for (const fine of [false, true]) {
      const g = snackGeometry(item, 1, fine), b = box(g), [low, high, wide] = want[item];
      expect(Math.abs(b.min.y - low)).toBeLessThan(0.005); expect(Math.abs(b.max.y - high)).toBeLessThan(0.006);
      expect(Math.abs(b.max.x - b.min.x - wide)).toBeLessThan(0.012);
      expect(g.index!.count / 3).toBeLessThan(fine ? 9000 : 2200);
      for (const a of Object.values(g.attributes)) expect(Array.from(a.array).every(Number.isFinite)).toBe(true);
    }
  });
  it('kousek klobásy leží řezem k ústům a řez je světlejší než kůrka', () => {
    for (const fine of [false, true]) {
      const g = morselGeometry(fine), b = box(g), p = g.getAttribute('position'), n = g.getAttribute('normal'), col = g.getAttribute('color');
      // osa podél z, průřez kulatý
      expect(Math.abs(b.max.z - b.min.z - 0.024)).toBeLessThan(0.001); expect(b.max.x - b.min.x).toBeCloseTo(b.max.y - b.min.y, 3); expect(b.max.y).toBeLessThan(0.013);
      const sum = { cut: [0, 0], side: [0, 0] };
      for (let i = 0; i < p.count; i++) {
        const part = Math.abs(n.getZ(i)) > 0.99 && Math.hypot(p.getX(i), p.getY(i)) < 0.0113 ? sum.cut : Math.abs(n.getZ(i)) < 0.1 ? sum.side : null;
        if (part) { part[0] += col.getX(i) + col.getY(i) + col.getZ(i); part[1]++; }
      }
      expect(sum.cut[0] / sum.cut[1]).toBeGreaterThan(2 * sum.side[0] / sum.side[1]);
      expect(g.index!.count / 3).toBeLessThan(fine ? 1600 : 100);
    }
  });
  it('jídlo ubývá, prázdný obal zůstane', () => {
    const at = (item: SnackItem, left: number) => box(snackGeometry(item, left, false));
    expect(at('trdelnik', 0.5).max.y).toBeLessThan(at('trdelnik', 1).max.y - 0.03);
    expect(at('trdelnik', 0.5).min.y).toBe(at('trdelnik', 1).min.y);
    for (const item of ITEMS) expect(snackGeometry(item, 0, true).index!.count).toBeGreaterThan(100);
    expect(at('tray', 0).max.y).toBeLessThan(0.03);
    // krajíc chleba vyčnívá nad okraj tácku, ale nesahá pod dno ani ven
    const plate = at('tray', 0), full = at('tray', 1); expect(full.max.y).toBeGreaterThan(0.032); expect(full.max.y).toBeLessThan(0.045);
    expect(full.min.y).toBeGreaterThanOrEqual(plate.min.y - 1e-6); expect(full.max.z).toBeLessThan(plate.max.z + 0.004);
    // z trdelníku zbude jen ubrousek, žádné těsto
    expect(at('trdelnik', 0).max.y).toBeLessThan(0.031);
    expect(snackGeometry('trdelnik', 0, false).index!.count).toBeLessThan(snackGeometry('trdelnik', 0.1, false).index!.count / 2);
  });
  it('plochy míří ven: kelímek zvenku, hladina a tácek nahoru', () => {
    // první zásah paprskem zvenku musí být čelní plocha, jinak by byla věc děravá
    const hit = (g: THREE.BufferGeometry, from: [number, number, number], dir: [number, number, number]) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize());
      const both = ray.intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))[0], front = ray.intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial()))[0];
      return !!both && !!front && Math.abs(both.distance - front.distance) < 0.004;
    };
    for (const item of ['mug', 'cup', 'trdelnik'] as const) for (const left of [1, 0.4]) for (const y of [-0.01, 0.02]) for (let a = 0.1; a < 6.2; a += 0.7)
      expect(hit(snackGeometry(item, left, false), [Math.sin(a), y, Math.cos(a)], [-Math.sin(a), 0, -Math.cos(a)]), `${item} ${left} ${y} ${a}`).toBe(true);
    for (const item of ITEMS) for (const x of [0.004, 0.05].slice(0, item === 'tray' ? 2 : 1)) expect(hit(snackGeometry(item, 0.6, false), [x, 1, 0.003], [0, -1, 0]), item).toBe(true);
  });
});

describe('věc v ruce hráče', () => {
  function hold(key: string) {
    const offers: Interaction[] = [], tasted: number[] = [], state = { free: true, eyes: false, held: true, bag: false, bin: 9 }, notes: string[] = [];
    let pose: SnackPose | null = null;
    const avatar = { root: { visible: true }, get holding() { return state.bag; }, setSnack: (s: SnackPose | null) => { pose = s; }, snackAt: (p: THREE.Vector3) => { p.set(1, 1, 1); return state.held && pose !== null; }, pinchAt: (_: number, p: THREE.Vector3) => p.set(0, 1, 0) };
    const scene = new THREE.Scene();
    const held = new HeldSnack({ scene, player: { pos: { x: 0, y: 0, z: 0 } }, hud: { notify: (s: string) => notes.push(s) }, offerInteraction: (i: Interaction) => offers.push(i) } as never, {
      avatar: () => avatar, free: () => state.free, eyes: () => state.eyes, fine: () => false, taste: (_k: string, s: number) => tasted.push(s), compile: () => Promise.resolve(),
      furniture: { forEachNear: (_x: number, _z: number, r: number, cb: (k: string, x: number, z: number, h: number, y: number) => void) => { if (state.bin < r) { cb('bench', 0, 0, 0, 0); cb('waste_basket', state.bin, 0, 0, 0); } } },
    } as unknown as SnackDeps);
    held.take(key);
    const run = (s: number, dt = 0.1) => { for (let i = 0; i < s / dt; i++) { offers.length = 0; held.update(dt); held.place(); } };
    return { held, state, offers, tasted, notes, run, scene, shown: () => scene.children[0]?.visible === true, pose: () => pose };
  }
  it('běh, telefon i vůz jídlo odloží a potom pokračuje, kde skončil', async () => {
    const h = hold('item.trdelnik');
    await Promise.resolve(); h.run(60);
    const n = h.tasted.length;
    expect(n).toBeGreaterThan(1); expect(h.shown()).toBe(true);
    h.state.free = false; h.run(300);
    expect([h.tasted.length, h.pose(), h.shown()]).toEqual([n, null, false]);
    h.state.free = true; h.run(60);
    expect(h.tasted.length).toBeGreaterThan(n); expect(h.shown()).toBe(true);
  });
  it('taška a jídlo nejsou v ruce zároveň: od prvního snímku s taškou se jídlo nekreslí, nejí ani nenabízí koš', async () => {
    const h = hold('item.sausage'); await Promise.resolve(); h.run(60);
    const n = h.tasted.length; expect(h.shown()).toBe(true);
    // kurýr vezme tašku až po kroku jídla v tomtéž snímku
    h.held.update(0.1); h.state.bag = true; h.held.place(); expect(h.shown()).toBe(false);
    h.state.bin = 1; h.run(120);
    expect([h.tasted.length, h.pose(), h.shown(), h.offers.length, h.held.unfinished]).toEqual([n, null, false, 0, true]);
    h.state.bag = false; h.run(60);
    expect(h.tasted.length).toBeGreaterThan(n); expect(h.shown()).toBe(true);
  });
  it('z první osoby se věc nekreslí, ale jí se dál; bez držení v ruce se nejí', async () => {
    const h = hold('item.lemonade'); await Promise.resolve();
    h.state.eyes = true; h.run(60);
    expect(h.shown()).toBe(false); expect(h.tasted.length).toBeGreaterThan(0);
    const n = h.tasted.length; h.state.held = false; h.run(60);
    expect(h.tasted.length).toBeLessThanOrEqual(n + 1);
  });
  it('koš na dosah nabídne vyhození zbytku, po dojedení obalu; pak je ruka volná', async () => {
    const h = hold('item.sausage'); await Promise.resolve();
    h.run(2); expect(h.offers).toHaveLength(0);
    h.state.bin = 1; h.run(2); const rest = h.offers[0].label;
    h.run(480);
    expect(h.notes).toHaveLength(1); expect(h.tasted.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(h.offers).toHaveLength(1); expect(h.offers[0].label).not.toBe(rest); expect(h.held.unfinished).toBe(false);
    h.offers[0].action();
    expect([h.held.current, h.pose(), h.shown(), h.held.save()]).toEqual([null, null, false, undefined]);
    h.run(2); expect(h.offers).toHaveLength(0);
  });
  it('uložení a načtení vrátí věc do ruky, nová hra ji sebere', () => {
    const h = hold('item.mulledWine'); h.run(120);
    const saved = h.held.save()!; expect(saved.eaten).toBeGreaterThan(1);
    h.held.load(undefined); expect(h.held.current).toBeNull();
    h.held.load(JSON.parse(JSON.stringify(saved))); expect(h.held.save()).toEqual(saved);
  });
  it('skutečná postava: jídlo a taška se v ruce vystřídají, nikdy nejsou vidět spolu', async () => {
    const a = new Avatar(), scene = new THREE.Scene(); scene.add(a.root);
    const held = new HeldSnack({ scene, player: { pos: { x: 0, y: 0, z: 0 } }, hud: { notify: () => {} }, offerInteraction: () => {} } as never, {
      avatar: () => a, free: () => true, eyes: () => false, fine: () => false, taste: () => {}, compile: () => Promise.resolve(), furniture: { forEachNear: () => {} },
    });
    held.take('item.sausage'); await Promise.resolve();
    const seen: string[] = [], frames = (n: number) => { for (let i = 0; i < n; i++) {
      held.update(1 / 30); a.animate(1 / 30, 0); held.place();
      const now = `${scene.children.some((o) => o !== a.root && o.visible) ? 'jídlo' : ''}${a.holding ? 'taška' : ''}`; if (now !== seen.at(-1)) seen.push(now);
    } };
    frames(60); a.setCarry('side'); frames(60); a.setCarry(null); frames(90); a.setCarry('front'); frames(60);
    expect(seen).toEqual(['', 'jídlo', 'taška', '', 'jídlo', 'taška']);
    a.dispose();
  });
  it('nová věc místo prázdného obalu: ruka klesne se starou, novou zvedne až potom; vyhozená se neukáže', async () => {
    const a = new Avatar(), scene = new THREE.Scene(); scene.add(a.root);
    const held = new HeldSnack({ scene, player: { pos: { x: 0, y: 0, z: 0 } }, hud: { notify: () => {} }, offerInteraction: () => {} } as never, {
      avatar: () => a, free: () => true, eyes: () => false, fine: () => false, taste: () => {}, compile: () => Promise.resolve(), furniture: { forEachNear: () => {} },
    });
    const size = (item: SnackItem, left: number) => snackGeometry(item, left, false).index!.count, group = () => scene.children.find((o) => o !== a.root)!;
    const seen: number[] = [], frames = (n: number) => { for (let i = 0; i < n; i++) {
      held.update(1 / 30); a.animate(1 / 30, 0); held.place();
      const now = group().visible ? (group().children[0] as THREE.Mesh).geometry.index!.count : 0; if (now !== seen.at(-1)) seen.push(now);
    } };
    const mug = size('mug', 0), roll = size('trdelnik', 1); expect(mug).not.toBe(roll);
    held.take('item.mulledWine', PORTIONS['item.mulledWine'].bites); await Promise.resolve(); frames(60);
    held.take('item.trdelnik'); frames(60);
    expect(seen).toEqual([0, mug, 0, roll]);
    held.discard(); held.take('item.mulledWine', PORTIONS['item.mulledWine'].bites); frames(60);
    expect(seen).toEqual([0, mug, 0, roll, 0, mug]);
    a.dispose();
  });
  it('dopitý hrnek po načtení už k ústům nejde', () => {
    const m = new Meal('item.mulledWine', PORTIONS['item.mulledWine'].bites);
    for (let i = 0; i < 2000; i++) { expect(m.update(0.1)).toBe(0); expect(m.pose().bite).toBe(0); }
  });
  it('kousek klobásy u úst se dotýká nakreslených prstů a horní hranou zůstává u rtů', async () => {
    const a = new Avatar(), scene = new THREE.Scene(); scene.add(a.root);
    const held = new HeldSnack({ scene, player: { pos: { x: 0, y: 0, z: 0 } }, hud: { notify: () => {} }, offerInteraction: () => {} } as never, {
      avatar: () => a, free: () => true, eyes: () => false, fine: () => false, taste: () => {}, compile: () => Promise.resolve(), furniture: { forEachNear: () => {} },
    });
    held.take('item.sausage'); await Promise.resolve();
    const v = new THREE.Vector3(), q = new THREE.Vector3(), tri = new THREE.Triangle(); let checked = 0;
    for (let i = 0; i < 300; i++) {
      held.update(1 / 30); a.animate(1 / 30, 0); held.place();
      const morsel = scene.children.find((o) => o !== a.root)?.children[1] as THREE.Mesh | undefined;
      if (!morsel?.visible || !held.current!.morsel || held.current!.pose().bite < 1) continue;
      scene.updateMatrixWorld(true);
      const g = a.mesh.geometry, ix = g.index!, si = g.getAttribute('skinIndex'), pts = Array.from({ length: si.count }, (_, k) => a.mesh.getVertexPosition(k, new THREE.Vector3()).applyMatrix4(a.mesh.matrixWorld));
      let near = 1;
      // kosti ruky jsou až za čtrnácti kostmi postavy
      for (let k = 0; k < ix.count; k += 3) if (si.getX(ix.getX(k)) >= 14) near = Math.min(near, tri.set(pts[ix.getX(k)], pts[ix.getX(k + 1)], pts[ix.getX(k + 2)]).closestPointToPoint(morsel.position, q).distanceTo(morsel.position));
      // poloměr kousku je 12,5 mm
      expect(near).toBeLessThan(0.0135);
      const d = a.dims, lips = a.bones[3].localToWorld(v.set(0, d.chinY - d.neckY + 0.024 * d.height, d.lipZ));
      expect(new THREE.Box3().setFromObject(morsel).max.y - lips.y).toBeLessThan(0.007);
      checked++; if (checked > 3) break;
    }
    expect(checked).toBeGreaterThan(3);
    a.dispose();
  });
  it('sousto klobásy je po celou cestu mezi palcem a prsty a u úst ještě vidět', async () => {
    const a = new Avatar(), scene = new THREE.Scene(); scene.add(a.root);
    const held = new HeldSnack({ scene, player: { pos: { x: 0, y: 0, z: 0 } }, hud: { notify: () => {} }, offerInteraction: () => {} } as never, {
      avatar: () => a, free: () => true, eyes: () => false, fine: () => false, taste: () => {}, compile: () => Promise.resolve(), furniture: { forEachNear: () => {} },
    });
    held.take('item.sausage'); await Promise.resolve();
    const tip = new THREE.Vector3(); let seen = 0, top = 0;
    for (let i = 0; i < 300; i++) {
      held.update(1 / 30); a.animate(1 / 30, 0); held.place();
      const morsel = scene.children.find((o) => o !== a.root)?.children[1];
      if (!morsel?.visible || !held.current!.morsel) continue;
      seen++; top = Math.max(top, held.current!.pose().bite);
      expect(morsel.position.distanceTo(a.pinchAt(1, tip))).toBeLessThan(0.0031);
    }
    expect(seen).toBeGreaterThan(30); expect(top).toBe(1);
    a.dispose();
  });
});
