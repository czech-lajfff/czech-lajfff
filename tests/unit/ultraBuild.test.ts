import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodyOf, farFurGeometry, maskedGeometry } from '../../src/people/ultra/ultraAssets';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { bodyCaches, shapedBody } from '../../src/people/ultra/ultraBuild';
import { Surface } from '../../src/people/ultra/ultraGuard';
import { hoodiePart } from '../../src/people/ultra/ultraHoodie';
import { BONE } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { PLAIN_FACE } from '../../src/people/features';
import { guardParts } from '../../src/people/ultra/ultraGuard';

const load = async (id: string) => { const f = readFileSync(`public/people-ultra/${id}.glb`); return bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(f).buffer, '')); };

describe('stavba těla', () => {
  it.each(['man', 'man-broad', 'woman', 'woman-bob', 'senior-man', 'senior-woman'])('%s: oděv drží nad kůží, výšky, hlava a chodidla zůstávají', async (id) => {
    const data = await load(id), neck = data.bones[BONE.HEAD][1], ankle = data.bones[BONE.L_FOOT][1], waist = data.bones[BONE.SPINE][1];
    const plain = shapedBody(id, data, 0);
    expect(plain.id).toBe(id); expect(plain.body).toBe(data);
    /** obrys dílu na vodorovných paprscích z osy těla; paže stranou nevadí, paprsek jde jen do poloviny ramen */
    const outline = (body: typeof data, name: string) => {
      const s = new Surface().add(body.parts.get(name)!, 0), out: number[] = [];
      for (let y = waist - 0.05; y < data.bones[BONE.CHEST][1]; y += 0.02) for (const a of [-0.6, -0.3, 0, 0.3, 0.6, 2.6, 2.9, Math.PI, 3.4, 3.7]) out.push(s.far(0, y, 0, Math.sin(a), 0, Math.cos(a), 0.4));
      return out;
    };
    const cloth = outline(data, 'jacket'), skin = outline(data, 'skin');
    for (const build of [-1, 1]) {
      const { body } = shapedBody(id, data, build), was = data.parts.get('skin')!.geometry.getAttribute('position'), now = body.parts.get('skin')!.geometry.getAttribute('position'), n = body.parts.get('skin')!.geometry.getAttribute('normal');
      let moved = 0;
      for (let i = 0; i < was.count; i++) {
        const y = was.getY(i), d = Math.hypot(now.getX(i) - was.getX(i), now.getZ(i) - was.getZ(i));
        if (Math.abs(now.getY(i) - y) > 1e-6 || ((y > neck + 0.046 || y < ankle) && d > 1e-6) || !(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-3)) throw new Error(`vrchol ${i}, y ${y} → ${now.getY(i)}, posun ${d}, normála ${n.getX(i)} ${n.getY(i)} ${n.getZ(i)}, dřív ${[0, 1, 2].map((c) => data.parts.get("skin")!.geometry.getAttribute("normal").getComponent(i, c))}`);
        moved = Math.max(moved, d);
      }
      expect(moved).toBeGreaterThan(0.01); expect(moved).toBeLessThan(0.09);
      const over = outline(body, 'jacket'), under = outline(body, 'skin');
      let rays = 0;
      over.forEach((c, i) => {
        if (c < 0 || under[i] < 0 || cloth[i] < skin[i]) return;
        rays++; expect(c - under[i], `${build} paprsek ${i}`).toBeGreaterThan((cloth[i] - skin[i]) * 0.8 - 1e-3);
        expect((under[i] - skin[i]) * build).toBeGreaterThan(0);
      });
      expect(rays).toBeGreaterThan(80);
    }
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it.each(['man', 'woman'])('%s: mikina se šije na upravené tělo, ne na předlohu, a uvolní se s ním', async (id) => {
    const data = await load(id), wear = (body: typeof data) => { if (!body.parts.has('hoodie')) body.parts.set('hoodie', hoodiePart(body)); return body.parts.get('hoodie')!; };
    // předlohu už někdo v mikině nosí
    const plain = wear(data), lease = shapedBody(id, data, 0.9);
    expect(lease.body.parts.has('hoodie')).toBe(false); expect(lease.body.parts.get('hoodie')).toBeUndefined();
    const stout = wear(lease.body);
    expect(stout).not.toBe(plain); expect(wear(lease.body)).toBe(stout); expect(data.parts.get('hoodie')).toBe(plain);
    const { bones } = data, zc = 0.012;
    const hoodie = new Surface().add(stout, 0), skin = new Surface().add(lease.body.parts.get('skin')!, 0);
    let rays = 0;
    for (let y = bones[BONE.SPINE][1]; y < bones[BONE.CHEST][1]; y += 0.02) for (const a of [-0.6, -0.3, 0, 0.3, 0.6, 2.6, 2.9, Math.PI, 3.4, 3.7]) {
      const over = hoodie.far(0, y, zc, Math.sin(a), 0, Math.cos(a), 0.5), under = skin.far(0, y, zc, Math.sin(a), 0, Math.cos(a), 0.5);
      if (over < 0 || under < 0) continue;
      rays++; expect(over - under, `výška ${y}, úhel ${a}`).toBeGreaterThan(0);
    }
    expect(rays).toBeGreaterThan(60);
    let freed = 0;
    stout.geometry.addEventListener('dispose', () => freed++); plain.geometry.addEventListener('dispose', () => freed += 10);
    lease.release();
    for (const b of [0.2, 0.3]) shapedBody(id, data, b).release();
    expect(freed).toBe(1);
  });

  it('používaná stavba zůstává, z nepoužívaných jen poslední dvě a uvolní se i se všemi díly', async () => {
    const data = await load('man'), take = (b: number) => { const l = shapedBody('man', data, b), g = maskedGeometry(l.id, 'skin', l.body.parts.get('skin')!, 0), state = { freed: 0 }; g.addEventListener('dispose', () => state.freed++); return { ...l, g, state }; };
    const worn = take(0.1), again = take(0.1);
    expect(again.g).toBe(worn.g);
    again.release(); again.release(); // druhé vrácení nic nepřidá, první zájemce ji drží dál
    const guard = guardParts(worn.id, worn.body, bodyDims(0), 'light');
    let guardFreed = 0;
    for (const g of [guard.skirt, guard.rifle, ...guard.rigid.map((r) => r.geometry)]) g.addEventListener('dispose', () => guardFreed++);
    const tried = [0.2, 0.3, 0.4, 0.5, 0.6].map((b) => { const t = take(b); t.release(); return t; });
    expect(tried.map((t) => t.state.freed)).toEqual([1, 1, 1, 0, 0]);
    expect(worn.state.freed).toBe(0);
    worn.release(); // naposledy použitá před ostatními, odejde hned
    expect(worn.state.freed).toBeGreaterThan(0); expect(guardFreed).toBeGreaterThanOrEqual(2 + guard.rigid.length);
    const plain = take(0); plain.release(); for (const b of [0.7, 0.8, 0.9]) take(b).release();
    expect(plain.state.freed).toBe(0); expect(take(0).g).toBe(plain.g);
  });

  it.each([['man', 'short', false], ['woman', 'long', true]] as const)('%s: řada postav s batohem a šálou, vlasy %s, brusle %s, nenechá žádnou geometrii navíc, ani když se příprava zruší', async (who, hair, skates) => {
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, ''); });
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => new THREE.Texture());
    const live = new Set<THREE.BufferGeometry>(), set = THREE.BufferGeometry.prototype.setAttribute, dispose = THREE.BufferGeometry.prototype.dispose;
    vi.spyOn(THREE.BufferGeometry.prototype, 'setAttribute').mockImplementation(function (this: THREE.BufferGeometry, name, a) { live.add(this); return set.call(this, name, a); });
    vi.spyOn(THREE.BufferGeometry.prototype, 'dispose').mockImplementation(function (this: THREE.BufferGeometry) { live.delete(this); dispose.call(this); });
    const index = BODIES.findIndex((b) => b.id === who), dims = bodyDims(index), base = generatePerson(1, { temp: -5 }), arch = ARCHETYPES.findIndex((a) => a.body === index && a.cut === ARCHETYPES[base.arch].cut);
    const wear = { ...base.wear!, head: null, bag: 'backpack' as const };
    const make = (build: number, alive = () => true) => UltraFigure.create({ arch: arch < 0 ? 0 : arch, hair, skates, palette: base.palette, swim: false, face: { ...PLAIN_FACE, build }, wear }, makeBones(dims), base.palette.map((c) => new THREE.Color(c)), dims, alive);
    const shared = () => [...live].filter((g) => g.userData.shared).length, keys = () => bodyCaches.flatMap((c) => [...c.keys()]).filter((k) => k.startsWith(`${who}~`));
    const wearOne = async (build: number) => { const f = (await make(build))!; const fur = (f as unknown as { fur: { geometry: THREE.BufferGeometry } | null }).fur; expect(!!fur).toBe(hair === 'short'); if (fur) farFurGeometry(fur.geometry); f.dispose(); };
    for (const b of [-0.1, -0.2, -0.3]) await wearOne(b);
    const settled = shared();
    expect(keys().some((k) => k.includes('backpack'))).toBe(true);
    // tažení posuvníkem: všechny přípravy běží zároveň a platí až poslední
    const dragged = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((n) => make(n / 10, () => n === 7)));
    expect(dragged.map((f) => !!f)).toEqual([false, false, false, false, false, false, true]);
    dragged[6]!.dispose(); dragged[6]!.dispose();
    for (const b of [-0.4, -0.5, -0.6]) await wearOne(b);
    expect(new Set(keys().map((k) => k.split('~')[1])).size).toBe(2);
    expect(shared()).toBe(settled);
  }, 60_000);
});
