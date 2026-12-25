import { describe, expect, it, vi } from 'vitest';
import type { SportGate, SportPosition } from '../../src/missions/sportRun';
import {
  decodeParkourCourse,
  encodeParkourCourse,
  PARKOUR_CODE_MAX_GATES,
  PARKOUR_CODE_MAX_LENGTH,
  validateParkourCourse,
  validateParkourNetwork,
  type ParkourCourseCode,
} from '../../src/sports/parkourCode';

const gate = (
  x: number,
  options: { z?: number; width?: number; minY?: number; maxY?: number } = {},
): SportGate => {
  const z = options.z ?? 0;
  const width = options.width ?? 2;
  return {
    a: { x, z: z + width / 2 },
    b: { x, z: z - width / 2 },
    minY: options.minY ?? -1.2,
    maxY: options.maxY ?? 1.2,
  };
};

const course = (gates: SportGate[], start: SportPosition = { x: 0, y: 0, z: 0 }): ParkourCourseCode => ({ start, gates });
const valid = course([gate(4), gate(8)]);
const gateCenter = (g: SportGate): SportPosition => ({
  x: (g.a.x + g.b.x) / 2,
  y: (g.minY + g.maxY) / 2,
  z: (g.a.z + g.b.z) / 2,
});

const crc16 = (bytes: Uint8Array): number => {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return crc;
};

const codeForBytes = (bytes: Uint8Array, version = 1): string => {
  const crc = crc16(bytes).toString(16).padStart(4, '0').toUpperCase();
  return `PLR${version}.${Buffer.from(bytes).toString('base64url')}.${crc}`;
};

const rawBytes = (code: string): Uint8Array => Uint8Array.from(Buffer.from(code.split('.')[1], 'base64url'));

const put24 = (bytes: Uint8Array, offset: number, value: number): void => {
  const n = Math.round(value * 10);
  const u = n < 0 ? 0x1000000 + n : n;
  bytes[offset] = u & 0xff;
  bytes[offset + 1] = (u >>> 8) & 0xff;
  bytes[offset + 2] = (u >>> 16) & 0xff;
};

const put16 = (bytes: Uint8Array, offset: number, value: number): void => {
  const n = Math.round(value * 10);
  bytes[offset] = n & 0xff;
  bytes[offset + 1] = (n >>> 8) & 0xff;
};

describe('validateParkourCourse', () => {
  it('přijme minimální i maximální počet bran a hraniční délky', () => {
    expect(validateParkourCourse(valid)).toBeNull();
    expect(validateParkourCourse(course([gate(2), gate(4)]))).toBeNull();
    expect(validateParkourCourse(course(Array.from({ length: PARKOUR_CODE_MAX_GATES }, (_, i) => gate(4 * (i + 1)))))).toBeNull();
    expect(validateParkourCourse(course(Array.from({ length: 10 }, (_, i) => gate(80 * (i + 1)))))).toBeNull();
    expect(validateParkourCourse(course([gate(80), gate(160)]))).toBeNull();
  });

  it('hlídá start: chybějící, nečíselný i mimo rozsah mapy a výšky', () => {
    expect(validateParkourCourse({ ...valid, start: undefined as unknown as SportPosition })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: Number.NaN, y: 0, z: 0 } })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: 0, y: Number.POSITIVE_INFINITY, z: 0 } })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: 0, y: 0, z: Number.NaN } })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: 40000.1, y: 0, z: 0 } })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: 0, y: 0, z: -40000.1 } })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: 0, y: 1600.1, z: 0 } })).toBe('bounds');
    expect(validateParkourCourse({ ...valid, start: { x: 0, y: -1600.1, z: 0 } })).toBe('bounds');
    expect(validateParkourCourse(course([gate(4, { minY: -1600, maxY: -1598.5 }), gate(8, { minY: -1600, maxY: -1598.5 })], { x: 0, y: -1599.25, z: 0 }))).toBeNull();
    expect(validateParkourCourse(course([gate(4, { minY: 1598.5, maxY: 1600 }), gate(8, { minY: 1598.5, maxY: 1600 })], { x: 0, y: 1599.25, z: 0 }))).toBeNull();
    expect(validateParkourCourse(course([gate(-6496), gate(-6492)], { x: -6500, y: 0, z: 0 }))).toBeNull();
    expect(validateParkourCourse(course([{ ...gate(6496), a: gate(6496).b, b: gate(6496).a }, { ...gate(6492), a: gate(6492).b, b: gate(6492).a }], { x: 6500, y: 0, z: 0 }))).toBeNull();
  });

  it('hlídá počet a typ pole bran', () => {
    expect(validateParkourCourse({ ...valid, gates: null as unknown as SportGate[] })).toBe('size');
    expect(validateParkourCourse({ ...valid, gates: [] })).toBe('size');
    expect(validateParkourCourse({ ...valid, gates: [gate(4)] })).toBe('size');
    expect(validateParkourCourse(course(Array.from({ length: PARKOUR_CODE_MAX_GATES + 1 }, (_, i) => gate(4 * (i + 1)))))).toBe('size');
  });

  it('hlídá tvar brány a konečnost všech šesti čísel', () => {
    expect(validateParkourCourse(course([null as unknown as SportGate, gate(8)]))).toBe('format');
    expect(validateParkourCourse(course([{ ...gate(4), a: undefined as unknown as SportPosition }, gate(8)]))).toBe('format');
    expect(validateParkourCourse(course([{ ...gate(4), b: null as unknown as SportPosition }, gate(8)]))).toBe('format');
    for (const broken of [
      { ...gate(4), a: { x: Number.NaN, z: 1 } },
      { ...gate(4), a: { x: 4, z: Number.POSITIVE_INFINITY } },
      { ...gate(4), b: { x: 4, z: Number.NaN } },
      { ...gate(4), minY: Number.NaN },
      { ...gate(4), maxY: Number.NEGATIVE_INFINITY },
    ]) {
      expect(validateParkourCourse(course([broken as SportGate, gate(8)]))).toBe('format');
    }
  });

  it('hlídá meze brány: střed na mapě, výšky a šířku', () => {
    expect(validateParkourCourse(course([gate(40000.1), gate(40004.5)]))).toBe('bounds');
    expect(validateParkourCourse(course([gate(4, { z: 40000.1 }), gate(8)]))).toBe('bounds');
    expect(validateParkourCourse(course([gate(4, { minY: -1600.1, maxY: -1598.6 }), gate(8)], { x: 0, y: -1599.35, z: 0 }))).toBe('bounds');
    expect(validateParkourCourse(course([gate(4, { minY: 1598.6, maxY: 1600.1 }), gate(8)], { x: 0, y: 1599.35, z: 0 }))).toBe('bounds');
    expect(validateParkourCourse(course([gate(4, { width: 1.19 }), gate(8)]))).toBe('size');
    expect(validateParkourCourse(course([gate(4, { width: 4.51 }), gate(8)]))).toBe('size');
    expect(validateParkourCourse(course([gate(4, { width: 1.2 }), gate(8)]))).toBeNull();
    expect(validateParkourCourse(course([gate(4, { width: 4.5 }), gate(8)]))).toBeNull();
  });

  it('hlídá výšku brány včetně hraničních hodnot 1,4 a 3,5 m', () => {
    expect(validateParkourCourse(course([gate(4, { minY: 0, maxY: 1.39 }), gate(8)]))).toBe('height');
    expect(validateParkourCourse(course([gate(4, { minY: 0, maxY: 3.51 }), gate(8)]))).toBe('height');
    expect(validateParkourCourse(course([gate(4, { minY: 0, maxY: 1.4 }), gate(8, { minY: 0, maxY: 1.4 })]))).toBeNull();
    expect(validateParkourCourse(course([gate(4, { minY: 0, maxY: 3.5 }), gate(8, { minY: 0, maxY: 3.5 })]))).toBeNull();
  });

  it('hlídá vzdálenost středů 2–80 m a celkovou délku nejvýš 800 m', () => {
    expect(validateParkourCourse(course([gate(1.99), gate(8)]))).toBe('spacing');
    expect(validateParkourCourse(course([gate(80.01), gate(85)]))).toBe('spacing');
    expect(validateParkourCourse(course([gate(2), gate(8)]))).toBeNull();
    expect(validateParkourCourse(course([gate(80), gate(160)]))).toBeNull();
    expect(validateParkourCourse(course(Array.from({ length: 11 }, (_, i) => gate(74 * (i + 1)))))).toBe('spacing');
  });

  it('vyžaduje průchod branou ve směru od předchozího bodu', () => {
    const reversed = gate(8);
    expect(validateParkourCourse(course([gate(4), { ...reversed, a: reversed.b, b: reversed.a }]))).toBe('direction');
    expect(validateParkourCourse(course([gate(4), gate(8)], { x: 4, y: 0, z: 5 }))).toBe('direction');
  });
});

describe('validateParkourNetwork', () => {
  it('předá síti každou nohu od startu přes středy bran a přijme přesnou mez', () => {
    const calls: [SportPosition, SportPosition][] = [];
    expect(validateParkourNetwork(valid, (from, to) => {
      calls.push([from, to]);
      return Math.hypot(to.x - from.x, to.z - from.z);
    })).toBeNull();
    expect(calls).toEqual([
      [valid.start, gateCenter(valid.gates[0])],
      [gateCenter(valid.gates[0]), gateCenter(valid.gates[1])],
    ]);
  });

  it('vrací chybu geometrie bez volání sítě', () => {
    const footPath = vi.fn(() => 10);
    expect(validateParkourNetwork(course([gate(4)]), footPath)).toBe('size');
    expect(validateParkourNetwork(course([gate(4), { ...gate(8), maxY: 4 }]), footPath)).toBe('height');
    expect(footPath).not.toHaveBeenCalled();
  });

  it('odmítne null, nečíselnou i příliš krátkou nebo dlouhou pěší cestu', () => {
    for (const length of [null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 7.99]) {
      expect(validateParkourNetwork(course([gate(10), gate(20)]), () => length as number)).toBe('path');
    }
    expect(validateParkourNetwork(course([gate(10), gate(20)]), () => 8)).toBeNull();
    expect(validateParkourNetwork(course([gate(10), gate(20)]), () => 40)).toBeNull();
    expect(validateParkourNetwork(course([gate(10), gate(20)]), () => 40.01)).toBe('path');
  });

  it('použije spodní mez 20 m i pro krátké nohy', () => {
    expect(validateParkourNetwork(course([gate(2), gate(4)]), () => 20)).toBeNull();
    expect(validateParkourNetwork(course([gate(2), gate(4)]), () => 20.01)).toBe('path');
  });
});

describe('encodeParkourCourse a decodeParkourCourse', () => {
  it('zakóduje a dekóduje kurz, zachová ID z CRC a přijme malá písmena i okraje', () => {
    const code = encodeParkourCourse(valid);
    expect(code).toMatch(/^PLR1\.[A-Za-z0-9_-]+\.[0-9A-F]{4}$/);
    expect(code.length).toBeLessThanOrEqual(PARKOUR_CODE_MAX_LENGTH);
    const [, , crc] = code.split('.');
    const decoded = decodeParkourCourse(code);
    expect(decoded).toEqual({
      ok: true,
      id: `custom-${crc.toLowerCase()}`,
      course: expect.objectContaining({ start: expect.objectContaining({ x: 0, z: 0, y: 0 }) }),
    });
    if (!decoded.ok) return;
    expect(decoded.course.gates).toHaveLength(2);
    expect(decoded.course.gates[0].a.x).toBeCloseTo(4, 1);
    expect(decoded.course.gates[0].b.z).toBeCloseTo(-1, 1);
    expect(decoded.course.gates[1].a.x).toBeCloseTo(8, 1);
    expect(decodeParkourCourse(`  ${code}  `)).toMatchObject({ ok: true, id: `custom-${crc.toLowerCase()}` });
    expect(decodeParkourCourse(code.replace(crc, crc.toLowerCase()))).toMatchObject({ ok: true, id: `custom-${crc.toLowerCase()}` });
    expect(encodeParkourCourse(valid)).toBe(code);
    expect(encodeParkourCourse(course([gate(4), gate(9)]))).not.toBe(code);
  });

  it('zaokrouhlí souřadnice na 0,1 a zachová šikmou branu v toleranci kódování', () => {
    const diagonal: ParkourCourseCode = {
      start: { x: 1.26, y: 3.45, z: -2.34 },
      gates: [
        { a: { x: 4.5, z: 1 }, b: { x: 6.5, z: -1 }, minY: 0.2, maxY: 2.6 },
        { a: { x: 8.5, z: 1 }, b: { x: 10.5, z: -1 }, minY: 0.2, maxY: 2.6 },
      ],
    };
    const decoded = decodeParkourCourse(encodeParkourCourse(diagonal));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.course.start).toEqual({ x: 1.3, y: 3.5, z: -2.3 });
    expect(decoded.course.gates[0].a.x).toBeCloseTo(diagonal.gates[0].a.x, 1);
    expect(decoded.course.gates[0].a.z).toBeCloseTo(diagonal.gates[0].a.z, 1);
    expect(decoded.course.gates[0].b.x).toBeCloseTo(diagonal.gates[0].b.x, 1);
    expect(decoded.course.gates[0].b.z).toBeCloseTo(diagonal.gates[0].b.z, 1);
  });

  it('umožní maximální počet 12 bran a odmítne neplatný kurz před kódováním', () => {
    const max = course(Array.from({ length: PARKOUR_CODE_MAX_GATES }, (_, i) => gate(4 * (i + 1))));
    const code = encodeParkourCourse(max);
    expect(code.length).toBeLessThanOrEqual(PARKOUR_CODE_MAX_LENGTH);
    const decoded = decodeParkourCourse(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.course.gates).toHaveLength(PARKOUR_CODE_MAX_GATES);
    expect(() => encodeParkourCourse(course([gate(4)]))).toThrowError(new RangeError('Neplatná trasa (size)'));
    expect(() => encodeParkourCourse(course([gate(4), { ...gate(8), maxY: 4 }]))).toThrowError(new RangeError('Neplatná trasa (height)'));
  });

  it('odmítne neplatný vstup, příliš dlouhý řetězec a chybný formát', () => {
    for (const raw of [null, undefined, 42, {}, '']) {
      expect(decodeParkourCourse(raw as unknown as string)).toEqual({ ok: false, error: 'format' });
    }
    expect(decodeParkourCourse('x'.repeat(PARKOUR_CODE_MAX_LENGTH + 1))).toEqual({ ok: false, error: 'format' });
    expect(decodeParkourCourse('PLR1.@@.0000')).toEqual({ ok: false, error: 'format' });
    expect(decodeParkourCourse('PLR1.AAAA')).toEqual({ ok: false, error: 'format' });
    expect(decodeParkourCourse('PLR1.AAAA.000')).toEqual({ ok: false, error: 'format' });
    expect(decodeParkourCourse('PLR1.AAAA.ZZZZ')).toEqual({ ok: false, error: 'format' });
    expect(decodeParkourCourse('PLR1.AAAA.0000!')).toEqual({ ok: false, error: 'format' });
  });

  it('rozliší neznámou verzi v prefixu i v hlavičce', () => {
    const code = encodeParkourCourse(valid);
    const [, payload, crc] = code.split('.');
    expect(decodeParkourCourse(`PLR2.${payload}.${crc}`)).toEqual({ ok: false, error: 'version' });
    const bytes = rawBytes(code);
    bytes[0] = 2;
    expect(decodeParkourCourse(codeForBytes(bytes))).toEqual({ ok: false, error: 'version' });
  });

  it('odmítne poškozený payload, CRC, krátká data a nekanonické base64', () => {
    const code = encodeParkourCourse(valid);
    const [prefix, payload, crc] = code.split('.');
    const changed = payload[0] === 'A' ? 'B' : 'A';
    expect(decodeParkourCourse(`${prefix}.${changed}${payload.slice(1)}.${crc}`)).toEqual({ ok: false, error: 'checksum' });
    expect(decodeParkourCourse(`${prefix}.${payload}.${crc.slice(0, 3)}0`)).toEqual({ ok: false, error: 'checksum' });
    expect(decodeParkourCourse(codeForBytes(new Uint8Array(5)))).toEqual({ ok: false, error: 'checksum' });
    expect(decodeParkourCourse('PLR1.A.0000')).toEqual({ ok: false, error: 'checksum' });
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(payload[payload.length - 1]);
    const nonCanonical = alphabet[(last | 1) % 64];
    expect(decodeParkourCourse(`${prefix}.${payload.slice(0, -1)}${nonCanonical}.${crc}`)).toEqual({ ok: false, error: 'checksum' });
  });

  it('hlídá velikost a rezervovaná pole hlavičky', () => {
    const header = (count: number, reserved = 0): Uint8Array => {
      const bytes = new Uint8Array(11);
      bytes[0] = 1;
      bytes[1] = count;
      bytes[10] = reserved;
      return bytes;
    };
    expect(decodeParkourCourse(codeForBytes(header(0)))).toEqual({ ok: false, error: 'size' });
    expect(decodeParkourCourse(codeForBytes(header(1)))).toEqual({ ok: false, error: 'size' });
    expect(decodeParkourCourse(codeForBytes(new Uint8Array([...header(13), ...new Uint8Array(13 * 13)])))).toEqual({ ok: false, error: 'size' });
    const reserved = rawBytes(encodeParkourCourse(valid));
    reserved[10] = 1;
    expect(decodeParkourCourse(codeForBytes(reserved))).toEqual({ ok: false, error: 'size' });
    const truncated = rawBytes(encodeParkourCourse(valid)).slice(0, -1);
    expect(decodeParkourCourse(codeForBytes(truncated))).toEqual({ ok: false, error: 'size' });
  });

  it('po dekódování znovu ověří geometrii a vrátí její chybu', () => {
    const badWidth = rawBytes(encodeParkourCourse(valid));
    badWidth[19] = 10; // šířka první brány 1,0 m
    expect(decodeParkourCourse(codeForBytes(badWidth))).toEqual({ ok: false, error: 'size' });

    const badHeight = rawBytes(encodeParkourCourse(valid));
    put16(badHeight, 20, 0);
    put16(badHeight, 22, 1);
    expect(decodeParkourCourse(codeForBytes(badHeight))).toEqual({ ok: false, error: 'height' });

    const badSpacing = rawBytes(encodeParkourCourse(valid));
    put24(badSpacing, 24, 4); // druhá brána má stejný střed jako první
    expect(decodeParkourCourse(codeForBytes(badSpacing))).toEqual({ ok: false, error: 'spacing' });

    const badDirection = rawBytes(encodeParkourCourse(valid));
    badDirection[17] = 0;
    badDirection[18] = 192; // heading 3π/2 obrátí branu
    expect(decodeParkourCourse(codeForBytes(badDirection))).toEqual({ ok: false, error: 'direction' });
  });
});
