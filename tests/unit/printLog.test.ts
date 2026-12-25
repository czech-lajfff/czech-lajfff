import { describe, expect, it } from 'vitest';
import { printMode } from '../../src/world/groundPrints';
import { PRINT, PRINT_FIELDS, PrintLog, PrintRing } from '../../src/world/printLog';

const rows = (r: PrintRing) => Array.from({ length: r.size }, (_, i) => [...r.data.slice(i * PRINT_FIELDS, (i + 1) * PRINT_FIELDS)]);

describe('stopy ve sněhu', () => {
  it('chůze na jih klade otisky střídavě vlevo a vpravo po kroku', () => {
    const log = new PrintLog();
    for (let i = 0; i <= 120; i++) { log.tick(); log.walk('a', 0, i / 60 * 1.4, 1 / 60); }
    const p = rows(log.boots);
    expect(p.length).toBe(4);
    // pravá noha je při chůzi na jih (+z) na západě (−x)
    expect(p.map((r) => Math.sign(r[0]))).toEqual([-1, 1, -1, 1]);
    for (let i = 1; i < p.length; i++) expect(p[i][1] - p[i - 1][1]).toBeCloseTo(0.73, 2);
    for (const r of p) { expect(Math.abs(r[2])).toBeCloseTo(0.1, 5); expect(r[5]).toBe(PRINT.boot); }
  });
  it.each([60, 120, 240])('délka kroku nezávisí na snímkové frekvenci (%i FPS)', (fps) => {
    const log = new PrintLog();
    for (let i = 0; i <= fps * 6; i++) { log.tick(); log.walk('a', 0, i / fps * 1.4, 1 / fps); }
    const p = rows(log.boots);
    expect(p.length).toBe(12);
    for (let i = 1; i < p.length; i++) expect(p[i][1] - p[i - 1][1]).toBeCloseTo(0.73, 2);
  });
  it('stání ani přenesení na jiné místo stopu neudělá', () => {
    const log = new PrintLog();
    for (let i = 0; i < 300; i++) { log.tick(); log.walk('a', (i % 2) * 0.01, 0, 1 / 60); }
    log.walk('a', 500, 0, 1 / 60);
    expect(log.boots.total).toBe(0);
  });
  it('auto nechá dvě souvislé rovnoběžné stopy, kolo jednu', () => {
    const log = new PrintLog();
    for (let i = 0; i <= 60; i++) { log.tick(); log.drive('auto', i * 0.2, 0, Math.PI / 2, -1.3, 1.5, 0.2); log.drive('kolo', 0, i * 0.1, 0, -0.5, 0, 0.05); }
    const p = rows(log.tyres), car = p.filter((r) => r[4] > 0.1), bike = p.filter((r) => r[4] < 0.1);
    for (const side of [-0.75, 0.75]) {
      const line = car.filter((r) => Math.abs(r[1] - side) < 1e-5).sort((a, b) => a[0] - b[0]);
      expect(line.length).toBeGreaterThan(6);
      for (let i = 1; i < line.length; i++) expect(line[i][0] - line[i][3] / 2).toBeCloseTo(line[i - 1][0] + line[i - 1][3] / 2, 4);
    }
    expect(new Set(bike.map((r) => r[0].toFixed(3))).size).toBe(1);
  });
  it('kruh přepíše nejstarší otisk a pamatuje si, kolik jich bylo', () => {
    const r = new PrintRing(3);
    for (let i = 0; i < 5; i++) r.push(i, 0, 0, 1, 1, PRINT.boot, 1, 0);
    expect([r.total, r.size]).toEqual([5, 3]);
    expect(rows(r).map((v) => v[0]).sort()).toEqual([2, 3, 4]);
  });
  it('druh podkladu: sníh má přednost před mokrem', () => {
    expect([printMode({ wet: 1, snowCover: 0.5 }), printMode({ wet: 1, snowCover: 0 }), printMode({ wet: 0.1, snowCover: 0 })]).toEqual(['snow', 'mud', 'none']);
  });
});
