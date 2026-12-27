import { inStages } from '../lib/inStages';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { DRAFT, HULLS, hullDepth, keepAfloat } from '../../src/vehicles/shoreDepth';
import { depthOffWeirs, weirInset, WEIR_ABOVE, WEIR_BELOW } from '../../src/vehicles/weirStop';
import { weirFlow } from '../../src/world/Environment';
import { lockSites } from '../../src/world/lockSites';
import { LockWater } from '../../src/world/lockWater';
import { cutSegments, RiverMask, weirEdges, weirGeometry, weirLines, weirRun } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';

const base = decodeBase(readFileSync('public/data/world/base.bin')), river = new RiverMask(base.water, readRiver(), base.bbox);
const sites = lockSites(river);
river.lockLevelAt = new LockWater(sites).levelAt;
const edges = weirEdges(river), depth = depthOffWeirs(river, () => 3);

describe('loď u jezu', () => {
  inStages('zastaví s celým trupem před hranou i pod přepadem u každého jezu a dá se vycouvat', 4, function* () {
    let n = 0;
    for (let part = 0; part < 4; part++) {
      if (part) yield;
      for (const e of edges.filter((_, i) => i % 4 === part)) {
        const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
        if (len < 8) continue;
        const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2, past = (x: number, z: number) => (x - mx) * e.nx + (z - mz) * e.nz;
        for (const [kind, hull] of Object.entries(HULLS)) for (const side of [-1, 1]) {
          const heading = Math.atan2(-side * e.nx, -side * e.nz), start = side < 0 ? -9 : weirRun(e.drop) + 10;
          let at = { x: mx + e.nx * start, z: mz + e.nz * start, heading };
          if (hullDepth(depth, at, hull) < DRAFT) continue; // na lomu jezu začíná pás sousední úsečky
          const go = (way: number, steps: number) => { for (let i = 0; i < steps; i++) at = keepAfloat(depth, at, { x: at.x + Math.sin(heading) * 0.1 * way, z: at.z + Math.cos(heading) * 0.1 * way, heading }, hull); };
          go(1, 150);
          const bow = past(at.x + Math.sin(heading) * hull.fore, at.z + Math.cos(heading) * hull.fore), name = `${kind} ${side} ${mx.toFixed(0)},${mz.toFixed(0)}`;
          if (side < 0) expect(bow, name).toBeLessThanOrEqual(-WEIR_ABOVE + 1e-6); else expect(bow, name).toBeGreaterThanOrEqual(weirRun(e.drop) + WEIR_BELOW - 1e-6);
          const stop = past(at.x, at.z);
          go(-1, 60);
          expect(Math.abs(past(at.x, at.z)), name).toBeGreaterThan(Math.abs(stop) + 5);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(60);
  });

  it('u mlýna na Čertovce zůstane veslice pod přepadem na dolní hladině', () => {
    let at = { x: -979, z: 134, heading: 0 };
    for (let i = 0; i < 900; i++) at = keepAfloat(depth, at, { ...at, z: at.z + 0.03 }, HULLS.rowboat);
    expect(at.z).toBeGreaterThan(140);
    expect(at.z + HULLS.rowboat.fore).toBeLessThan(147 - weirRun(1.15) - WEIR_BELOW + 0.05);
  });

  describe('komorou propluje člun i veslice v týchž drahách jako bez pásu', () => {
    const wet = (x: number, z: number): number => (river.isWater(x, z) ? 3 : -1), banded = depthOffWeirs(river, wet);
    it.each(sites.map((site, i) => ({ site, i })))('komora $i', ({ site }) => {
      for (const kind of ['boat', 'rowboat']) for (const gate of [site.upper, site.lower]) {
        const [[ax, az], [bx, bz]] = gate, len = Math.hypot(bx - ax, bz - az), nx = (az - bz) / len, nz = (bx - ax) / len;
        const lanes = (d: typeof wet) => [-1, 1].flatMap((way) => Array.from({ length: 11 }, (_, k) => {
          const t = (k + 0.5) / 11, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          let at = { x: x - nx * 14 * way, z: z - nz * 14 * way, heading: Math.atan2(nx * way, nz * way) };
          for (let i = 0; i < 280; i++) at = keepAfloat(d, at, { ...at, x: at.x + nx * 0.1 * way, z: at.z + nz * 0.1 * way }, HULLS[kind]);
          return ((at.x - x) * nx + (at.z - z) * nz) * way > 10;
        }));
        const free = lanes(wet);
        expect(lanes(banded), `${site.kind} ${kind}`).toEqual(free);
        expect(free.filter(Boolean).length, `${site.kind} ${kind}`).toBeGreaterThan(0);
      }
    });
  });

  it('první dotaz za povodně pás natrvalo nezruší', () => {
    const usual = river.levels.slice(), late = depthOffWeirs(river, () => 3);
    river.levels.fill(5);
    const flooded = depthOffWeirs(river, () => 3);
    expect(flooded(-979, 146)).toBe(3);
    river.levels.set(usual);
    expect(flooded(-979, 146)).toBe(late(-979, 146));
    expect(flooded(-979, 146)).toBeLessThan(DRAFT);
  });

  it('přepad lomeného jezu je jedna souvislá plocha bez klínů a křížení', () => {
    const w = weirGeometry(river), segs = cutSegments(river.cuts), P = (i: number) => [w[i * 4], w[i * 4 + 2]];
    const cross = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const away = (x: number, z: number) => Math.min(...segs.map(([ax, az, bx, bz]) => {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - ax - dx * t, z - az - dz * t);
    }));
    const quads: { q: number[][]; f: number }[] = [];
    for (let i = 0; i < w.length / 4; i += 6) {
      if (w[i * 4 + 3] < 0) continue;
      const q = [P(i), P(i + 1), P(i + 2), P(i + 5)];
      quads.push({ q, f: w[i * 4 + 3] });
      // žádný dílek se u lomu nepřeklopí a koruna leží na dělení hladiny
      expect(cross(q[0], q[1], q[2]) * cross(q[0], q[2], q[3]), `${q[0]}`).toBeGreaterThan(0);
      if (w[i * 4 + 3] === 1) expect(away(...q[0] as [number, number]), `${q[0]}`).toBeLessThan(0.3);
    }
    const hit = (a: number[], b: number[], c: number[], d: number[]) => cross(a, b, c) * cross(a, b, d) < -1e-3 && cross(c, d, a) * cross(c, d, b) < -1e-3;
    for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) {
      const a = quads[i], b = quads[j];
      if (a.f !== 1 || b.f !== 1 || Math.hypot(a.q[0][0] - b.q[0][0], a.q[0][1] - b.q[0][1]) > 15) continue;
      for (let k = 0; k < 4; k++) for (let m = 0; m < 4; m++) expect(hit(a.q[k], a.q[(k + 1) % 4], b.q[m], b.q[(m + 1) % 4]), `${a.q[0]} × ${b.q[0]}`).toBe(false);
    }
    // tři řezy v Troji i oba jezy v centru s propustí tvoří po jedné čáře
    const lines = weirLines(river.cuts), count = (name: string) => lines.filter((l) => l.name === name).length;
    expect(count('jez Troja')).toBe(1);
    expect(count('Šítkovský jez')).toBe(1);
    expect(count('Staroměstský jez')).toBe(1);
  });

  it('pěna jezu má v celém trojúhelníku jeden směr a prameny se nezhustí', () => {
    const names: string[] = [], w = weirGeometry(river, undefined, names), pos = Array.from({ length: names.length * 3 }, (_, i) => w[Math.floor(i / 3) * 4 + i % 3]);
    const flow = new Float32Array(names.length * 3);
    weirFlow(pos, 0, names, flow);
    const across = (i: number) => pos[i * 3 + 2] * flow[i * 3 + 1] - pos[i * 3] * flow[i * 3 + 2];
    let steep = 0;
    for (let i = 0; i < names.length; i += 3) for (const [a, b] of [[i, i + 1], [i + 1, i + 2], [i, i + 2]]) {
      const far = Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 2] - pos[b * 3 + 2]);
      steep = Math.max(steep, Math.abs(across(a) - across(b)) - far, Math.abs(flow[a * 3] - flow[b * 3]) - far);
    }
    expect(steep).toBeLessThan(0.01);
  });

  it('komory zůstanou volné a jez zatopený povodní loď nezastaví', () => {
    for (const c of river.cuts) if (c.kind === 'lock') for (let i = 0; i < c.p.length; i += 2) expect(weirInset(edges, river.levels, c.p[i], c.p[i + 1]), `${c.name} ${c.p[i]}`).toBe(0);
    expect(weirInset(edges, river.levels, -979, 146)).toBeGreaterThan(0);
    expect(weirInset(edges, river.levels.map(() => 5), -979, 146)).toBe(0);
  });
});
