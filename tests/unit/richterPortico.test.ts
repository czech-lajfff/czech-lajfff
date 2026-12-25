import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { buildingStyle, buildTileGeometry } from '../../src/world/buildingGeometry';
import { PASSAGE_DEPTH, PORTAL_SIDE, PORTAL_STONE } from '../../src/world/passageShape';
import { INDOOR_FLOOR } from '../../src/world/passageFloor';
import { atRichterPortico, RICHTER_PORTICO } from '../../src/world/richterPortico';

const list = decodeTile(new Uint8Array(readFileSync('public/data/world/t_-1_0.bin')).buffer).buildings as BuildingRec[];
const recs = RICHTER_PORTICO.map((id) => list.find((b) => b.id === id)!), place = (rec: BuildingRec) => ({ rec, base: 6, top: 6 + rec.h });
const g = buildTileGeometry([place(recs[0])], () => false)!;

it('oba pilíře z OSM nahradí jediný model portiku a sloupy stojí v jejich obrysu', () => {
  expect(buildTileGeometry([place(recs[1])], () => false)?.index.length ?? 0).toBe(0);
  expect(g.index.length / 3).toBeGreaterThan(1000);
  expect(g.index.length / 3).toBeLessThan(3100);
  const P = g.position;
  let high = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    high = Math.max(high, P[i + 1]);
    // nízko při zemi nesmí nic zasahovat do průchodu mezi pilíři
    if (P[i + 1] > 6.4) continue;
    const near = Math.min(...recs.flatMap((r) => Array.from({ length: r.p.length / 2 }, (_, k) => Math.hypot(P[i] - r.p[2 * k], P[i + 2] - r.p[2 * k + 1]))));
    const wall = Math.abs((P[i] + 105.9) * 0.332 + (P[i + 2] - 117.3) * 0.943);
    expect(near < 1.1 || wall < 0.45).toBe(true);
  }
  expect(high).toBeCloseTo(6 + 5.34, 2);
});

it('líce trojúhelníků souhlasí s normálami a nikde nejsou okna obytného domu', () => {
  const P = g.position, N = g.normal;
  for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k] * 3), u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    expect(n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2]).toBeGreaterThan(-1e-5);
  }
  // kov a sklo nula, kámen natočení k boku; značka průchodu bez oken platí do 0,5
  for (let i = 2; i < g.extra.length; i += 4) { expect(g.extra[i]).toBeGreaterThanOrEqual(0); expect(g.extra[i]).toBeLessThanOrEqual(g.extra[i + 1] ? PORTAL_SIDE + 1e-6 : 0); }
});

it('obloukem vede volný průchod a z obou stran je kolem něj zeď', () => {
  const P = g.position, mid = [-108.6, 118.25], u = [-0.943, 0.332], n = [-0.332, -0.943], sides = [0, 0];
  for (let i = 0; i < g.index.length; i += 3) {
    const v = [0, 1, 2].map((k) => g.index[i + k]), s = v.map((k) => (P[k * 3] - mid[0]) * u[0] + (P[k * 3 + 2] - mid[1]) * u[1]);
    // do výšky 1,8 m nesmí žádný trojúhelník zasáhnout do světlé šířky 2,4 m
    if (Math.min(...v.map((k) => P[k * 3 + 1])) < 7.8) expect(Math.max(...s) < -1.2 || Math.min(...s) > 1.2).toBe(true);
    const facing = g.normal[v[0] * 3] * n[0] + g.normal[v[0] * 3 + 2] * n[1];
    if (Math.abs(facing) > 0.99) sides[facing > 0 ? 0 : 1]++;
  }
  expect(sides[0]).toBeGreaterThan(100);
  expect(sides[1]).toBeGreaterThan(16);
});

it('místo portiku je zapovězené pro vývěsky, vedle a naproti nikoli', () => {
  const at = (s: number, d: number) => atRichterPortico(-108.6 - 0.943 * s - 0.332 * d, 118.25 + 0.332 * s - 0.943 * d);
  expect([at(0, 0.1), at(3, 0.6), at(-3, 1.2)]).toEqual([true, true, true]);
  expect([at(3.4, 0.1), at(-3.4, 0.1), at(0, 3)]).toEqual([false, false, false]);
});

it('Richtrův dům má v obou obrysech stejnou šedobílou omítku', () => {
  expect([2437983, 445462651].map((id) => buildingStyle(list.find((b) => b.id === id)!).facade)).toEqual(['#d9dad6', '#d9dad6']);
});

it('kámen má v Ultra vlastní značku mezi omítkou Hradu a průjezdy domů, kov zůstane bez struktury', () => {
  const codes = Array.from({ length: g.extra.length / 4 }, (_, i) => g.extra[i * 4 + 3]);
  const kind = (from: number) => codes.filter((c) => c > from - 1 && c < from + 8).length; // patka sahá pod dlažbu, portál je nižší než 8 m
  expect(kind(PORTAL_STONE.plain)).toBeGreaterThan(1000);
  expect(kind(PORTAL_STONE.ashlar)).toBeGreaterThan(30);
  const metal = codes.filter((c) => c === 0).length;
  expect(metal).toBeGreaterThan(100);
  expect(kind(PORTAL_STONE.plain) + kind(PORTAL_STONE.ashlar) + metal).toBe(codes.length);
  for (const c of codes) if (c) { expect(c).toBeGreaterThan(PASSAGE_DEPTH / 2); expect(c).toBeLessThan(PASSAGE_DEPTH - 1); }
});

it('vodorovný kámen portálu není podlaha Hradu: nedostane žulovou dlažbu ani noční přisvícení a v zimě na něm leží sníh', () => {
  const [low, high] = [/vWal\.z > ([\d.]+)/, /vWal\.z < ([\d.]+)/].map((r) => Number(r.exec(INDOOR_FLOOR)?.[1]));
  expect(low).toBeLessThan(1); // dlažba Hradu má 1
  expect(high).toBe(PASSAGE_DEPTH / 2);
  let flat = 0;
  for (let i = 0; i < g.extra.length / 4; i++) if (g.normal[i * 3 + 1] > 0.7) { flat++; const c = g.extra[i * 4 + 3]; expect(c > low && c < high).toBe(false); }
  expect(flat).toBeGreaterThan(50);
});
