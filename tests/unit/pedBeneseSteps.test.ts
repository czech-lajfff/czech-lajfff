// Odhadnuté chodníky u předmostí na nábřeží E. Beneše, kde výška skákala, se nestaví (skutečné silnice z dlaždic).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { pedRig } from './support/pedRig';

interface Path { pts: ArrayLike<number>; side: number }
interface Source { road?: { id: number } }

it('přes ústí křižovatky a zářez u mostu odhadnutý chodník nevede, na druhé straně ulice zůstává', () => {
  const { inner } = pedRig(0, -800);
  const self = inner as unknown as { addChunk(k: string, r: unknown, a: unknown[]): void; build(s: Source): Path[]; sources: { add(k: string, s: Source, ...b: number[]): void } };
  const sources: Source[] = [], add = self.sources.add.bind(self.sources);
  self.sources.add = (k, s, ...b) => { sources.push(s); add(k, s, ...b); };
  for (const key of ['0_-2', '-1_-2']) self.addChunk(key.replace('_', ','), decodeTile(readFileSync(`public/data/world/t_${key}.bin`)).roads, []);
  const paths = (id: number, side: number) => sources.filter((s) => s.road?.id === id).flatMap((s) => self.build(s)).filter((p) => p.side === side);
  const points = (list: Path[]) => list.flatMap((p) => Array.from({ length: p.pts.length / 2 }, (_, i) => [p.pts[i * 2], p.pts[i * 2 + 1]]));
  for (const id of [904256663, 4086164]) {
    expect(sources.some((s) => s.road?.id === id), String(id)).toBe(true);
    expect(paths(id, 1), String(id)).toHaveLength(0);
  }
  const north = points(paths(115721672, 1));
  expect(north.length).toBeGreaterThan(4);
  // ani úsečka trasy nepřeklene zářez
  for (const p of paths(115721672, 1)) for (let i = 0; i + 3 < p.pts.length; i += 2) {
    const [a, b] = [p.pts[i], p.pts[i + 2]];
    expect(Math.min(a, b) < -412 && Math.max(a, b) > -405 && p.pts[i + 1] < -685 && p.pts[i + 1] > -698, `úsek ${a}…${b}`).toBe(false);
  }
  expect(north.filter(([x, z]) => x > -412 && x < -405 && z > -698 && z < -685)).toEqual([]);
  expect(paths(115721672, -1).length).toBeGreaterThan(0);
});

it('u Štefánikova mostu nevede odhadnutý chodník přes portál tunelu ani na začátek rampy', () => {
  const { inner } = pedRig(350, -870);
  const self = inner as unknown as { addChunk(k: string, r: unknown, a: unknown[]): void; build(s: Source): Path[]; sources: { add(k: string, s: Source, ...b: number[]): void } };
  const sources: Source[] = [], add = self.sources.add.bind(self.sources);
  self.sources.add = (k, s, ...b) => { sources.push(s); add(k, s, ...b); };
  self.addChunk('0,-2', decodeTile(readFileSync('public/data/world/t_0_-2.bin')).roads, []);
  const paths = (id: number) => sources.filter((s) => s.road?.id === id).flatMap((s) => self.build(s)).filter((p) => p.side === 1);
  expect(sources.some((s) => s.road?.id === 905438641)).toBe(true);
  expect(paths(905438641)).toHaveLength(0);
  const ramp = paths(22897804);
  expect(ramp.length).toBeGreaterThan(0);
  for (const p of ramp) for (let i = 0; i < p.pts.length; i += 2) expect(p.pts[i] > 345 && p.pts[i] < 350, `x ${p.pts[i]}`).toBe(false);
});

it('po hraně zdi nad nábřežím u cesty 1215035748 chodník nevede, severní strana zůstává', () => {
  const { inner } = pedRig(215, -842);
  const self = inner as unknown as { addChunk(k: string, r: unknown, a: unknown[]): void; build(s: Source): Path[]; sources: { add(k: string, s: Source, ...b: number[]): void } };
  const sources: Source[] = [], add = self.sources.add.bind(self.sources);
  self.sources.add = (k, s, ...b) => { sources.push(s); add(k, s, ...b); };
  self.addChunk('0,-2', decodeTile(readFileSync('public/data/world/t_0_-2.bin')).roads, []);
  const paths = (side: number) => sources.filter((s) => s.road?.id === 1215035748).flatMap((s) => self.build(s)).filter((p) => p.side === side);
  expect(sources.some((s) => s.road?.id === 1215035748)).toBe(true);
  expect(paths(1)).toHaveLength(0);
  expect(paths(-1).length).toBeGreaterThan(0);
});

it('ani ostatní odhadnuté chodníky u téže zdi nevedou přes její hranu', () => {
  const { inner } = pedRig(205, -840);
  const self = inner as unknown as { addChunk(k: string, r: unknown, a: unknown[]): void; build(s: Source): Path[]; sources: { add(k: string, s: Source, ...b: number[]): void } };
  const sources: Source[] = [], add = self.sources.add.bind(self.sources);
  self.sources.add = (k, s, ...b) => { sources.push(s); add(k, s, ...b); };
  self.addChunk('0,-2', decodeTile(readFileSync('public/data/world/t_0_-2.bin')).roads, []);
  for (const [id, side, cx, cz] of [[4086163, 1, 194.8, -831.2], [4086163, 1, 233, -853.8], [1330732406, 1, 229.4, -845.1], [1330732406, -1, 232.8, -854.8], [52953332, 1, 175.7, -820.8]]) {
    const paths = sources.filter((s) => s.road?.id === id).flatMap((s) => self.build(s)).filter((p) => p.side === side);
    expect(sources.some((s) => s.road?.id === id), String(id)).toBe(true);
    // trasa se tam přeruší: žádná úsečka nevede do 1 m od hrany
    for (const p of paths) for (let i = 0; i + 3 < p.pts.length; i += 2) {
      const [ax, az, bx, bz] = [p.pts[i], p.pts[i + 1], p.pts[i + 2], p.pts[i + 3]], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / (dx * dx + dz * dz || 1)));
      expect(Math.hypot(cx - ax - t * dx, cz - az - t * dz), `${id} u ${cx}; ${cz}`).toBeGreaterThan(1);
    }
  }
});
