import { bridgeSaveSpot } from '../../src/save/bridgeSaveSpot';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (f: string) => readFileSync('public/data/' + f);
const base = decodeBase(data('world/base.bin'));
const dmr = decodeTerrain(data('terrain.bin'));
const terrain = new Terrain(dmr, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);
const col = new Collision(terrain, bridges);

function loadTileAt(x: number, z: number): void {
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500), key = `${tx},${tz}`;
  const tile = decodeTile(data(`world/t_${tx}_${tz}.bin`));
  const infos = tile.buildings.map((rec) => {
    let y = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) y = Math.min(y, sampleHeight(dmr, rec.p[i], rec.p[i + 1]));
    return { rec, base: y + (rec.minH ?? 0), top: y + rec.h };
  });
  col.addTile(key, infos, tile.roads);
}

loadTileAt(-1073.9, 5288.75);
loadTileAt(1128.8, -1134.0);
loadTileAt(3826.59, -1143.36);
loadTileAt(-865, 1344.1);

describe('Vnější klín na vnitřním zlomu mostovky nesmí propadnout na nižší cestu', () => {
  it('Barrandovský most (OSM 26226911 u (-1070,5; 5287,6)): žádný propad přes celou šířku mostovky', () => {
    // V klínu je pod horní deskou nižší cesta 983827579 ve výšce 7,52 m.
    // Po zvednutí mostu nad Strakonickou přijíždíme do zlomu ve 12,60 m.
    const upper = 12.6;
    expect(bridges.deckAt(-1073.9, 5288.75)).toBeCloseTo(7.52, 1);
    expect(bridges.deckAt(-1073.9, 5288.75, upper + 1.2)).toBeCloseTo(upper, 1);
    expect(col.groundAt(-1073.9, 5288.75, upper).y).toBeCloseTo(upper, 1);

    // Přes celý pás klínu (síť 0,1 m) nad 12 m; nižší cesta zůstane dostupná na svém volném začátku.
    let bad = 0;
    for (let z = 5288.0; z <= 5290.5; z += 0.1) {
      for (let x = -1078.0; x <= -1072.0; x += 0.1) {
        const d = bridges.deckAt(x, z, upper + 1.2);
        if ((d === null || d < 12) && Math.hypot(x + 1070.5, z - 5287.6) <= 7.2) {
          bad++;
        }
      }
    }
    expect(bad).toBe(0);
    // Počátek nižší cesty 983827579 mimo mostovku zůstane na ~7,58 m.
    expect(bridges.deckAt(-1081.3, 5285.6)).toBeCloseTo(7.58, 1);
    expect(col.groundAt(-1081.3, 5285.6, 7.52).y).toBeCloseTo(7.58, 1);
  });

  it('Hlávkův most (OSM 142813831 u (1127,3; -1134,2)): 0 vadných bodů ze 177 v síti 2 cm', () => {
    let bad = 0, under = 0;
    for (let ix = 0; ix <= 20; ix++) {
      const x = 1128.6 + ix * 0.02;
      for (let iz = 0; iz <= 100; iz++) {
        const z = -1135.0 + iz * 0.02;
        const original = bridges.deckAt(x, z);
        if (original === null || original >= 5.5) continue;
        under++;
        if (Math.abs(col.groundAt(x, z, 7.1).y - 7.1) > 0.1 ||
            Math.abs(col.groundAt(x, z, 3.53).y - original) > 0.01) bad++;
      }
    }
    expect(bad).toBe(0);
    expect(under).toBe(177);
  });

  it.each([
    [3826.59, -1143.36, 28.52],
    [-1078.1, 5290.07, 7.54],
    [1120.3, -1147.87, 5.30],
    // Estakáda (cesta 158964200): dřívější samostatný pás ve výšce 10,28 m nahradila deska v 209,9 m n. m.;
    // pod ní chodec chodí po terénu.
    [1572.61, -74.85, 24.8],
  ])('na ose nižší cesty (%i, %i) zůstane dosažitelná vlastní deska', (x, z, h) => {
    expect(bridges.deckAt(x, z, h + 1.2)).toBeCloseTo(h, 1);
    expect(col.groundAt(x, z, h).y).toBeCloseTo(h, 1);
  });

  it.each([0, 0.3])('sjezd pod klínem s nápovědou předchozí výšky + %s m', (offset) => {
    // Chodec používá výšku nohou, cityProbe pod koly přidává 30 cm.
    const length = Math.hypot(20.8, 29);
    let y = 7.58;
    for (let i = 0; i <= 100; i++) {
      const t = i * 0.1 / length;
      const x = -1081.3 + 20.8 * t, z = 5285.6 + 29 * t;
      const ground = col.groundAt(x, z, y + offset);
      expect(ground.bridge).toBe(true);
      expect(ground.y).toBeCloseTo(7.58 + (7.28 - 7.58) * t, 1);
      y = ground.y;
    }
  });

  it('krátký úsek s přesahem obou konců rozliší klín a skutečný konec', () => {
    const short = { ax: 0, az: 0, bx: 1, bz: 0, ha: 8, hb: 8, hw: 3, joinNextUx: 0, joinNextUz: 1 };
    const lower = { ax: -4, az: -1, bx: 4, bz: -1, ha: 4, hb: 4, hw: 2 };
    const sample = Object.create(Bridges.prototype) as Bridges;
    Object.assign(sample, { segsAt: () => [short, lower], stefanikDeckAt: () => null });
    expect(sample.deckAt(2, -1, 8)).toBe(8);
    expect(sample.deckAt(2, -1, 7.99)).toBe(4);
    expect(sample.deckAt(-1, -1, 8)).toBe(4);
    expect(sample.deckAt(2, -1, 3)).toBeNull();
  });

  it('vodorovný konec vnitřního zlomu nepřebije vlastní strmý svah', () => {
    // Původní strmý profil 40706224 před dorovnáním společné části s hlavním pásem.
    const ramp = Object.create(Bridges.prototype) as Bridges;
    const points = [[1139.5, -1108.2, 7.35], [1140.8, -1112.7, 7.02],
      [1142.5, -1117.4, 5.53], [1144.6, -1120.9, 4.48]];
    const segments = points.slice(1).map(([bx, bz, hb], i) => {
      const [ax, az, ha] = points[i], next = points[i + 2], prev = points[i - 1];
      return { ax, az, ha, bx, bz, hb, hw: 5.5,
        joinNextUx: next && next[0] - bx, joinNextUz: next && next[1] - bz,
        joinPrevUx: prev && ax - prev[0], joinPrevUz: prev && az - prev[1] };
    });
    Object.assign(ramp, { segsAt: () => segments, stefanikDeckAt: () => null });
    expect(ramp.deckAt(1144.23, -1116.77, 8)).toBeCloseTo(5.53, 1);
    expect(ramp.deckAt(1144.98, -1116.27, 8)).toBeCloseTo(5.60, 1);
  });
});

describe('Spoje sousedních mostovek', () => {
  it.each([
    ['Barrandovský most', -1060.5, 5314.6, 9.6, 21.2, 7, 9.1],
    ['Hlávkův most', 1125.7, -1124.2, -0.3, 5.1, 6, 7.25],
    ['Dienzenhoferovy sady', -864.2, 1345.7, -2.9, -0.2, 5, 9.1],
  ] as const)('%s drží výšku přes celou vozovku v obou směrech', (_, x, z, dx, dz, half, height) => {
    const length = Math.hypot(dx, dz);
    for (const dir of [-1, 1]) for (let lane = -half; lane <= half; lane += 0.25) {
      let y: number = height;
      for (let i = -150; i <= 150; i++) {
        const s = dir * i / 100;
        const g = col.groundAt(x + (dx * s - dz * lane) / length, z + (dz * s + dx * lane) / length, y);
        if (!g.bridge || (i > -150 && Math.abs(g.y - y) > 0.3) || Math.abs(g.y - height) > 0.5) throw Error(`stopa ${lane}, s=${s}: ${y} → ${g.y}`);
        y = g.y;
      }
    }
  });

  it('Barrandovský most drží obě patra i při poklesu nápovědy o půl metru', () => {
    const ux = Math.sin(0.42520925633), uz = Math.cos(0.42520925633);
    for (let i = -50; i <= 50; i++) for (let j = -30; j <= 30; j++) {
      const x = -1061.814 + (i * ux - j * uz) / 10, z = 5315.009 + (i * uz + j * ux) / 10;
      // Průmět na poslední úsek 26226911 od společného uzlu k bodu (-1070,5, 5287,6).
      // Za uzlem pokračuje vodorovná deska ve výšce 9,1 m.
      const h = 9.1 + 3.5 * Math.max(0, ((x + 1060.5) * -10 + (z - 5314.6) * -27) / 829);
      const top = col.groundAt(x, z, h - 0.5), low = col.groundAt(x, z, 7.4);
      // Za koncem rampy už část obdélníku leží mimo její koncový půlkruh.
      const onRamp = Math.hypot(x + 1060.5, z - 5314.6) <= 5.5;
      if (!top.bridge || Math.abs(top.y - h) > 0.1 || low.y > 7.4 || (onRamp && (!low.bridge || Math.abs(low.y - 7.28) > 0.1)))
        throw Error(`Bod ${x}, ${z}: horní ${top.y}, dolní ${low.y}`);
    }
  });

  it('pod spojem Hlávkova mostu zůstává nižší cesta', () => {
    expect(col.groundAt(1124.3, -1124.4, 4.21).y).toBeCloseTo(4.21, 1);
    expect(col.groundAt(1124.3, -1124.4, 7.25).y).toBeCloseTo(7.25, 1);
  });
});

it.each([[-1073.9, 5288.75, 12.6], [1128.8, -1134, 7.1]])('uložená horní deska u %s zůstane nahoře i při čtení bez výškového vodítka', (x, z, y) => {
  const saved = bridgeSaveSpot(col, { x, z, y, heading: .7 });
  expect(Math.hypot(saved.x - x, saved.z - z)).toBeLessThanOrEqual(1.21);
  expect(saved.heading).toBe(.7);
  expect(bridges.deckAt(saved.x, saved.z)).toBeCloseTo(y, 0);
  expect(col.groundAt(saved.x, saved.z, saved.y).y).toBeCloseTo(y, 0);
  expect(col.freeSpot(saved.x, saved.z, .35, 0)).not.toBeNull();
  const below = { x, z, y: bridges.deckAt(x, z)! };
  expect(bridgeSaveSpot(col, below)).toBe(below);
});

it('na chodníku Hlávkova mostu OSM 1342128681 krok nepřeskočí na vyšší desku', () => {
  const y = col.groundAt(1150.264, -1161.732, 4.66).y;
  expect(y).toBeCloseTo(4.66, 1);
  expect(col.groundAt(1150.363, -1161.721, y).y).toBeCloseTo(4.64, 1);
});

it.each([
  [1163.94, -349.424, 4.47],
  [1168.584, -378.792, 3.82],
])('pěší cesta pod překryvem u %s zůstane na terénu', (x, z, y) => {
  expect(bridges.deckAt(x, z, y + 1.2)).toBeGreaterThan(y + 0.65);
  expect(col.groundAt(x, z, y).bridge).toBe(false);
});

it.each([0, 0.3, 1.5, 2])('v klínu zůstane horní deska i s přídavkem dopravy %s m', (offset) => {
  expect(col.groundAt(1128.8, -1134, 7.1 + offset).y).toBeCloseTo(7.1, 1);
  expect(col.groundAt(-1073.9, 5288.75, 12.6 + offset).y).toBeCloseTo(12.6, 1);
});

it('pěšina 628811876 na Hlávkově mostě drží zaměřenou výšku směrem od Vltavské', () => {
  // Po zaměření DI a ZPS 500186 už pěšina neleží v původní výšce 5,03 m.
  // Pád na spodní patro tu proto nelze vyvolat. Hlídá ho výše test
  // „pod spojem Hlávkova mostu zůstává nižší cesta“ v bodě (1124,3; −1124,4).
  // V prvních 20 vzorcích zasahuje nad pěšinu vozovka 995250142.
  // Na její hraně sestoupí groundAt o 20 cm z 7,282 na 7,082 m.
  let y = col.groundAt(1117.766, -1121.832).y;
  let walk = 192.22 - terrain.waterLevelAsl;
  for (let i = 0; i <= 20; i++) {
    const x = 1117.766 - i * 0.034, z = -1121.832 + i * 0.115;
    const floor = bridges.deckAt(x, z, walk + 0.1);
    expect(floor).not.toBeNull();
    expect(Math.abs(floor! - walk)).toBeLessThan(0.1);
    walk = floor!;
    const g = col.groundAt(x, z, y);
    expect(g.bridge).toBe(true);
    if (i < 20) {
      // Sousední deska po této přímce stoupá z 7,268 na 7,282 m.
      expect(g.y).toBeCloseTo(7.268 + 0.014 * i / 19, 2);
      expect(Math.abs(g.y - y)).toBeLessThan(0.1);
    } else {
      expect(y).toBeCloseTo(7.282, 2);
      expect(g.y).toBeCloseTo(7.082, 2);
      expect(g.y).toBeLessThan(y);
      expect(g.y).toBeCloseTo(walk, 3);
    }
    y = g.y;
  }
});

it('na klesajícím rozdílu výšek u 128553086 nezmizí deska pod nohama', () => {
  const g = col.groundAt(3833.438, -1130.392, 29.34);
  expect(g.bridge).toBe(true);
  expect(g.y).toBeCloseTo(29.35, 1);
  const upper = bridges.deckAt(3833.438, -1130.392)!;
  expect(upper - g.y).toBeGreaterThan(2);
  expect(col.groundAt(3833.438, -1130.392, upper).y).toBeCloseTo(upper, 3);
});
