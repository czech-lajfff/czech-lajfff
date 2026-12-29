import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { pedRig, quietRoads } from './support/pedRig';
import { readFileSync } from 'node:fs';
import { GameTime } from '../../src/core/GameTime';
import { Embankments } from '../../src/world/embankment';
import { Scene, BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { KIND, RAIL_BED_ONLY, RAIL_STEADY, roadGeoTransfer } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { stefanikAxis, stefanikPlan, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikBasePaint, stefanikRailHeads, stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';
import { stefanikRoads, StefanikSurface } from '../../src/world/stefanikSurface';
import { addCurbs } from '../../src/world/ultra/curbs';
import { RoadMeshes } from '../../src/roads/RoadMeshes';
import type { LoadedTile, TileListener, WorldStream } from '../../src/world/WorldStream';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { Polyline } from '../../src/core/util';
import { Player } from '../../src/player/Player';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
const ids = stefanikSurfaceIds(world);
const local = { ...world, bridges: world.bridges.filter(w => ids.has(w.id)), bridgeRails: world.bridgeRails.filter(r => ids.has(r.id)) };
const quays = fitStartTerrain(grid, world);
levelStreetGround(grid);
const water = new RiverMask(world.water, readRiver(), world.bbox);
const terrain = new Terrain(grid, world.bbox, water, 1);
const bridges = new Bridges(local, terrain);
const collision = new Collision(terrain, bridges);
const { point } = stefanikAxis;
// nábřeží Edvarda Beneše před mostem stojí nad zemí, jeho výšku dodá dlaždice silnic
const data = readRoads('public/data/roads.bin');
const northRoads = new RoadIndex(data).build(decodeTile(read('world/t_0_-2.bin')), grid);
collision.setBanks('0,-2', banksOf(northRoads));
collision.setRaisedRoads('0,-2', raisedOf(northRoads), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });

// Tyto tři zkoušky používají tutéž geometrii workeru. Každá dostane vlastní kopii,
// protože skutečný přenos do hlavního vlákna odpojí její buffery.
const roadTile = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer)
  .build(decodeTile(read('world/t_0_-2.bin')), grid);

describe('Štefánikův most ve hře', () => {
  it('vede hráče oběma směry po schodech mezi mostem a nábřežím', () => {
    const col = new Collision(terrain, bridges);
    const guards = bridges.stefanik!.guards;
    col.setRaisedRoads('stefanik:stairs', bridges.stefanik!.stairs.raised, { minX: 401, minZ: -867, maxX: 410, maxZ: -857 });
    col.setBanks('0,-2', banksOf(northRoads));
    col.setRaisedRoads('0,-2', raisedOf(northRoads), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    col.addSegs('stefanik:guards', guards.map(({ ax, az, bx, bz, ha, hb }) => ({
      ax, az, bx, bz, id: -1, base: ha, endBase: hb, top: ha + 1.1, topB: hb + 1.1, slopedGuard: true,
    })));
    const tile = decodeTile(read('world/t_0_-2.bin'));
    const stream = { base: world, onTileLoaded: [] as TileListener[], onTileUnloaded: [] };
    new Embankments(stream as never, new Scene(), col, { addFixed: vi.fn(), removeChunk: vi.fn() } as never, new GameTime(), quays);
    for (const load of stream.onTileLoaded) load({ key: '0,-2', data: tile } as never);
    // Koruna pokračuje pod konzolou, ale její rub nezasahuje do dolní obrátky.
    expect(col.quayCrownAt?.(408, -858, Infinity)).toBeGreaterThan(9);
    for (const [x, z] of [[404.6, -858.9], [408, -860], [410, -862]]) {
      const paving = col.quayCrownAt?.(x, z, Infinity)!;
      expect(paving).toBeGreaterThan(terrain.heightAt(x, z));
      expect(paving).toBeLessThan(4.6);
    }
    // Na zlomu mřížky u podesty procházela tráva dlažbou. Mimo původní
    // rub zdi směrem k chodníku zůstane volný pás zeleně.
    for (let x = 400; x <= 411; x += 0.25) {
      const y = col.quayCrownAt?.(x, -860, 4);
      expect(y).toBeGreaterThan(terrain.drawnHeightAt(x, -860) + 0.05);
    }
    expect(col.quayCrownAt?.(410, -865, 4)).toBeUndefined();
    const upper = tile.roads.find(r => r.id === 144075031)!;
    const stairs = tile.roads.find(r => r.id === 33773021)!;
    const route = [144075031, -33773021, -904256665, -904256664, -904256668, -904256666, -904256667].flatMap((id, i) => {
      const p = tile.roads.find(r => r.id === Math.abs(id))!.p;
      const points = Array.from({ length: p.length / 2 }, (_, k) => [p[k * 2], p[k * 2 + 1]]);
      return (id < 0 ? points.reverse() : points).slice(i ? 1 : 0);
    });
    const player = new Player({
      axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [],
    } as never, col);
    try {
      for (const reverse of [false, true]) {
        // Půdorysy ramen se překrývají, nejbližší bod celé trasy by hráče vracel o patro výš.
        const points = reverse ? route.slice().reverse() : route;
        player.spawn(points[0][0], points[0][1]);
        if (reverse) player.pos.y = terrain.heightAt(player.pos.x, player.pos.z);
        let jump = 0;
        for (const [x, z] of points.slice(1)) {
          const distance = () => Math.hypot(player.pos.x - x, player.pos.z - z);
          for (let i = 0; i < 180 && distance() > 0.18; i++) {
            const y = player.pos.y;
            player.update(1 / 60, Math.atan2(x - player.pos.x, z - player.pos.z));
            jump = Math.max(jump, Math.abs(player.pos.y - y));
          }
          expect(distance(), `${player.pos.toArray()} → ${x},${z}`).toBeLessThan(0.2);
        }
        expect(jump).toBeLessThan(0.35);
        expect(player.pos.y).toBeCloseTo(reverse ? 11.43 : 4.39, 1);
      }
    } finally {
      player.avatar.dispose();
    }
    const { ctx, peds } = pedRig(408, -860);
    Object.assign(ctx, { collision: col, terrain });
    const graph = new RoadGraph(data), signals = prepareSignals(data);
    const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(data));
    crossings.ensureTile('0,-2');
    peds.setRoads(quietRoads(graph, crossings, () => 0));
    peds.addChunk('0,-2', [upper, stairs], []);
    expect(peds['sources'].query(408, -860, 10).map(src => src.road?.id)).toEqual(expect.arrayContaining([upper.id, stairs.id]));
    expect(peds.walkPathsNear(408, -860, 10)).toHaveLength(0);
  });

  it('pustí hráče i chodce přes nízký konec zídky na západě, vyšší líc je zastaví', () => {
    // „Pěší západ“ ze stefanik-profile.mjs. Stejná stopa, řízení i časový krok.
    const track = new Polyline([[286, -10], [251, -10.8], [55, -9.7], [-28, -10.4]].flatMap(([s, u]) => point(s, u)));
    const player = new Player({
      axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [],
    } as never, collision);
    try {
      player.spawn(...track.sample(0));
      for (let k = 0; k < 3300; k++) {
        const { s } = track.project(player.pos.x, player.pos.z);
        if (s >= track.length - 0.5) break;
        const [tx, tz] = track.sample(s + 1);
        player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
      }
      const { s, d } = track.project(player.pos.x, player.pos.z);
      expect(s).toBeGreaterThanOrEqual(track.length - 0.5);
      expect(d).toBeLessThan(0.5);
    } finally {
      player.avatar.dispose();
    }
    for (const radius of [0.3, 0.35]) {
      for (const [x, z] of [[375.03, -891.67], [375.06, -891.4]]) {
        expect(collision.resolve(x, z, radius, collision.groundAt(x, z).y, 1.8).hit).toBe(false);
      }
      expect(collision.resolve(373, -890.55, radius, 12.06, 1.8).hit).toBe(true);
    }
  });

  it('osadí jednu desku i bez IPR3 a detailní dlaždice, nápověda ponechá podjezd a řeku dole', () => {
    expect(bridges.stefanik?.ids.size).toBe(23);
    expect(bridges.named.filter(r => r.name === 'Štefánikův most')).toHaveLength(6);
    expect(bridges['grid'].size).toBe(0);
    const street = terrain.stefanikStreet(), profile = stefanikProfile({ waterLevelAsl: terrain.waterLevelAsl, heightAt: (x, z) => sampleHeight(street, x, z) });
    for (const u of [-10, -6, -1.5, 1.5, 6, 10]) {
      let y = terrain.heightAt(...point(-25, u));
      for (let s = -24; s <= 286; s++) {
        const p = point(s, u), floor = collision.groundAt(...p, y);
        const deck = profile.deckAt(...p);
        if (deck !== null && deck !== undefined) expect(floor.y).toBeCloseTo(deck, 9); else expect(floor.y).toBeGreaterThanOrEqual(terrain.heightAt(...p));
        expect(Math.abs(y - floor.y)).toBeLessThan(0.4);
        y = floor.y;
      }
    }
    for (const s of [28.7, 259.8]) {
      const p = point(s, 0), y = terrain.heightAt(...p);
      const low = collision.groundAt(...p, y);
      expect(low).toMatchObject({ bridge: false, water: false });
      // Na severu leží asfalt spojky nad terénem, na jihu přímo na něm.
      expect(Math.abs(low.y - (s === 259.8 ? 5.82 : y))).toBeLessThan(0.05);
      expect(bridges.deckAt(...p)! - low.y).toBeGreaterThan(5);
    }
    const p = point(147.83, 1.82);
    expect(collision.groundAt(...p, terrain.waterLevelAt(...p))).toMatchObject({ bridge: false, water: true });
    expect(stefanikBasePaint(local, ids).rails).toHaveLength(12);
  });

  it('po změně měřítka a návratu nepřidává další záplatu a nemění dolní patro', () => {
    const p = point(259.8, 0), y = terrain.heightAt(...p);
    const cam = new Vector3(410, 15, -855);
    terrain.follow(cam);
    const first = terrain.mesh.geometry;
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    terrain.follow(cam);
    expect(terrain.mesh.geometry).toBe(first);
    terrain.setViewHeight(200);
    expect(disposed).toHaveBeenCalledOnce();
    terrain.follow(new Vector3(8000, 200, 0));
    terrain.setViewHeight(15);
    terrain.follow(cam);
    expect(terrain.mesh.geometry.drawRange.count).toBe(first.drawRange.count);
    expect(terrain.mesh.geometry.index!.count).toBe(first.index!.count);
    expect(terrain.heightAt(...p)).toBe(y);
  });

  it('po přenosu nahradí jen ověřené pásy; při neúplném vstupu neodebere nic', () => {
    const raw = structuredClone(roadTile);
    const list = structuredClone(raw, { transfer: roadGeoTransfer(raw) });
    const deck = bridges.stefanik!;
    expect(stefanikRoads(deck, list.slice(1))).toBeNull();
    const detail = stefanikRoads(deck, list)!;
    expect(detail.paint.rails).toHaveLength(40);
    expect(detail.roads).toHaveLength(4);
    // Výplň mezi pásy před osazením mostu uzavírá zářez. Po osazení
    // nesmí nad krytem zůstat ani čtverec u zebry před schody do Letné.
    const fillAtCrossing = (roads: typeof list) => roads.some(g => {
      if (!g) return false;
      for (let i = 0; i < g.index.length; i += 3) {
        const a = g.index[i], b = g.index[i+1], c = g.index[i+2];
        if (g.road[4*a+3] !== KIND.carriage || g.road[4*a+2] !== 50) continue;
        const center = (k: number) => (g.position[3*a+k] + g.position[3*b+k] + g.position[3*c+k]) / 3;
        const x = center(0), z = center(2);
        if (x > 401 && x < 404 && z > -890 && z < -888 && bridges.stefanikDeckAt(x, z) !== null) return true;
      }
      return false;
    });
    expect(fillAtCrossing(list)).toBe(true);
    expect(fillAtCrossing(detail.roads)).toBe(false);
    // Za hranou desky u schodů do Letné musí všechny díly navazovat na pruhy z plátna.
    const geos = detail.roads.map(g => new BufferGeometry()
      .setAttribute('position', new BufferAttribute(g.position, 3))
      .setAttribute('aRoad', new BufferAttribute(g.road, 4))
      .setIndex(new BufferAttribute(g.index, 1)));
    addCurbs(geos);
    let tracks = 0, heads = 0, zebra = 0;
    for (const [q, g] of detail.roads.entries()) {
      const src = list[q]!, { indices } = src.stefanik!;
      // Stejné indexy ostatních cest, včetně původních podjezdů.
      expect(g.index.subarray(0, indices).every((v, i) => src.index[i] === v)).toBe(true);
      for (let i = indices; i < g.index.length; i += 3) {
        const a = g.index[i], b = g.index[i+1], c = g.index[i+2];
        if (g.road[4*a+3] >> 8 === KIND.zebra && Math.hypot(g.position[3*a] - 402, g.position[3*a+2] + 899) < 4) {
          zebra++;
          for (const v of [a, b, c]) expect(geos[q].getAttribute('aCurb').getX(v)).toBe(0);
        }
        if (g.road[4*a+3] >> 8 !== KIND.tram) continue;
        const center = (k: number) => (g.position[3*a+k] + g.position[3*b+k] + g.position[3*c+k]) / 3;
        const y = bridges.stefanikDeckAt(center(0), center(2));
        // na desce jen pásky kolejnic těsně nad krytem, nikdy celý pás trati
        if (y !== null) {
          heads++;
          expect(center(1) - y).toBeGreaterThan(0.05);
          expect(center(1) - y).toBeLessThan(0.09);
          for (const v of [a, b, c]) expect(Math.abs(Math.abs(g.road[4*v]) - 0.7)).toBeLessThan(0.0701);
        } else tracks++;
      }
    }
    expect(zebra).toBeGreaterThan(1);
    expect(tracks).toBeGreaterThan(0);
    expect(heads).toBeGreaterThan(400);
    expect(heads).toBeLessThan(4000);
  });

  it('žádná kamenná zídka netrčí z krytu mostu', () => {
    const deck = bridges.stefanik!;
    const detail = stefanikRoads(deck, structuredClone(roadTile))!;
    let walls = 0;
    for (const g of detail.roads) for (let i = 0; i < g.mask.length; i++) {
      const code = g.road[4 * i + 3];
      if (code >> 8 !== KIND.curb || !(code & 8)) continue;
      const y = deck.deckAt(g.position[3 * i], g.position[3 * i + 2]);
      if (y === null) continue;
      walls++;
      // líc leží 4 cm nad deskou
      expect(g.position[3 * i + 1]).toBeLessThanOrEqual(y + 1e-4);
    }
    expect(walls).toBeGreaterThan(20);
  });

  it('na východě se oba kraje šesti hlav dotýkají pásu a bok vozovky zůstává pod zebrou', () => {
    const deck = bridges.stefanik!;
    const detail = stefanikRoads(deck, structuredClone(roadTile))!;
    expect(detail.paint.asphalt.filter(l => l.width === 3.4 && l.path.some(([x,z]) =>
      Math.hypot(x - 405.5, z + 888.4) < 0.01))).toHaveLength(2);
    const heads = stefanikRailHeads(detail.paint.rails, deck.deckAt);
    const ends: number[][] = [], strip: number[][] = [];
    let wall = 0, beds = 0, path = 0;
    for (const [q, g] of detail.roads.entries()) {
      const firstHead = g.position.length - heads[q].position.length;
      for (let i = 0; i < g.position.length; i += 3) {
        const x = g.position[i], y = g.position[i+1], z = g.position[i+2];
        const code = g.road[i/3*4+3], u = g.road[i/3*4];
        if (code === (KIND.curb << 8 | 8) && u === -9 && Math.hypot(x - 406.26, z + 886.96) < 1) {
          expect(y).toBeLessThanOrEqual(deck.deckAt(x, z)! - 0.079);
          wall++;
        }
        if (code >> 8 === KIND.footway && Math.hypot(x - 400.7, z + 900.3) < 1) {
          expect(z).toBeLessThan(-900.7);
          path++;
        }
        if (code === (KIND.tram << 8 | RAIL_BED_ONLY | RAIL_STEADY)) {
          const d = stefanikAxis.lateral(x, z) - stefanikPlan.side;
          expect(d).toBeGreaterThan(-0.001);
          expect(d).toBeLessThan(3.001);
          beds++;
        }
        if (code >> 8 !== KIND.tram || Math.abs(stefanikAxis.lateral(x, z) - stefanikPlan.side) > 0.0001) continue;
        (i >= firstHead ? ends : strip).push([x, y, z]);
      }
    }
    expect(wall).toBeGreaterThan(0);
    expect(beds).toBeGreaterThan(0);
    expect(path).toBeGreaterThan(0);
    expect(ends).toHaveLength(12);
    for (const [x,y,z] of ends) expect(strip.some(([a,b,c]) => Math.hypot(x-a,y-b,z-c) < 0.001)).toBe(true);
  });

  it('z výšky, odkud se pásy silnic nekreslí, má kryt kolejnice malované', () => {
    const strokes = new Map<object, number>(); // tahy kolejnic (šířka hlavy) na každém plátně
    vi.stubGlobal('document', { createElement: () => {
      const canvas = { width: 0, height: 0, getContext: () => new Proxy({ lineWidth: 0 } as Record<string, unknown>, {
        get: (o, k) => k in o ? o[k as string] : () => { if (k === 'stroke' && o.lineWidth === 0.07) strokes.set(canvas, (strokes.get(canvas) ?? 0) + 1); },
      }) };
      return canvas;
    } });
    try {
      const surface = new StefanikSurface(bridges.stefanik!, local), world = { onTileLoaded: [], onTileUnloaded: [], forEachTile: () => {} };
      const meshes = new RoadMeshes(world as unknown as WorldStream, surface);
      const rails = () => strokes.get(surface.mesh.material.map!.image as object) ?? 0;
      meshes['setRoads']({ key: '0,-2' } as LoadedTile, structuredClone(roadTile));
      const visible = () => meshes.group.children.filter((m) => m.name === 'roads:0,-2' && m.visible).length;
      const [x, z] = point(250, 0);
      meshes.updateVisibility(new Vector3(x, 20, z));
      expect([visible() > 0, rails()]).toEqual([true, 0]);
      meshes.updateVisibility(new Vector3(x, 170, z));
      expect([visible(), surface.mesh.visible, rails()]).toEqual([0, true, 3 * 40]); // tři výřezy atlasu
      meshes.updateVisibility(new Vector3(x, 20, z));
      expect([visible() > 0, rails()]).toEqual([true, 0]);
      meshes['removeTile']('0,-2');
      expect(rails()).toBe(3 * 12);
    } finally { vi.unstubAllGlobals(); }
  });

  it('při neúplné sestavě base ponechá původní desky i terén', () => {
    const t = new Terrain(grid, world.bbox, water, 1), base = t.mesh.geometry;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const old = new Bridges({ ...local, bridgeRails: local.bridgeRails.slice(1) }, t);
      expect(old.stefanik).toBeNull();
      expect(old.deckAt(...point(143, 0))).not.toBeNull();
      expect(t.mesh.geometry).toBe(base);
      expect(warn).toHaveBeenCalledOnce();
    } finally { warn.mockRestore(); }
  });
});
