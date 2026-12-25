import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import { pedUmbrella } from '../../src/city/pedLogic';
import { RIB_TIPS, dodgeCanopy, foldedPose, holdsRight, openWithin, openingTilt, partyUmbrellas, shareUmbrellas, simpleUmbrellaGeometry, stepUmbrella, umbrellaGeometry, windLean, type UmbrellaHand } from '../../src/city/umbrella';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { generatePerson, raiseHood } from '../../src/people/generator';
import { STATE } from '../../src/people/rig';
import { stepArm, type HeldArm } from '../../src/people/ultra/ultraPedPose';
import { mulberry32 } from '../../src/core/util';
import { Stir } from '../../src/world/stir';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';

const count = (g: THREE.BufferGeometry) => g.getAttribute('position').count / 3;
afterEach(() => setUltraPeople(false));

describe('deštník', () => {
  it('podrobný i jednoduchý mají stejný rozměr střechy, bílou látku a konečné normály', () => {
    for (const g of [umbrellaGeometry(), simpleUmbrellaGeometry()]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x).toBeCloseTo(0.6, 1); expect(g.boundingBox!.max.y).toBeGreaterThan(1); expect(g.boundingBox!.max.y).toBeLessThan(1.1);
      expect(Array.from((g.getAttribute('color').array as Float32Array).subarray(0, 3))).toEqual([1, 1, 1]);
      expect((g.getAttribute('normal').array as Float32Array).every(Number.isFinite)).toBe(true);
    }
    expect(count(simpleUmbrellaGeometry())).toBe(14);
    expect(count(umbrellaGeometry())).toBeLessThanOrEqual(200);
  });

  it('dráty nikde neprostupují nad látku, otevřenou ani složenou', () => {
    const g = umbrellaGeometry(), pos = g.getAttribute('position'), col = g.getAttribute('color'), top = 1.01;
    const fold = (i: number, open: number) => {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i), r = Math.hypot(p.x, p.z);
      if (open > 0.999 || p.y <= 0.3 || r <= 0.045) return p;
      const d = top - p.y, far = Math.hypot(r, d), t = THREE.MathUtils.lerp(col.getX(i) < 0.9 ? 0.045 : 0.07, Math.atan2(r, d), open);
      return p.set((p.x / r) * far * Math.sin(t), top - far * Math.cos(t), (p.z / r) * far * Math.sin(t));
    };
    for (const open of [1, 0.6, 0.3, 0]) {
      const cloth: THREE.Triangle[] = [], wires: THREE.Vector3[] = [];
      for (let i = 0; i < pos.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => fold(i + k, open)), wire = col.getX(i) < 0.9;
        if (!wire) cloth.push(new THREE.Triangle(a, b, c));
        // jen dráty střechy, ne hůl a rukojeť
        else if (Math.min(...[0, 1, 2].map((k) => Math.hypot(pos.getX(i + k), pos.getZ(i + k)))) > 0.045) for (const t of [0, 0.25, 0.5, 0.75, 1]) wires.push(a.clone().lerp(b, t), b.clone().lerp(c, t));
      }
      expect(wires.length).toBeGreaterThan(300);
      // zvenku k drátu: směrem od hole a vzhůru musí nejdřív přijít látka
      const hit = new THREE.Vector3(), out = wires.filter((p) => {
        const r = Math.hypot(p.x, p.z), n = open > 0.5 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(p.x / r, 0.2, p.z / r).normalize(), ray = new THREE.Ray(p.clone().addScaledVector(n, 1e-5), n);
        return !cloth.some((t) => ray.intersectTriangle(t.a, t.b, t.c, false, hit));
      });
      expect(out.length, `otevření ${open}`).toBe(0);
    }
  });

  it('složený po dešti nezmizí: visí v ruce nad zemí, k tašce se schová a před dalším otevřením se zvedne', () => {
    setUltraPeople(true);
    const run = (bag: 'backpack' | null) => {
      const base = generatePerson(7, { temp: 12, month: 10 }, 'adult'), look = { ...base, wear: { ...base.wear!, bag } };
      const ped = { seed: 7, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella: true, look, umbrellaColor: pedUmbrella(7), draw: null } as PedPose;
      const r = new PedRender(new PeopleRenderer({ capacity: 4 }), 2), cam = { x: 0, y: 2, z: 5 }, m = new THREE.Matrix4(), step = (rain: boolean, n: number) => { for (let i = 0; i < n; i++) r.write([ped], rain, 0.05, cam); };
      step(true, 20); step(false, 400);
      const after = r.umbrellas.count, open = r.umbrellaOpen[0]; r.umbrellas.getMatrixAt(0, m);
      const tip = new THREE.Vector3(0, 1.1, 0).applyMatrix4(m), grip = new THREE.Vector3().applyMatrix4(m), side = ped.draw!.canopy!.side;
      step(true, 200);
      return { after, open, tip, grip, side, again: r.umbrellaOpen[0], rest: ped.draw!.canopy!.rest, kept: ped.draw!.canopy!.kept };
    };
    const hand = run(null), bag = run('backpack');
    expect(hand).toMatchObject({ after: 1, open: 0, side: 'right', again: 1, rest: 0, kept: false });
    expect(hand.tip.y).toBeGreaterThan(0.05); expect(hand.tip.y).toBeLessThan(hand.grip.y - 0.4); expect(hand.grip.x).toBeLessThan(0);
    expect(bag).toMatchObject({ after: 0, again: 1, kept: false }); expect(bag.side).toBeUndefined();
    expect(foldedPose(0, false)).toMatchObject({ length: 1, way: 0 });
  });

  it('při skládání ho celou cestu drží dlaň, k tašce se zasune až nakonec', () => {
    setUltraPeople(true);
    for (const bag of [null, 'backpack'] as const) {
      const base = generatePerson(7, { temp: 12, month: 10 }, 'adult'), look = { ...base, wear: { ...base.wear!, bag } };
      const ped = { seed: 7, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella: true, look, umbrellaColor: 0, draw: null } as PedPose;
      const people = new PeopleRenderer({ capacity: 4 }), r = new PedRender(people, 2), cam = { x: 0, y: 2, z: 5 }, m = new THREE.Matrix4(), palm = new THREE.Vector3(); let seen = 0, last = 0;
      for (let i = 0; i < 20; i++) r.write([ped], true, 0.05, cam);
      for (let i = 0; i < 400; i++) {
        r.write([ped], false, 0.05, cam);
        const { canopy: c, id } = ped.draw!, rest = c!.rest ?? 0;
        if (!c!.kept || rest >= 1) continue;
        // dokud ho nespustí, paže se nekývá volně, a drží ho pořád tatáž ruka
        expect(people.slots.hold[id]).toBe(1); expect(people.slots.grip[id]).toBe(2);
        const low = people.slots.lower[id]; expect(bag ? low <= 0 : low >= 0).toBe(true); expect(Math.abs(low)).toBeGreaterThanOrEqual(last); last = Math.abs(low); seen++;
        if (bag && last > 0.65) continue;
        r.umbrellas.getMatrixAt(0, m); expect(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(people.posedHandPoint(id, palm))).toBeLessThan(0.05);
      }
      if (!bag) {
        // ruka se po zápisu ještě pohne: deštník jde s ní v témže snímku
        const { id } = ped.draw!, before = people.posedHandPoint(id, palm).clone();
        people.slots.phase[id] += 1.5; expect(people.posedHandPoint(id, palm).distanceTo(before)).toBeGreaterThan(0.05);
        r.followHands(); r.umbrellas.getMatrixAt(0, m); expect(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(palm)).toBeLessThan(0.02);
      }
      expect(seen).toBeGreaterThan(8); expect(last).toBeGreaterThan(0.9); expect(people.slots.hold[ped.draw!.id]).toBe(0);
    }
    // pravá ruka je volná až po uklizení do tašky, nebo když složený visí v levé
    const c = (o: Partial<UmbrellaHand>) => holdsRight({ open: 0, up: false, wait: 0, ...o });
    expect([c({ open: 0.2 }), c({ kept: true, rest: 0.5 }), c({ kept: true, rest: 1, side: 'right' })]).toEqual([true, true, true]);
    expect([c({}), c({ kept: true, rest: 1 }), c({ kept: true, rest: 0.5, side: 'left' }), holdsRight(undefined)]).toEqual([false, false, false, false]);
    // držená věc je v ruce hned, puštěná paže klesá plynule
    const arm: HeldArm = { w: 0, at: [0, 0, 0] };
    stepArm(arm, 1, 0, 0.016); expect(arm.w).toBe(1);
    stepArm(arm, 0, 0, 0.05); expect(arm.w).toBeGreaterThan(0.8); stepArm(arm, 0, 0, 1); expect(arm.w).toBe(0);
    stepArm(arm, 1, -0.9, 0.05); expect(arm.w).toBeLessThan(0.3);
  });

  it('přerušené zvedání skončí hned zase v ruce a otevřený deštník druhou ruku neblokuje', () => {
    const h: UmbrellaHand = { open: 0, up: false, wait: 0, kept: true, rest: 1, side: 'left' }, step = (up: boolean, s: number) => { for (let t = 0; t < s; t += 0.05) stepUmbrella(h, up, 0.05, 40, false); };
    for (let i = 0; i < 200 && h.rest === 1; i++) step(true, 0.05); // chvíli čeká, pak se začne zvedat
    step(true, 0.3); expect(h.rest).toBeLessThan(0.7); expect(h.open).toBe(0);
    step(false, 1); expect(h.wait).toBeGreaterThan(0); expect(h.rest).toBe(1);
    step(true, 10); expect(h).toMatchObject({ open: 1, kept: false, side: undefined });
  });

  it('mimo Ultra po dešti zmizí hned jako dřív', () => {
    const look = generatePerson(7, { temp: 12, month: 10 }, 'adult'), ped = { seed: 7, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella: true, look, umbrellaColor: 0, draw: null } as PedPose;
    const r = new PedRender(new PeopleRenderer({ capacity: 4 }), 2);
    for (const rain of [true, false]) r.write([ped], rain, 0.05, { x: 0, y: 2, z: 5 });
    expect(r.umbrellas.count).toBe(0);
  });

  it('větší dítě má v Ultra někdy vlastní deštník a pod cizí se netlačí, menší ho nemá nikdy', () => {
    const rnd = mulberry32(9), kinds = ['adult', 'child'], many = (ultra: boolean, big: boolean) => Array.from({ length: 1000 }, () => partyUmbrellas(kinds, rnd, ultra, undefined, () => big)[1]).filter(Boolean).length;
    expect(many(true, true)).toBeGreaterThan(420); expect(many(true, true)).toBeLessThan(580); expect(many(true, false) + many(false, true)).toBe(0);
    const p = (kind: string, x: number) => ({ kind, x, z: 0, seed: 3, umbrella: true }) as Parameters<typeof shareUmbrellas>[0][number], two = [p('adult', 0), p('child', 0.72)];
    shareUmbrellas(two); expect(two[1].under).toBeUndefined();
  });

  it('podrobný se kreslí jen v Ultra a po vypnutí se vrátí jednoduchý', () => {
    const look = generatePerson(7, { temp: 12, month: 10 }, 'adult');
    const ped = { seed: 7, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella: true, look, umbrellaColor: pedUmbrella(7), draw: null } as PedPose;
    const r = new PedRender(new PeopleRenderer({ capacity: 4 }), 2);
    const drawn = (ultra: boolean) => { setUltraPeople(ultra); r.write([ped], true, 0.02, { x: 0, y: 2, z: 5 }); expect(r.umbrellas.count).toBe(1); return count(r.umbrellas.geometry); };
    const plain = drawn(false), fine = drawn(true);
    expect(fine).toBeGreaterThan(plain * 5); expect(drawn(false)).toBe(plain);
  });

  it('po začátku deště se lidé otevírají postupně, po konci ho nechají déle; skok v čase je hned', () => {
    const opened = (seed: number, up: boolean) => {
      const h: UmbrellaHand = { open: up ? 0 : 1, up: !up, wait: 0 };
      for (let t = 0; t < 20; t += 0.05) if (stepUmbrella(h, up, 0.05, seed, false) === (up ? 1 : 0)) return t;
      return Infinity;
    };
    const seeds = Array.from({ length: 60 }, (_, i) => (i * 2654435761) >>> 0), up = seeds.map((s) => opened(s, true)), down = seeds.map((s) => opened(s, false));
    expect(Math.max(...up)).toBeLessThan(6); expect(Math.min(...up)).toBeGreaterThan(0.4); expect(Math.max(...up) - Math.min(...up)).toBeGreaterThan(3.5);
    expect(Math.min(...down)).toBeGreaterThan(2.5); expect(Math.max(...down)).toBeLessThan(13);
    expect(stepUmbrella({ open: 0, up: false, wait: 0 }, true, 0.05, 1, true)).toBe(1);
  });

  it('v Ultra se po začátku deště otevře plynule, v nižší kvalitě hned; kdo přijde s deštníkem, má ho otevřený', () => {
    const look = generatePerson(7, { temp: 12, month: 10 }, 'adult');
    const run = (ultra: boolean) => {
      setUltraPeople(ultra);
      const ped = { seed: 7, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella: true, look, umbrellaColor: pedUmbrella(7), draw: null } as PedPose;
      const r = new PedRender(new PeopleRenderer({ capacity: 4 }), 2), open: number[] = [];
      for (let i = 0; i < 400; i++) { r.write([ped], i > 0, 0.02, { x: 0, y: 2, z: 5 }); open.push(r.umbrellas.count ? r.umbrellaOpen[0] : 0); }
      return open;
    };
    expect(run(false).slice(0, 3)).toEqual([0, 1, 1]);
    const ultra = run(true);
    expect(ultra[1]).toBe(0); expect(ultra.at(-1)).toBe(1); expect(ultra.some((v) => v > 0.2 && v < 0.8)).toBe(true);
  });

  it('při otevírání ani zavírání střecha neprojde hlavou', () => {
    const cloth = umbrellaGeometry().getAttribute('position') as THREE.BufferAttribute, top = 1.01;
    expect(openingTilt(-0.32, 1)).toBeCloseTo(-0.32);
    for (const seed of [7, 21, 40, 77, 123]) {
      const look = generatePerson(seed, { temp: 12, month: 10 }, 'adult'), r = new PeopleRenderer({ capacity: 2 }), id = r.add(look, 0, 0, 0, 0, STATE.WALK), hand = new THREE.Vector3();
      r.setHold(id, true); r.handPoint(id, hand);
      const k = Math.min(1.05, look.height / 1.75), head = new THREE.Vector3(0, look.height - 0.12 * k, 0.02), p = new THREE.Vector3();
      let near = Infinity;
      for (let open = 0; open <= 1.001; open += 0.1) for (const lean of [0, 0.2]) {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(openingTilt(-0.32, open), 0, 0, 'YXZ')).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -lean * open));
        for (let i = 0; i < cloth.count; i += 3) {
          p.fromBufferAttribute(cloth, i); const R = Math.hypot(p.x, p.z);
          if (p.y < 0.3) continue;
          if (R > 0.045) { const d = top - p.y, far = Math.hypot(R, d), t = 0.07 + (Math.atan2(R, d) - 0.07) * open; p.set(p.x / R * far * Math.sin(t), top - far * Math.cos(t), p.z / R * far * Math.sin(t)); }
          near = Math.min(near, p.multiplyScalar(k).applyQuaternion(q).add(hand).distanceTo(head));
        }
      }
      expect(near).toBeGreaterThan(0.15);
    }
  });

  it('naklání se proti větru, za bezvětří ne a hlava zůstane krytá', () => {
    expect(windLean({ x: 1, z: 0 }).map(Math.abs)).toEqual([0, 0]);
    const [x, z] = windLean({ x: 6, z: 0 }); expect(x).toBeLessThan(-0.08); expect(Math.abs(z)).toBe(0);
    expect(Math.hypot(...windLean({ x: 20, z: 20 }))).toBeLessThanOrEqual(0.2001);
  });

  it('kape z konců žeber blízkých otevřených deštníků, z nižší strany víc a bez deště vůbec', () => {
    const drops = (over: { rain?: number; open?: number; far?: number }) => {
      const s = new Stir(), m = new THREE.Matrix4().compose(new THREE.Vector3(over.far ?? 2, 1.1, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.2), new THREE.Vector3(1, 1, 1));
      for (let i = 0; i < 1000; i++) s.drip(i * 0.02, 0.02, { x: 0, y: 1.7, z: 0 }, { count: 1, m: m.elements, open: [over.open ?? 1], tips: RIB_TIPS }, over.rain ?? 0.6);
      return s.ring;
    };
    const ring = drops({}), at = Array.from({ length: ring.total }, (_, i) => ring.data[i * 12] - 2 - 0.71 * Math.sin(0.2));
    expect(ring.total).toBeGreaterThan(150); expect(ring.total).toBeLessThan(400);
    expect(at.filter((x) => x > 0.1).length).toBeGreaterThan(at.filter((x) => x < -0.1).length * 1.5);
    expect(drops({ rain: 0 }).total + drops({ open: 0.5 }).total + drops({ far: 40 }).total).toBe(0);
  });

  it('v Ultra má deštník asi 60 až 70 % dospělých včetně těch, které kryje druhý; mimo Ultra se nic nemění', () => {
    const rnd = mulberry32(5), parties = [['adult'], ['adult'], ['adult'], ['adult', 'adult'], ['adult', 'child']];
    let adults = 0, dry = 0, plain = 0;
    for (let i = 0; i < 4000; i++) {
      const kinds = parties[i % parties.length], own = partyUmbrellas(kinds, rnd, true);
      const party = kinds.map((kind, k) => ({ kind, x: k * 0.72, z: 0, seed: (i * 2654435761 + k) >>> 0, umbrella: own[k] }) as Parameters<typeof shareUmbrellas>[0][number]);
      shareUmbrellas(party);
      for (const p of party) if (p.kind !== 'child') { adults++; if (p.umbrella || p.under) dry++; }
      plain += partyUmbrellas(['adult'], rnd, false)[0] ? 1 : 0;
    }
    expect(dry / adults).toBeGreaterThan(0.5); expect(dry / adults).toBeLessThan(0.65);
    expect(plain / 4000).toBeCloseTo(0.8, 1);
  });

  it('dítě jde pod deštníkem rodiče a dvojice pod jedním; kdo se vzdálí, už krytý není', () => {
    const p = (kind: string, x: number, umbrella: boolean) => ({ kind, x, z: 0, seed: 3, umbrella }) as Parameters<typeof shareUmbrellas>[0][number];
    const family = [p('adult', 0, true), p('child', 0.72, false)];
    shareUmbrellas(family); expect(family[1].under).toBe(family[0]); expect(family[0].shelters).toBe(family[1]);
    family[1].x = 1.2; shareUmbrellas(family); expect(family[1].under).toBe(family[0]);
    family[1].x = 2; shareUmbrellas(family); expect(family[1].under).toBeUndefined(); expect(family[0].shelters).toBeUndefined();
    const three = [p('adult', 0, true), p('child', 1.02, false), p('child', 0.72, false)]; shareUmbrellas(three); expect(three[0].shelters).toBe(three[2]); expect(three[1].under).toBeUndefined();
    const pair = [p('adult', 0, true), p('adult', 0.72, false)]; shareUmbrellas(pair); expect(pair[1].under).toBe(pair[0]);
  });

  /** nakreslí držitele a druhého vedle něj; vrací body látky a hole ve světě a hlavy obou */
  const walkTwo = (side: 1 | -1, child: boolean, seed: number, apart = 0.72, posts: { x: number; z: number; r: number }[] = []) => {
    setUltraPeople(true);
    const at = (s: number, x: number, umbrella: boolean, kind: 'adult' | 'child') => ({ seed: s, x, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella, look: generatePerson(s, { temp: 12, month: 10 }, kind), umbrellaColor: 0, draw: null }) as PedPose & { shelters?: PedPose; under?: PedPose };
    // natočení 0 kouká k +z, po levici má +x
    const a = at(seed, 0, true, 'adult'), b = at(seed + 1, -apart * side, false, child ? 'child' : 'adult');
    a.shelters = b; b.under = a;
    const r = new PedRender(new PeopleRenderer({ capacity: 8 }), 4); r.posts = () => posts;
    for (let i = 0; i < 100; i++) r.write([a, b], true, 0.02, { x: 0, y: 2, z: 5 });
    expect(r.umbrellas.count).toBe(1);
    const m = new THREE.Matrix4(); r.umbrellas.getMatrixAt(0, m);
    const tips = RIB_TIPS.map((t) => new THREE.Vector3(...t).applyMatrix4(m)), rod = Array.from({ length: 21 }, (_, i) => new THREE.Vector3(0, i * 0.05, 0).applyMatrix4(m));
    const head = (p: PedPose) => new THREE.Vector3(p.x, p.look.height * 0.93, 0.02);
    return { open: r.umbrellaOpen[0], tips, rod, a: head(a), b: head(b), top: rod[20] };
  };
  const covers = (c: ReturnType<typeof walkTwo>, h: THREE.Vector3) => Math.hypot(c.top.x - h.x, c.top.z - h.z);

  it('když jde dvojice za sebou, deštník drží první v ruce a nad druhým nevisí', () => {
    setUltraPeople(true);
    const at = (seed: number, z: number, umbrella: boolean) => ({ seed, x: 0, y: 0, z, h: 0, state: STATE.WALK, kind: 'adult', umbrella, look: generatePerson(seed, { temp: 12, month: 10 }, 'adult'), umbrellaColor: 0, draw: null }) as PedPose & Parameters<typeof shareUmbrellas>[0][number];
    for (const seed of [7, 40, 123]) {
      // první jde k +z, druhý vedle něj a pak v úzkém místě 0,95 m za ním
      const a = at(seed, 0, true), b = at(seed + 1, 0, false);
      b.x = -0.54; shareUmbrellas([a, b]); expect(b.under).toBe(a);
      const people = new PeopleRenderer({ capacity: 8 }), r = new PedRender(people, 4); r.posts = () => [];
      const write = () => { for (let i = 0; i < 100; i++) r.write([a, b], true, 0.02, { x: 0, y: 2, z: 5 }); };
      write();
      b.x = 0; b.z = -0.95; shareUmbrellas([a, b]); write();
      expect(r.umbrellas.count).toBe(1);
      const m = new THREE.Matrix4(); r.umbrellas.getMatrixAt(0, m);
      const grip = new THREE.Vector3().applyMatrix4(m), top = new THREE.Vector3(0, 1, 0).applyMatrix4(m), hand = new THREE.Vector3();
      people.handPoint(a.draw!.id, hand);
      expect(grip.distanceTo(hand)).toBeLessThan(0.12);
      expect(Math.hypot(top.x - a.x, top.z - a.z)).toBeLessThan(Math.hypot(top.x - b.x, top.z - b.z));
      expect(Math.hypot(top.x - a.x, top.z - a.z)).toBeLessThan(0.52);
      // zůstane-li pozadu, má první deštník jen nad sebou
      b.z = -1.6; shareUmbrellas([a, b]); expect(b.under).toBeUndefined(); write(); r.umbrellas.getMatrixAt(0, m);
      top.set(0, 1, 0).applyMatrix4(m); expect(Math.hypot(top.x - a.x, top.z - a.z)).toBeLessThan(0.35);
    }
  });

  it.each([[1, false], [1, true], [-1, true]] as const)('střecha kryje oba (strana %i, dítě %s), hůl ani okraj neprojdou hlavou', (side, child) => {
    for (const apart of [0.72, 0.54]) for (const seed of [7, 40, 123]) {
      const c = walkTwo(side, child, seed, apart);
      expect(covers(c, c.a)).toBeLessThan(0.52); expect(covers(c, c.b)).toBeLessThan(0.6);
      for (const h of [c.a, c.b]) for (const p of [...c.rod, ...c.tips]) expect(p.distanceTo(h)).toBeGreaterThan(0.13);
    }
  });

  it('u sloupu se střecha odkloní a přivře, jinak zůstane celá; cizímu deštníku uhne každý půlku', () => {
    const at = { x: 0, z: 0, r: 0.6 };
    expect(dodgeCanopy(at, [], [])).toEqual({ x: 0, z: 0, open: 1 });
    for (const d of [0.55, 0.7, 0.8]) {
      const s = dodgeCanopy(at, [{ x: d, z: 0, r: 0.08 }], []), radius = 0.67 * Math.sin(0.07 + (Math.atan(2) - 0.07) * s.open);
      expect(s.x).toBeLessThan(0); expect(d - s.x - radius).toBeGreaterThan(0.08);
    }
    const near = dodgeCanopy(at, [], [{ x: 0.9, z: 0, r: 0.6 }]); expect(near.open).toBe(1); expect(0.9 - 2 * near.x).toBeGreaterThan(1.2);
    expect(openWithin(0.1)).toBe(0.5); expect(openWithin(0.6)).toBeCloseTo(1, 2);
  });

  it('sucho pod střechou hlásí jen v Ultra, jen otevřené deštníky a jen u kamery', () => {
    const run = (ultra: boolean, x: number) => {
      setUltraPeople(ultra);
      const look = generatePerson(7, { temp: 12, month: 10 }, 'adult'), ped = { seed: 7, x, y: 0, z: 0, h: 0, state: STATE.WALK, umbrella: true, look, umbrellaColor: 0, draw: null } as PedPose;
      const r = new PedRender(new PeopleRenderer({ capacity: 4 }), 2), cam = { x: 0, y: 2, z: 3 }, out = [new THREE.Vector4(), new THREE.Vector4()];
      for (let i = 0; i < 20; i++) r.write([ped], true, 0.02, cam);
      return { n: r.dryNear(cam, out), at: out[0] };
    };
    const { n, at } = run(true, 1);
    expect(n).toBe(1); expect(Math.hypot(at.x - 1, at.z)).toBeLessThan(0.35); expect(at.y).toBeGreaterThan(1.8); expect(at.y).toBeLessThan(2.3); expect(at.w).toBeGreaterThan(0.5);
    expect(run(false, 1).n).toBe(0); expect(run(true, 12).n).toBe(0);
  });

  it('kdo má bundu, přetáhne si kapuci; barvy, tělo i střih svršku zůstanou', () => {
    let hoods = 0;
    for (let seed = 1; seed < 400; seed++) {
      const look = generatePerson(seed, { temp: 8, month: 11, umbrella: true }, 'adult'), up = raiseHood(look);
      if (!up) continue;
      hoods++;
      expect(look.wear!.head).not.toBe('hood'); expect(up.wear!.head).toBe('hood'); expect(up.wear!.headColor).toBe(look.wear!.topColor);
      expect([up.body, up.scale, up.outfit, up.wear!.fabric]).toEqual([look.body, look.scale, look.outfit, look.wear!.fabric]); expect(raiseHood(up)).toBeNull();
    }
    expect(hoods).toBeGreaterThan(60);
  });
});
