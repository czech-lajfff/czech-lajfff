import { preparedTest } from '../lib/preparedTest';
// Vozy MHD Ultra (src/vehicles/ultra/coach*.ts): délky podle modelů MHD, čistá síť, místa k sezení a dveře.
import { describe, expect, it } from 'vitest';
import { TRAIN_CAR, TRAM_TYPES, type TramKind } from '../../src/transit/models';
import { coachSeats, driverX, leafSlide, rearSignZ } from '../../src/vehicles/ultra/coach';
import { coachPlaces } from '../../src/vehicles/ultra/coachGrip';
import { COACHES, COACH_PARTS, type CoachKind } from '../../src/vehicles/ultra/coachTypes';
import { MAT } from '../../src/vehicles/ultra/parts';
import { trainLamps } from '../../src/transit/UltraTransit';
import type { CarLamps } from '../../src/vehicles/ultra/UltraCars';
import { packCoach } from '../../src/vehicles/ultra/shellPack';

describe('vozy MHD Ultra', () => {
  for (const key of ['short-0', 'articulated-1', '52t-0', '15t-1', 'kt8-0', 'historicMotor-0', 'bus-0']) preparedTest(`${key}, okna jsou i z dálky celá: plocha skel na boku odpovídá blízké úrovni`, 1, function* () {
    /** plocha skel promítnutá na bok vozu (m²) */
    const area = (key: string, level: 'near' | 'mid' | 'far'): number => {
      const { position: p, index } = packCoach(key, level).glass; let sum = 0;
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
        sum += Math.abs((p[b + 1] - p[a + 1]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c + 1] - p[a + 1])) / 2;
      }
      return sum;
    };
    const near = area(key, 'near');
    yield;
    const mid = area(key, 'mid'), far = area(key, 'far');
    expect(mid / near, `${key} střední`).toBeGreaterThan(0.93); expect(mid / near, `${key} střední`).toBeLessThan(1.07);
    // z dálky zmizí rámečky a sloupky mezi skly
    expect(far / near, `${key} hrubá`).toBeGreaterThan(0.95); expect(far / near, `${key} hrubá`).toBeLessThan(1.3);
  });

  it('články vyplní délku vozu, aby seděly zastávky, kolize a sběrač', () => {
    const length = (k: CoachKind) => COACH_PARTS[k][COACH_PARTS[k].length - 1].to;
    for (const [kind, t] of Object.entries(TRAM_TYPES)) expect(length(kind as TramKind), kind).toBeCloseTo(t.carLength, 1);
    for (const k of ['bus', 'busPid'] as const) expect(length(k)).toBeCloseTo(12, 1);
    for (const k of ['busLong', 'trolley', 'trolleyUp'] as const) expect(length(k)).toBeCloseTo(17.8, 1);
    for (const k of ['train-head', 'twin-mid', 'single-tail'] as const) expect(length(k)).toBeCloseTo(TRAIN_CAR, 1);
  });

  it('v každém voze je místo u okna a žádné sedadlo nestojí ve dveřích', () => {
    for (const [key, c] of Object.entries(COACHES)) {
      const seats = coachSeats(c);
      expect(seats.some((s) => s.x < 0), key).toBe(true);
      for (const s of seats) expect(c.doors.some((d) => (!d.side || d.side === Math.sign(s.x)) && Math.abs(d.z - s.z) < d.w / 2 + 0.3), key).toBe(false);
    }
  });

  it.each(['short-0', '15t-0', 'bus-0'])('%s: platná síť ve skutečných rozměrech, zdálky řádově lehčí', (key) => {
    const c = COACHES[key], mid = packCoach(key, 'mid'), far = packCoach(key, 'far');
    for (const s of [mid, far]) for (const m of [s.solid, s.glass]) {
      expect(m.position.every(Number.isFinite)).toBe(true);
      expect(m.index.every((i) => i < m.position.length / 3)).toBe(true);
    }
    const p = mid.solid.position;
    let bottom = Infinity, end = 0;
    for (let i = 0; i < p.length; i += 3) { bottom = Math.min(bottom, p[i + 1]); end = Math.max(end, Math.abs(p[i + 2])); }
    expect(bottom).toBeGreaterThan(-0.02);
    expect(end).toBeGreaterThan(c.half - 0.1); expect(end).toBeLessThan(c.half + 0.9);
    expect(far.solid.index.length).toBeLessThan(mid.solid.index.length / 2);
  }, 60_000);

  it('řidič autobusu a trolejbusu sedí vlevo za volantem, cestující za příčkou jeho kabiny', () => {
    for (const [key, c] of Object.entries(COACHES)) {
      if (!c.front) continue;
      expect(driverX(c), key).toBe(c.axles ? 0.55 : 0);
      if (!c.axles) continue;
      const m = packCoach(key, 'near').solid, wheel = [Infinity, -Infinity];
      for (let i = 0; i < m.position.length / 3; i++) if (m.aInfo[i * 4] === MAT.TRIM_SOFT && m.position[i * 3 + 2] > c.half - 1 && m.position[i * 3 + 2] < c.half - 0.5 && Math.abs(m.position[i * 3]) < 0.9) { wheel[0] = Math.min(wheel[0], m.position[i * 3]); wheel[1] = Math.max(wheel[1], m.position[i * 3]); }
      expect((wheel[0] + wheel[1]) / 2, `${key}: osa volantu`).toBeCloseTo(driverX(c), 1);
      for (const p of [...coachSeats(c, true), ...coachPlaces(c)]) expect(p.z, key).toBeLessThan(c.half - 1.7);
    }
  }, 60_000);

  it('nízkopodlažní tramvaj: podvozek nevyčnívá nad podlahu kabiny', () => {
    const low = Object.entries(COACHES).filter(([, c]) => c.bogies?.length && c.floor < 0.5);
    expect(low.length).toBeGreaterThan(0);
    for (const [key, c] of low) {
      const m = packCoach(key, 'mid').solid;
      let top = 0;
      for (let i = 0; i < m.position.length / 3; i++) {
        const x = Math.abs(m.position[i * 3]), z = m.position[i * 3 + 2];
        if ((m.aInfo[i * 4] & 127) === MAT.UNDER && x < 1.05 && c.bogies!.some((b) => Math.abs(z - b) < 1.4)) top = Math.max(top, m.position[i * 3 + 1] < 1 ? m.position[i * 3 + 1] : 0);
      }
      expect(top, key).toBeLessThanOrEqual(c.floor + 0.001);
    }
  }, 60_000);

  it('trolejbus a autobusy mají vpředu i vzadu značku, vzadu sdružené svítilny a místo pro číslo linky', () => {
    for (const [kind, parts] of Object.entries(COACH_PARTS)) {
      if (!parts || !COACHES[parts[0].key].axles) continue;
      const first = parts[0].key, last = parts[parts.length - 1].key, ink = (key: string, end: 1 | -1) => {
        const m = packCoach(key, 'mid').solid, found = new Set<number>();
        for (let i = 0; i < m.position.length / 3; i++) if (m.position[i * 3 + 2] * end > COACHES[key].half - 0.6) found.add(m.aInfo[i * 4]);
        return found;
      };
      expect(ink(first, 1).has(MAT.PLATE), `${kind} vpředu`).toBe(true);
      const rear = ink(last, -1), c = COACHES[last];
      for (const id of [MAT.PLATE, MAT.BRAKE, MAT.TAIL, MAT.BLINK, MAT.REVERSE, MAT.REFLECTOR]) expect(rear.has(id), `${kind} vzadu ${id}`).toBe(true);
      expect(c.rear!.sign, kind).toBeGreaterThan(c.rear!.screen[1] + 0.15);
      expect(rearSignZ(c)).toBeGreaterThan(c.half - c.rear!.rake);
    }
  }, 60_000);
  it('otevřená křídla dveří netrčí před zaoblený roh čela a nezůstanou ve dveřích', () => {
    for (const [key, c] of Object.entries(COACHES)) for (const d of c.doors) for (const l of [1, -1] as const) {
      const move = leafSlide(c, d, l)[2], nose = l > 0 ? c.front : c.rear, ends = [d.z + move, d.z + l * d.w / 2 + move];
      if (nose) expect(c.half - Math.max(...ends.map((z) => z * l)), `${key} ${d.z} ${l}`).toBeGreaterThan(nose.rake + nose.bulge + nose.corner - 1e-6);
      // křídlo odjede aspoň o 90 % své šířky mimo otvor
      const inside = Math.min(Math.max(...ends), d.z + d.w / 2) - Math.max(Math.min(...ends), d.z - d.w / 2);
      expect(inside, `${key} ${d.z} ${l}`).toBeLessThan(0.1 * d.w / 2);
    }
  });
  it('souprava svítí vpředu jen prvním vozem a vzadu jen posledním', () => {
    const l: CarLamps = { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0 };
    const at = (k: number, n: number, dark: number) => { trainLamps(l, k, n, dark, true); return [l.head, l.day, l.tail, l.brake]; };
    expect(at(0, 2, 1)).toEqual([1, 0, 0, 0]); expect(at(1, 2, 1)).toEqual([0, 0, 1, 1]);
    expect(at(0, 2, 0)).toEqual([0, 1, 0, 0]); expect(at(0, 1, 1)).toEqual([1, 0, 1, 1]);
  });
});
