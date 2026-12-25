import { inPositionLimit } from '../geo/limits';
import type { SportGate, SportPosition } from '../missions/sportRun';

/** Versioned offline format for sharing custom gates; the 12-gate limit keeps codes compact. */
export const PARKOUR_CODE_MAX_GATES = 12;
export const PARKOUR_CODE_MAX_LENGTH = 260;
const VERSION = 1;
const HEADER_BYTES = 11;
const GATE_BYTES = 13;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export interface ParkourCourseCode {
  readonly start: SportPosition;
  readonly gates: readonly SportGate[];
}

export type ParkourCodeError = 'format' | 'version' | 'checksum' | 'size' | 'bounds' | 'spacing' | 'direction' | 'height' | 'path';

export type ParkourCodeResult =
  | { readonly ok: true; readonly course: ParkourCourseCode; readonly id: string }
  | { readonly ok: false; readonly error: ParkourCodeError };

const finite = (n: number) => Number.isFinite(n);
const center = (gate: SportGate): SportPosition => ({
  x: (gate.a.x + gate.b.x) / 2,
  y: (gate.minY + gate.maxY) / 2,
  z: (gate.a.z + gate.b.z) / 2,
});

/**
 * Validate structural safety and passability without map data: every gate must be reachable
 * directly from the previous point, in the intended direction, and within a sensible distance.
 * The player can then try the route in-game; codes never create collisions or move the player.
 */
export function validateParkourCourse(course: ParkourCourseCode): ParkourCodeError | null {
  const { start, gates } = course;
  if (!start || ![start.x, start.y, start.z].every(finite) || !inPositionLimit(start.x, start.z) || Math.abs(start.y) > 1600)
    return 'bounds';
  if (!Array.isArray(gates) || gates.length < 2 || gates.length > PARKOUR_CODE_MAX_GATES) return 'size';

  let previous = start;
  let length = 0;
  for (const gate of gates) {
    if (!gate || !gate.a || !gate.b || ![gate.a.x, gate.a.z, gate.b.x, gate.b.z, gate.minY, gate.maxY].every(finite))
      return 'format';
    const width = Math.hypot(gate.b.x - gate.a.x, gate.b.z - gate.a.z);
    const current = center(gate);
    if (!inPositionLimit(current.x, current.z) || Math.abs(gate.minY) > 1600 || Math.abs(gate.maxY) > 1600) return 'bounds';
    if (gate.maxY - gate.minY < 1.4 || gate.maxY - gate.minY > 3.5) return 'height';
    if (width < 1.2 || width > 4.5) return 'size';
    const gap = Math.hypot(current.x - previous.x, current.y - previous.y, current.z - previous.z);
    if (gap < 2 || gap > 80) return 'spacing';
    length += gap;
    // Each gate must be crossed by the direct leg from the previous point to its centre.
    if (gateCrossing(previous, current, gate) === null) return 'direction';
    previous = current;
  }
  return length <= 800 ? null : 'spacing';
}

/** Check the pedestrian graph for a connected walking route of reasonable length between each gate. */
export function validateParkourNetwork(
  course: ParkourCourseCode,
  footPathLength: (from: SportPosition, to: SportPosition) => number | null,
): ParkourCodeError | null {
  const invalid = validateParkourCourse(course);
  if (invalid) return invalid;
  let previous = course.start;
  for (const gate of course.gates) {
    const next = center(gate);
    const straight = Math.hypot(next.x - previous.x, next.z - previous.z);
    const length = footPathLength(previous, next);
    if (length === null || !finite(length) || length < straight * 0.8 || length > Math.max(20, straight * 3 + 10)) return 'path';
    previous = next;
  }
  return null;
}

function gateCrossing(from: SportPosition, to: SportPosition, gate: SportGate): number | null {
  const gx = gate.b.x - gate.a.x, gz = gate.b.z - gate.a.z;
  const before = gx * (from.z - gate.a.z) - gz * (from.x - gate.a.x);
  const after = gx * (to.z - gate.a.z) - gz * (to.x - gate.a.x);
  if (!(before < 0 && after >= 0)) return null;
  const f = before / (before - after);
  const x = from.x - gate.a.x + (to.x - from.x) * f;
  const z = from.z - gate.a.z + (to.z - from.z) * f;
  const along = x * gx + z * gz;
  const y = from.y + (to.y - from.y) * f;
  return along >= 0 && along <= gx * gx + gz * gz && y >= gate.minY && y <= gate.maxY ? f : null;
}

function putSigned24(bytes: Uint8Array, offset: number, value: number): void {
  const n = Math.round(value * 10);
  if (n < -0x800000 || n > 0x7fffff) throw new RangeError('Souřadnice je mimo rozsah kódu');
  const u = n < 0 ? 0x1000000 + n : n;
  bytes[offset] = u & 0xff;
  bytes[offset + 1] = (u >>> 8) & 0xff;
  bytes[offset + 2] = (u >>> 16) & 0xff;
}

function getSigned24(bytes: Uint8Array, offset: number): number {
  let u = bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
  if (u & 0x800000) u -= 0x1000000;
  return u / 10;
}

function putSigned16(bytes: Uint8Array, offset: number, value: number): void {
  const n = Math.round(value * 10);
  if (n < -0x8000 || n > 0x7fff) throw new RangeError('Výška je mimo rozsah kódu');
  bytes[offset] = n & 0xff;
  bytes[offset + 1] = (n >>> 8) & 0xff;
}

function getSigned16(bytes: Uint8Array, offset: number): number {
  const u = bytes[offset] | (bytes[offset + 1] << 8);
  return (u & 0x8000 ? u - 0x10000 : u) / 10;
}

function checksum(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return crc;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], hasB = i + 1 < bytes.length, hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0, c = hasC ? bytes[i + 2] : 0;
    out += ALPHABET[a >>> 2] + ALPHABET[((a & 3) << 4) | (b >>> 4)];
    if (hasB) out += ALPHABET[((b & 15) << 2) | (c >>> 6)];
    if (hasC) out += ALPHABET[c & 63];
  }
  return out;
}

function base64UrlDecode(text: string): Uint8Array | null {
  if (!text || text.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const bytes: number[] = [];
  let bits = 0, value = 0;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 0xff); }
  }
  // Unused trailing bits must be zero so each payload has a canonical representation.
  if (bits && (value & ((1 << bits) - 1)) !== 0) return null;
  return Uint8Array.from(bytes);
}

/** The code contains a version prefix, payload, and CRC-16/CCITT-FALSE; it carries no personal data. */
export function encodeParkourCourse(course: ParkourCourseCode): string {
  const error = validateParkourCourse(course);
  if (error) throw new RangeError(`Neplatná trasa (${error})`);
  const bytes = new Uint8Array(HEADER_BYTES + course.gates.length * GATE_BYTES);
  bytes[0] = VERSION;
  bytes[1] = course.gates.length;
  putSigned24(bytes, 2, course.start.x);
  putSigned24(bytes, 5, course.start.z);
  putSigned16(bytes, 8, course.start.y);
  // bytes 10 is reserved for future-compatible flags (must remain zero in v1).
  let p = HEADER_BYTES;
  for (const gate of course.gates) {
    const c = center(gate);
    putSigned24(bytes, p, c.x); p += 3;
    putSigned24(bytes, p, c.z); p += 3;
    const yaw = (Math.atan2(-(gate.b.z - gate.a.z), gate.b.x - gate.a.x) + Math.PI * 2) % (Math.PI * 2);
    const heading = Math.round(yaw / (Math.PI * 2) * 65536) & 0xffff;
    bytes[p++] = heading & 0xff; bytes[p++] = heading >>> 8;
    bytes[p++] = Math.round(Math.hypot(gate.b.x - gate.a.x, gate.b.z - gate.a.z) * 10);
    putSigned16(bytes, p, gate.minY); p += 2;
    putSigned16(bytes, p, gate.maxY); p += 2;
  }
  const crc = checksum(bytes).toString(16).padStart(4, '0').toUpperCase();
  const code = `PLR${VERSION}.${base64UrlEncode(bytes)}.${crc}`;
  if (code.length > PARKOUR_CODE_MAX_LENGTH) throw new RangeError('Kód trasy je příliš dlouhý');
  return code;
}

export function decodeParkourCourse(code: string): ParkourCodeResult {
  if (typeof code !== 'string' || code.length > PARKOUR_CODE_MAX_LENGTH) return { ok: false, error: 'format' };
  const match = /^PLR(\d+)\.([A-Za-z0-9_-]+)\.([0-9A-Fa-f]{4})$/.exec(code.trim());
  if (!match) return { ok: false, error: 'format' };
  if (Number(match[1]) !== VERSION) return { ok: false, error: 'version' };
  const bytes = base64UrlDecode(match[2]);
  if (!bytes || bytes.length < HEADER_BYTES || Number.parseInt(match[3], 16) !== checksum(bytes)) return { ok: false, error: 'checksum' };
  const count = bytes[1];
  if (bytes[0] !== VERSION) return { ok: false, error: 'version' };
  if (count < 2 || count > PARKOUR_CODE_MAX_GATES || bytes[10] !== 0 || bytes.length !== HEADER_BYTES + count * GATE_BYTES)
    return { ok: false, error: 'size' };
  const start = { x: getSigned24(bytes, 2), z: getSigned24(bytes, 5), y: getSigned16(bytes, 8) };
  const gates: SportGate[] = [];
  let p = HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const x = getSigned24(bytes, p); p += 3;
    const z = getSigned24(bytes, p); p += 3;
    const heading = (bytes[p] | (bytes[p + 1] << 8)) / 65536 * Math.PI * 2; p += 2;
    const width = bytes[p++] / 10;
    const minY = getSigned16(bytes, p); p += 2;
    const maxY = getSigned16(bytes, p); p += 2;
    const dx = Math.cos(heading) * width / 2, dz = -Math.sin(heading) * width / 2;
    gates.push({ a: { x: x - dx, z: z - dz }, b: { x: x + dx, z: z + dz }, minY, maxY });
  }
  const course = { start, gates };
  const error = validateParkourCourse(course);
  if (error) return { ok: false, error };
  return { ok: true, course, id: `custom-${match[3].toLowerCase()}` };
}
