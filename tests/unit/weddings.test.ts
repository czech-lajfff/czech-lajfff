import { describe, expect, it } from 'vitest';
import { CityQueues, clearLine, queuePlace, QUEUE_CLEAR, queueSeed, queueSize, type Line } from '../../src/city/queues';
import { aimAt, weddingActive } from '../../src/city/weddings';
import { IDLE_RATE, JOINT, JOINT_STRIDE, poseVertexState, STATE, stateAngle } from '../../src/people/rig';
import { BODIES, PIVOTS, proportions } from '../../src/people/archetypes';
import { BONE, newPose, photoPose } from '../../src/player/avatarPose';
import { bodyDims } from '../../src/player/avatarRig';
const sat = { y: 2026, m: 6, d: 13 };
describe('focení po obřadu', () => {
  it('host ukazuje levou paží stejně jako hráč ve fotorežimu', () => {
    const { rot } = photoPose(newPose(), 'point', bodyDims(0));
    const phase = IDLE_RATE[STATE.POINT] * 0.5;
    expect(Number.isFinite(phase)).toBe(true);
    expect(stateAngle(STATE.POINT, 0, 0, phase, 0, 0)).toBe(rot[BONE.L_UPPER_ARM * 3]);
    expect(stateAngle(STATE.POINT, 0, 1, phase, 0, 0)).toBe(rot[BONE.L_FOREARM * 3]);
    expect(Number.isFinite(stateAngle(STATE.POINT, 1, 0, phase, 0, 0))).toBe(true);
  });
  it('rozlišuje svítání na mostě, pozdější Hrad a zahradu', () => {
    expect(weddingActive('bridge', sat, 5.75)).toBe(true);
    expect(weddingActive('bridge', sat, 10)).toBe(false);
    expect(weddingActive('castle', sat, 10)).toBe(true);
    expect(weddingActive('garden', sat, 14)).toBe(true);
    expect(weddingActive('garden', {...sat, d: 14}, 14)).toBe(false);
    expect(weddingActive('bridge', {...sat, m: 12}, 8)).toBe(false);
  });
  it('rozlišuje oddací den radnice od sobotního focení', () => {
    for (const d of [11,12]) expect(weddingActive('townHall', {...sat, d}, 11)).toBe(true);
    expect(weddingActive('townHall', sat, 11)).toBe(false);
  });
});
describe('délka fronty', () => {
  const clock = (h: number, m: number) => queueSize('clock', h*3600+m*60, false, false);
  it('přichází před prvním odbitím, rozchází se po posledním', () => {
    expect([clock(6,59), clock(7,55), clock(7,59), clock(8,0), clock(8,1), clock(8,3)]).toEqual([0,1,5,5,3,0]);
    expect(clock(23,0)).toBe(5); expect(clock(23,59)).toBe(0);
  });
  it('u trhu potřebuje sezonu, u pokladny otevřeno; počet kolísá', () => {
    const s = 13*3600+60;
    expect(queueSize('market',s,false,true)).toBe(0);
    expect(queueSize('market',s,true,false)).toBe(4);
    expect(queueSize('market',s+180,true,false)).toBe(0);
    expect(queueSize('tickets',s,true,false)).toBe(0);
    expect(queueSize('tickets',s,false,true)).toBe(4);
    expect(queueSize('food',s,false,false)).toBe(4);
  });
});

describe('lidé ve frontách', () => {
  it('každá řada má jiné lidi, stejná řada ve stejné čtvrthodině tytéž', () => {
    const at = (x: number, z: number, t: number) => queueSeed(x, z, t), t = 2e9;
    expect(at(24, 3, t)).toBe(at(24, 3, t));
    const seeds = [[24, 3], [27, 3], [-1220, -510], [310, 95]].flatMap(([x, z]) => [t, t + 900].map((s) => at(x, z, s)));
    expect(new Set(seeds).size).toBe(seeds.length);
    // ani posunem o pár lidí se dvě řady nepotkají
    for (const a of seeds) for (const b of seeds) if (a !== b) expect(Math.abs(a - b)).toBeGreaterThan(50);
  });
  // místo každého ze čtyř lidí a jeho vzdálenost od překážky
  const gap = (l: Line, posts: { x: number; z: number }[]) => Math.min(...[0, 1, 2, 3].flatMap((i) => posts.map((p) =>
    Math.hypot(l.x - Math.sin(l.heading) * i - p.x, l.z - Math.cos(l.heading) * i - p.z))));
  it('u občerstvení se vyhne sloupku před sebou i uprostřed řady a zůstane u průčelí', () => {
    const line: Line = { kind: 'food', x: 10, z: 5, heading: Math.PI / 2 }, normal = { x: 0, z: 1 };
    expect(clearLine(line, [], normal)).toEqual(line);
    for (const posts of [[{ x: 10, z: 5 }], [{ x: 8, z: 5 }], [{ x: 10, z: 5 }, { x: 8.2, z: 5.8 }]]) {
      const l = clearLine(line, posts, normal);
      expect(gap(l, posts)).toBeGreaterThanOrEqual(QUEUE_CLEAR);
      expect(l.z).toBeGreaterThanOrEqual(5); expect(Math.hypot(l.x - 10, l.z - 5)).toBeLessThan(2);
    }
  });
  it('kvůli sloupku neotočí řadu do zdi za rohem', () => {
    const line: Line = { kind: 'food', x: 10, z: 5, heading: Math.PI / 2 }, normal = { x: 0, z: 1 }, posts = [{ x: 8, z: 5 }];
    // zeď stojí před čelem řady, opačný směr by do ní vedl
    const wall = (x: number) => x > 11.7, l = clearLine(line, posts, normal, wall);
    expect([0, 1, 2, 3].some((i) => wall(l.x - Math.sin(l.heading) * i))).toBe(false); expect(gap(l, posts)).toBeGreaterThanOrEqual(QUEUE_CLEAR);
    // bez volného místa má sloupek přednost před zdí
    const tight = clearLine(line, posts, normal, (x, z) => x > 11.7 || z > 5.1);
    expect(tight.z).toBe(5); expect([0, 1, 2, 3].every((i) => tight.x - Math.sin(tight.heading) * i <= 11.7)).toBe(true);
  });
  it('hotová řada se překážce načtené později vyhne a lidé na nové místo přejdou, i když se jedna vymění za druhou', () => {
    type Seg = { ax: number; az: number; bx: number; bz: number; base: number; top: number; temporary?: boolean };
    let segs: Seg[] = [];
    const post = (x: number, z: number): Seg => ({ ax: x - 0.05, az: z, bx: x + 0.05, bz: z, base: 0, top: 1 });
    const ids = new Set<number>(), props = new Map(), people = new Proxy({}, { get: (_, k) => k === 'props' ? props : k === 'add' ? () => { ids.add(ids.size); return ids.size - 1; } : () => 0 });
    const ctx = {
      outdoors: true, player: { pos: { x: 100, y: 0, z: 100 } }, terrain: { heightAt: () => 0 }, transit: { metroStations: [] },
      time: { today: { y: 2026, m: 12, d: 12 }, hours: 13, seconds: 13 * 3600, abs: 1e6, christmasSeason: false },
      world: { tilesNear: () => [] }, collision: { groundAt: () => ({ y: 0 }), feetAt: () => 0, segmentsNear: () => segs, inside: () => false, resolve: () => ({ hit: false }) },
    };
    const queues = new CityQueues(ctx as never, people as never, () => ({ temp: 5 }), { x: 97, z: 93 }, () => false);
    const q = queues as unknown as { line: Line; members: { x: number; z: number }[]; next: number }, look = () => { q.next = 0; queues.update(0.01); };
    look();
    const first = { ...q.line }, crowd = [...q.members], mid = queuePlace(first, 1);
    expect(crowd.length).toBe(5);
    expect(new Set(queues.group.list.map(p => p.phase)).size).toBe(5);
    const side = crowd.map(p => (p.x - first.x) * Math.cos(first.heading) - (p.z - first.z) * Math.sin(first.heading));
    expect(Math.max(...side) - Math.min(...side)).toBeGreaterThan(1.7);
    for (const [i, p] of crowd.entries()) for (const q of crowd.slice(0, i)) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(0.7);
    look(); expect(q.line).toEqual(first);
    // chodec nebo auto (dočasná kolize) řadu nepřesune
    segs = [{ ...post(mid.x, mid.z), temporary: true }]; look(); expect(q.line).toEqual(first);
    segs = [post(mid.x, mid.z)]; look();
    const second = { ...q.line };
    expect(second).not.toEqual(first); expect(q.members).toEqual(crowd);
    for (let i = 0; i < 100; i++) queues.update(0.1);
    crowd.forEach((p, i) => { expect(Math.hypot(p.x - queuePlace(second, i).x, p.z - queuePlace(second, i).z)).toBeLessThan(0.1); expect(Math.hypot(p.x - mid.x, p.z - mid.z)).toBeGreaterThan(0.3); });
    // stejný počet překážek na jiném místě
    segs = [post(queuePlace(second, 1).x, queuePlace(second, 1).z)]; look();
    expect(q.line).not.toEqual(second);
  });
  it('u pultu a pokladny jen ustoupí stranou, čelem zůstane k pultu', () => {
    const line: Line = { kind: 'market', x: 0, z: 0, heading: Math.PI / 2 }, posts = [{ x: -2, z: 0.1 }], l = clearLine(line, posts);
    expect(gap(l, posts)).toBeGreaterThanOrEqual(QUEUE_CLEAR);
    expect(l.x).toBeCloseTo(0, 9); expect(l.heading).toBe(line.heading);
  });
});
describe('fotograf', () => {
  it('drží fotoaparát oběma rukama před tváří, mezi snímky u hrudi', () => {
    BODIES.forEach((b, body) => {
      const p = proportions(b), reach = p.upperArm + p.forearm + p.handLen * 0.45;
      const hand = (amp: number, side: number) => {
        const v = [side * (p.shoulderX + reach * Math.sin(p.armTilt)), p.shoulderY - reach * Math.cos(p.armTilt), p.shoulderZ];
        poseVertexState(PIVOTS, body * JOINT_STRIDE + (side < 0 ? JOINT.R_FOREARM : JOINT.L_FOREARM), STATE.PHOTO, STATE.PHOTO, 1, 0, amp, v, [0, 1, 0]);
        return v;
      };
      for (const amp of [0, 1]) {
        const r = hand(amp, -1), l = hand(amp, 1), H = b.height;
        expect(Math.abs(r[0] + l[0]), b.id).toBeLessThan(1e-6);
        expect(l[0] - r[0], `${b.id} mezera dlaní`).toBeGreaterThan(-0.02); expect(l[0] - r[0], `${b.id} mezera dlaní`).toBeLessThan(0.24);
        expect(r[2], `${b.id} před tělem`).toBeGreaterThan(0.1 * H);
        if (amp) expect(Math.abs(r[1] - p.headY) / H, `${b.id} u oka`).toBeLessThan(0.05);
        else { expect(r[1], b.id).toBeLessThan(p.shoulderY); expect(r[1], b.id).toBeGreaterThan(p.waistY); }
      }
    });
  });
  it('fotoaparát zvedá a spouští plynule', () => {
    const v = Array.from({ length: 180 }, (_, i) => aimAt(i * 0.1));
    expect(Math.min(...v)).toBe(0); expect(Math.max(...v)).toBe(1);
    for (let i = 1; i < v.length; i++) expect(Math.abs(v[i] - v[i - 1])).toBeLessThan(0.25);
  });
});
