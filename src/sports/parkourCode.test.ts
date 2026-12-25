import { describe, expect, it } from 'vitest';
import { decodeParkourCourse, encodeParkourCourse, PARKOUR_CODE_MAX_LENGTH, validateParkourCourse, validateParkourNetwork, type ParkourCourseCode } from './parkourCode';

const gate = (x: number) => ({ a: { x, z: 1 }, b: { x, z: -1 }, minY: 0, maxY: 2.4 });
const course: ParkourCourseCode = { start: { x: 0, y: 0, z: 0 }, gates: [gate(4), gate(8)] };

describe('kód vlastní parkourové trasy', () => {
  it('zakóduje a znovu načte krátký průchozí kurz včetně stabilního ID', () => {
    const code = encodeParkourCourse(course);
    expect(code.length).toBeLessThan(PARKOUR_CODE_MAX_LENGTH);
    expect(code).toMatch(/^PLR1\.[A-Za-z0-9_-]+\.[0-9A-F]{4}$/);
    const decoded = decodeParkourCourse(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.id).toMatch(/^custom-[0-9a-f]{4}$/);
    expect(decoded.course.start).toEqual(course.start);
    expect(decoded.course.gates).toHaveLength(2);
    expect(decoded.course.gates[0].a.x).toBeCloseTo(4, 1);
    expect(decoded.course.gates[0].b.z).toBeCloseTo(-1, 1);
  });

  it('odmítne pozměněný payload, neznámou verzi a neúplný kód s konkrétním důvodem', () => {
    const code = encodeParkourCourse(course);
    const [prefix, payload, crc] = code.split('.');
    const changed = payload[0] === 'A' ? 'B' : 'A';
    expect(decodeParkourCourse(`${prefix}.${changed}${payload.slice(1)}.${crc}`)).toEqual({ ok: false, error: 'checksum' });
    expect(decodeParkourCourse(code.replace('PLR1', 'PLR2'))).toEqual({ ok: false, error: 'version' });
    expect(decodeParkourCourse('PLR1.@@.0000')).toEqual({ ok: false, error: 'format' });
    expect(decodeParkourCourse('x'.repeat(PARKOUR_CODE_MAX_LENGTH + 1))).toEqual({ ok: false, error: 'format' });
  });

  it('při vytvoření hlídá pořadí a směr bran, délku, rozsah i výšku', () => {
    expect(validateParkourCourse(course)).toBeNull();
    expect(validateParkourCourse({ ...course, gates: [gate(4)] })).toBe('size');
    expect(validateParkourCourse({ ...course, gates: [gate(4), gate(100)] })).toBe('spacing');
    expect(validateParkourCourse({ ...course, gates: [gate(4), { a: { x: 8, z: -1 }, b: { x: 8, z: 1 }, minY: 0, maxY: 2.4 }] })).toBe('direction');
    expect(validateParkourCourse({ ...course, gates: [gate(4), { ...gate(8), maxY: 4 }] })).toBe('height');
    expect(validateParkourCourse({ ...course, start: { x: 50000, y: 0, z: 0 } })).toBe('bounds');
  });

  it('ověří i spojitou pěší cestu mezi branami, ne jen jejich geometrické pořadí', () => {
    expect(validateParkourNetwork(course, (a, b) => Math.hypot(b.x - a.x, b.z - a.z))).toBeNull();
    expect(validateParkourNetwork(course, () => null)).toBe('path');
    expect(validateParkourNetwork(course, () => 40)).toBe('path');
  });
});
