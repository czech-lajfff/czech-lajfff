import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { Terrain } from '../../src/world/Terrain';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walker } from '../lib/bridgeWalk';
import { seifertovaAlong, seifertovaOutline, seifertovaRails, seifertovaTracks } from '../../src/world/seifertovaViaduct';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);
const collision = new Collision(terrain, bridges, [], [], []);
const roads = decodeTile(read('world/t_2_0.bin')).roads;
const points = (id: number) => {
  const p = Array.from(roads.find((r) => r.id === id)!.p);
  return Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
};
const chain = (...parts: number[][][]) => parts.flatMap((p, i) => (i ? p.slice(1) : p)).flat();
const bridge = [points(1352713606), points(279818078), points(1352713607), points(905947850)];
const south = points(30761377);
const routes = {
  'cyklostezka': chain(south, ...bridge),
  // Boční pěšina se připojuje zboku po rampě.
  'pěšina': chain(points(1164779069).reverse(), points(1091989415), [[1252, 199.5], [1254.2, 195.4]], ...bridge),
};

it('deska svazku nad Seifertovou nepřesahuje za parapet nájezdu do stezky', () => {
  const outline = seifertovaOutline([...base.bridgeRails.filter((r) => seifertovaRails.has(r.id)), ...seifertovaTracks]);
  const edgeAt = (s: number) => {
    const k = outline.findIndex((r) => r[0] >= s);
    const [s0, , a] = outline[k - 1], [s1, , b] = outline[k];
    return a + (b - a) * (s - s0) / (s1 - s0);
  };
  const { deckGuards } = bridges as unknown as { deckGuards: { ax: number; az: number; base: number }[] };
  // krajní (k desce bližší) parapet stezky v úseku, kde deska sahá do výšky nájezdu
  const guards = deckGuards.map((g) => ({ at: seifertovaAlong(g.ax, g.az), base: g.base }))
    .filter(({ at: [s, o], base: y }) => y > 24 && s > -27.2 && s < -16 && o > 22 && o < 27.8);
  expect(guards.length).toBeGreaterThan(2);
  for (const { at: [s, o] } of guards) expect(edgeAt(s), `s ${s.toFixed(1)}`).toBeLessThanOrEqual(o + .1);
});

for (const [name, p] of Object.entries(routes)) for (const dir of [1, -1]) {
  const line = new Polyline(dir > 0 ? p : Array.from({ length: p.length / 2 }, (_, i) => p.slice(p.length - 2 - 2 * i, p.length - 2 * i)).flat());

  // Kolo nemá vlastní chůzi: drží výšku podle podlahy pod sebou a zábradlí ani opěra mu nesmí stát v cestě.
  it(`${name} ${dir}: kolo projede celý most bez skoku a bez překážky`, () => {
    let [x, z] = line.sample(0), y = collision.groundAt(x, z).y, jump = 0;
    const blocked: string[] = [];
    for (let s = .1; s <= line.length; s += .1) {
      [x, z] = line.sample(s);
      const next = collision.groundAt(x, z, y + .3).y;
      jump = Math.max(jump, Math.abs(next - y));
      y = next;
      if (collision.resolve(x, z, .3, y + .2, 1.5).hit) blocked.push(`${x.toFixed(1)},${z.toFixed(1)}`);
    }
    expect(jump).toBeLessThanOrEqual(.1);
    expect(blocked).toEqual([]);
  });

  it(`${name} ${dir}: postava přejde celý most souvislou chůzí`, () => {
    const player = walker(collision);
    const [sx, sz, h] = line.sample(0);
    player.spawn(sx, sz, h, collision.groundAt(sx, sz).y);
    let s = 0, y = player.pos.y, jump = 0, slow = 0;
    while (s < line.length - .2 && slow < 100) {
      const [x, z] = line.sample(Math.min(line.length, s + .5));
      player.update(.05, Math.atan2(x - player.pos.x, z - player.pos.z));
      const at = line.project(player.pos.x, player.pos.z);
      if (at.s > s + .01) { s = at.s; slow = 0; } else slow++;
      jump = Math.max(jump, Math.abs(player.pos.y - y));
      y = player.pos.y;
    }
    expect(s, `${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)}`).toBeGreaterThan(line.length - .5);
    expect(jump).toBeLessThanOrEqual(.1);
    expect(y).toBeLessThan(collision.groundAt(player.pos.x, player.pos.z).y + .1);
  });
}
