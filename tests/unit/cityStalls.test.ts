import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { generatePerson } from '../../src/people/generator';
import * as THREE from 'three';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { JOBS } from '../../src/activities/jobs/shift';
import { sellerWear, StallSellers, type Passer } from '../../src/city/StallSellers';
import { COUNTER_BACK, COUNTER_TOP, SELLER, marketOpen, sellerSpot, stallInfo, type StallPlace } from '../../src/physics/marketStalls';
import { placeProps, osmFurniture } from '../../src/physics/propLogic';
import type { CounterSpot } from '../../src/people/ultra/ultraCounter';
import { STATE } from '../../src/people/rig';
import { stallMaterial } from '../../src/physics/PhysicsProps';
import { inCastleGrounds } from '../../src/world/castle/castlePlan';
import { surfaceUniforms } from '../../src/world/surfaceWeather';
import { AWNING_Y, stallGeometry, STALL_LOOKS } from '../../src/physics/propModels';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';

describe('otevírací doba trhů', () => {
  const at = (market: 'havelska' | 'jirak', m: number, wd: number) => (h: number) => marketOpen(market, { m, wd }, h);
  it('Havelská: po–so 7–19, ne 8–18.30, celý rok', () => {
    const monday = at('havelska', 1, 1), sunday = at('havelska', 7, 0);
    expect([6.99, 7, 18.99, 19, 23].map(monday)).toEqual([false, true, true, false, false]);
    expect([7.5, 8, 18.4, 18.5].map(sunday)).toEqual([false, true, true, false]);
  });
  it('Jiřák: st–pá 8–18, so 8–14, únor až prosinec', () => {
    expect([0, 1, 2].map((wd) => at('jirak', 5, wd)(10))).toEqual([false, false, false]);
    expect([7.9, 8, 17.9, 18].map(at('jirak', 5, 3))).toEqual([false, true, true, false]);
    expect([13.9, 14].map(at('jirak', 5, 6))).toEqual([true, false]);
    expect(at('jirak', 1, 3)(10)).toBe(false);
    expect(at('jirak', 2, 3)(10)).toBe(true);
  });
});

describe('zboží a podoby stánku', () => {
  it('na obou trzích jsou tři druhy zboží a jen stánky nesou údaj o trhu', () => {
    const tile = (tx: number, tz: number) => {
      const d = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
      return placeProps(tx, tz, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 }, d.roads, d.pois, d.areas, 140, osmFurniture(d.furn));
    };
    for (const [market, props] of [['havelska', [...tile(-1, 0), ...tile(0, 0)]], ['jirak', tile(4, 2)]] as const) {
      const stalls = props.filter((p) => p.kind === 'stall');
      expect(new Set(stalls.map((p) => p.stall!.goods)).size, market).toBe(3);
      // prodavač nestojí na místě hráče při brigádě
      for (const p of stalls) { const at = sellerSpot(p); expect(Math.hypot(at.x - JOBS.stall.route[0][0], at.z - JOBS.stall.route[0][1])).toBeGreaterThan(1.5); }
      expect(stalls.every((p) => p.stall!.market === market)).toBe(true);
      expect(props.some((p) => p.kind !== 'stall' && p.stall)).toBe(false);
    }
  });
  it('v jízdním pruhu nestojí náhodné kužely', () => {
    for (const [tx, tz] of [[0, -2], [0, -1], [4, 2], [-1, 2]]) {
      const d = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
      const rect = { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 };
      const props = placeProps(tx, tz, rect, d.roads, d.pois, d.areas, 140, osmFurniture(d.furn));
      expect(props.length, `${tx},${tz}`).toBeGreaterThan(0);
      expect(props.filter((p) => p.kind === 'cone'), `${tx},${tz}`).toEqual([]);
    }
  });
  it('do stánku nezasahuje lavička z OSM a ostatní předměty zůstávají na místě', () => {
    const d = decodeTile(readFileSync('public/data/world/t_4_2.bin')), rect = { minX: 2000, minZ: 1000, maxX: 2500, maxZ: 1500 };
    const place = (furn?: Float32Array) => placeProps(4, 2, rect, d.roads, d.pois, d.areas, 140, osmFurniture(d.furn), furn);
    const before = place(), after = place(d.furn), gap = (p: { x: number; z: number }) => {
      let min = Infinity;
      for (let i = 0; i < d.furn!.length; i += 4) min = Math.min(min, Math.hypot(d.furn![i] - p.x, d.furn![i + 1] - p.z));
      return min;
    };
    expect(before.some((p) => p.stall && gap(p) < 1.9)).toBe(true);
    for (const [i, p] of after.entries()) {
      if (!p.stall) expect(p).toEqual(before[i]);
      else { expect(gap(p)).toBeGreaterThan(3); expect(Math.hypot(p.x - before[i].x, p.z - before[i].z)).toBeLessThan(5); }
    }
  });
  it('ovoce a květy jsou stínované jako oblé, prkna a plachty rovně', () => {
    const smooth = (look: (typeof STALL_LOOKS)[number]) => {
      const n = stallGeometry(look).getAttribute('normal');
      let count = 0;
      for (let i = 0; i < n.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(n, i + k));
        for (const v of [a, b, c]) expect(v.length()).toBeCloseTo(1, 3);
        if (a.distanceTo(b) > 0.3 || b.distanceTo(c) > 0.3) count++;
      }
      return count;
    };
    expect(smooth('produce')).toBeGreaterThanOrEqual(49 * 12);
    expect(smooth('flowers')).toBeGreaterThanOrEqual(48 * 12);
    expect(smooth('closed')).toBe(0);
  });
  it('sníh leží jen na markýze: maska pustí vrch stánku, pult a zboží ne', () => {
    for (const look of STALL_LOOKS) {
      const mat = stallMaterial(look), p = stallGeometry(look).getAttribute('position'), faces = new Set<string>();
      let covered = 0;
      for (let i = 0; i < p.count; i += 3) {
        const key = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)].map((v) => v.toFixed(4)).join()).sort().join('|');
        if (faces.has(key)) covered++;
        faces.add(key);
      }
      // zboží bez spodních plošek není zdola duté; plochy, které se kryjí, smí mít jen jednostranný materiál
      expect(mat.side).toBe(look === 'closed' ? THREE.FrontSide : THREE.DoubleSide);
      expect(covered).toBe(look === 'closed' ? 16 : 0);
      expect(mat.shadowSide).toBe(THREE.BackSide);
    }
    const mat = stallMaterial('produce'), sh = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    mat.onBeforeCompile(sh as never, null as never);
    expect(sh.vertexShader).toContain(`vAwning = step(${AWNING_Y.toFixed(2)}, position.y)`);
    expect(sh.fragmentShader).toMatch(/snowTop = uSnowTop \* 0\.85 \* \(vAwning\)/);
    expect(sh.uniforms.uSnowTop).toBe(surfaceUniforms.uSnowTop);
    for (const look of STALL_LOOKS) {
      const g = stallGeometry(look), p = g.getAttribute('position'), n = g.getAttribute('normal');
      let snowy = 0;
      for (let i = 0; i < p.count; i++) if (n.getY(i) > 0.3 && p.getY(i) >= AWNING_Y) snowy++; else if (n.getY(i) > 0.3) expect(p.getY(i)).toBeLessThan(1.5);
      expect(snowy).toBe(6 * 6); // horní plochy šesti pruhů
    }
  });
  it('zavřený stánek má prázdný pult, otevřený má uprostřed místo na podání zboží', () => {
    for (const look of STALL_LOOKS) {
      const p = stallGeometry(look).getAttribute('position');
      let onCounter = 0, inGap = 0;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        if (y < COUNTER_TOP + 0.03 || y > 1.6 || z < COUNTER_BACK || z > 0.9) continue;
        onCounter++;
        if (x > -0.24 && x < 0.15) inGap++;
      }
      expect(onCounter > 0, look).toBe(look !== 'closed');
      expect(inGap, look).toBe(0);
      expect(p.count / 3, look).toBeLessThanOrEqual(950);
    }
  });
});

describe('prodavači', () => {
  const stalls: StallPlace[] = [0, 1, 2].map((i) => ({ ...stallInfo('havelska', i), x: i * 4.5, y: 3, z: 0, h: 0.8 }));
  const make = (temp = 20, passers: Passer[] = [], ultra = false) => {
    let id = 0;
    const states = new Map<number, number>(), looks = new Map<number, number | null>();
    const live = new Set<number>(), counters = new Map<number, CounterSpot>();
    const people = { add: (_l: unknown, _x: number, _y: number, _z: number, _h: number, state: number) => { live.add(++id); states.set(id, state); return id; }, lookAt: (n: number, other: number | null) => looks.set(n, other), setTransform() {}, remove: (n: number) => { live.delete(n); }, setCounter: (n: number, c: CounterSpot) => counters.set(n, c), setGait() {}, setState: (n: number, state: number) => states.set(n, state), setPose() {}, setPosition() {}, set() {}, setLook() {} } as unknown as PeopleRenderer;
    const ctx = { outdoors: true, player: { pos: new THREE.Vector3(0, 3, 5) }, time: { hours: 12, today: { y: 2026, m: 6, d: 15, wd: 1 } } };
    const list = [...stalls], sellers = new StallSellers(ctx as never, people, () => ({ temp }), () => list, () => passers, () => ultra);
    return { live, counters, states, looks, ctx, list, sellers };
  };
  it('stojí za každým otevřeným stánkem čelem k pultu a po zavírací době odejdou', () => {
    const { live, ctx, sellers } = make();
    sellers.update(0.6);
    expect(live.size).toBe(2); // nejvýš dva za snímek
    sellers.update(0.02);
    expect(live.size).toBe(3);
    for (const p of sellers.group.list) {
      const s = stalls.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a)), at = sellerSpot(s);
      expect(p.x).toBeCloseTo(at.x); expect(p.z).toBeCloseTo(at.z); expect(p.y).toBeCloseTo(3); expect(p.heading).toBe(s.h);
      // za pultem: proti směru, kterým pult míří
      expect((p.x - s.x) * Math.sin(s.h) + (p.z - s.z) * Math.cos(s.h)).toBeLessThan(COUNTER_BACK);
    }
    sellers.update(0.6);
    expect(live.size).toBe(3);
    ctx.time.hours = 19;
    sellers.update(0.6);
    expect(live.size).toBe(0);
  });
  it('na nádvořích Pražského hradu není stánek, zboží ani prodavač', () => {
    const placed: ReturnType<typeof placeProps> = [];
    let shops = 0;
    for (let tx = -5; tx <= -2; tx++) for (let tz = -2; tz <= 0; tz++) {
      const d = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
      shops += d.pois.filter((q) => ['shop', 'cafe', 'restaurant'].includes(q.k) && inCastleGrounds(q.x, q.z)).length;
      placed.push(...placeProps(tx, tz, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 }, d.roads, d.pois, d.areas, 140, osmFurniture(d.furn), d.furn));
    }
    expect(shops).toBeGreaterThan(5); // podniky v areálu jsou, zboží před ně hra nedává
    expect(placed.filter((p) => ['stall', 'crate', 'parcel', 'cart'].includes(p.kind) && inCastleGrounds(p.x, p.z))).toEqual([]);
    const { live, ctx, list, sellers } = make();
    list.splice(0, list.length, ...placed.filter((p) => p.stall).map((p) => ({ ...p.stall!, x: p.x, y: 0, z: p.z, h: p.h })));
    for (const [x, z] of [[-1640, -225], [-1481, -362], [-1475, -284]]) { ctx.player.pos.set(x, 0, z); sellers.update(0.6); sellers.update(0.02); expect(live.size).toBe(0); }
  });
  it('odejde od odsunutého stánku, z dálky a v interiéru', () => {
    const { live, ctx, list, sellers } = make();
    sellers.update(0.6); sellers.update(0.02);
    list.shift();
    sellers.update(0.6);
    expect(live.size).toBe(2);
    ctx.outdoors = false;
    sellers.update(0.6);
    expect(live.size).toBe(0);
    ctx.outdoors = true; ctx.player.pos.set(500, 3, 0);
    sellers.update(0.6);
    expect(live.size).toBe(0);
  });
  it('podávají zboží svého stánku volnou částí pultu a jen hráči před ním', () => {
    const { counters, ctx, sellers } = make();
    sellers.update(0.6); sellers.update(0.02);
    const spots = [...counters.values()];
    expect(spots.map((c) => c.item).sort()).toEqual(['fruit', 'fruit', 'toy']);
    expect(spots.some((c) => c.serve)).toBe(false);
    for (const c of spots) for (const [x, z] of [c.home, c.place]) {
      expect(SELLER.x + x).toBeGreaterThan(-0.24); expect(SELLER.x + x).toBeLessThan(0.15);
      expect(z).toBeGreaterThan(c.edge); expect(SELLER.z + z).toBeLessThan(0.94);
    }
    ctx.player.pos.set(Math.sin(0.8) * 1.6, 3, Math.cos(0.8) * 1.6);
    sellers.update(0.6);
    expect(spots.filter((c) => c.serve).length).toBe(1);
    // za pultem ani opodál neobsluhuje nikoho
    ctx.player.pos.set(-Math.sin(0.8) * 2, 3, -Math.cos(0.8) * 2);
    sellers.update(0.6);
    expect(spots.some((c) => c.serve)).toBe(false);
  });
  it('stojí se založenýma rukama, v Ultra se střídavě opírají o pult a při obsluze u něj zůstanou', () => {
    const run = (ultra: boolean, front = false) => {
      const { ctx, states, sellers } = make(20, [], ultra), seen = new Set<number>();
      if (front) ctx.player.pos.set(Math.sin(0.8) * 1.6, 3, Math.cos(0.8) * 1.6);
      for (let i = 0; i < 200; i++) { sellers.update(0.6); seen.add(states.get(1)!); }
      return [...seen].sort((a, b) => a - b);
    };
    expect(run(false)).toEqual([STATE.FOLDED]);
    expect(run(false, true)).toEqual([STATE.FOLDED]);
    expect(run(true)).toEqual([STATE.STAND, STATE.FOLDED]);
    expect(run(true, true)).toEqual([STATE.STAND]);
  });
  it('občas se ohlédnou za kolemjdoucím před stánkem, ne za člověkem v dálce', () => {
    const glances = (x: number, z: number) => {
      const { looks, sellers } = make(20, [{ x, z, draw: { id: 77 } }]);
      let n = 0, turn = 0;
      for (let i = 0; i < 300; i++) { sellers.update(0.6); if (looks.get(1) === 77) { n++; const p = sellers.group.list.find((q) => q.id === 1)!; turn = Math.max(turn, Math.abs(p.heading - 0.8)); } }
      return { n, turn };
    };
    const near = glances(3, 3);
    expect(near.n).toBeGreaterThan(30); expect(near.n).toBeLessThan(200);
    expect(near.turn).toBeGreaterThan(0.05); expect(near.turn).toBeLessThanOrEqual(0.45 + 1e-9);
    expect(glances(40, 40).n).toBe(0);
  });
  it('v zimě mají bundu nebo kabát a čepici, v létě ne', () => {
    const outfits = (temp: number) => { const { sellers } = make(temp); sellers.update(0.6); sellers.update(0.02); return sellers.group.list.map((p) => p.look.outfit); };
    expect(outfits(-8).every((o) => o.winter && (o.top === 'jacket' || o.top === 'coat'))).toBe(true);
    expect(outfits(1).every((o) => o.top === 'jacket' || o.top === 'coat')).toBe(true);
    expect(outfits(25).some((o) => o.winter)).toBe(false);
  });
  it('za deště a po převlečení nemají deštník, telefon ani tašku', () => {
    const { sellers } = make(12);
    (sellers.group as unknown as { dress: () => object }).dress = () => ({ temp: 12, rain: 0.8 });
    sellers.update(0.6); sellers.update(0.02);
    expect(sellers.group.list).toHaveLength(3);
    for (const p of sellers.group.list) { expect(p.umbrella).toBe(false); expect(p.held).toBeUndefined(); expect(p.look.wear?.bag ?? null).toBeNull(); }
  });
  it('prodavači nenosí tašku a sluneční brýle mají jen výjimečně, i po převlečení', () => {
    const hot = { temp: 27, sun: true };
    let before = 0, after = 0, bags = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const look = generatePerson(seed * 7919, hot, 'adult', 'local');
      before += +look.wear!.sunglasses; bags += +!!look.wear!.bag;
      sellerWear(look, seed * 7919);
      expect(look.wear!.bag).toBeNull();
      after += +look.wear!.sunglasses;
    }
    expect(bags).toBeGreaterThan(100);
    expect(before).toBeGreaterThan(100);
    expect(after).toBeLessThan(30);
    const uniform = { wear: undefined };
    expect(() => sellerWear(uniform, 3)).not.toThrow();
  });
});
