import { describe, expect, it } from 'vitest';
import { GROUND_LAYER, PRINT, PRINT_FIELDS, PrintLog, PrintRing } from '../../src/world/printLog';
import { CELL_MAX, stallTrails, treadCell, trail } from '../../src/world/trodden';

const rows = (r: PrintRing) => Array.from({ length: r.size }, (_, i) => [...r.data.slice(i * PRINT_FIELDS, (i + 1) * PRINT_FIELDS)]);
const ground = () => GROUND_LAYER;

describe('stopy z doby před příchodem', () => {
  const path = trail([-40, 0, 5, 0, 40, 20], 2, 20);
  it('stejné místo dá vždy stejné otisky a sousední pole na sebe navazují', () => {
    const whole = new PrintRing(20000), parts = new PrintRing(20000), again = new PrintRing(20000);
    treadCell(whole, [path], -16, -16, 32, 0, ground, 9999);
    treadCell(again, [path], -16, -16, 32, 0, ground, 9999);
    for (const x of [-16, 0]) for (const z of [-16, 0]) treadCell(parts, [path], x, z, 16, 0, ground, 9999);
    expect(whole.total).toBeGreaterThan(500);
    expect(rows(again)).toEqual(rows(whole));
    const sorted = (r: PrintRing) => rows(r).map((v) => v.slice(0, 5).join()).sort();
    expect(sorted(parts)).toEqual(sorted(whole));
  });
  it('průchody jdou oběma směry, drží se šířky cesty a jsou různě staré', () => {
    const r = new PrintRing(20000);
    treadCell(r, [trail([-40, 0, 40, 0], 2, 30)], -16, -16, 32, 1, ground);
    const p = rows(r);
    expect(Math.max(...p.map((v) => Math.abs(v[1])))).toBeLessThan(3.3);
    expect(p.some((v) => Math.sin(v[2]) > 0.8) && p.some((v) => Math.sin(v[2]) < -0.8)).toBe(true);
    // pravá noha je vpravo od směru chůze, i když jde chodec proti směru čáry
    for (const back of [false, true]) {
      const one = new PrintRing(500);
      treadCell(one, [trail(back ? [20, 0, -20, 0] : [-20, 0, 20, 0], 0, 1)], -16, -16, 32, 1, ground);
      const q = rows(one), right = q.filter((v) => v[6] > 0), left = q.filter((v) => v[6] < 0), mean = (a: number[][]) => a.reduce((s, v) => s + v[1], 0) / a.length;
      expect(Math.sign(mean(right) - mean(left))).toBe(Math.sign(Math.sin(q[0][2])));
    }
    const ages = p.map((v) => 1 - v[7]);
    expect(Math.min(...ages)).toBeGreaterThan(0.1);
    expect(Math.max(...ages)).toBeLessThan(0.95);
  });
  it('jsou mezi nimi děti, ujetá pata, kočárek, pes a uprostřed ušlapaný pás', () => {
    const r = new PrintRing(20000);
    treadCell(r, [trail([-40, 0, 40, 0], 3, 60)], -16, -16, 32, 1, ground, 6000);
    const p = rows(r), kind = (k: number) => p.filter((v) => v[5] === k), boots = kind(PRINT.boot);
    expect(boots.some((v) => v[3] < 0.23) && boots.some((v) => v[3] > 0.3)).toBe(true);
    expect(boots.filter((v) => Math.abs(v[6]) > 1).length / boots.length).toBeCloseTo(0.05, 1);
    for (const k of [PRINT.tyre, PRINT.paw, PRINT.trod]) expect(kind(k).length).toBeGreaterThan(10);
    for (const v of kind(PRINT.trod)) expect(Math.abs(v[1])).toBeLessThan(3);
  });
  it('boty, kočárky i ušlapaný pás obejdou sloup lampy, jinde se stopy nezmění', () => {
    const line = trail([-40, 0, 40, 0], 3, 60), posts = [{ x: 0, z: 0, r: 0.21 }, { x: 6, z: 1, r: 0.21 }], plain = new PrintRing(20000), r = new PrintRing(20000), parts = new PrintRing(20000);
    treadCell(plain, [line], -16, -16, 32, 1, ground, 6000);
    treadCell(r, [line], -16, -16, 32, 1, ground, 6000, posts);
    for (const x of [-16, 0]) for (const z of [-16, 0]) treadCell(parts, [line], x, z, 16, 1, ground, 6000, posts);
    const hits = (ring: PrintRing, kind: number, d: number) => rows(ring).filter((v) => v[5] === kind && posts.some((p) => Math.hypot(v[0] - p.x, v[1] - p.z) < d)).length;
    expect(hits(plain, PRINT.boot, 0.21)).toBeGreaterThan(0);
    for (const kind of [PRINT.boot, PRINT.tyre]) expect(hits(r, kind, 0.21)).toBe(0);
    expect(rows(r).filter((v) => Math.abs(v[0] + 10) < 4)).toEqual(rows(plain).filter((v) => Math.abs(v[0] + 10) < 4));
    expect(parts.total).toBe(r.total);
  });
  it('na chodníku se stopy drží do 1,2 m od osy', () => {
    const r = new PrintRing(20000);
    treadCell(r, [trail([-40, 0, 40, 0], 0.95, 40)], -16, -16, 32, 1, ground, 6000);
    const boots = rows(r).filter((v) => v[5] === PRINT.boot).map((v) => Math.abs(v[1])).sort((a, b) => a - b);
    expect(boots[Math.floor(boots.length * 0.9)]).toBeLessThan(1.15);
  });
  it('kde vrstva není, otisk nevznikne; mostovka se zapíše s výškou', () => {
    const r = new PrintRing(20000);
    treadCell(r, [path], -16, -16, 32, 0, (x) => (x > 0 ? { side: 1, deck: 9 } : null));
    expect(r.total).toBeGreaterThan(50);
    for (const v of rows(r)) { expect(v[0]).toBeGreaterThan(0); expect(v.slice(8)).toEqual([1, 9]); }
  });
  it('na náměstí s mnoha trasami je otisků nejvýš tolik, aby se neslily do hladké plochy, a drží se tras', () => {
    const r = new PrintRing(20000), many = Array.from({ length: 40 }, (_, i) => trail([-40, i / 4, 40, -i / 4], 3, 16));
    treadCell(r, many, -8, -8, 16, 0, ground);
    expect(r.total).toBeGreaterThan(CELL_MAX * 0.4);
    expect(r.total).toBeLessThan(CELL_MAX * 1.2);
  });
  it('u každého stánku se chodí k pultu', () => {
    const t = stallTrails([{ x: 0, z: 0, heading: 0 }, { x: 5, z: 0, heading: 0 }, { x: 60, z: 0, heading: 0 }]);
    expect(t.length).toBe(3 * 14 + 1);
    for (const v of t.slice(0, 14)) expect(v.pts[3]).toBeGreaterThan(1.7);
  });
});

describe('stojící postava', () => {
  it('má pod nohama jeden pár otisků, i když stojí dlouho', () => {
    const log = new PrintLog();
    for (let i = 0; i < 200; i++) { log.tick(); log.stand(1, 3, 4, 0, 1 / 60); }
    const p = rows(log.boots);
    expect(p.length).toBe(2);
    for (const v of p) expect(Math.hypot(v[0] - 3, v[1] - 4)).toBeCloseTo(0.11, 3);
  });
  it('kdo se veze, stopu nenechá', () => {
    const log = new PrintLog();
    for (let i = 0; i < 200; i++) { log.tick(); log.stand(1, i * 0.1, 0, 0, 1 / 60); }
    expect(log.boots.total).toBe(0);
  });
});
