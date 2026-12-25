import { expect, it } from 'vitest';
import { BODIES } from '../people/archetypes';
import { FARE_DODGE_RATE, ageOn, besidePassenger, blocksView, childAge, docValid, facingInspector, fareGroup, inspectorMode, inspectorPay, inspectorStars, makeDoc, naiveTime, readShift,
  type FareGroup } from './inspectorLogic';

const now = naiveTime({ y: 2026, m: 12, d: 23 }, 14 * 3600), MIN = 60_000, DAY = 86_400_000;
const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

it('kupon platí celý poslední den, papírová jízdenka jen do konce platnosti', () => {
  const day = naiveTime({ y: 2026, m: 12, d: 23 }, 0);
  expect(docValid({ kind: 'coupon', from: day - 29 * DAY, to: day }, now)).toBe(true);
  expect(docValid({ kind: 'coupon', from: day - 30 * DAY, to: day - DAY }, now)).toBe(false);
  expect(docValid({ kind: 'paper', at: now - 30 * MIN, minutes: 30 }, now)).toBe(true);
  expect(docValid({ kind: 'paper', at: now - 31 * MIN, minutes: 30 }, now)).toBe(false);
  expect(docValid({ kind: 'mobile', from: now + 5 * MIN, to: now + 95 * MIN }, now)).toBe(false);
});

it('zdarma jezdí děti do 15 let a senioři od 65 let, rozhoduje den narozenin', () => {
  const born = (y: number, d: number) => ({ kind: 'age', born: naiveTime({ y, m: 12, d }, 0) }) as const;
  expect(ageOn(naiveTime({ y: 2011, m: 12, d: 24 }, 0), now)).toBe(14);
  expect(docValid(born(2011, 24), now)).toBe(true);
  expect(docValid(born(2011, 23), now)).toBe(false);
  expect(docValid(born(1961, 23), now)).toBe(true);
  expect(docValid(born(1961, 24), now)).toBe(false);
});

it('podíl neplatných dokladů odpovídá statistice a výsledek se během kontroly nezmění', () => {
  const rnd = rng(7), n = 40_000;
  for (const group of ['adult', 'senior', 'teen'] as FareGroup[]) {
    let bad = 0;
    for (let i = 0; i < n; i++) {
      const doc = makeDoc(group, now, rnd, 1.4), ok = docValid(doc, now);
      if (docValid(doc, now + 4 * MIN) !== ok) throw Error(JSON.stringify(doc));
      bad += Number(!ok);
    }
    expect(bad / n).toBeGreaterThan(FARE_DODGE_RATE * 0.85);
    expect(bad / n).toBeLessThan(FARE_DODGE_RATE * 1.15);
  }
  for (let i = 0; i < 100; i++) expect(docValid(makeDoc('child', now, rnd, 1.2), now)).toBe(true);
});

it('neoprávněná přirážka zhorší hodnocení víc než přehlédnutí', () => {
  expect(inspectorStars(40, 0, 0)).toBe(5);
  expect(inspectorStars(40, 2, 0)).toBe(4);
  expect(inspectorStars(40, 0, 2)).toBe(3);
  expect(inspectorStars(0, 0, 0)).toBe(1);
  expect(inspectorPay(3600)).toBe(256);
});

it('revizor stojí v uličce, dost daleko od cestujícího a uvnitř vozu', () => {
  for (const x of [-0.95, -0.22, 0, 0.22, 0.75]) for (const turn of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) for (const z of [-5.5, -4.6, 0, 4.6, 5.5]) for (const standing of [false, true]) {
    const at = besidePassenger(x, z, turn, 6.5, standing), d = Math.hypot(at.x - x, at.z - z);
    expect(d).toBeGreaterThan(0.8);
    expect(d).toBeLessThan(1.75);
    expect(Math.abs(at.z)).toBeLessThanOrEqual(6.4);
    if (!standing) expect((at.z - z) * (Math.cos(turn) < -0.01 ? -1 : 1)).toBeGreaterThanOrEqual(0); // nikdy za zády sedícího
    // dívá se na cestujícího
    expect(at.x + Math.sin(at.turn) * d).toBeCloseTo(x);
    expect(at.z + Math.cos(at.turn) * d).toBeCloseTo(z);
  }
});

it('věk v dokladu odpovídá postavě', () => {
  const rnd = rng(3);
  for (const body of BODIES) for (const scale of body.scale) for (let i = 0; i < 300; i++) {
    const height = body.height * scale, group = fareGroup(body.kind, height), doc = makeDoc(group, now, rnd, height);
    const age = doc.kind === 'age' ? ageOn(doc.born, now) : doc.kind === 'child' ? doc.age : null;
    if (body.kind === 'child') { expect(['child', 'teen']).toContain(group); if (age !== null) expect(Math.abs(age - childAge(height))).toBeLessThanOrEqual(1); }
    else if (body.kind === 'senior') { if (age !== null) expect(age).toBeGreaterThanOrEqual(64); }
    else expect(age).toBeNull();
  }
  expect([1.16, 1.24, 1.36, 1.45].map(childAge)).toEqual([6, 7, 10, 11]);
});

it('kontrolovaný se otočí k revizorovi a nikdo mezi nimi nestojí', () => {
  expect(facingInspector(0, 1, -1, true)).toBeCloseTo(Math.PI * 0.75);
  expect(facingInspector(0, 1, 0, false)).toBeCloseTo(0.5);
  expect(facingInspector(Math.PI, -0.1, -1, false)).toBeCloseTo(Math.PI + Math.atan(0.1));
  // někdo v uličce před stojícím: revizor obejde na druhou stranu, u sedícího přistoupí před něj
  const at = { x: 0.22, z: 0 };
  for (const others of [[{ x: -0.22, z: 0.9 }], [{ x: 0.22, z: 1 }, { x: 0.22, z: -1.1 }], [{ x: 0, z: 0.7 }, { x: 0, z: -0.7 }]]) {
    const s = besidePassenger(at.x, at.z, 0, 7, true, others);
    expect(others.some((o) => blocksView(o, s, at))).toBe(false);
  }
  expect(besidePassenger(0.22, 0, 0, 7, true, [{ x: -0.22, z: 0.9 }]).z).toBeLessThan(-1.6);
  const seat = { x: 0.7, z: 0 }, s = besidePassenger(seat.x, seat.z, 0, 7, false, [{ x: 0.22, z: 0.55 }]);
  expect(s.z).toBeGreaterThan(0);
  expect(blocksView({ x: 0.22, z: 0.55 }, s, seat)).toBe(false);
});

it('skupina, stupeň a uložená směna', () => {
  expect([fareGroup('child', 1.2), fareGroup('child', 1.42), fareGroup('senior', 1.6)]).toEqual(['child', 'teen', 'senior']);
  expect([inspectorMode('tram', 1), inspectorMode('bus', 1), inspectorMode('bus', 2), inspectorMode('train', 3)]).toEqual([true, false, true, false]);
  const shift = { paid: 90.5, checked: 9, missed: 1, wronged: 0, fined: 1, vehicles: 2 };
  expect(readShift(JSON.parse(JSON.stringify(shift)))).toEqual(shift);
  for (const bad of [null, [], {}, { ...shift, paid: -1 }, { ...shift, checked: 1 }, { ...shift, fined: 1.5 }]) expect(readShift(bad)).toBeUndefined();
});
