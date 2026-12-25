import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { crown, lawn, walkQuads, type Rampart, type XZ } from '../../src/world/rampart';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { TOWERS } from '../../src/world/landmarkRules';
import { LEO_RAMPARTS, LEO_WALKS, RAMPART_WALKS, TAB, TAB_RAMPARTS, TAB_WALKS, onGateRampart } from '../../src/world/vysehradGatesPlan';
import { readRiver } from '../../tools/lib/river-files.mjs';

describe('hradby u vyšehradských bran', () => {
  const list: [string, Rampart[]][] = [['Leopoldova', LEO_RAMPARTS], ['Táborská', TAB_RAMPARTS]];
  it.each(list)('%s: výšky odpovídají vrcholům a tráva míří vzhůru', (_, all) => {
    for (const r of all) {
      expect(r.top).toHaveLength(r.line.length); expect(r.end).toHaveLength(r.line.length);
      for (const q of lawn(r)) { const [ax, , az, bx, , bz, cx, , cz] = q; expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(0); }
    }
  });
  it('po náspu se chodí, průjezd a průchod pod ním zůstávají volné', () => {
    const leo = crown(LEO_RAMPARTS), tab = crown(TAB_RAMPARTS);
    expect(leo(-2, 25, 6)).toBeGreaterThan(5); expect(leo(0, 0, 0)).toBeUndefined();
    expect(tab(8, TAB.bastion.door.z, 0)).toBeUndefined(); expect(tab(8, TAB.bastion.door.z, 6)).toBeGreaterThan(5);
    expect(tab(0, 0, 20)).toBeUndefined();
  });
  it('na hradbě se nesází, v průjezdu a dál v pevnosti ano', () => {
    const at = (x: number, z: number): [number, number] => [30.09 + x * Math.cos(0.7) - z * Math.sin(0.7), 2707.23 + x * Math.sin(0.7) + z * Math.cos(0.7)];
    expect(onGateRampart(...at(-1, 25))).toBe(true); expect(onGateRampart(...at(-30, 25))).toBe(false); expect(onGateRampart(0, 0)).toBe(false);
  });

  // Pěšiny z dlaždic proti náspům: chodec se drží terénu, jen cesty z RAMPART_WALKS jdou po trávě (Pedestrians.groundY).
  const read = (f: string) => readFileSync(`public/data/${f}`);
  const world = decodeBase(read('world/base.bin')), terrain = new Terrain(decodeTerrain(read('terrain.bin')), world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const roads = [-1, 0, 1].flatMap((x) => [4, 5, 6].flatMap((z) => decodeTile(read(`world/${tileFile(x, z)}`)).roads));
  it.each([['leopoldGate', LEO_RAMPARTS, LEO_WALKS], ['taborGate', TAB_RAMPARTS, TAB_WALKS]] as [string, Rampart[], XZ[][]][])('%s: pěšiny OSM nevedou pod trávou ani skrz zeď', (key, list, walks) => {
    const t = TOWERS.find((s) => s.key === key)!, C = Math.cos(t.a), S = Math.sin(t.a), grass = crown(list), onLawn = new Set<number>(), wrong: string[] = [];
    const mouths = roads.filter((r) => r.bp).flatMap((r) => [r.p.slice(0, 2), r.p.slice(-2)]); // ústí průchodu ve zdi
    const side = (a: XZ, b: XZ, p: XZ) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    for (const r of roads) {
      if (r.bp || !r.p.some((_, i) => i % 2 === 0 && Math.hypot(r.p[i] - t.c[0], r.p[i + 1] - t.c[1]) < 160)) continue; // průchod v baště vede pod náspem
      let prev: { p: XZ; y: number } | null = null;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]) / 0.5));
        for (let j = 0; j <= n; j++) {
          const X = r.p[i] + (r.p[i + 2] - r.p[i]) * j / n, Z = r.p[i + 1] + (r.p[i + 3] - r.p[i + 1]) * j / n, dx = X - t.c[0], dz = Z - t.c[1], p: XZ = [dx * C + dz * S, dz * C - dx * S];
          if (Math.abs(dx) > 125 || Math.abs(dz) > 125) { prev = null; continue; }
          const ground = terrain.heightAt(X, Z) - t.datum!, lawnAt = grass(...p, Infinity), y = RAMPART_WALKS.has(r.id) ? Math.max(ground, lawnAt ?? -Infinity) : Math.max(ground, grass(...p, ground + 0.5) ?? -Infinity);
          const bad = (what: string) => wrong.push(`${r.id} v rámci ${p.map((v) => v.toFixed(1))}: ${what}`);
          if (lawnAt !== undefined && lawnAt > ground) { onLawn.add(r.id); if (y < lawnAt - 0.05) bad(`${(lawnAt - y).toFixed(2)} m pod trávou`); }
          if (prev && (lawnAt !== undefined || onLawn.has(r.id)) && Math.abs(y - prev.y) > 0.6) bad(`schod ${(y - prev.y).toFixed(2)} m`);
          if (prev && !mouths.some((m) => Math.hypot(X - m[0], Z - m[1]) < 1.5)) for (const w of list) for (let e = 1; e < w.line.length; e++) {
            const a = w.line[e - 1], b = w.line[e];
            if (side(a, b, prev.p) * side(a, b, p) < 0 && side(prev.p, p, a) * side(prev.p, p, b) < 0) bad('skrz zeď');
          }
          prev = { p, y };
        }
      }
    }
    expect(wrong).toEqual([]);
    expect([...onLawn].some((id) => RAMPART_WALKS.has(id))).toBe(true);
    // viditelná pěšina leží na trávě a míří vzhůru
    const path = walkQuads(list, walks), at = crown(list);
    expect(path.length).toBeGreaterThan(20);
    for (const q of path) for (let i = 0; i < 12; i += 3) expect(q[i + 1] - at(q[i], q[i + 2], Infinity)!).toBeCloseTo(0.05, 2);
    for (const [ax, , az, bx, , bz, cx, , cz] of path) expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(-1e-6);
  });
});
