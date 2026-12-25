// Ostré čáry hřišť v Ultra: čtvrtina hřiště musí dát stejné vzdálenosti jako celá kresba.
import { describe, expect, it } from 'vitest';
import type { AreaRec, PitchRec, PitchSport } from '../../src/data/types';
import { pitchLines } from '../../src/world/pitchLayout';
import { PITCH_HEAD, PITCH_MARKS, PITCH_MAX, PitchMarks, pitchBounds, pitchQuarter, pitchUniforms } from '../../src/world/pitchMarks';

const pitch = (sport: PitchSport, length: number, width: number, x = 0, z = 0): PitchRec => ({ sport, x, z, h: 0.4, length, width });
const all = [pitch('soccer', 105, 68), pitch('soccer', 40, 20), pitch('basketball', 28, 15), pitch('basketball', 24, 13), pitch('tennis', 23.77, 10.97),
  pitch('volleyball', 18, 9), pitch('beachvolleyball', 16, 8), pitch('futnet', 12.8, 9), pitch('futnet', 18, 9)];
const seg = (x: number, z: number, [ax, az, bx, bz]: readonly number[]) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
/** leží bod na čáře široké 2w? z celé kresby, oblouk po krocích */
const onFull = (p: PitchRec, x: number, z: number, w: number) => {
  const { lines, arcs } = pitchLines(p);
  return lines.some((l) => seg(x, z, l) < w) || arcs.some(([cx, cz, rx, rz, a, b]) => {
    for (let i = 0; i < 96; i++) { const s = a + (b - a) * i / 96, e = a + (b - a) * (i + 1) / 96;
      if (seg(x, z, [cx + Math.cos(s) * rx, cz + Math.sin(s) * rz, cx + Math.cos(e) * rx, cz + Math.sin(e) * rz]) < w) return true; }
    return false;
  });
};
const onQuarter = (p: PitchRec, x: number, z: number, w: number) => {
  const { lines, arcs } = pitchQuarter(p), qx = Math.abs(x), qz = Math.abs(z), round = pitchLines(p).arcs[0], ratio = round ? round[3] / round[2] : 1;
  return lines.some(([ax, az, bx, bz]) => qx > ax - w && qx < bx + w && qz > az - w && qz < bz + w)
    || arcs.some(([cx, cz, r, top]) => qz <= top && Math.abs(Math.hypot(qx - cx, (qz - cz) / ratio) - r) < w);
};

describe('ostré čáry hřišť', () => {
  it('čtvrtina kreslí totéž co celé hřiště', () => {
    for (const p of all) {
      let wrong = 0, drawn = 0, n = 0;
      for (let i = 0; i <= 90; i++) for (let j = 0; j <= 90; j++) {
        const x = (i / 90 - 0.5) * p.width + 0.013, z = (j / 90 - 0.5) * p.length + 0.017, a = onFull(p, x, z, 0.2); n++;
        if (a) drawn++;
        if (a !== onQuarter(p, x, z, 0.2)) wrong++;
      }
      expect(drawn, p.sport).toBeGreaterThan(100);
      // lišit se smí jen zaoblené konce čar a elipsa zmenšeného hřiště
      expect(wrong / n, `${p.sport} ${p.length}`).toBeLessThan(0.004);
    }
  });

  it('vybere nejbližší hřiště, dvakrát načtené jen jednou, a nepřeteče', () => {
    const area = (id: number, p: PitchRec, k: AreaRec['k'] = 'pitch_clay') => ({ id, k, p: [], pitch: p }) as unknown as AreaRec, m = new PitchMarks(), { uPitchN, uPitch, uPitchMark } = pitchUniforms;
    m.add('0,0', [area(1, pitch('basketball', 28, 15, 10, 0), 'pitch_rubber'), area(2, pitch('tennis', 23.77, 10.97, 400, 0))]);
    m.add('1,0', [area(1, pitch('basketball', 28, 15, 10, 0), 'pitch_rubber')]);
    m.update(0, 0);
    expect(uPitchN.value).toBe(1);
    expect(uPitch.value[0].x).toBe(10);
    expect(uPitch.value[3].w).toBe(1);
    m.add('2,0', Array.from({ length: 14 }, (_, i) => area(10 + i, pitch('soccer', 105, 68, i * 3, 5))));
    m.update(0, 0);
    expect(uPitchN.value).toBeGreaterThan(2);
    expect(uPitchN.value).toBeLessThanOrEqual(PITCH_MAX);
    expect(uPitch.value[(uPitchN.value - 1) * PITCH_HEAD + 2].z).toBeLessThanOrEqual(PITCH_MARKS);
    expect(uPitchMark.value).toHaveLength(PITCH_MARKS);
    for (const k of ['0,0', '1,0', '2,0']) m.remove(k);
    m.update(0, 0);
    expect(uPitchN.value).toBe(0);
  });

  it('kraj plochy: obdélník i rozříznutý hranicí dlaždic, jiný tvar ne', () => {
    const p = pitch('tennis', 23.77, 10.97, 50, -20), c = Math.cos(p.h), s = Math.sin(p.h);
    const ring = (...v: [number, number][]) => v.flatMap(([x, z]) => [p.x + c * x + s * z, p.z - s * x + c * z]);
    const near = (box: readonly number[] | undefined, want: number[]) => want.forEach((v, i) => expect(box![i]).toBeCloseTo(v, 3));
    near(pitchBounds(p, [ring([-9, -18], [10, -18], [10, 17], [-9, 17])]), [-9, -18, 10, 17]);
    // šikmý řez, jak ho dělá hranice dlaždice; stejný celek dvakrát se nesčítá
    near(pitchBounds(p, [ring([-9, -18], [10, -18], [10, 2], [-9, -5]), ring([-9, -5], [10, 2], [10, 17], [-9, 17])]), [-9, -18, 10, 17]);
    const whole = ring([-9, -18], [10, -18], [10, 17], [-9, 17]);
    near(pitchBounds(p, [whole, whole]), [-9, -18, 10, 17]);
    expect(pitchBounds(p, [ring([-9, -18], [10, -18], [10, 2], [-9, -5])])).toBeUndefined();
    expect(pitchBounds(p, [ring([-9, -18], [10, -12], [10, 17], [-9, 17])])).toBeUndefined();
  });

  it('osm tenisových kurtů se vejde celých', () => {
    expect(pitchQuarter(pitch('tennis', 23.77, 10.97)).lines.length * PITCH_MAX).toBeLessThanOrEqual(PITCH_MARKS);
  });
});
