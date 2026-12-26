import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { STATE } from '../../src/people/rig';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { backDepth, benchDepth } from '../../src/people/ultra/UltraFigure';
import { BENCH_BACK, benchRest, cabinStyle, pedPose, seatRest, SEAT_BACKS, SEAT_HIP, type SitStyle } from '../../src/people/ultra/ultraPedPose';
import { biteAt, holdOn, poleInReach, riderHabit, RiderHands } from '../../src/people/ultra/ultraRiders';
import { BONE, newPose } from '../../src/player/avatarPose';
import { trunkFront, trunkGap, trunkOf } from '../../src/people/ultra/ultraReach';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { METRO_POLES, metroSpots } from '../../src/vehicles/ultra/metroCar';

const rest = (id: string): number[][] => {
  const b = readFileSync(`public/people-ultra/${id}.glb`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones;
};
const REST = rest(BODIES[0].id);
const CAR = { max: 24, enter: 8, leave: 9.4 };

describe('přechod cestujících mezi úrovněmi', () => {
  const fades = new Map<object, number>();
  beforeEach(() => {
    fades.clear();
    setUltraPeople(true);
    vi.spyOn(UltraFigure, 'create').mockImplementation(async (_look, bones) => {
      const f = { group: new THREE.Group(), backDepth: 0.1, benchDepth: [0.1, 0.1], bones: extendSkeleton(bones, REST).bones, setFade: (k: number) => { fades.set(f, k); }, move() {}, near() {}, cast() {}, *shadeSteps() {}, hold() {}, dispose() { fades.delete(f); } };
      fades.set(f, 0);
      return f as unknown as UltraFigure;
    });
  });
  afterEach(() => { setUltraPeople(false); vi.restoreAllMocks(); });

  function car() {
    const people = new PeopleRenderer({ capacity: 40, ultra: CAR }), camera = new THREE.PerspectiveCamera(), { seats, stands } = metroSpots();
    camera.position.set(-0.2, 1.62, 0.4);
    const ids = [...seats, ...stands].map((s, i) => { const id = people.add(generatePerson(i, { temp: 5, month: 12 }), s.x, 0, s.z, s.heading); people.setState(id, 'seat' in s ? STATE.SIT : STATE.STAND); return id; });
    const crowd = () => (people as unknown as { crowd: { covers(id: number): boolean; people: Map<number, { fade: number }> } }).crowd;
    /** každá osoba je nakreslená právě jednou a nikdo není rozpitý */
    const single = () => {
      for (const id of ids) {
        const detailed = crowd().people.get(id)?.fade ?? 0;
        expect([0, 1]).toContain(detailed);
        expect(people.mesh.getVisibleAt(id)).toBe(detailed === 0);
      }
    };
    return { people, camera, ids, crowd, single };
  }

  it('mokré vlasy má jen plavec ve vodě, na břehu zůstanou v plavkách suché', async () => {
    const people = new PeopleRenderer({ capacity: 4, ultra: CAR }), camera = new THREE.PerspectiveCamera();
    const look = generatePerson(7, { temp: 31, month: 7 }, 'adult', 'local', 'bathe');
    camera.position.set(0, 1.5, 3);
    for (const [i, state] of [STATE.SIT, STATE.LIE, STATE.SWIM].entries()) people.add(look, i - 1, 0, 0, 0, state);
    await people.settle(camera, 60_000);
    const looks = vi.mocked(UltraFigure.create).mock.calls.map(([l]) => l);
    expect(looks.filter(l => l.swim)).toHaveLength(3);
    expect(looks.filter(l => l.wetHair)).toHaveLength(1);
    people.dispose();
  });
  it('po přípravě za tmou se od prvního snímku kreslí jen jedna úroveň, do 7 m podrobná', async () => {
    const { people, camera, ids, crowd, single } = car();
    await people.settle(camera, 60_000);
    people.update(1 / 60, camera);
    single();
    const near = ids.filter((id) => people.slots.dist[people.slots.slot[id]] < 7);
    expect(near.length).toBeGreaterThan(20);
    expect(near.filter((id) => crowd().covers(id)).length).toBe(Math.min(near.length, CAR.max));
    people.dispose();
  }, 60_000);
  it('bez přípravy se postavy ustálí časem a zůstanou, i když se kamera chvěje', async () => {
    const { people, camera, crowd, single } = car(), frames = async (n: number, move = 0) => { for (let i = 0; i < n; i++) { camera.position.x = -0.2 + Math.sin(i) * move; people.update(1 / 60, camera); await new Promise((r) => setImmediate(r)); } };
    await vi.waitFor(async () => { people.update(20, camera); await new Promise((r) => setImmediate(r)); expect(crowd()).toBeTruthy(); });
    await frames(90);
    single();
    const kept = [...crowd().people.keys()];
    await frames(60, 0.05);
    single();
    expect([...crowd().people.keys()]).toEqual(kept);
    // vzdálí-li se kamera, všichni se do čtvrt vteřiny vrátí na jednoduchou podobu
    camera.position.z = 30;
    people.update(0.2, camera); people.update(0.2, camera);
    expect(crowd().people.size).toBe(0);
    single();
    people.dispose();
  });
});

describe('ruce cestujících', () => {
  it('zvyky jsou stálé a různé, děti nemají kabelku', () => {
    const count: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) { const h = riderHabit(i * 7919 + 13); expect(riderHabit(i * 7919 + 13)).toBe(h); count[h] = (count[h] ?? 0) + 1; expect(riderHabit(i * 7919 + 13, true)).not.toBe('bag'); }
    expect(Object.keys(count).sort()).toEqual(['bag', 'lap', 'phone', 'thighs']);
    expect(Math.min(...Object.values(count))).toBeGreaterThan(100);
  });
  it('dlaně leží na nohou nebo na věci, ne ve vzduchu ani pod sedákem', () => {
    for (let body = 0; body < BODIES.length; body++) for (let seed = 0; seed < 40; seed++) {
      const d = bodyDims(body), bones = extendSkeleton(makeBones(d), rest(BODIES[body].id)).bones, out = newPose(), child = BODIES[body].kind === 'child', rider = new RiderHands(seed * 7919, child, true);
      pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1, sit: child ? undefined : cabinStyle(seed * 7919, false), rest: seed % 2 ? seatRest(SEAT_BACKS.metro, 0.12, SEAT_HIP * d.height, 1) : undefined }, out);
      bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
      rider.sit(bones, d);
      bones[0].updateMatrixWorld(true);
      const lap = bones[BONE.L_THIGH].getWorldPosition(new THREE.Vector3()).y;
      for (const [i, name] of (['L_HAND', 'R_HAND'] as const).entries()) {
        const w = bones[ultraBone(name)].getWorldPosition(new THREE.Vector3()), at = `${BODIES[body].id} ${rider.habit} ${name}`;
        const top = rider.habit === 'bag' ? 0.36 : rider.habit === 'phone' && i ? 0.32 : 0.2;
        expect(w.y - lap, at).toBeGreaterThan(0.02); expect(w.y - lap, at).toBeLessThan(top);
        expect(w.z - out.pelvisZ, at).toBeGreaterThan(0.02);
      }
      expect(rider.item !== null).toBe(rider.habit === 'phone' || rider.habit === 'bag');
      rider.dispose();
    }
  });
  it('v kabátu leží dlaně výš, na šosu', () => {
    const d = bodyDims(0), wrists = (coat: boolean) => {
      const bones = extendSkeleton(makeBones(d), rest(BODIES[0].id)).bones, out = newPose();
      pedPose(d, 0, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1, sit: 'apart' }, out);
      bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
      new RiderHands(1, false, true, 'thighs', coat).sit(bones, d);
      bones[0].updateMatrixWorld(true);
      return (['L_HAND', 'R_HAND'] as const).map((n) => bones[ultraBone(n)].getWorldPosition(new THREE.Vector3()).y);
    };
    const bare = wrists(false);
    for (const [i, y] of wrists(true).entries()) expect(y - bare[i]).toBeCloseTo(0.025, 2);
  });
  it('ruka u tyče svírá tyč a loket visí pod ramenem, ruce v klíně jsou před kabátem', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const d = bodyDims(body), child = BODIES[body].kind === 'child', at = (b: THREE.Bone) => b.getWorldPosition(new THREE.Vector3());
      const pose = (state: number) => {
        const bones = extendSkeleton(makeBones(d), rest(BODIES[body].id)).bones, out = newPose();
        pedPose(d, body, { state, prev: state, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1 }, out);
        bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        return bones;
      };
      for (const [x, z] of [[0.05, 0.35], [-0.05, 0.35], [0.3, 0.2], [-0.4, 0.1]]) {
        const bones = pose(STATE.STAND), i = x >= 0 ? 0 : 1;
        holdOn(bones, d, 1, { x, z });
        bones[0].updateMatrixWorld(true);
        const hand = at(bones[ultraBone(i ? 'R_HAND' : 'L_HAND')]), elbow = at(bones[i ? BONE.R_FOREARM : BONE.L_FOREARM]), shoulder = at(bones[i ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM]);
        expect(Math.hypot(hand.x - x, hand.z - z), `${BODIES[body].id} ${x} ${z}`).toBeLessThan(0.13);
        expect(shoulder.y - elbow.y, `${BODIES[body].id} ${x} ${z}`).toBeGreaterThan(0.08 * d.height);
      }
      const seed = Array.from({ length: 99 }, (_, k) => k * 7919).find((k) => riderHabit(k, child) === 'lap')!, bones = pose(STATE.SIT);
      new RiderHands(seed, child, true).sit(bones, d);
      bones[0].updateMatrixWorld(true);
      for (const n of ['L_HAND', 'R_HAND'] as const) expect(at(bones[ultraBone(n)]).z - at(bones[0]).z, BODIES[body].id).toBeGreaterThan(0.1 * d.height);
    }
  });
  it('při dosedání a vstávání jdou ruce plynule, věc se ukáže až v nich', () => {
    for (const habit of ['thighs', 'lap', 'bag', 'phone', 'book', 'snack'] as const) for (const [state, prev] of [[STATE.SIT, STATE.STAND], [STATE.STAND, STATE.SIT]]) {
      const d = bodyDims(0), bones = extendSkeleton(makeBones(d), REST).bones, rider = new RiderHands(7919, false, true, habit), last: THREE.Vector3[] = [];
      const hands = (w: number, blend: number) => {
        const out = newPose();
        pedPose(d, 0, { state, prev, blend, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1 }, out);
        bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        if (w >= 0) rider.sit(bones, d, 1, w);
        bones[0].updateMatrixWorld(true);
        return (['L_HAND', 'R_HAND'] as const).map((n) => bones[ultraBone(n)].getWorldPosition(new THREE.Vector3()));
      };
      for (let i = 0; i <= 40; i++) {
        const b = i / 40, k = state === STATE.SIT ? b : 1 - b, w = k * k * (3 - 2 * k), now = hands(w, b);
        now.forEach((p, h) => { if (last[h]) expect(p.distanceTo(last[h]), `${habit} ${state} ${b}`).toBeLessThan(0.08); last[h] = p; });
        if (rider.item) expect(rider.item.visible).toBe(w > 0.7);
      }
      // na konci bez sezení jsou ruce tam, kde je dá základní póza
      hands(0, 1).forEach((p, h) => expect(p.distanceTo(hands(-1, 1)[h])).toBeLessThan(1e-6));
      rider.dispose();
    }
  });
  it('kniha leží v obou rukou nad klínem, jídlo jde z klína k ústům a zpátky', () => {
    for (let body = 0; body < BODIES.length; body++) for (const habit of ['book', 'snack'] as const) {
      const d = bodyDims(body), bones = extendSkeleton(makeBones(d), rest(BODIES[body].id)).bones, rider = new RiderHands(7919, BODIES[body].kind === 'child', true, habit), item = rider.item!;
      const root = new THREE.Group().add(bones[0]);
      let low = Infinity, high = 0;
      for (let t = 0; t < 20; t += 0.25) {
        const out = newPose(), at = `${BODIES[body].id} ${habit} ${t}`;
        pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: t }, out);
        rider.look(out, t);
        bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        rider.sit(bones, d, t);
        root.updateMatrixWorld(true);
        const lap = bones[BONE.L_THIGH].getWorldPosition(new THREE.Vector3()).y, head = bones[BONE.HEAD].getWorldPosition(new THREE.Vector3());
        // věc je u prstů každé ruky, která ji drží, a ruka na ni dosáhne
        for (const n of habit === 'book' ? ['L_FINGERS', 'R_FINGERS'] as const : ['R_FINGERS'] as const) expect(bones[ultraBone(n)].getWorldPosition(new THREE.Vector3()).distanceTo(item.position), at).toBeLessThan(0.15);
        expect(item.position.y - lap, at).toBeGreaterThan(0.1);
        const gap = item.position.distanceTo(head); low = Math.min(low, gap); high = Math.max(high, gap);
      }
      if (habit === 'snack') { expect(low, BODIES[body].id).toBeLessThan(0.2); expect(high - low).toBeGreaterThan(0.1); } else expect(high - low).toBeLessThan(0.03);
      rider.dispose();
    }
    for (let t = 0; t < 40; t += 0.1) { expect(biteAt(t, 5)).toBeGreaterThanOrEqual(0); expect(Math.abs(biteAt(t + 0.1, 5) - biteAt(t, 5))).toBeLessThan(0.2); }
  });
  it('tyče se drží jen ten, kdo na ni dosáhne před sebou nebo vedle sebe', () => {
    expect(poleInReach([{ x: 0, z: 0.4 }], 0, 0, 0)).toEqual({ x: 0, z: 0.4 });
    expect(poleInReach([{ x: 0, z: 0.4 }], 0, 0, Math.PI)).toBeNull();
    expect(poleInReach([{ x: 0, z: 0.9 }], 0, 0, 0)).toBeNull();
    const { stands } = metroSpots();
    expect(stands.filter((p) => poleInReach(METRO_POLES, p.x, p.z, p.heading)).length).toBeGreaterThan(1);
  });
});

describe('sed na lavičce', () => {
  const at = (bones: THREE.Bone[], b: number) => bones[b].getWorldPosition(new THREE.Vector3());
  function sit(body: number, style?: SitStyle) {
    const d = bodyDims(body), bones = makeBones(d), out = newPose();
    pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, time: 0, sit: style }, out);
    bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2], b.rotation.order));
    bones[BONE.PELVIS].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
    bones[BONE.PELVIS].updateMatrixWorld(true);
    return { d, bones, straight: d.hipY + out.pelvisY };
  }
  const adults = BODIES.map((b, i) => [b.id, i, b.kind] as const).filter(([, , kind]) => kind !== 'child');

  it.each(adults)('%s: opřený má chodidla na zemi a ramena za pánví', (_id, body) => {
    const { d, bones } = sit(body, 'back'), k = d.height / 1.75;
    for (const f of [BONE.L_FOOT, BONE.R_FOOT]) expect(Math.abs(at(bones, f).y - d.ankleY)).toBeLessThan(0.012);
    const back = -at(bones, BONE.HEAD).z;
    expect(back).toBeGreaterThan(0.06 * k); expect(back).toBeLessThan(0.16 * k);
  });

  it.each(adults)('%s: ve voze stojí chodidla na zemi a kolena se nekříží', (_id, body) => {
    const poses = (['apart', 'tucked', 'ahead', 'aheadLeft'] as const).map((s) => sit(body, s));
    for (const { d, bones } of poses) {
      for (const f of [BONE.L_FOOT, BONE.R_FOOT]) expect(Math.abs(at(bones, f).y - d.ankleY)).toBeLessThan(0.012);
      expect(at(bones, BONE.L_SHIN).x - at(bones, BONE.R_SHIN).x).toBeGreaterThan(2 * d.hipX - 0.001);
    }
    // chodidla opravdu stojí jinde
    const z = poses.map(({ bones }) => at(bones, BONE.L_FOOT).z);
    expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(0.15);
  });

  it('ve voze sedí lidé různě a sukně nemá kolena od sebe', () => {
    const count = new Map<string, number>();
    for (let i = 0; i < 600; i++) { const s = cabinStyle(i * 8191 + 77, false) ?? 'rovně'; count.set(s, (count.get(s) ?? 0) + 1); expect(cabinStyle(i * 8191 + 77, true)).not.toBe('apart'); }
    expect(count.size).toBe(5);
    for (const n of count.values()) expect(n).toBeGreaterThan(50);
  });

  it.each(adults)('%s: horní stehno leží na druhém koleni a holeň neprojde spodní nohou', (_id, body) => {
    for (const [style, upper, lower] of [['crossed', BONE.R_SHIN, BONE.L_SHIN], ['crossedLeft', BONE.L_SHIN, BONE.R_SHIN]] as const) {
      const { d, bones } = sit(body, style), s = lower === BONE.L_SHIN ? 1 : -1, knee = at(bones, upper), under = at(bones, lower);
      expect(knee.y - under.y).toBeGreaterThan(0.05 * d.height);
      expect(knee.x * s).toBeGreaterThan(0);
      // holeně jsou od sebe aspoň o svou tloušťku
      const foot = at(bones, upper + 1), f2 = at(bones, lower + 1), p = new THREE.Vector3(), q = new THREE.Vector3();
      let gap = Infinity;
      for (let i = 0.15; i <= 1; i += 0.05) for (let j = 0; j <= 1; j += 0.05) gap = Math.min(gap, p.lerpVectors(knee, foot, i).distanceTo(q.lerpVectors(under, f2, j)));
      expect(gap).toBeGreaterThan(0.045 * d.height);
      expect(Math.abs(f2.y - d.ankleY)).toBeLessThan(0.03);
    }
  });
});

/** vrcholy dílu postavy z vydaných dat (m) */
function partGeometry(id: string, name: string): THREE.BufferGeometry | null {
  const b = readFileSync(`public/people-ultra/${id}.glb`), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(28 + n);
  const node = j.nodes.find((o: { name?: string; mesh?: number }) => o.name === name && o.mesh !== undefined);
  if (!node) return null;
  const a = j.accessors[j.meshes[node.mesh].primitives[0].attributes.POSITION], v = j.bufferViews[a.bufferView], float = a.componentType === 5126, stride = v.byteStride ?? (float ? 12 : 6), s = node.scale ?? [1, 1, 1], t = node.translation ?? [0, 0, 0];
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) {
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * stride + k * (float ? 4 : 2);
    out[i * 3 + k] = (float ? bin.readFloatLE(at) : a.componentType === 5122 ? bin.readInt16LE(at) / (a.normalized ? 32767 : 1) : bin.readUInt16LE(at) / (a.normalized ? 65535 : 1)) * s[k] + t[k];
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3));
}

describe('záda cestujících', () => {
  it('na lavičce neprojdou latěmi opěradla ani v kabátu', () => {
    let seen = 0;
    for (const [body, { id }] of BODIES.entries()) for (const part of ['tee', 'jacket', 'coat']) for (const sit of [undefined, 'back', 'crossed'] as const) {
      const g = partGeometry(id, part);
      if (!g) continue;
      const d = bodyDims(body), out = newPose(), hip = SEAT_HIP * d.height, p = g.getAttribute('position'), rest = benchRest(benchDepth(g, d)[sit === 'back' ? 1 : 0], hip, 1);
      pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1, sit, rest }, out);
      const a = out.rot[BONE.PELVIS * 3], cos = Math.cos(a), sin = Math.sin(a);
      let gap = Infinity; seen++;
      for (let i = 0; i < p.count; i++) {
        const y0 = p.getY(i) - d.hipY, z0 = p.getZ(i), y = hip + y0 * cos - z0 * sin, z = out.pelvisZ + y0 * sin + z0 * cos;
        if (Math.abs(p.getX(i)) > 0.12 || y < 0.06 || y > 0.4) continue;
        gap = Math.min(gap, z + BENCH_BACK.z + BENCH_BACK.tilt * (y - BENCH_BACK.y));
      }
      expect(gap, `${id} ${part} ${sit}`).toBeGreaterThan(-0.005); expect(gap, `${id} ${part} ${sit}`).toBeLessThan(0.025); expect(rest.z).toBeLessThan(0.08);
    }
    expect(seen).toBeGreaterThan(20);
  });
  it('se dotýkají opěradla, v letním i zimním oblečení na obou krajích výškového rozsahu', () => {
    let seen = 0;
    for (const [body, { id }] of BODIES.entries()) for (const part of ['tee', 'shirt', 'hoodie', 'jacket', 'coat']) {
      const g = partGeometry(id, part);
      if (!g) continue;
      for (const back of Object.values(SEAT_BACKS)) for (const k of BODIES[body].scale) for (const style of [undefined, 'ahead', 'aheadLeft', 'apart', 'tucked'] as const) {
        const d = bodyDims(body), out = newPose();
        if (style && BODIES[body].kind === 'child') continue;
        const hip = SEAT_HIP * d.height, rest = seatRest(back, backDepth(g, d), hip, k), p = g.getAttribute('position');
        pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1, sit: style, rest }, out);
        const a = out.rot[BONE.PELVIS * 3], cos = Math.cos(a), sin = Math.sin(a);
        let gap = Infinity; seen++;
        for (let i = 0; i < p.count; i++) {
          const y0 = p.getY(i) - d.hipY, z0 = p.getZ(i), y = hip + y0 * cos - z0 * sin, z = out.pelvisZ + y0 * sin + z0 * cos;
          if (Math.abs(p.getX(i)) > 0.12 || y < 0.06 || y > 0.45) continue;
          gap = Math.min(gap, z * k + back.z + Math.tan(back.tilt) * (y * k - back.y));
        }
        const tag = `${id} ${part} ${k} ${style} ${back.z}`;
        expect(gap, tag).toBeGreaterThanOrEqual(0);
        if (style !== 'apart') expect(gap, tag).toBeLessThan(0.025);
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
});

describe('paže u jídla', () => {
  it('loket ani předloktí neprojdou trupem v žádném okamžiku kousnutí', () => {
    for (const [body, { id }] of BODIES.entries()) for (const sit of [undefined, 'back'] as const) {
      const d = bodyDims(body), bones = extendSkeleton(makeBones(d), rest(id)).bones, out = newPose(), rider = new RiderHands(0, false, true, 'snack');
      let near = Infinity, where = '';
      const tee = partGeometry(id, 'tee')!.getAttribute('position'), torso = Array.from({ length: tee.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(tee, i)).filter((p) => Math.abs(p.x) < d.shoulderX * 0.95).map((p) => p.sub(new THREE.Vector3(0, d.hipY, 0)));
      for (let t = 0; t < 10; t += 0.1) {
        pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: t, sit }, out);
        bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        rider.sit(bones, d, t);
        bones[0].updateMatrixWorld(true);
        const elbow = bones[BONE.R_FOREARM].getWorldPosition(new THREE.Vector3()), wrist = bones[ultraBone('R_HAND')].getWorldPosition(new THREE.Vector3());
        for (const k of [0, 0.25, 0.5, 0.75, 1]) {
          const p = bones[0].worldToLocal(elbow.clone().lerp(wrist, k)), ring = torso.filter((v) => Math.abs(v.y - p.y) < 0.025);
          if (!ring.length) continue;
          const hx = Math.max(...ring.map((v) => Math.abs(v.x))), z0 = Math.min(...ring.map((v) => v.z)), z1 = Math.max(...ring.map((v) => v.z));
          const away = Math.hypot(p.x / hx, (p.z - (z0 + z1) / 2) / ((z1 - z0) / 2));
          if (away < near) { near = away; where = `t ${t.toFixed(1)} k ${k} kousnutí ${biteAt(t, 0).toFixed(2)}`; }
        }
      }
      rider.dispose();
      expect(near, `${id} ${sit} ${where}`).toBeGreaterThan(1.05);
    }
  });
});

describe('předloktí sedícího', () => {
  it.each(['bag', 'book', 'phone', 'lap', 'thighs'] as const)('%s: na žádné postavě neprojde břichem', (habit) => {
    for (const [body, { id, kind }] of BODIES.entries()) for (const sit of [undefined, 'back'] as const) for (const part of ['tee', 'jacket']) {
      const g = partGeometry(id, part);
      if (!g) continue;
      const d = bodyDims(body), trunk = trunkOf(g, d), bones = extendSkeleton(makeBones(d), rest(id)).bones, out = newPose(), hands = new RiderHands(0, kind === 'child', true, habit, false, trunk);
      pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 0, sit }, out);
      bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
      hands.sit(bones, d);
      bones[0].updateMatrixWorld(true);
      for (const [fore, hand] of [[BONE.L_FOREARM, 'L_HAND'], [BONE.R_FOREARM, 'R_HAND']] as const) {
        const elbow = bones[fore].getWorldPosition(new THREE.Vector3()), wrist = bones[ultraBone(hand)].getWorldPosition(new THREE.Vector3());
        // osa předloktí je silná 2–3 cm; zápěstí se smí břicha dotknout
        for (const k of [0, 0.25, 0.5, 0.75]) expect(trunkGap(trunk, bones[0].worldToLocal(elbow.clone().lerp(wrist, k))), `${id} ${part} ${sit} ${hand} ${k}`).toBeGreaterThan(0.007);
      }
      if (habit === 'bag') expect(hands.item!.position.z - 0.06 * (kind === 'child' ? 0.8 : 1), `${id} ${part}: taška před břichem`).toBeGreaterThan(out.pelvisZ + trunkFront(trunk, 0.14));
      hands.dispose();
    }
  });

  it('při dýchání se loket posouvá plynule, neskáče', () => {
    const v = new THREE.Vector3(), last = [new THREE.Vector3(), new THREE.Vector3()];
    for (const [body, { id, kind }] of BODIES.entries()) for (const part of ['tee', 'jacket']) for (const habit of ['bag', 'book', 'phone', 'lap', 'thighs'] as const) for (const sit of [undefined, 'back'] as const) {
      const g = partGeometry(id, part);
      if (!g) continue;
      const d = bodyDims(body), bones = extendSkeleton(makeBones(d), rest(id)).bones, out = newPose(), hands = new RiderHands(0, kind === 'child', true, habit, false, trunkOf(g, d));
      let worst = 0;
      for (let f = 0; f < 420; f++) {
        pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: f / 60, sit }, out);
        bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        hands.sit(bones, d, f / 60);
        bones[0].updateMatrixWorld(true);
        [BONE.L_FOREARM, BONE.R_FOREARM].forEach((b, i) => { bones[b].getWorldPosition(v); if (f) worst = Math.max(worst, v.distanceTo(last[i])); last[i].copy(v); });
      }
      hands.dispose();
      expect(worst, `${id} ${part} ${habit} ${sit}`).toBeLessThan(0.01);
    }
  });
});
