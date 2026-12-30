import { Player } from '../../src/player/Player';
import { beforeAll, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { prepareDeckDrive, type DeckDrive } from '../lib/deckDrive';
import { nextTurn } from '../lib/nextTurn';
import { areaOf } from '../lib/worldNear';

const common = [-1002.5, 5404.6, -1033.6, 5345.4, -1042.7, 5326.3, -1052.9, 5301.6, -1057.4, 5288.4, -1062.2, 5272.3];
const routes = [
  [[-1074, 5267.7, -1048.9, 5221.7, -1042.1, 5206.5], false],
  [[...common, -1061.7, 5236.6, -1061.4, 5222.6, -1060.7, 5209.5, -1058.6, 5194.8, -1053.5, 5174.2, -1048, 5158.3, -1041, 5142], true],
  // Při návratu začínáme pod další rampou 26226907 ve výšce náspu.
  [[...common, -1066.3, 5255, -1069.6, 5239.1, -1071.7, 5222.7, -1073, 5206.4, -1073.9, 5183.7, -1074, 5169], true, 15],
  [[-1087.5, 5194, -1086.7, 5201.8, -1084.8, 5222.3, -1081.9, 5245.3, -1078.1, 5262.3, -1074.6, 5274.5, -1070.5, 5287.6, -1060.5, 5314.6, -1050.9, 5335.8], true],
  [[-1021.2, 5340.2, -1039.7, 5299.1, -1048.7, 5271.4, -1051.7, 5259, -1053.9, 5244.3, -1055.2, 5223, -1054, 5207.9, -1051.6, 5190.9, -1048.4, 5177.5, -1045.6, 5168.1, -1044.2, 5164.4, -1039, 5151.1, -1030.2, 5131.2, -1026, 5122], true],
] satisfies [number[], boolean, number?][];
const underpass = [-1041.159, 5156.623] as const;
const clearanceSegment = 5;
const underBridge = 4648416;
const cycleway = 26226914;

// Příprava po krocích jednou pro všechny testy: každý má vlastní mez a stejné vstupy.
let deck: DeckDrive;
const init = prepareDeckDrive(-3, underBridge, tile => areaOf([
  ...routes.flatMap(([points]) => points),
  ...tile.roads.find(r => r.id === underBridge)!.p.slice(clearanceSegment * 2, clearanceSegment * 2 + 4),
  ...tile.roads.find(r => r.id === cycleway)!.p,
  ...underpass,
]));
beforeAll(async () => { await nextTurn(); init.world(); });
beforeAll(async () => { await nextTurn(); init.terrain(); });
beforeAll(async () => { await nextTurn(); init.bridges(); });
beforeAll(async () => { await nextTurn(); init.roads(); });
beforeAll(async () => { await nextTurn(); deck = init.finish(); });

it('Strakonická pod Barrandovským mostem a obě větve rozpletu v obou směrech', () => {
  const { drive, clearance, bridges } = deck;
  clearance(clearanceSegment, 0, 52.5, 5);
  for (const [points, upper, reverseY] of routes) drive(points, upper, reverseY);
  expect(bridges.deckAt(-1061.7, 5236.6)).toBeCloseTo(15.6, 1);
}, 30000);

it('pět pilířů rozpletu má kolizi a celý obrys mimo spodní silnici, chodník i cyklostezku', () => {
  const { bridges, tile, terrain } = deck;
  const piers = bridges.supportAudit.filter(a => a.bridge === 'Rozplet nad Strakonickou');
  expect(piers).toHaveLength(5);
  const paths = tile.roads.filter(r => !r.bridge && !r.tunnel).map(r => ({ r, line: new Polyline(Array.from(r.p)) }));
  for (const { x, z, bottom, top, halfWidth } of piers) {
    expect(bottom).toBeLessThan(terrain.heightAt(x, z));
    expect(top).toBeCloseTo(bridges.deckAt(x, z, 17)! - 1.2);
    expect(bridges.walls.filter(w => w.base === bottom && w.top === top &&
      Math.abs(w.ax - x) <= halfWidth + 1e-6 && Math.abs(w.az - z) <= halfWidth + 1e-6)).toHaveLength(4);
    // Opsaná kružnice chrání i rohy čtvercové patky.
    for (const { r, line } of paths) {
      expect(Math.abs(line.project(x, z).d) - r.w / 2, `OSM ${r.id} u ${x}, ${z}`).toBeGreaterThan(Math.SQRT2 * halfWidth);
    }
  }
}, 30000);

it('hráč projde podél každé stěny podpěr v obou směrech', () => {
  const { bridges, collision, terrain } = deck;
  const player = walker(collision);
  let passed = 0;
  for (const { x, z, halfWidth, top } of bridges.supportAudit.filter(a => a.bridge === 'Rozplet nad Strakonickou')) {
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) for (const dir of [-1, 1]) {
      const px = x + dz * (halfWidth + 0.6), pz = z - dx * (halfWidth + 0.6);
      const yaw = Math.atan2(dx * dir, dz * dir);
      const sx = px - dx * dir * 1.5, sz = pz - dz * dir * 1.5;
      player.spawn(sx, sz, yaw, terrain.heightAt(sx, sz));
      for (let i = 0; i < 180; i++) {
        player.update(1 / 60, yaw);
        const p = player.pos;
        if (p.y >= top || Math.abs((p.x - px) * dz - (p.z - pz) * dx) > 0.25) break;
        if (((p.x - px) * dx + (p.z - pz) * dz) * dir > 1.45) { passed++; break; }
      }
    }
  }
  expect(passed).toBe(40);
}, 30000);

function walker(collision: DeckDrive['collision']) {
  return new Player({
    axis: (_: string, key: string) => Number(key === 'KeyW'),
    isDown: () => false, pressed: () => false, takeEdges: () => [],
  } as never, collision);
}

it('chodec startuje na prodloužení lávky a projde celou cyklostezku 26226914 oběma směry', () => {
  const { tile, collision } = deck;
  const line = new Polyline(Array.from(tile.roads.find(r => r.id === cycleway)!.p));
  const player = walker(collision);
  for (const dir of [1, -1]) {
    const [x, z, yaw] = line.sample(dir > 0 ? 0 : line.length);
    player.spawn(x, z, yaw + (dir < 0 ? Math.PI : 0), collision.streetAt(x, z).y);
    if (dir > 0) expect(player.pos.y).toBeCloseTo(15.25, 1);
    const end = dir > 0 ? line.length : 0;
    for (let i = 0; i < 2500; i++) {
      const { x, y, z } = player.pos;
      const { s } = line.project(x, z);
      if (Math.abs(end - s) < 0.1) break;
      const [tx, tz] = line.sample(s + dir * 0.5);
      player.update(0.05, Math.atan2(tx - x, tz - z));
      expect(Math.abs(player.pos.y - y)).toBeLessThan(0.5);
    }
    expect(Math.abs(line.project(player.pos.x, player.pos.z).s - end)).toBeLessThan(0.1);
  }
}, 30000);

it('pod nájezdem 26226914 se dá vrátit i vyjít do strany bez vytažení na lávku', () => {
  const { collision, terrain, bridges } = deck;
  const player = walker(collision);
  const heading = Math.atan2(5.2, -13.3);
  for (const offset of [-0.5, 0, 0.5]) for (const turn of [Math.PI, -Math.PI / 2]) {
    const x = underpass[0] + offset * Math.cos(heading), z = underpass[1] - offset * Math.sin(heading);
    const ground = terrain.heightAt(x, z), yaw = heading + turn;
    player.spawn(x, z, yaw, ground);
    expect(player.pos.y).toBeCloseTo(ground + 0.05, 2);
    for (let i = 0; i < 55; i++) {
      const prev = player.pos.y;
      player.update(0.05, yaw);
      const p = player.pos;
      expect(Math.abs(p.y - prev)).toBeLessThan(0.1);
      expect(Math.abs(p.y - terrain.heightAt(p.x, p.z))).toBeLessThan(0.1);
    }
    const p = player.pos;
    expect((p.x - x) * Math.sin(yaw) + (p.z - z) * Math.cos(yaw)).toBeGreaterThan(6);
    if (turn < 0) expect(bridges.deckAt(p.x, p.z)).toBeNull();
  }
}, 30000);
