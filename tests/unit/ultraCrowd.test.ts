import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES, HOLD_HAND, STRIDE, proportions } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { describePerson } from '../../src/missions/policeSearchLogic';
import { PART, saveAmp, saveHeight, saveSide, STATE, WALK_HIP } from '../../src/people/rig';
import { PAINT_TEXELS } from '../../src/people/carried';
import { PeopleSlots } from '../../src/people/peopleSlots';
import { chooseWear, type Shoes } from '../../src/people/wear';
import { personFeatures, selectUltra, ULTRA_CROWD, UltraCrowd } from '../../src/people/ultra/UltraCrowd';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { gaitPhase, gazeTo, pedPose, type PedPose } from '../../src/people/ultra/ultraPedPose';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

const at = (p: Partial<PedPose>): PedPose => ({ state: STATE.STAND, prev: p.state ?? STATE.STAND, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.5, time: 1, ...p });
function posed(body: number, p: Partial<PedPose>) {
  const d = bodyDims(body), bones = makeBones(d), out = newPose();
  bones[BONE.L_UPPER_ARM].rotation.order = bones[BONE.R_UPPER_ARM].rotation.order = 'YXZ';
  const fall = pedPose(d, body, at(p), out);
  bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
  bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
  bones[0].updateMatrixWorld(true);
  return { d, bones, out, fall };
}

describe('výběr podrobných chodců', () => {
  const pick = (dist: number[], has: number[] = [], behind: number[] = []) => selectUltra(dist.map((_, i) => i), dist, (i) => behind.includes(i), dist.length, (id) => has.includes(id));
  it('plný vůz nevezme místa těm, kdo z něj vystupují', () => {
    const ids = Array.from({ length: 41 }, (_, i) => i), dist = ids.map((i) => (i < 40 ? 6 + i * 0.1 : 13.6));
    const got = selectUltra(ids, dist, () => false, 41, () => false, undefined, undefined, undefined, (id) => id < 40);
    expect(got[0]).toBe(40);
    expect(got).toHaveLength(ULTRA_CROWD.max + 8);
    // vagon metra navýšení nemá
    expect(selectUltra(ids, dist, () => false, 41, () => false, { max: 14, enter: 14, leave: 17 }, undefined, undefined, (id) => id < 40)).toHaveLength(14);
  });
  it('do 6 m před kamerou je podrobný každý cestující za sklem, i když je venku plno', () => {
    // 60 lidí venku hned u kamery, 20 cestujících ve 2 až 5,8 m
    const ids = Array.from({ length: 80 }, (_, i) => i), dist = ids.map((i) => (i < 60 ? 1 + i * 0.05 : 2 + (i - 60) * 0.2)), glazed = (id: number) => id >= 60;
    const got = selectUltra(ids, dist, () => false, 80, () => false, undefined, undefined, undefined, glazed);
    expect(got.filter(glazed)).toHaveLength(20);
    expect(got).toHaveLength(ULTRA_CROWD.closeMax);
    expect(new Set(got).size).toBe(got.length);
    // za zády přednost nemají a celkový strop platí i pro přeplněný vůz
    expect(selectUltra(ids, dist, glazed, 80, () => false, undefined, undefined, undefined, glazed).filter(glazed)).toHaveLength(0);
    expect(selectUltra(ids, ids.map(() => 3), () => false, 80, () => false, undefined, undefined, undefined, () => true)).toHaveLength(ULTRA_CROWD.closeMax);
  });
  it('bere nejbližší do limitu a do vzdálenosti', () => {
    expect(pick([35, 3, ULTRA_CROWD.enter - 0.1, ULTRA_CROWD.enter + 0.1])).toEqual([1, 2]);
    expect(pick(Array.from({ length: 40 }, (_, i) => 11 + i / 4))).toHaveLength(ULTRA_CROWD.max);
  });
  it('v hustém davu je do 10 m před kamerou podrobný každý, nejvýš 48 lidí; za zády platí běžný strop', () => {
    expect(pick(Array.from({ length: 60 }, (_, i) => i / 4))).toHaveLength(ULTRA_CROWD.close * 4);
    expect(pick(Array.from({ length: 80 }, (_, i) => i / 9))).toHaveLength(ULTRA_CROWD.closeMax);
    expect(pick(Array.from({ length: 60 }, () => 5), [], Array.from({ length: 60 }, (_, i) => i))).toHaveLength(ULTRA_CROWD.max);
    // malý strop vagonu metra rozšíření nemá
    expect(selectUltra([0, 1, 2], [1, 2, 3], () => false, 3, () => false, { max: 2, enter: 14, leave: 17 })).toEqual([0, 1]);
  });
  it('kdo se přibližuje, připravuje se dřív než stejně vzdálený stojící', () => {
    const order = selectUltra([0, 1, 2], [20, 20, 33], () => false, 3, () => false, ULTRA_CROWD, () => false, (id) => (id ? 4 : 0));
    expect(order).toEqual([1, 0, 2]);  });
  it('stávající vydrží dál od kamery a nestřídá se se stejně vzdáleným', () => {
    expect(pick([ULTRA_CROWD.leave - 1], [0])).toEqual([0]);
    expect(pick([ULTRA_CROWD.leave + 0.5], [0])).toEqual([]);
    const crowd = Array.from({ length: ULTRA_CROWD.max }, () => 14);
    expect(pick([...crowd, 13.5], crowd.map((_, i) => i))).not.toContain(ULTRA_CROWD.max);
  });
  it('dá přednost lidem před kamerou', () => {
    expect(pick([4, 5], [], [0])[0]).toBe(1);
  });
  it('v jednom voze s hráčem jsou podrobní všichni a venku zbude pár míst', () => {
    // 60 chodců blízko, cestující dál od kamery
    const ids = Array.from({ length: 120 }, (_, i) => i), dist = ids.map((i) => (i < 60 ? 2 : 20)), ride = (own: number) => selectUltra(ids, dist, () => false, 120, () => false, ULTRA_CROWD, (id) => id >= 60 && id < 60 + own);
    for (const own of [0, 5, 30]) {
      const got = ride(own);
      expect(got.filter((id) => id >= 60)).toHaveLength(own);
      // bez vozu platí strop hustého davu, z vozu ven už jen běžný
      expect(got).toHaveLength(own ? Math.max(ULTRA_CROWD.max, own + 8) : ULTRA_CROWD.closeMax);
    }
    // plný vůz: 44 ve voze a dál 8 nejbližších venku
    const full = ride(60);
    expect(full.filter((id) => id >= 60)).toHaveLength(44);
    expect(full.filter((id) => id < 60)).toHaveLength(8);
  });
});

describe('osobní rysy', () => {
  it('jsou stálé, různé a děti ani ženy nemají vousy', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generatePerson(i, { temp: 15 }), f = personFeatures(p.arch, p.scale, p.palette), b = BODIES[ARCHETYPES[p.arch].body];
      expect(personFeatures(p.arch, p.scale, p.palette)).toEqual(f);
      seen.add(JSON.stringify(f));
      if (b.female || b.kind === 'child') expect(f.face.beard).toBe(0);
      for (const k of ['jaw', 'chin', 'nose'] as const) expect(Math.abs(f.face[k])).toBeLessThanOrEqual(1);
    }
    expect(seen.size).toBeGreaterThan(190);
  });
  it('v davu jsou jednobarevné, proužkované i kostkované košile, džíny i plátěné kalhoty', () => {
    const count: Record<string, number> = {};
    for (let i = 0; i < 400; i++) { const p = generatePerson(i, { temp: 15 }), c = personFeatures(p.arch, p.scale, p.palette).cloth; for (const k of [c.pattern, c.trousers]) count[k] = (count[k] ?? 0) + 1; }
    expect(Object.keys(count).sort()).toEqual(['check', 'chino', 'jeans', 'plain', 'stripe']);
    expect(count.plain).toBeGreaterThan(count.check); expect(Math.min(...Object.values(count))).toBeGreaterThan(50);
  });
});

describe('pohled na druhého', () => {
  it('směr je vůči tělu: vlevo kladně, dolů kladně, za zády a daleko nic', () => {
    expect(gazeTo(0, 0, 2, 0)![0]).toBeCloseTo(0); expect(gazeTo(1, 0, 1, 0)![0]).toBeCloseTo(Math.PI / 4);
    expect(gazeTo(1, 0, 0, Math.PI / 2 + Math.PI * 4)![0]).toBeCloseTo(0);
    expect(gazeTo(0, -1, 1, 0)![1]).toBeCloseTo(Math.PI / 4);
    expect(gazeTo(0, 0, -2, 0)).toBeNull(); expect(gazeTo(0, 0, 20, 0)).toBeNull(); expect(gazeTo(0, 0, 0, 0)).toBeNull();
  });
  it('odchod kteréhokoli z dvojice pohled zruší', () => {
    const s = new PeopleSlots(8);
    for (const id of [0, 1, 2, 3]) s.add(id, 0, 1);
    s.gaze.set(0, 1); s.gaze.set(1, 0); s.gaze.set(2, 1); s.gaze.set(3, 2);
    s.remove(1);
    expect([...s.gaze]).toEqual([[3, 2]]);
  });
});

describe('sportovní stavy davu', () => {
  const hands = (body: number, p: Partial<PedPose>) => {
    const { d, bones } = posed(body, p), reach = d.forearm + d.handLen * 0.5;
    return { d, at: [BONE.L_FOREARM, BONE.R_FOREARM].map((b, i) => bones[b].localToWorld(new THREE.Vector3((i ? -1 : 1) * reach * Math.sin(d.armTilt), -reach * Math.cos(d.armTilt), 0))), foot: (b: number) => bones[b].getWorldPosition(new THREE.Vector3()) };
  };
  it('strana a výška zákroku se vejdou do jednoho čísla 0–1', () => {
    for (const side of [-1, -0.3, 0, 0.6, 1]) for (const h of [0.2, 0.9, 2]) {
      const a = Math.fround(saveAmp(side, h)); expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(1);
      expect(saveSide(a)).toBeCloseTo(side, 3); expect(Math.abs(0.2 + 1.8 * saveHeight(a) - h)).toBeLessThan(0.07);
    }
  });
  it('podrobná postava má ruce tam co hráč: radost nad hlavou, zákrok u míče, zklamání u kolen', () => {
    BODIES.forEach((b, body) => {
      if (b.kind === 'child') return;
      const cheer = hands(body, { state: STATE.CHEER, phase: 0 });
      for (const v of cheer.at) expect(v.y).toBeGreaterThan(cheer.d.height);
      const sad = hands(body, { state: STATE.DEJECTED });
      for (const v of sad.at) expect(Math.abs(v.y - sad.d.kneeY - 0.1 * sad.d.height / 1.75)).toBeLessThan(0.12);
      for (const side of [-1, 1]) {
        const s = hands(body, { state: STATE.SAVE, phase: 0.6, amp: saveAmp(side, 1) }), m = s.at[0].clone().add(s.at[1]).multiplyScalar(0.5);
        expect(m.x * side).toBeGreaterThan(0.7); expect(Math.abs(m.y - 1)).toBeLessThan(0.2);
      }
      const kick = hands(body, { state: STATE.KICK, phase: 0.5 }); expect(kick.foot(BONE.R_FOOT).z).toBeGreaterThan(0.15); expect(kick.foot(BONE.R_FOOT).z).toBeLessThan(0.4);
    });
  });
});

describe('póza chodce Ultra', () => {
  it('předklon: chodidla zůstanou na místě a pravá ruka sáhne k zemi', () => {
    BODIES.forEach((_, body) => {
      const { d, bones } = posed(body, { state: STATE.BEND, phase: 0.5 }), stand = posed(body, {});
      for (const [foot, k] of [[BONE.L_FOOT, 1], [BONE.R_FOOT, -1]] as const) {
        const a = bones[foot].getWorldPosition(new THREE.Vector3()), b = stand.bones[foot].getWorldPosition(new THREE.Vector3());
        expect(Math.hypot(a.y - b.y, a.z - b.z), `${body}/${k}`).toBeLessThan(0.05);
      }
      const reach = d.forearm + d.handLen, hand = bones[BONE.R_FOREARM].localToWorld(new THREE.Vector3(-reach * Math.sin(d.armTilt), -reach * Math.cos(d.armTilt), 0));
      expect(hand.y).toBeLessThan(0.16 * d.height); expect(hand.y).toBeGreaterThan(-0.01); expect(hand.z).toBeGreaterThan(0.05);
    });
  });
  it('ruka s deštníkem je na stejném místě jako u jednodušší postavy', () => {
    BODIES.forEach((b, body) => {
      const { d, bones } = posed(body, { hold: 1 });
      const p = proportions(b), reach = p.forearm + p.handLen * 0.45;
      const hand = bones[BONE.R_FOREARM].localToWorld(new THREE.Vector3(-reach * Math.sin(d.armTilt), -reach * Math.cos(d.armTilt), 0));
      // trup podrobné postavy dýchá a je mírně nakloněný, úchop se smí lišit jen o centimetry
      expect(hand.distanceTo(new THREE.Vector3(...HOLD_HAND.slice(body * 3, body * 3 + 3)))).toBeLessThan(0.05);
    });
  });
  it('sedící má kyčle ve výšce kolen a chodidla vodorovně u země', () => {
    const { d, bones } = posed(0, { state: STATE.SIT });
    expect(bones[0].position.y).toBeCloseTo(d.kneeY, 3);
    const foot = bones[BONE.L_FOOT].getWorldPosition(new THREE.Vector3());
    expect(foot.y).toBeGreaterThan(0); expect(foot.y).toBeLessThan(0.14);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(bones[BONE.L_FOOT].getWorldQuaternion(new THREE.Quaternion())).y).toBeCloseTo(0, 1);
  });
  it('krok má fázi jednodušší postavy: levá noha dosedá vpředu na začátku opory', () => {
    expect(gaitPhase(-Math.PI / 2)).toBeCloseTo(0, 6);
    const front = posed(0, { state: STATE.WALK, phase: -Math.PI / 2 + 0.02, cycle: STRIDE[0] }), back = posed(0, { state: STATE.WALK, phase: Math.PI / 2, cycle: STRIDE[0] });
    const z = (p: typeof front) => p.bones[BONE.L_FOOT].getWorldPosition(new THREE.Vector3()).z;
    expect(z(front)).toBeGreaterThan(0.2); expect(z(back)).toBeLessThan(-0.15);
    expect(WALK_HIP).toBeGreaterThan(0);
  });
  it('bruslař se veze na jedné noze pod tělem, druhá se odráží šikmo vzad do strany a paže se kývou', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const d = bodyDims(body), h = d.height, at = (amp: number, phase: number) => {
        const { bones, out } = posed(body, { state: STATE.SKATE, amp, phase }), w = (b: number) => bones[b].getWorldPosition(new THREE.Vector3());
        return { out, feet: [w(BONE.L_FOOT), w(BONE.R_FOOT)], hands: [w(BONE.L_FOREARM), w(BONE.R_FOREARM)], head: w(BONE.HEAD), pelvis: w(BONE.PELVIS) };
      };
      for (const amp of [0, 0.3, 1]) for (let i = 0; i < 40; i++) {
        const p = at(amp, i / 40 * Math.PI * 2), low = Math.min(...p.feet.map((f) => f.y - d.ankleY));
        // jedna brusle je vždy na ledě a žádná v něm; chodidla se nekříží
        expect(Math.abs(low), `tělo ${body}, ${amp}, ${i}`).toBeLessThan(0.02 * h);
        expect(p.feet[0].x - p.feet[1].x).toBeGreaterThan(0.02 * h);
      }
      // uprostřed skluzu na levé je pravá ve vzduchu a levá pod tělem; na konci odrazu je levá daleko do strany a vzadu
      const glide = at(1, 0.44 * Math.PI), push = at(1, 1.08 * Math.PI);
      expect(Math.abs(glide.feet[0].x)).toBeLessThan(0.03 * h);
      expect(glide.feet[1].y - glide.feet[0].y).toBeGreaterThan(0.025 * h);
      expect(push.feet[0].x).toBeGreaterThan(0.18 * h);
      expect(push.feet[0].z).toBeLessThan(push.feet[1].z - 0.05 * h);
      expect(push.hands[0].z - push.hands[1].z).toBeGreaterThan(0.06 * h);
      const lean = (p: typeof glide) => p.head.z - p.pelvis.z;
      expect(lean(glide)).toBeGreaterThan(0.06 * h);
      expect(lean(at(0, 0.44 * Math.PI))).toBeLessThan(0.7 * lean(glide));
    }
  });
  it('všechny stavy dají konečnou pózu a prolnutí začíná v předchozím stavu', () => {
    for (const state of Object.values(STATE)) for (const phase of [0, 0.4, 2, 5]) expect(posed(3, { state, phase }).out.rot.every(Number.isFinite)).toBe(true);
    const sit = posed(0, { state: STATE.SIT }).out, blend = posed(0, { state: STATE.STAND, prev: STATE.SIT, blend: 0 }).out;
    expect(blend.pelvisY).toBeCloseTo(sit.pelvisY, 6);
    expect(posed(0, { state: STATE.FALL, phase: 1 }).fall.lean).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('neúspěšné stažení podrobného chodce', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  /** tři lidé 2, 3 a 4 m od kamery */
  function crowd(wearOf?: ConstructorParameters<typeof UltraCrowd>[5], state = 0) {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const zeros = () => new Float32Array(3), ones = () => new Float32Array(3).fill(1);
    const slots = { n: 3, ids: [0, 1, 2], dist: [2, 3, 4], rank: [2, 3, 4], show: ones(), x: zeros(), y: zeros(), z: zeros(), phase: zeros(), cabin: zeros(), aboard: zeros(), near: ones(), hidden: zeros(), heading: zeros(), hold: zeros(), lower: zeros(), grip: zeros(), link: zeros(), partner: new Map(), banks: new Map(), gaze: new Map(), gazeAt: new Map(), prev: zeros(), state: zeros().fill(state), arch: zeros(), slot: [0, 1, 2], scale: ones(), blend: ones(), amp: ones(), grips: new Map(), counters: new Map(), crews: new Map() };
    const c = new UltraCrowd(slots as unknown as PeopleSlots, (id) => new Array<number>(12).fill(id + 1), undefined, undefined, undefined, wearOf), camera = new THREE.PerspectiveCamera();
    const create = vi.spyOn(UltraFigure, 'create');
    const frames = async (n: number) => { for (let i = 0; i < n; i++) { c.update(1 / 60, camera); await new Promise((r) => setImmediate(r)); } };
    return { c, create, frames, slots };
  }
  const figure = () => ({ group: new THREE.Group(), setFade() {}, move() {}, near() {}, cast() {}, *shadeSteps() {}, dispose() {} }) as unknown as UltraFigure;

  it('bruslař má pod noži vždy botu, i kdyby jinak chodil v sandálech nebo holínkách', async () => {
    const wear = chooseWear({ seed: 1, kind: 'adult', female: false, hat: false, occasion: 'everyday', t: 5, rain: 0, snow: 0, sun: false, top: 'jacket', topColor: 0x333333, winter: true, deep: false });
    const worn = async (shoes: Shoes, state: number) => {
      const { create, frames } = crowd(() => ({ ...wear, shoes }), state);
      create.mockResolvedValue(figure());
      await frames(5);
      const look = create.mock.calls[0][0];
      vi.restoreAllMocks(); vi.useRealTimers();
      return [look.wear?.shoes, look.skates];
    };
    for (const shoes of ['sandal', 'wellies'] as const) {
      expect(await worn(shoes, STATE.SKATE)).toEqual(['boot', true]);
      expect(await worn(shoes, STATE.STAND)).toEqual([shoes, false]);
    }
    expect(await worn('sneaker', STATE.SKATE)).toEqual(['sneaker', true]);
  });
  it('čeká 2, 4, 8 až 60 s a nezkouší to každý snímek', async () => {
    const { create, frames } = crowd();
    create.mockRejectedValue(new Error('404'));
    await frames(30);
    expect(create).toHaveBeenCalledTimes(1);
    let calls = 1;
    for (const wait of [2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000]) {
      vi.advanceTimersByTime(wait - 1); await frames(5);
      expect(create).toHaveBeenCalledTimes(calls);
      vi.advanceTimersByTime(1); await frames(5);
      expect(create).toHaveBeenCalledTimes(++calls);
    }
    expect(console.warn).toHaveBeenCalledTimes(calls);
  });
  it('věc v ruce se drží dlaně podrobné postavy, ne jednoduché', async () => {
    const { c, create, frames, slots } = crowd(), palm = new THREE.Vector3(0.3, 0.8, 0.1), clasped: number[] = [], out = new THREE.Vector3();
    create.mockImplementation(async () => Object.assign(figure(), { gripPoint: (_i: number, _root: THREE.Object3D, o: THREE.Vector3) => o.copy(palm), clasp: (i: number) => { clasped.push(i); } }));
    slots.grip[0] = 2; slots.x[0] = 5; slots.heading[0] = Math.PI / 2;
    c.toGrip(0, false, out.set(5.1, 0.8, -0.25));
    expect(out.x).toBeCloseTo(5.1, 5); // ještě není vidět
    await frames(80);
    expect(clasped).toContain(1); expect(clasped).not.toContain(0);
    c.toGrip(0, false, out);
    expect(out.distanceTo(new THREE.Vector3(5.1, 0.8, -0.3))).toBeLessThan(1e-5);
    // při změně pózy je poloha z minulého snímku daleko: platí jednoduchá postava
    c.toGrip(0, false, out.set(5.1, 1.2, -0.3));
    expect(out.y).toBeCloseTo(1.2, 5);
  });
  it('po prvním úspěchu se načítá víc lidí souběžně a sestavuje po jednom od nejbližšího', async () => {
    const { c, create, slots } = crowd(), built: number[] = [], camera = new THREE.PerspectiveCamera(), tick = () => new Promise((r) => setImmediate(r));
    create.mockImplementation(async (look, _b, _p, _d, _alive, run) => run!(() => { built.push(look.palette[0]); return figure(); }));
    // drahé sestavení: do snímku se vejde jen jedno
    vi.spyOn(performance, 'now').mockImplementation((() => { let t = 0; return () => (t += 50); })());
    for (let i = 0; i < 80 && built.length < 1; i++) { c.update(1 / 60, camera); await tick(); }
    expect(create).toHaveBeenCalledTimes(1);
    slots.dist[1] = slots.rank[1] = 9;
    const per: number[] = [];
    for (let i = 0; i < 12; i++) { const n = built.length; c.update(1 / 60, camera); await tick(); per.push(built.length - n); }
    expect(Math.max(...per)).toBe(1);
    expect(built).toEqual([1, 3, 2]);
    expect(create).toHaveBeenCalledTimes(3);
    c.dispose();
  });
  it('postava připravená ve voze se po odkrytí ukáže hned celá', async () => {
    const { c, create, frames, slots } = crowd(), fades: number[] = [];
    create.mockImplementation(async () => Object.assign(figure(), { setFade: (k: number) => { fades.push(k); } }));
    slots.hidden.fill(1);
    await frames(40);
    expect(c.size).toBe(3); expect(Math.max(...fades)).toBe(0); expect(c.covers(0)).toBe(false);
    slots.hidden[0] = 0;
    await frames(1);
    expect(c.covers(0)).toBe(true); expect(c.covers(1)).toBe(false);
  });
  it('po úspěchu se prodleva vynuluje a ostatní nečekají na chybějící tělo', async () => {
    const { c, create, frames } = crowd();
    create.mockRejectedValueOnce(new Error('404')).mockRejectedValueOnce(new Error('404')).mockImplementation(async () => figure());
    await frames(3); vi.advanceTimersByTime(2000); await frames(3);
    expect(create).toHaveBeenCalledTimes(2);
    // po neúspěchu prvních dvou přijde na řadu třetí a pak hned i zbylí
    vi.advanceTimersByTime(4000); await frames(6);
    expect(create.mock.calls.map(([look]) => look.palette[0])).toEqual([1, 2, 3, 1, 2]);
    expect(c.size).toBe(3);
    // další chyba začíná zase od 2 s
    c.drop(0); create.mockRejectedValue(new Error('síť')); await frames(3);
    expect(create).toHaveBeenCalledTimes(6);
    vi.advanceTimersByTime(2000); await frames(3);
    expect(create).toHaveBeenCalledTimes(7);
  });
});

describe('oholená hlava a pleš podle věku', () => {
  const share = (kind: 'adult' | 'senior') => {
    let n = 0, bare = 0, young = 0, youngBare = 0;
    for (let seed = 1; n < 2000; seed++) {
      const p = generatePerson(seed, { temp: 25, month: 7 }, kind);
      if (BODIES[p.body].female) continue;
      const { face } = personFeatures(p.arch, p.scale, p.palette, p.wear), shaved = p.palette[PART.HAIR] === p.palette[PART.SKIN], bald = shaved || face.crown > 0;
      n++; bare += +bald;
      if (kind === 'adult' && face.age === 0) { young++; youngBare += +bald; }
    }
    return { bare, young, youngBare };
  };
  it('z dospělých mužů je bez vlasů asi 7 % a do třiceti nikdo, ze seniorů necelá polovina', () => {
    const a = share('adult'), s = share('senior');
    expect(a.bare / 2000).toBeGreaterThan(0.05); expect(a.bare / 2000).toBeLessThan(0.1);
    expect(a.young).toBeGreaterThan(300); expect(a.youngBare).toBe(0);
    expect(s.bare / 2000).toBeGreaterThan(0.35); expect(s.bare / 2000).toBeLessThan(0.5);
  });

  it('muž s věncem vlasů nemá v jednoduchém modelu plné vlasy, ostatním barva zůstává a podrobná postava dostane původní', () => {
    const people = new PeopleRenderer({ capacity: 64 });
    const shown = (id: number) => (people as unknown as { pal: { image: { data: Float32Array } } }).pal.image.data[id * PAINT_TEXELS * 4 + PART.HAIR];
    let wreath = 0, full = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const look = generatePerson(seed, { temp: 25, month: 7 }), { face } = personFeatures(look.arch, look.scale, look.palette, look.wear);
      const id = people.add(look, 0, 0, 0, 0, STATE.STAND), hair = look.palette[PART.HAIR], skin = look.palette[PART.SKIN];
      if (face.crown > 0 && hair !== skin) { wreath++; expect(shown(id)).toBe(skin); expect(describePerson(look).hair).toBe('bald'); }
      else { full += +(hair !== skin); expect(shown(id)).toBe(hair); }
      // rysy Ultra se počítají z původní palety, jinak by se změnila celá tvář
      expect((people as unknown as { source: Map<number, number[]> }).source.get(id)![PART.HAIR]).toBe(hair);
      people.setLook(id, look);
      expect(shown(id)).toBe(face.crown > 0 ? skin : hair);
    }
    expect(wreath).toBeGreaterThan(5); expect(full).toBeGreaterThan(300);
    people.dispose();
  });
});
