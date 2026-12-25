import { describe, expect, it } from 'vitest';
import {
  F, FIELDS, MAX_NAME, MAX_STATE_BYTES, MSG, TURN, ZERO_STATE, applySnapshot, clampState, cleanName, cleanRoom,
  SPACES, isPrivateRoom, packWeather, placeId, readWeather, vehicleId,
  decodeState, encodePerson, encodeSnapshot, encodeState, packAngle, parseControl, stateChanged, unpackAngle,
} from '../../src/multiplayer/protocol.mjs';

const state = (o: Partial<Record<keyof typeof F, number>>) => {
  const s = ZERO_STATE.slice();
  for (const [k, v] of Object.entries(o)) s[F[k as keyof typeof F]] = v!;
  return s;
};

describe('serializace stavu společné procházky', () => {
  it('přenese plný stav i krajní hodnoty beze ztráty', () => {
    const s = state({ t: 2 ** 39 + 5, x: -59_999_999, y: 999_999, z: 60_000_000, heading: 4095, speed: -20_000, pose: 31, vehicle: 16,
      body: 14, paint: 0xffffff, pitch: -3142, roll: 3142, steer: -1, flags: 0xffff, still: 2 ** 39,
      space: 15, place: 2 ** 39, unit: 0xffff, seat: 63 });
    const bytes = encodeState(ZERO_STATE, s);
    expect(decodeState(bytes, ZERO_STATE)).toEqual(s);
    expect(bytes.length).toBeLessThanOrEqual(MAX_STATE_BYTES);
  });
  it('rozdíl chůze za 50 ms se vejde do 12 bajtů a návazně obnoví celou řadu', () => {
    let mine = ZERO_STATE.slice(), theirs = ZERO_STATE.slice();
    for (let i = 1; i <= 200; i++) {
      const next = state({ t: 60_000 + i * 50, x: 120_000 + i * 6, y: 2000 + (i % 3), z: -45_000 - i * 3, heading: (4090 + i) % TURN, speed: 134, pose: 1 });
      const bytes = encodeState(mine, next);
      theirs = decodeState(bytes, theirs);
      mine = next;
      expect(theirs).toEqual(next);
      if (i > 1) expect(bytes.length).toBeLessThanOrEqual(12);
    }
  });
  it('směr přes sever pošle kratší cestou', () => {
    const a = state({ heading: 4090 }), b = state({ heading: 5 });
    expect(encodeState(a, b).length).toBe(encodeState(state({ heading: 5 }), state({ heading: 16 })).length);
    expect(decodeState(encodeState(a, b), a)).toEqual(b);
    expect(decodeState(encodeState(b, a), b)).toEqual(a);
  });
  it('úhly převádí na dílky a zpět', () => {
    for (const r of [0, 1, -1, 3.14159, -3.14159, 12]) {
      const back = unpackAngle(packAngle(r));
      expect(Math.cos(back - r)).toBeGreaterThan(0.99999);
    }
    expect(packAngle(-1e-9)).toBe(0);
  });
  it('odmítne useknutou, přebytečnou i mimo meze ležící zprávu', () => {
    const ok = encodeState(ZERO_STATE, state({ t: 1000, x: 5 }));
    expect(() => decodeState(ok.slice(0, -1), ZERO_STATE)).toThrow(RangeError);
    expect(() => decodeState(Uint8Array.from([...ok, 0]), ZERO_STATE)).toThrow(RangeError);
    expect(() => decodeState(encodeState(ZERO_STATE, state({ pose: 99 })), ZERO_STATE)).toThrow(RangeError);
    expect(() => decodeState(Uint8Array.from([MSG.state, 0x80, 0x80, 0x80, 0x01]), ZERO_STATE)).toThrow(RangeError);
    expect(() => decodeState(Uint8Array.from([9]), ZERO_STATE)).toThrow(RangeError);
    expect(() => decodeState(Uint8Array.from([MSG.state, ...new Array(20).fill(255)]), ZERO_STATE)).toThrow(RangeError);
  });
  it('ořízne nesmyslné vstupy klienta', () => {
    const s = clampState([NaN, Infinity, -1e9, 1.4, -5, ...new Array(FIELDS.length - 5).fill(1e12)]);
    expect(s[F.t]).toBe(0);
    expect(s[F.x]).toBe(0);
    expect(s[F.y]).toBe(-100_000);
    expect(s[F.z]).toBe(1);
    expect(s[F.heading]).toBe(0);
    expect(decodeState(encodeState(ZERO_STATE, s), ZERO_STATE)).toEqual(s);
  });
  it('časové údaje nejsou změna', () => {
    expect(stateChanged(state({ t: 1, still: 2 }), state({ t: 9, still: 8 }))).toBe(false);
    expect(stateChanged(state({ x: 1 }), state({ x: 2 }))).toBe(true);
  });
  it('rozesílka navazuje na předchozí a plná nahradí vše', () => {
    const a = state({ t: 100, x: 10 }), b = state({ t: 150, x: 20 }), other = state({ t: 7, z: -3 });
    const states = new Map<number, readonly number[]>();
    expect(applySnapshot(encodeSnapshot(true, [encodePerson(1, ZERO_STATE, a), encodePerson(300, ZERO_STATE, other)]), states)).toEqual([1, 300]);
    expect(applySnapshot(encodeSnapshot(false, [encodePerson(1, a, b)]), states)).toEqual([1]);
    expect(states.get(1)).toEqual(b);
    expect(states.get(300)).toEqual(other);
    applySnapshot(encodeSnapshot(true, [encodePerson(1, ZERO_STATE, a)]), states);
    expect(states.get(1)).toEqual(a);
  });
});

describe('označení prostoru a vozidla', () => {
  it('místo má všude stejné číslo a vozidlo platí i po výměně řidiče', () => {
    expect(SPACES.indexOf('city')).toBe(1);
    expect(placeId('2026-12-23', 'tram-22-104')).toBe(placeId('2026-12-23', 'tram-22-104'));
    expect(placeId('a', 'b')).not.toBe(placeId('b', 'a'));
    const place = vehicleId(3, 2);
    expect(place).not.toBe(vehicleId(2, 3));
    const s = state({ t: 5, space: SPACES.indexOf('vehicle'), place, seat: 1 }), hall = state({ t: 9, space: 2, place: placeId('rudolfinum') });
    expect(decodeState(encodeState(ZERO_STATE, s), ZERO_STATE)).toEqual(s);
    expect(decodeState(encodeState(s, hall), s)).toEqual(hall);
  });
});

describe('společné počasí', () => {
  it('projde beze ztráty nad tři desetinná místa a vejde se do zprávy', () => {
    const samples = Array.from({ length: 104 }, (_, i) => ({ t: 1.7e9 + i * 3600, temp: -3.21, cloud: 0.123456, rain: 0.1, snow: 0, depth: 12.5, vis: 20000, wind: 3.4, gust: 8.1, dir: 271, code: 71 }));
    const packed = packWeather({ fetchedAt: 1.7e9, samples }), back = readWeather(JSON.parse(JSON.stringify(packed)))!;
    expect(back.samples).toHaveLength(104);
    expect(back.samples[5]).toEqual({ ...samples[5], cloud: 0.123 });
    expect(JSON.stringify(packed).length).toBeLessThan(8 * 1024);
  });
  it('neúplná data odmítne', () => { for (const bad of [null, {}, { at: 1, rows: [] }, { at: 1, rows: [[1], [2]] }, { at: 'x', rows: null }]) expect(readWeather(bad)).toBeNull(); });
});

describe('vstupy od lidí', () => {
  it('jméno zbaví řídicích znaků a zkrátí po celých znacích', () => {
    expect(cleanName('  Eva\n\u202E  Nová\u0000 ')).toBe('Eva Nová');
    expect([...cleanName('🚲'.repeat(50))]).toHaveLength(MAX_NAME);
    expect(cleanName({})).toBe('');
  });
  it('kód skupiny přijme jen v povoleném tvaru', () => {
    expect(cleanRoom(' Karluv-Most ')).toBe('karluv-most');
    expect([isPrivateRoom('karluv-most'), isPrivateRoom('0f'.repeat(16))]).toEqual([false, true]);
    for (const bad of ['abc', 'a b c d', '../../x', 'x'.repeat(33), null, 5]) expect(cleanRoom(bad)).toBeNull();
  });
  it('řídicí zpráva musí být objekt s typem', () => {
    expect(parseControl('{"type":"ping","n":1}')).toEqual({ type: 'ping', n: 1 });
    for (const bad of ['', '[]', 'null', '{"type":1}', '{', 'x'.repeat(20_000)]) expect(parseControl(bad)).toBeNull();
  });
});
