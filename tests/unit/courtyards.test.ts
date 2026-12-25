import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { gardenFences, gardenPath, gardenSurface } from '../../src/world/gardens';
// @ts-expect-error nástroj bez typů
import { courtKind, greenPieces, measureCourts } from '../../tools/lib/courtyards.mjs';
// @ts-expect-error nástroj bez typů
import { classify, toTiles } from '../../tools/lib/gardens.mjs';
// @ts-expect-error nástroj bez typů
import { isGreen, readPng } from '../../tools/lib/orthoGreen.mjs';

const box = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1];
const size = (p: ArrayLike<number>) => { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(s / 2); };
type Rgb = [number, number, number];
const GRASS: Rgb = [90, 110, 60], PAVING: Rgb = [150, 148, 145], SHADOW: Rgb = [30, 40, 50];

/** PNG se střídavými filtry řádků */
function png(s: number, color: (x: number, y: number) => Rgb) {
  const raw = Buffer.alloc((s * 3 + 1) * s), at = (x: number, y: number, k: number) => (x < 0 || y < 0 ? 0 : color(x, y)[k]);
  for (let y = 0; y < s; y++) {
    const f = raw[y * (s * 3 + 1)] = y % 5;
    for (let x = 0; x < s; x++) for (let k = 0; k < 3; k++) {
      const a = at(x - 1, y, k), b = at(x, y - 1, k), c = x && y ? at(x - 1, y - 1, k) : 0, e = a + b - c;
      const near = [a, b, c].sort((p, q) => Math.abs(e - p) - Math.abs(e - q))[0];
      raw[y * (s * 3 + 1) + 1 + x * 3 + k] = at(x, y, k) - [0, a, b, (a + b) >> 1, near][f];
    }
  }
  const chunk = (type: string, d: Buffer) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(type, 4, 'latin1'); d.copy(b, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(s); head.writeUInt32BE(s, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.alloc(8), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

describe('dvory podle ortofota', () => {
  const dir = mkdtempSync(`${tmpdir()}/orto-`);
  afterAll(() => rmSync(dir, { recursive: true }));

  it('zelený bod: tráva, zeleň v polostínu a zaschlý trávník, ne beton, písek, střecha ani stín', () => {
    for (const c of [GRASS, [70, 78, 66], [139, 131, 115]]) expect(isGreen(...(c as Rgb)), String(c)).toBe(true);
    for (const c of [PAVING, [225, 215, 190], [186, 179, 168], [175, 127, 117], [60, 68, 80]]) expect(isGreen(...(c as Rgb)), String(c)).toBe(false);
  });

  it('meze: nad 60 % trávník, pod 25 % dlažba, malý dvůr se nedělí, zastíněný a drobný se nerozhoduje', () => {
    const kind = (open: number, green: number, lit = open, d = 13) => courtKind({ d, open, lit, green: green * lit }, 1);
    expect([kind(400, 0.61), kind(400, 0.4), kind(400, 0.24)]).toEqual(['lawn', 'mixed', 'paved']);
    expect([kind(150, 0.4), kind(150, 0.3), kind(400, 0.4, 400, 14), kind(600, 0.4, 600, 14)]).toEqual(['lawn', 'paved', 'lawn', 'mixed']);
    expect([kind(400, 0.9, 100), kind(20, 0.9)]).toEqual([null, null]);
  });

  it('souvislý kus zeleně má obrys s dírou, osamělé body zmizí', () => {
    const cells: number[] = [];
    for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) if (x < 10 || x > 19 || y < 10 || y > 19) cells.push(x + 100, y - 200);
    cells.push(150, -200);
    const [one, ...rest] = greenPieces(cells, 1);
    expect([rest.length, one.length]).toEqual([0, 2]);
    expect(size(one[0])).toBeGreaterThan(800); // rohy se zaoblí
    expect(size(one[1])).toBeGreaterThan(80); expect(size(one[1])).toBeLessThan(125);
    const xs = one[0].filter((_: number, i: number) => i % 2 === 0), ys = one[0].filter((_: number, i: number) => i % 2);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([100, 130, 170, 200]); // y nahoru jako v S-JTSK
    expect(greenPieces(cells.slice(0, 8), 1)).toEqual([]);
  });

  it('ze snímku určí trávník, dlažbu i kus zeleně, stavbu a stín vynechá', () => {
    // 500 bodů na 500 m, řádek 0 je nahoře (y = 500)
    writeFileSync(`${dir}/0_0.png`, png(500, (x, y) => {
      const up = 500 - y;
      if (x < 30 && up <= 30) return x < 10 ? SHADOW : GRASS;                  // dvůr A: třetina ve stínu, zbytek tráva
      if (x >= 100 && x < 130 && up <= 30) return x < 112 ? GRASS : PAVING;    // dvůr C: tráva jen vlevo
      return x >= 200 && x < 220 && up <= 20 ? GRASS : PAVING;                 // zelená střecha stavby na dvoře D
    }));
    expect(readPng(png(5, (x, y) => [x * 40, y * 40, x * y])).q.slice(36, 39)).toEqual(Uint8Array.from([80, 80, 4]));
    const parcel = (x: number, more = {}) => ({ d: 13, rings: [box(x, 0, x + 30, 30)], ...more });
    const list = [parcel(0), parcel(50), parcel(100), parcel(200), parcel(300, { d: 14, use: 17 })] as { court?: string }[];
    const pieces = measureCourts(list, [[box(200, 0, 220, 20)]], dir);
    expect(list.map((p) => p.court)).toEqual(['lawn', 'paved', 'mixed', 'paved', undefined]);
    expect(pieces.length).toBe(1);
    expect(Math.abs(size(pieces[0][0]) - 360)).toBeLessThan(60); // 12 × 30 m, rohy se zaoblí
  });

  it('zařadí je do dat: společné dvory se spojí, dvorky zůstanou samostatné, zeleň leží až nad dlažbou', () => {
    const court = (x: number, kind: string, more = {}) => ({ d: 13, court: kind, rings: [box(x, 0, x + 20, 20)], ...more });
    const out = classify([court(0, 'paved'), court(20, 'mixed'), court(60, 'lawn'), court(100, 'lawn', { yard: 50 }), court(140, 'mixed', { yard: 50 }), court(180, 'x')].map((p) => p.court === 'x' ? { ...p, court: undefined, yard: 50 } : p), [[box(22, 2, 32, 12)]]);
    expect(out.map((g: { kind: number }) => g.kind)).toEqual([4, 5, 1, 3, 2, 2]);
    expect(size(out[3].rings[0])).toBe(800);
    expect(toTiles([{ ...out[3], rings: [[0.13, 0.13, 20.4, 0, 20, 20.26]] }]).get('0,0')[0].rings[0]).toEqual([0, 0, 205, 0, 200, 205]); // po půl metru
  });

  it('společný dvůr nemá plot, cestičku ani záhony', () => {
    const g = { k: 'court' as const, seed: 0, p: Float32Array.from(box(0, 0, 20, 20)), holes: [], edges: [Uint8Array.from([0, 1, 2, 3])] };
    expect(gardenSurface(g)).toMatchObject({ paved: 'paving', beds: [], terraces: [] });
    expect([gardenPath(g), gardenFences([g], { buildings: [], roads: [], mapped: [] }).length]).toEqual([null, 0]);
  });
});
