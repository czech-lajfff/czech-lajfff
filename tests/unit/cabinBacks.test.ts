// Sedící cestující a sedadla všech vozů (#1344): záda před opěradlem, hýždě na sedáku, kolena před dalším sedadlem, chodidla na podlaze.
import { readFileSync } from 'node:fs';
import { Color, Group, PerspectiveCamera, Texture, Vector3, type SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES, archetypeIndex, BODIES, CUT, PIVOTS, type Cut } from '../../src/people/archetypes';
import { posedFigure } from '../../src/people/figure';
import { generatePerson, type PersonLook } from '../../src/people/generator';
import { decodeJoint, JOINT, PART, seatHeight, STATE } from '../../src/people/rig';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PeopleGroup } from '../../src/people/PlacePeople';
import { SEAT_BACKS, seatedY, seatLegs } from '../../src/people/seatBack';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { closeKnees, pedPose, seatRest, SEAT_HIP, type CabinStyle } from '../../src/people/ultra/ultraPedPose';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { CabinPeople } from '../../src/transit/CabinPeople';
import { CabinLoad } from '../../src/transit/cabinSeats';
import { Metro } from '../../src/transit/Metro';
import { METRO_BENCH, RIDE_SEAT, rideSeats, rideSpec, SEAT_GIVE, type RideKind } from '../../src/transit/rideCabin';
import { COACHES } from '../../src/vehicles/ultra/coachTypes';
import { metroSpots } from '../../src/vehicles/ultra/metroCar';
import { coachSeats } from '../../src/vehicles/ultra/coach';
import { ARMS } from '../lib/figure-view';

vi.mock('../../src/people/ultra/ultraAssets', async (o) => ({ ...await o<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, ''); });
});
afterAll(() => vi.restoreAllMocks());

/** přední plocha opěradla: kde je ve výšce `y` nad podlahou, vůči středu sedadla (kladně dozadu) */
interface Seat { name: string; top: number; from: number; to: number; half: number; back(y: number): number; sit: number }
const ride: Seat = { name: 'jednoduchý vůz', top: RIDE_SEAT.top, half: RIDE_SEAT.back[0] / 2, from: RIDE_SEAT.backY - RIDE_SEAT.back[1] / 2, to: RIDE_SEAT.backY + RIDE_SEAT.back[1] / 2, sit: RIDE_SEAT.ahead,
  back: (y) => -RIDE_SEAT.backZ - RIDE_SEAT.back[2] / 2 / Math.cos(RIDE_SEAT.tilt) + Math.tan(RIDE_SEAT.tilt) * (y - RIDE_SEAT.backY) };
const metro: Seat = { name: 'jednoduché metro', top: METRO_BENCH.top, half: 1, from: METRO_BENCH.back.y - METRO_BENCH.back.sy / 2, to: METRO_BENCH.back.y + METRO_BENCH.back.sy / 2, sit: 0, back: () => METRO_BENCH.back.x - METRO_BENCH.back.sx / 2 - METRO_BENCH.sit };

/** posadí jednoduchou postavu stejným výpočtem jako `CabinPeople` a `Metro` (střední úroveň) */
function simple(seat: Seat, arch: number, k: number, lod: 0 | 1 | 2 = 0) {
  const { body } = ARCHETYPES[arch], y0 = seatedY(seat.top - SEAT_GIVE, seatHeight(PIVOTS, body, k)), amp = seatLegs(body, k, y0);
  const g = posedFigure(arch, lod, { state: STATE.SIT, amp }, { keepRig: true });
  return { y0, amp, p: g.getAttribute('position'), rig: g.getAttribute('aRig'), index: g.index! };
}

describe('jednoduché postavy', () => {
  it.each([ride, metro])('$name: opěradlem neprojdou záda ani v zimním kabátu', (seat) => {
    let worst = -9, tag = '';
    ARCHETYPES.forEach((a, arch) => {
      for (const k of BODIES[a.body].scale) {
        const { p, y0 } = simple(seat, arch, k);
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i) * k + y0;
          if (Math.abs(p.getX(i) * k) > seat.half || y < Math.max(seat.top, seat.from) || y > seat.to) continue;
          const deep = -p.getZ(i) * k - seat.sit - seat.back(y);
          if (deep > worst) { worst = deep; tag = `${BODIES[a.body].id} střih ${a.cut} × ${k}`; }
        }
      }
    });
    expect(worst, tag).toBeLessThan(0.01);
    // nesedí ale ani daleko před opěradlem
    expect(worst, tag).toBeGreaterThan(-0.03);
  });
  it.each([ride, metro])('$name: sedí na sedáku, dospělí mají podrážky na podlaze a kolena před dalším sedadlem', (seat) => {
    ARCHETYPES.forEach((a, arch) => {
      const b = BODIES[a.body];
      // jen střihy, které tělo běžně nosí; masky na Mikuláše se tu neměří
      if (!b.cuts.includes(a.cut)) return;
      for (const k of b.scale) for (const lod of [0, 1, 2] as const) {
        const { y0, amp, p, rig, index } = simple(seat, arch, k, lod), tag = `${b.id} střih ${a.cut} × ${k} LOD${lod}`, over = seatHeight(PIVOTS, a.body, k) + y0 - seat.top;
        expect(over, tag).toBeGreaterThanOrEqual(-SEAT_GIVE - 1e-9);
        expect(over, tag).toBeLessThan(0.01);
        if (b.kind === 'child') { expect(amp, tag).toBe(0); continue; }
        // podrážky každé nohy zvlášť, jen vrcholy, které se opravdu kreslí
        const sole = [9, 9]; let knee = -9;
        for (let q = 0; q < index.count; q++) {
          const i = index.getX(q), { joint } = decodeJoint(rig.getX(i)), part = Math.round(rig.getY(i)), y = p.getY(i) * k + y0, leg = joint === JOINT.L_SHIN ? 0 : joint === JOINT.R_SHIN ? 1 : -1;
          if (part === PART.SHOES || part === PART.SOLE || lod === 2) sole[p.getX(i) < 0 ? 0 : 1] = Math.min(sole[p.getX(i) < 0 ? 0 : 1], y);
          if (leg >= 0 && y > 0.3) knee = Math.max(knee, p.getZ(i) * k);
        }
        // nejhrubší model (z dálky) nemá zvlášť boty ani koleno
        const near = lod === 2 ? 0.03 : 0.01;
        for (const y of sole) { expect(y, tag).toBeGreaterThan(-near); expect(y, tag).toBeLessThan(near); }
        // rozteč sedadel 0,86 m; metro má lavice podél vozu
        if (seat === ride) expect(knee + seat.sit, tag).toBeLessThan(0.86 + RIDE_SEAT.backZ - RIDE_SEAT.back[2] / 2);
      }
    });
  });
  it('CabinPeople posadí cestující do výšky a se sklonem stehen, se kterými se tu měří', () => {
    const folk: { look: PersonLook; state: number; y: number; legs: number }[] = [];
    const people = { add: (look: PersonLook, _x: number, _y: number, _z: number, _h: number, state: number) => folk.push({ look, state, y: NaN, legs: 0 }) - 1, remove() {},
      setTransform: (id: number, _x: number, y: number) => { folk[id].y = y; }, setSeatLegs: (id: number, legs: number) => { folk[id].legs = legs; } };
    for (let i = 0; i < 12; i++) {
      const mesh = new Group();
      mesh.userData = { detailedBody: true, rideCabin: (n: number, _s: number, _st: boolean, out: Vector3) => { out.set(0, 0, 3 + n); return 0; } };
      new CabinPeople(people as never).update([{ mesh, kind: 'tram', partLen: 15, next: 1 } as never], new Vector3(), 8, { temp: -5, month: 1 }, new CabinLoad(), false);
    }
    const seated = folk.filter((f) => f.state === STATE.SIT);
    expect(seated.length).toBeGreaterThan(30);
    for (const { look: { body, scale }, y, legs } of seated) {
      const y0 = seatedY(RIDE_SEAT.top - SEAT_GIVE, seatHeight(PIVOTS, body, scale));
      expect([y, legs]).toEqual([y0, seatLegs(body, scale, y0)]);
    }
    for (const f of folk) if (f.state !== STATE.SIT) expect([f.y, f.legs]).toEqual([0, 0]);
  });
  it('metro posadí cestujícího do výšky, se kterou se tu měří', () => {
    let y = NaN;
    const people = { add: (_l: unknown, _x: number, at: number) => { y = at; return 0; }, props: new Map(), setState() {} };
    for (let seed = 1; seed < 40; seed++) {
      const { look } = new PeopleGroup(people as never, () => ({ temp: -5, month: 1 })).spawn({ seed, x: 0, z: 0, y: 0, seat: METRO_BENCH.top - SEAT_GIVE });
      expect(y).toBe(seatedY(METRO_BENCH.top - SEAT_GIVE, seatHeight(PIVOTS, look.body, look.scale)));
    }
  });
});

describe('dvě jízdy metrem po sobě', () => {
  it('po vypnutí podrobného vozu sedí cestující zase s chodidly na podlaze jednoduchého', () => {
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720 });
    const people = new PeopleRenderer({ capacity: 64, name: 'zkouška' }), group = new PeopleGroup(people, () => ({ temp: -5, month: 1 }));
    type Ride = { buildTunnel(distance: number, line: string, ride: number): { carriage: Group } };
    const metro = Object.assign(Object.create(Metro.prototype), {
      ctx: { settings: { quality: 'high' }, time: { hours: 12, today: { y: 2027, m: 1, d: 12 }, date: new Date(2027, 0, 12) } },
      camera: new PerspectiveCamera(), passengerPeople: people, passengers: group,
      ultraCar: { metroCar: () => new Group(), metroSpots },
    }) as Ride & { ultraCar: unknown };
    const amps = () => { const { slots } = people, pose = (people as unknown as { poseAmp(id: number): number }); return Array.from(slots.active.keys()).filter((id) => slots.active[id] && slots.state[id] === STATE.SIT).map((id) => {
      const { body } = ARCHETYPES[slots.arch[id]]; return { amp: pose.poseAmp(id), legs: seatLegs(body, slots.scale[id], slots.y[id]) }; }); };
    metro.buildTunnel(92, 'A', 1);
    expect(people.riders).not.toBeNull();
    expect(amps().length).toBeGreaterThan(3);
    for (const { amp } of amps()) expect(amp).toBeGreaterThan(-1);
    metro.ultraCar = null;
    metro.buildTunnel(92, 'A', 2);
    expect(people.riders).toBeNull();
    expect(amps().length).toBeGreaterThan(3);
    for (const { amp, legs } of amps()) expect(amp).toBeCloseTo(legs, 5);
    metro.ultraCar = { metroCar: () => new Group(), metroSpots };
    metro.buildTunnel(92, 'A', 3);
    expect(people.riders).not.toBeNull();
    vi.unstubAllGlobals();
  });
});

const RIDES: readonly RideKind[] = ['articulated', 'short', 'kt8', '15t', '52t', 'bus', 'busLong', 'trolley', 'historic', 'train', 'single'];
const STYLES: readonly (CabinStyle | undefined)[] = [undefined, 'ahead', 'aheadLeft', 'tucked', 'apart'];
/** posadí postavu Ultra jako `UltraCrowd` a vrátí krajní míry (m); `drop` false = kolena bez poklesu */
async function sitDown(body: number, cut: Cut, k: number, kind: 'coach' | 'metro', style: CabinStyle | undefined, build = 0) {
  const child = BODIES[body].kind === 'child', dims = bodyDims(body), bones = makeBones(dims), seat = SEAT_BACKS[kind], out = newPose(), skirt = cut === CUT.SKIRT;
  let look = generatePerson(5, { temp: -5, month: 1 });
  look = { ...look, body, cut, arch: archetypeIndex(body, cut), wear: { ...look.wear!, bag: null } };
  const figure = (await UltraFigure.create({ arch: look.arch, hair: 'crop', palette: look.palette, swim: false, wear: look.wear, bag: false, face: { ...FACE, build } } as never, bones, look.palette.map((c) => new Color(c)), dims, () => true))!;
  const lift = seatedY(seat.top, seatHeight(PIVOTS, body, k)), root = new Group();
  root.add(bones[0], figure.group);
  const rest = seatRest(seat, figure.backDepth, SEAT_HIP * dims.height, k, child ? undefined : lift / k);
  pedPose(dims, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, scale: k, time: 0, sit: child || skirt && style === 'apart' ? undefined : style, rest }, out);
  bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
  bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ);
  if (skirt) closeKnees(bones, dims, 1);
  root.scale.setScalar(k); root.updateMatrixWorld(true);
  const at = (b: number) => bones[b].getWorldPosition(new Vector3()), far = { back: -9, knee: -9, sole: 9 }, v = new Vector3();
  root.traverse((o) => {
    const m = o as SkinnedMesh;
    if (!m.isSkinnedMesh || !m.visible || m.name === 'ultra-shade' || m.name.startsWith('ultra-hair')) return;
    m.skeleton.update();
    const g = m.geometry, p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
    for (let i = 0; i < p.count; i++) {
      let arm = 0, foot = 0;
      for (let c = 0; c < 4; c++) { const b = bone.getComponent(i, c), w = weight.getComponent(i, c); if (ARMS.has(b)) arm += w; if (b === BONE.L_FOOT || b === BONE.R_FOOT) foot += w; }
      if (arm > 0.5) continue;
      v.fromBufferAttribute(p, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld);
      const y = v.y + lift;
      if (foot > 0.9) far.sole = Math.min(far.sole, y);
      // kryt sedadla vpředu (coach.ts): rozteč 0,82 m, deska 0,56 × 0,03 m se středem ve výšce 0,73 m a 0,265 m za sedadlem
      if (y > 0.45 && y < 0.75) far.knee = Math.max(far.knee, v.z - (0.82 - 0.265 - 0.0151 - Math.tan(0.13) * (y - 0.73)));
      if (Math.abs(v.x) < 0.225 && y > seat.top + 0.02 && y < seat.top + 0.52) far.back = Math.max(far.back, -v.z - seat.z - Math.tan(seat.tilt) * (y - seat.top - seat.y));
    }
  });
  const res = { ...far, ankle: Math.max(...[BONE.L_FOOT, BONE.R_FOOT].map((b) => Math.abs(at(b).y + lift - dims.ankleY * k))), hip: at(BONE.L_THIGH).y + lift - seat.top, thigh: -(bones[BONE.L_THIGH].rotation.x + bones[BONE.R_THIGH].rotation.x) / 2 };
  figure.dispose();
  return res;
}
const FACE = { jaw: 0, chin: 0, nose: 0, beard: 0, glasses: null };

describe('podrobné postavy', () => {
  it('sedadla za sebou mají rozteč nejmíň takovou, s jakou se tu měří kolena, a stojí na podlaze vozu', () => {
    const gaps = (list: readonly { x: number; y: number; z: number }[]) => list.flatMap((a) => list.filter((b) => b !== a && Math.abs(b.x - a.x) < 0.1 && b.y === a.y).map((b) => Math.abs(b.z - a.z)));
    for (const [key, c] of Object.entries(COACHES)) {
      const seats = coachSeats(c, true);
      for (const s of seats) expect([c.floor, c.deck?.[0]], key).toContain(s.y);
      for (const g of gaps(seats)) expect(g, key).toBeGreaterThan(0.82 - 1e-6);
    }
    for (const kind of RIDES) for (const g of gaps(rideSeats(rideSpec(kind)).map(({ x, z }) => ({ x, y: 0, z })))) expect(g, kind).toBeGreaterThan(0.86 - 1e-6);
  });
  const outfits = BODIES.flatMap((b, body) => {
    const cuts = [...new Set(b.cuts.filter((c) => c <= CUT.COAT_WINTER))].filter((c) => c === CUT.CASUAL || c === CUT.SKIRT || c === CUT.JACKET_WINTER || c === CUT.COAT_WINTER);
    return cuts.map((cut, i) => ({ id: b.id, body, cut, offset: i * b.scale.length * 2 }));
  });
  it.each(outfits)('$id: střih $cut na obou krajích výšky', async ({ body, cut, offset }) => {
    const child = BODIES[body].kind === 'child';
    // Cyklus póz i šířka těla pokračují od stejného místa jako v průchodu všemi střihy.
    let n = offset;
    for (const k of BODIES[body].scale) for (const kind of ['coach', 'metro'] as const) {
      const style = STYLES[n++ % STYLES.length];
      const r = await sitDown(body, cut, k, kind, style, n % 3 ? 1 : 0), tag = `střih ${cut} × ${k} ${kind} ${style}: ${JSON.stringify(r)}`;
      expect(r.back, tag).toBeLessThan(0.01);
      expect(r.hip, tag).toBeGreaterThan(0.015); expect(r.hip, tag).toBeLessThan(0.1);
      if (kind === 'coach') expect(r.knee, tag).toBeLessThan(0.005);
      if (child) continue;
      expect(r.ankle, tag).toBeLessThan(0.01);
      expect(r.sole, tag).toBeGreaterThan(-0.01); expect(r.sole, tag).toBeLessThan(0.01);
      // klín kabátu zůstane složený: `lap` (UltraFigure.move) má od 1,08 rad váhu aspoň 0,9
      expect(r.thigh, tag).toBeGreaterThan(1.08);
    }
  });
  it('nohy bez údaje o sedáku zůstanou, jak byly, s ním stojí kotníky přesně o jeho výšku níž', () => {
    for (const [body, b] of BODIES.entries()) if (b.kind !== 'child') for (const sit of STYLES) for (const drop of [-0.012, 0, 0.04, 0.09]) {
      const d = bodyDims(body), hip = SEAT_HIP * d.height, make = (low?: number) => {
        const out = newPose(), bones = makeBones(d);
        pedPose(d, body, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, time: 0, sit, rest: seatRest(SEAT_BACKS.coach, 0.14, hip, 1, low) }, out);
        bones.slice(0, out.rot.length / 3).forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ); bones[0].updateMatrixWorld(true);
        return { trunk: [...out.rot].slice(0, 12), foot: [BONE.L_FOOT, BONE.R_FOOT].map((f) => bones[f].getWorldPosition(new Vector3())) };
      };
      const plain = make(), low = make(drop);
      expect(low.trunk).toEqual(plain.trunk);
      for (const i of [0, 1]) { expect(low.foot[i].y, `${b.id} ${sit}`).toBeCloseTo(d.ankleY - drop, 3); if (!sit) expect(low.foot[i].z).toBeCloseTo(plain.foot[i].z, 3); }
    }
  });
});
