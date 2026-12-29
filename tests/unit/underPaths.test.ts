// Pěšina pod smíchovským koncem Jiráskova mostu: chodec projde po zemi a na desku ho nevynese.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Player } from '../../src/player/Player';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { onUnderPath } from '../../src/world/underPaths';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
let terrain: Terrain, collision: Collision, bridges: Bridges, ways: { id: number; p: ArrayLike<number> }[];
beforeAll(() => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base); levelStreetGround(grid);
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  bridges = new Bridges(base, terrain);
  collision = new Collision(terrain, bridges, [], []);
  ways = base.bridges;
});

/** chůze s klávesou vpřed od `from` k `to`; vrací největší výšku nad terénem a zbývající vzdálenost */
function walk(from: readonly [number, number], to: readonly [number, number]): { above: number; left: number } {
  const player = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false,
    pressed: () => false, takeEdges: () => [] } as never, collision);
  player.spawn(from[0], from[1], 0, terrain.heightAt(from[0], from[1]) + 0.1);
  let above = 0, left = Infinity;
  for (let k = 0; k < 4000 && left > 1; k++) {
    player.update(1 / 60, Math.atan2(to[0] - from[0], to[1] - from[1]));
    above = Math.max(above, player.pos.y - terrain.heightAt(player.pos.x, player.pos.z));
    left = Math.hypot(player.pos.x - to[0], player.pos.z - to[1]);
  }
  return { above, left };
}

const cases = [
  ['pěšina pod Jiráskovým mostem (983836364)', [-885.5, 1321], [-865.6, 1384.5]],
  ['pěšina pod sjezdem z Barrandovského mostu (1256320418)', [-1080, 5266], [-1054.3, 5218.9]],
] as const;

for (const [name, a, b] of cases) describe(name, () => {
  for (const [side, from, to] of [['tam', a, b], ['zpět', b, a]] as const) {
    it(`projde po zemi ${side}`, () => {
      const { above, left } = walk(from, to);
      expect(left).toBeLessThanOrEqual(1);
      expect(above).toBeLessThan(0.5);
    });
  }
});

describe('sjezd 4087937 z Barrandovského mostu', () => {
  // od vzdáleného konce k uzlu na mostě a zpět, bez skoku nahoru i dolů
  const node = [-1062.2, 5272.3] as const, far = [-1061.4, 5222.6] as const;
  for (const [side, from, to] of [['nahoru k mostu', far, node], ['od mostu', node, far]] as const) {
    it(`projde ${side}`, () => {
      let y = collision.groundAt(from[0], from[1], 1e9).y;
      for (let s = 0.25; s <= 49; s += 0.25) {
        const t = s / Math.hypot(to[0] - from[0], to[1] - from[1]);
        const next = collision.groundAt(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, y).y;
        expect(Math.abs(next - y), `v ${s} m`).toBeLessThan(0.45);
        y = next;
      }
      expect(y).toBeGreaterThan(8.5);
    });
  }
});

describe('kdo na pěšinu přijde po desce, nepropadne', () => {
  it('po všech mostních úsecích, které koridory pěšin protínají', () => {
    let walked = 0;
    for (const way of ways) {
      const pts = Array.from({ length: way.p.length / 2 }, (_, i) => [way.p[2 * i], way.p[2 * i + 1]] as const);
      const crosses = pts.slice(1).some(([x, z], i) => Array.from({ length: 41 }, (_, k) => k / 40)
        .some((t) => onUnderPath(pts[i][0] + (x - pts[i][0]) * t, pts[i][1] + (z - pts[i][1]) * t)));
      if (!crosses) continue;
      for (const line of [pts, [...pts].reverse()]) {
        const from = line[0];
        // jen úseky, kde se začíná na desce mimo pěšinu
        const start = bridges.deckAt(from[0], from[1]);
        if (start === null || onUnderPath(from[0], from[1])) continue;
        const player = new Player({ axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false,
          pressed: () => false, takeEdges: () => [] } as never, collision);
        player.spawn(from[0], from[1], 0, start);
        let next = 1;
        for (let k = 0; k < 6000 && next < line.length; k++) {
          const [tx, tz] = line[next];
          if (Math.hypot(player.pos.x - tx, player.pos.z - tz) < 0.6) { next++; continue; }
          player.update(1 / 60, Math.atan2(tx - player.pos.x, tz - player.pos.z));
          // pravidlo se na něj nikdy nevztáhne, chodí tedy stejně jako bez pěšin
          expect((player as unknown as { underDeck?: boolean }).underDeck, `úsek ${way.id} u ${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)}`).not.toBe(true);
        }
        walked++;
      }
    }
    expect(walked).toBeGreaterThan(4);
  });
});

describe('přesun mimo chůzi (prkno, kolo)', () => {
  it('kdo na pěšině nasedl na zemi a sesedl na desce, nepropadne', () => {
    const player = new Player({ axis: () => 0, isDown: () => false, pressed: () => false, takeEdges: () => [] } as never, collision);
    player.spawn(-885.5, 1321, 0, terrain.heightAt(-885.5, 1321) + 0.1);
    player.update(1 / 60, 0);
    const on = [-871, 1366] as const;
    const deck = bridges.deckAt(on[0], on[1])!;
    expect(onUnderPath(on[0], on[1])).toBe(true);
    player.pos.set(on[0], deck, on[1]);
    for (let k = 0; k < 30; k++) player.update(1 / 60, 0);
    expect(player.pos.y).toBeCloseTo(deck, 1);
  });
});
