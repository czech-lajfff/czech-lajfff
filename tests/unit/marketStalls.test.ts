import { describe, expect, it } from 'vitest';
import { Box3, Frustum, Matrix4, OrthographicCamera, PerspectiveCamera, Vector3, type BatchedMesh, type BufferGeometry } from 'three';
import { HUT_LOOKS } from '../../src/city/ultra/marketGeometry';
import { HUT_ROOFS, marketLayout } from '../../src/city/ultra/marketLayout';
import { MarketCrowd, marketPeople, thinGuests, type MarketCrowdContext } from '../../src/city/ultra/marketPeople';
import { bulbPlaces, MarketStalls, STALL_FAR_TRIS, STALL_NEAR_TRIS, stallGeometry, stallShadows } from '../../src/world/marketStalls';

const stalls = marketLayout({ x: 0, z: 0 }, [], (x) => x * 0.01);
const tris = (g: BufferGeometry) => g.index!.count / 3;

describe('stánky vánočního trhu mimo Ultra', () => {
  it('drží strop trojúhelníků, půdorys a mají platnou geometrii', () => {
    for (let i = 0; i < 8; i++) for (const near of [true, false]) {
      const g = stallGeometry({ ...stalls[i], x: 0, y: 0, z: 0, heading: 0 }, i, near), b = new Box3().setFromBufferAttribute(g.getAttribute('position') as never);
      expect(tris(g)).toBeLessThanOrEqual(near ? STALL_NEAR_TRIS : STALL_FAR_TRIS);
      expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(1.95);
      expect(b.min.y).toBeCloseTo(-0.12, 5); expect(b.max.y).toBeLessThan(3.5);
      expect(Math.max(-b.min.z, b.max.z)).toBeLessThan(1.7);
      expect(Array.from(g.getAttribute('position').array).every(Number.isFinite)).toBe(true);
      // plocha kouká tam, kam její normála
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), at = (k: number) => new Vector3().fromBufferAttribute(p, k);
      for (let k = 0; k < g.index!.count; k += 3) {
        const [a, b2, c] = [0, 1, 2].map((q) => at(g.index!.getX(k + q))), face = b2.sub(a).cross(c.sub(a));
        expect(face.length()).toBeGreaterThan(1e-5);
        expect(face.normalize().dot(new Vector3().fromBufferAttribute(n, g.index!.getX(k)))).toBeGreaterThan(0.98);
      }
    }
  });
  it('stín vrhá hrubý obrys, v hlavním průchodu se nekreslí', () => {
    const s = stallShadows(stalls), view = (c: PerspectiveCamera | OrthographicCamera) => {
      c.position.set(60, 60, 60); c.lookAt(0, 0, 0); c.updateMatrixWorld();
      return s.intersectsFrustum(new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)));
    };
    // dřív stínilo 15 stánků po 76 trojúhelnících
    expect(tris(s.geometry)).toBeLessThan(1140);
    expect(view(new PerspectiveCamera(60, 1.6, 0.1, 5000))).toBe(false);
    expect(view(new OrthographicCamera(-80, 80, 80, -80, 1, 400))).toBe(true);
  });
  it('střechy mají stejné barvy jako v Ultra', () => {
    expect(HUT_LOOKS.map((pair) => pair.map((l) => l.roof))).toEqual(HUT_ROOFS);
  });
  it('jedna dávka, podrobné jen stánky u kamery', () => {
    const m = new MarketStalls(stalls, 0.35), mesh: BatchedMesh = m.mesh, count = (i: number) => mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i))!.count;
    expect(mesh.instanceCount).toBe(stalls.length);
    const eye = new Vector3(stalls[0].x, stalls[0].y + 1.7, stalls[0].z), far = stalls.map((_, i) => count(i));
    m.update(eye, 1);
    stalls.forEach((s, i) => { if (Math.hypot(s.x - eye.x, s.y + 1.5 - eye.y, s.z - eye.z) < 26) expect(count(i)).toBeGreaterThan(far[i]); else expect(count(i)).toBe(far[i]); });
    expect(count(0)).toBeGreaterThan(far[0]);
    m.update(new Vector3(500, 0, 0), 1);
    expect(stalls.map((_, i) => count(i))).toEqual(far);
  });
  it('žárovky svítí jen na blízkých stáncích a vejdou se do stropu spolu se stánkem', () => {
    const m = new MarketStalls(stalls, 0.3), per = bulbPlaces().length * 2;
    expect(m.bulbs.visible).toBe(false);
    for (let i = 0; i < 8; i++) expect(tris(stallGeometry(stalls[i], i, true)) + per).toBeLessThanOrEqual(STALL_NEAR_TRIS);
    m.update(new Vector3(stalls[0].x, stalls[0].y + 1.7, stalls[0].z), 1);
    const near = stalls.filter((s) => Math.hypot(s.x - stalls[0].x, s.y - stalls[0].y - 0.2, s.z - stalls[0].z) < 26).length;
    expect(m.bulbs.geometry.drawRange.count).toBe(near * per * 3);
    m.update(new Vector3(500, 0, 0), 1);
    expect(m.bulbs.visible).toBe(false);
  });
  it('zavřený stánek nemá zboží ani svítící vnitřek, zato řetěz ano, a není dražší než otevřený', () => {
    const glow = (g: BufferGeometry) => { const h = g.getAttribute('aHut'), out = new Set<number>(); for (let i = 0; i < h.count; i++) out.add(Math.round(h.getZ(i) * 100) / 100); return [...out].filter(Boolean); };
    for (let i = 0; i < 8; i++) for (const near of [true, false]) {
      const open = stallGeometry(stalls[i], i, near), shut = stallGeometry(stalls[i], i, near, false);
      expect(tris(shut)).toBeLessThan(tris(open));
      expect(glow(open).some((v) => v < 0.75)).toBe(true);
      expect(glow(shut)).toEqual(near ? [] : [0.8]);
    }
    const m = new MarketStalls(stalls, 0.35), at = (i: number) => m.mesh.getGeometryRangeAt(m.mesh.getGeometryIdAt(i))!.count / 3;
    const eye = new Vector3(stalls[0].x, stalls[0].y + 1.7, stalls[0].z);
    m.setOpen(false); m.update(eye, 1);
    expect(stalls.map((_, i) => at(i))).toEqual(stalls.map((s, i) => tris(stallGeometry(s, i, Math.hypot(s.x - eye.x, s.y + 1.5 - eye.y, s.z - eye.z) < 26, false))));
    expect(m.bulbs.visible).toBe(true);
    m.setOpen(true);
    expect(at(0)).toBe(tris(stallGeometry(stalls[0], 0, true)));
  });
  it('mimo Ultra stojí prodavači i omezený počet zákazníků jen v okolí hráče a po zavření odejdou', () => {
    const at = { x: stalls[0].x, z: stalls[0].z }, shadowless = new Set<number>();
    let id = 0, open = true, counters = 0;
    const people = { add: () => ++id, remove: () => {}, set: () => {}, get: () => undefined, setCounter: () => { counters++; }, setShadowless: (k: number, off = true) => { if (off) shadowless.add(k); else shadowless.delete(k); }, setState: () => {} } as unknown as MarketCrowdContext['people'];
    const crowd = new MarketCrowd({ people, dress: () => ({ temp: 2, month: 12 }), ground: () => 0, outdoors: () => true, player: () => at, time: () => ({ hours: 18, abs: 7e6, open }) }, stalls, undefined, true);
    for (let i = 0; i < 160; i++) crowd.update(0.05, true);
    const sellers = crowd.list.filter((p) => stalls.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 1)), guests = crowd.list.filter((p) => !sellers.includes(p));
    expect(sellers.length).toBeGreaterThanOrEqual(stalls.filter((s) => Math.hypot(s.x - at.x, s.z - at.z) < 38).length);
    expect(guests.length).toBeGreaterThan(12); expect(guests.length).toBeLessThanOrEqual(34);
    for (const p of crowd.list) { expect(Math.hypot(p.x - at.x, p.z - at.z)).toBeLessThan(41); expect(shadowless.has(p.id)).toBe(sellers.includes(p) || Math.hypot(p.x - at.x, p.z - at.z) > 20); }
    // za chůze stín mizí i se vrací: o 24 m dál a zpátky
    const casts = () => guests.filter((p) => crowd.list.includes(p) && !shadowless.has(p.id)).length, before = casts();
    at.x += 24; for (let i = 0; i < 20; i++) crowd.update(0.05, true);
    expect(casts()).toBeLessThan(before);
    for (const p of guests) if (crowd.list.includes(p)) expect(shadowless.has(p.id)).toBe(Math.hypot(p.x - at.x, p.z - at.z) > 20);
    at.x -= 24; for (let i = 0; i < 20; i++) crowd.update(0.05, true);
    expect(casts()).toBeGreaterThan(before / 2);
    expect(counters).toBe(0);
    open = false; crowd.update(0.05, true);
    expect(crowd.list).toHaveLength(0);
  });
  it('zákazníci stojí i před hráčem, který do uličky přišel pěšky', () => {
    const from = stalls[0], to = stalls[40], at = { x: from.x, z: from.z };
    const make = (at: { x: number; z: number }) => {
      let id = 0;
      const people = { add: () => ++id, remove: () => {}, set: () => {}, get: () => undefined, setCounter: () => {}, setShadowless: () => {}, setState: () => {} } as unknown as MarketCrowdContext['people'];
      return new MarketCrowd({ people, dress: () => ({ temp: 2, month: 12 }), ground: () => 0, outdoors: () => true, player: () => at, time: () => ({ hours: 19, abs: 7e6, open: true }) }, stalls, undefined, true);
    };
    const near = (c: MarketCrowd) => c.list.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < 25).map((p) => `${p.x.toFixed(2)} ${p.z.toFixed(2)}`).sort();
    const walker = make(at), way = Math.hypot(to.x - from.x, to.z - from.z);
    for (let i = 0; i < 40; i++) walker.update(0.05, true);
    for (let d = 0; d < way; d += 0.1) { at.x = from.x + (to.x - from.x) * d / way; at.z = from.z + (to.z - from.z) * d / way; walker.update(0.05, true); }
    const fresh = make(at);
    for (let i = 0; i < 100; i++) fresh.update(0.05, true);
    expect(near(fresh).filter((p) => !stalls.some((s) => { const [x, z] = p.split(' ').map(Number); return Math.hypot(s.x - x, s.z - z) < 1; })).length).toBeGreaterThan(8);
    expect(near(walker)).toEqual(near(fresh));
  });
  it('uprostřed cesty přes trh stojí zákazníci i do 20 m od hráče', () => {
    for (const [from, to] of [[[-55, 14], [40, 14]], [[14, 60], [14, -40]]]) {
      const at = { x: from[0], z: from[1] }, way = Math.hypot(to[0] - from[0], to[1] - from[1]);
      let id = 0, seen = 0;
      const people = { add: () => ++id, remove: () => {}, set: () => {}, get: () => undefined, setCounter: () => {}, setShadowless: () => {}, setState: () => {} } as unknown as MarketCrowdContext['people'];
      const crowd = new MarketCrowd({ people, dress: () => ({ temp: 2, month: 12 }), ground: () => 0, outdoors: () => true, player: () => at, time: () => ({ hours: 18, abs: 7e6, open: true }) }, stalls, undefined, true);
      const near = (p: { x: number; z: number }, r: number) => Math.hypot(p.x - at.x, p.z - at.z) < r;
      const guest = (p: { x: number; z: number }) => !stalls.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 1);
      for (let d = 0; d < way; d += 0.14) {
        at.x = from[0] + (to[0] - from[0]) * d / way; at.z = from[1] + (to[1] - from[1]) * d / way;
        crowd.update(0.1, true);
        if (stalls.filter((s) => near(s, 20)).length < 17) continue;
        seen++;
        expect(crowd.list.filter((p) => guest(p) && near(p, 20)).length).toBeGreaterThanOrEqual(9);
      }
      expect(seen).toBeGreaterThan(20);
    }
  });
  it('proředění nerozdělí dvojici, která stojí opodál', () => {
    for (let period = 1; period < 25; period++) {
    const all = marketPeople(stalls, period, 0.8), thin = thinGuests(all, stalls), pairs = (l: typeof all) => {
      const of = new Map<number, number>();
      for (const p of l) if (!p.seller && p.key % 100 > 3) of.set(Math.floor(p.key / 100), (of.get(Math.floor(p.key / 100)) ?? 0) + 1);
      return [...of.values()];
    };
    expect(thin.length).toBeLessThan(all.length);
    expect(pairs(thin).length).toBeGreaterThan(0);
    expect(pairs(thin).every((n) => n === 2)).toBe(true);
    for (const s of stalls) expect(thin.filter((p) => !p.seller && Math.hypot(p.x - s.x, p.z - s.z) < 40).length).toBeLessThanOrEqual(32);
    }
  });
  it('při nízkém FPS se u pultů blízko hráče postaví stejně zákazníků jako při vysokém', () => {
    const at = { x: stalls[20].x, z: stalls[20].z };
    const near = (dt: number) => {
      let id = 0;
      const people = { add: () => ++id, remove: () => {}, set: () => {}, get: () => undefined, setCounter: () => {}, setShadowless: () => {}, setState: () => {} } as unknown as MarketCrowdContext['people'];
      const crowd = new MarketCrowd({ people, dress: () => ({ temp: 2, month: 12 }), ground: () => 0, outdoors: () => true, player: () => at, time: () => ({ hours: 19, abs: 7e6, open: true }) }, stalls, undefined, true);
      for (let i = 0; i < 160; i++) crowd.update(dt, true);
      return crowd.list.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < 25 && !stalls.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 1)).length;
    };
    const fast = near(1 / 120);
    expect(fast).toBeGreaterThan(8);
    expect(near(0.6)).toBe(fast);
  });
});
