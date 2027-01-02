// Otakarova: 19 železničních desek (highDecks.ts). Desky jsou v jedné rovině, koleje mezi nimi a k náspu navazují
// bez skoku, pod mosty projde tramvaj, auto i chodec a vedení troleje zůstává pod deskami.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { decodeBase, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { TramOverhead } from '../../src/transit/tramOverhead';
import { Collision } from '../../src/world/Collision';
import { RAIL_DECK_IDS, highDeck } from '../../src/world/highDecks';
import type { LoadedTile } from '../../src/world/WorldStream';
import { walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

// bez Nuselských schodů, Křesomyslovy a Vídeňské, ty mají vlastní testy
const DECKS = RAIL_DECK_IDS.filter((id) => ![25172641, 158905790, 158905787, 115925360, 25922387, 180416584, 38089413, 4844971].includes(id));
const SLAB = .45;

describe('mosty na Otakarově', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  const bytes = (file: string) => new Uint8Array(readFileSync(new URL('../../public/data/world/' + file, import.meta.url))).buffer;
  const base = decodeBase(bytes('base.bin'));
  const tiles = [1, 2, 3, 4].flatMap((x) => [3, 4, 5].map((z) => { try { return decodeTile(bytes(tileFile(x, z))); } catch { return null; } })).filter((t) => t !== null);
  // cesta přes hranu dlaždice má v každé dlaždici svůj díl, proto se berou všechny
  const pieces = (ids: number[]) => tiles.flatMap((t) => [...t.rails, ...t.roads]).filter((r) => ids.includes(r.id));
  const STREETS = [118317653, 130125878, 911533039, 951654760];
  const FOOTWAY = 1382592895;
  const decks = base.bridgeRails.filter((r) => DECKS.includes(r.id));
  beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

  const along = (p: ArrayLike<number>, step = 1) => {
    const out: [number, number][] = [];
    for (let i = 2; i < p.length; i += 2) {
      const length = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
      for (let s = 0; s < length; s += step) out.push([p[i - 2] + (p[i] - p[i - 2]) * s / length, p[i - 1] + (p[i + 1] - p[i - 1]) * s / length]);
    }
    out.push([p[p.length - 2], p[p.length - 1]]);
    return out;
  };
  const surface = (x: number, z: number) => world.bridges.deckAt(x, z) ?? world.terrain.heightAt(x, z);

  it('všech 19 desek je vodorovných v jedné výšce', () => {
    expect(decks.length).toBe(19);
    for (const d of decks) for (const [x, z] of along(d.p)) expect(world.bridges.deckAt(x, z, undefined, d.id), `${d.id}`).toBeCloseTo(18.2, 1);
  });

  it('koleje na deskách, mezi nimi a na násep navazují bez skoku', () => {
    const ground = [503211664, 896772266, 503211662, 503211666, 856710673, 757829036, 1088955676, 866996666, 856710674, 821359370, 896772264, 866996669, 913805574, 1150921377];
    for (const way of [...pieces(ground), ...decks]) {
      const id = way.id;
      const points = along(way.p, .5);
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i], [px, pz] = points[i - 1];
        expect(Math.abs(surface(x, z) - surface(px, pz)), `${id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(.2);
        // koleje v úseku náspu nikde neklesnou pod 17,7 m (dřív až 15,4)
        if (x > 1420 && x < 1600) expect(surface(x, z), `${id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(17.7);
      }
    }
  });

  // chodník stoupá po svahu náspu, takže má pod deskami místy jen 3,5 m (před úpravou desek 0,4 až 2,8 m)
  it('nad ulicí a tramvají zůstává aspoň 4,5 m, nad chodníkem aspoň 3 m', () => {
    for (const [ids, least] of [[STREETS, 4.5], [[FOOTWAY], 3]] as const) {
      let clearance = Infinity;
      for (const way of pieces([...ids])) for (const [x, z] of along(way.p, .5)) for (const d of decks) {
        const deck = world.bridges.deckAt(x, z, undefined, d.id);
        if (deck !== null) clearance = Math.min(clearance, deck - SLAB - world.terrain.heightAt(x, z));
      }
      expect(clearance, `${ids}`).toBeGreaterThan(least);
      expect(clearance, `${ids}`).toBeLessThan(8);
    }
  });

  it('opěry pod nájezdy nestojí v ulici, na chodníku ani na tramvajové trati', () => {
    const street = pieces([...STREETS, FOOTWAY]);
    for (const d of decks) {
      const walls = highDeck(d.id, d.p, 2, world.terrain)!.approaches.flat();
      for (const way of street) for (const [x, z] of along(way.p)) for (const p of walls) {
        const dx = p.bx - p.ax, dz = p.bz - p.az, t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz || 1)));
        expect(Math.hypot(x - p.ax - dx * t, z - p.az - dz * t), `${d.id} → ${way.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(3);
      }
    }
  });

  // Železniční desky nemají zábradlí (jako u Nuselských schodů), takže z hrany se dá sejít na ulici.
  // Hlídá se, že to nikde není hlouběji než z desky do ulice.
  it('nejvyšší sejití z desky je z desky na ulici, ne hlouběji', { timeout: 120_000 }, () => {
    const player = walker(new Collision(world.terrain, world.bridges, [], [], []));
    let worst = 0, worstAt = '';
    for (const d of decks) for (let i = 2; i < d.p.length; i += 2) {
      const ax = d.p[i - 2], az = d.p[i - 1], dx = d.p[i] - ax, dz = d.p[i + 1] - az, length = Math.hypot(dx, dz);
      for (let s = .5; s < length; s += 2) for (const side of [-1, 1]) {
        const x = ax + dx * s / length, z = az + dz * s / length, yaw = Math.atan2(dz * side, -dx * side);
        player.spawn(x, z, yaw, world.bridges.deckAt(x, z, undefined, d.id)!);
        let from = player.pos.y;
        for (let k = 0; k < 160; k++) {
          player.update(.05, yaw);
          if (!player.onGround) continue;
          if (from - player.pos.y > worst) { worst = from - player.pos.y; worstAt = `${d.id} ${x.toFixed(0)}, ${z.toFixed(0)}`; }
          from = player.pos.y;
        }
      }
    }
    expect(worst, worstAt).toBeLessThan(7.2);
  });

  it('trolej, převěsy i závěsy pod mosty zůstanou pod deskami', () => {
    const tile = tiles.find((t) => t.tx === 3 && t.tz === 4)!;
    const rails = tile.rails.filter((r) => r.t === 'tram');
    const tiles2 = [{ key: '3,4', tx: 3, tz: 4, data: { rails } }, { key: '2,4', tx: 2, tz: 4, data: { rails: [] } }] as unknown as LoadedTile[];
    const oh = new TramOverhead({
      terrain: world.terrain,
      collision: { bridges: world.bridges, standAt: (x: number, z: number) => world.terrain.heightAt(x, z), groundAt: (x: number, z: number) => ({ y: world.terrain.heightAt(x, z) }) },
      world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: LoadedTile) => void) => tiles2.forEach(f), tilesNear: () => tiles2 },
    } as unknown as GameCtx);
    oh.update(new THREE.Vector3(1495, world.terrain.heightAt(1495, 2370) + 2, 2370));
    const lines = oh.group.children.find((c) => c instanceof THREE.LineSegments) as THREE.LineSegments;
    const p = lines.geometry.getAttribute('position');
    let checked = 0;
    for (let i = 0; i < p.count; i += 2) for (let k = 0; k <= 100; k++) {
      const x = p.getX(i) + (p.getX(i + 1) - p.getX(i)) * k / 100, y = p.getY(i) + (p.getY(i + 1) - p.getY(i)) * k / 100,
        z = p.getZ(i) + (p.getZ(i + 1) - p.getZ(i)) * k / 100;
      for (const d of decks) {
        const deck = world.bridges.deckAt(x, z, undefined, d.id);
        if (deck === null) continue;
        checked++;
        expect(y, `drát u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(deck - SLAB - .05);
        expect(y - world.terrain.heightAt(x, z), `drát nízko u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(4);
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
