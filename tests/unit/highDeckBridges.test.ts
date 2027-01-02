import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { collectorGLSL, contactHeight } from '../../src/transit/tramWireHeight';
import { Collision } from '../../src/world/Collision';
import { CREST_IDS, HIGH_DECK_IDS, RAIL_DECK_IDS, ROAD_DECK_IDS, groundCover, LINE_IDS, LINE_PIERS, crestAxis, highDeck, highDeckMouthAt } from '../../src/world/highDecks';
import { TROLLEY, armHeight, wireLift, wireStations } from '../../src/transit/trolleyWires';
import { Polyline } from '../../src/core/util';
import { rokytkaTracks } from '../../src/world/rokytkaViaduct';
import { walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

/** Lávka Pod Krejcárkem a chodník Jižní spojky (985447026) sdílí hranu s vozovkou ve stejné výšce, zábradlí mezi nimi není. */
const SHARED_EDGE = [142803917, 985447026];
const JIZNI = [1240416819, 915414927, 915414925, 1240416821, 1162221035, 1162221036, 25923937, 25923942];

// Deska ve skutečné výšce: parapet smí mít jediný otvor (ústí schodů), pod ní musí projít auta i tramvaje.
const bytes = (file: string) => new Uint8Array(readFileSync('public/data/world/' + file)).buffer;
const DRIVEN = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'trunk', 'motorway']);

const distance = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

/** Vzdálenost bodu od půdorysu dílu opěry širokého 2 × `half`. */
const fromBlock = (x: number, z: number, p: { ax: number; az: number; bx: number; bz: number }, half: number) => {
  const length = Math.hypot(p.bx - p.ax, p.bz - p.az) || 1, ux = (p.bx - p.ax) / length, uz = (p.bz - p.az) / length;
  const along = (x - p.ax) * ux + (z - p.az) * uz, side = Math.abs((x - p.ax) * uz - (z - p.az) * ux);
  return Math.hypot(Math.max(0, -along, along - length), Math.max(0, side - half));
};

describe('mosty ve skutečné výšce', () => {
  const built = builtSolidParapets();
  const items = decodeBase(bytes('base.bin')).bridges;
  // Dlaždice se dekóduje jednou pro celý soubor.
  const decoded = new Map<string, ReturnType<typeof decodeTile>>();
  const tile = (file: string) => decoded.get(file) ?? decoded.set(file, decodeTile(bytes(file))).get(file)!;

  it('shader sběrače má platné desetinné literály', () => {
    // `2.6.0` by nepřeložil shader všech tramvají, a to vůle drátu počítaná v JS nepozná.
    expect(collectorGLSL).not.toMatch(/\d\.\d+\./);
    for (const pair of collectorGLSL.matchAll(/vec2\(([^()]*)\)/g))
      for (const value of pair[1].split(',')) expect(value).toMatch(/^-?\d+\.\d+$/);
  });

  // železniční mosty u Nuselských schodů mají vlastní test (nuselskeSchody.test.ts)
  for (const id of HIGH_DECK_IDS.filter((deck) => !RAIL_DECK_IDS.includes(deck))) {
    // Šířka z dat; deska je u lávek o 0,3 m na každé straně širší a parapet vede 25 cm od hrany.
    const item = items.find((b) => b.id === id)!, hw = item.w / 2, rail = hw + .05;
    // Dlaždice 500 m pod mostem a jeho nájezdy.
    const tiles = () => [...new Set(Array.from({ length: item.p.length / 2 }, (_, i) =>
      `t_${Math.floor(item.p[2 * i] / 500)}_${Math.floor(item.p[2 * i + 1] / 500)}.bin`))].map(tile);

    it(`${id}: z desky ani nájezdů se nedá spadnout, jediný otvor je ústí schodů`, { timeout: 120_000 }, async () => {
      const { bridges, terrain } = await built;
      const high = highDeck(id, item.p, hw, terrain)!;
      const stairs = high.stairs;
      const player = walker(new Collision(terrain, bridges, [], [], []));
      const fall = (x: number, z: number, y: number, yaw: number) => {
        player.spawn(x, z, yaw, y);
        let from = y, worst = 0;
        for (let i = 0; i < 160; i++) {
          player.update(.05, yaw);
          if (player.onGround) { worst = Math.max(worst, from - player.pos.y); from = player.pos.y; }
        }
        return worst;
      };
      let open = 0, worst = 0, worstAt = '';
      for (let i = 2; i < high.p.length; i += 2) {
        const ax = high.p[i - 2], az = high.p[i - 1], dx = high.p[i] - ax, dz = high.p[i + 1] - az, length = Math.hypot(dx, dz);
        const ux = dx / length, uz = dz / length;
        for (let d = .5; d < length - .25; d += .1) for (const side of [-1, 1]) {
          const x = ax + ux * d + uz * side * rail, z = az + uz * d - ux * side * rail;
          // Silniční most končí ve vozovce, kde zábradlí nebýt nemá; tam hlídá jen pád níže.
          if (ROAD_DECK_IDS.includes(id) || SHARED_EDGE.includes(id) || bridges.deckGuards.some((g) => distance(x, z, g.ax, g.az, g.bx, g.bz) < .12)) continue;
          // Ověřený lom stezky u (3395,5; -427): na vnitřní straně leží bod uvnitř pásu sousedního dílu
          // (kolmý průmět mezi jeho konci, stejná výška desky), takže tam hrana není.
          if (id === 27431526 && [i - 4, i].some((j) => {
            if (j < 0 || j + 3 >= high.p.length) return false;
            const px = high.p[j], pz = high.p[j + 1], qx = high.p[j + 2] - px, qz = high.p[j + 3] - pz;
            const t = ((x - px) * qx + (z - pz) * qz) / (qx * qx + qz * qz);
            return t > 0 && t < 1 && Math.hypot(x - px - qx * t, z - pz - qz * t) < rail - .12
              // Výšky se berou na osách obou dílů; deckAt by v překryvu vrátil jen tu vyšší.
              && Math.abs(high.heightAt(px + qx * t, pz + qz * t) - high.heightAt(ax + ux * d, az + uz * d)) < .15;
          })) continue;
          // Ústí lávky u pěšin (jen zapsané v SITES): bez parapetu, ale zem je hned pod deskou.
          const mouth = highDeckMouthAt(id);
          if (mouth && Math.hypot(x - mouth.at[0], z - mouth.at[1]) < mouth.length + hw + .1) {
            expect(bridges.deckAt(x, z)! - terrain.heightAt(x, z), `ústí ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeLessThan(.6);
            continue;
          }
          open++;
          // Nekrytý kus parapetu leží mezi zábradlími schodů a schody pod ním drží zem.
          const at = `${x.toFixed(2)}, ${z.toFixed(2)}`;
          expect(Math.min(...stairs.map((s) => distance(x, z, s.ax, s.az, s.bx, s.bz))), at).toBeLessThanOrEqual(1.25);
          expect(bridges.deckAt(x, z), at).not.toBeNull();
        }
        for (let d = .5; d < length; d += 1) for (const side of [-1, 1]) for (const skew of [0, .9, -.9]) {
          const x = ax + ux * d, z = az + uz * d;
          const dropped = fall(x, z, bridges.deckAt(x, z)!, Math.atan2(uz * side, -ux * side) + skew);
          if (dropped > worst) { worst = dropped; worstAt = `${x.toFixed(1)}, ${z.toFixed(1)}`; }
        }
      }
      // Lomené schody mají víc ramen téhož nástupu, ústí je jen jedno.
      const mouths = new Set(stairs.map((s) => s.id)).size;
      if (mouths && !SHARED_EDGE.includes(id)) { expect(open).toBeGreaterThan(10 * mouths); expect(open).toBeLessThan(30 * mouths); }
      // Nejvýš sejití ze schodu nebo z konce nájezdu, žádný pád z desky.
      // Pod Krejcárkem vede příjezd po hraně náspu, svah vedle něj měl už před úpravou 1,6 m.
      expect(worst, worstAt).toBeLessThan(SHARED_EDGE.includes(id) || id === 25925537 ? 1.6 : 1);
    });

    it(`${id}: úzká lávka nedostane sloup`, async () => {
      const { bridges, terrain } = await built;
      const high = highDeck(id, item.p, hw, terrain)!;
      expect(bridges.noPoleAt(item.p[0], item.p[1])).toBe(!!high.noPoles);
      expect(bridges.noPoleAt(item.p[0] + 40, item.p[1] + 40)).toBe(false);
    });

    it.skipIf(ROAD_DECK_IDS.includes(id))(`${id}: opěry nezasahují do vozovky`, async () => {
      const { terrain } = await built;
      // Nízký konec nájezdu je v úrovni terénu, tam cesta smí na desku navazovat.
      const blocks = highDeck(id, item.p, hw, terrain)!.approaches.flat().filter((piece) => Math.min(piece.ha, piece.hb) - terrain.heightAt(piece.ax, piece.az) >= 1);
      const blocked: string[] = [];
      for (const road of tiles().flatMap((t) => t.roads)) {
        if (!DRIVEN.has(road.t) || road.tunnel) continue;
        // Od kraje vozovky k opěře zbývá aspoň půl metru.
        const need = road.w / 2 + .5, reach = need + hw;
        for (let i = 2; i < road.p.length; i += 2) {
          const ax = road.p[i - 2], az = road.p[i - 1], bx = road.p[i], bz = road.p[i + 1];
          // Jen díly, jejichž obdélník se k úseku silnice vůbec může přiblížit.
          const near = blocks.filter((p) => Math.max(p.ax, p.bx) + reach >= Math.min(ax, bx) && Math.min(p.ax, p.bx) - reach <= Math.max(ax, bx)
            && Math.max(p.az, p.bz) + reach >= Math.min(az, bz) && Math.min(p.az, p.bz) - reach <= Math.max(az, bz));
          if (!near.length) continue;
          const length = Math.hypot(bx - ax, bz - az);
          for (let d = 0; d <= length; d += .5) {
            const x = ax + (bx - ax) * d / (length || 1), z = az + (bz - az) * d / (length || 1);
            for (const piece of near) if (fromBlock(x, z, piece, hw - .1) < need) blocked.push(`${road.id} ${x.toFixed(1)}, ${z.toFixed(1)}`);
          }
        }
      }
      expect(blocked).toEqual([]);
    });

    it(`${id}: trolej tramvaje je aspoň 0,3 m pod deskou`, { timeout: 60_000 }, async () => {
      const { bridges, terrain } = await built;
      const collision = new Collision(terrain, bridges, [], [], []), ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0);
      bridges.group.updateMatrixWorld(true);
      for (const track of tiles().flatMap((t) => t.rails)) {
        if (track.t !== 'tram') continue;
        for (let i = 2; i < track.p.length; i += 2) {
          const ax = track.p[i - 2], az = track.p[i - 1], length = Math.hypot(track.p[i] - ax, track.p[i + 1] - az);
          for (let d = 0; d < length; d += .5) {
            const x = ax + (track.p[i] - ax) * d / length, z = az + (track.p[i + 1] - az) * d / length;
            if (!item.p.some((_, k) => k > 1 && k % 2 === 0 && distance(x, z, item.p[k - 2], item.p[k - 1], item.p[k], item.p[k + 1]) < hw + .3)) continue;
            const ground = collision.standAt(x, z);
            ray.set(new THREE.Vector3(x, ground + 2, z), up);
            const soffit = ray.intersectObject(bridges.group, true)[0];
            if (soffit) expect(soffit.point.y - ground - contactHeight(x, z), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThanOrEqual(.3);
          }
        }
      }
    });
  }

  it('zábradlí rampy 764380276 nepřehrazuje sousední vozovku 5. května', async () => {
    const { bridges } = await built;
    const near = bridges.deckGuards.filter((g) => distance(2176, 4393.5, g.ax, g.az, g.bx, g.bz) < .5);
    expect(near).toEqual([]);
    expect(bridges.parapets.filter((g) => distance(2176, 4393.5, g.ax, g.az, g.bx, g.bz) < .5)).toEqual([]);
  });

  it('silniční most v úrovni země je nakreslený nad chodníky ulice, mimo seznam se nic nemění', async () => {
    const { bridges, terrain } = await built;
    expect(groundCover(25925537, 0)).toBeCloseTo(.1);
    expect(groundCover(25925537, .3)).toBe(0);
    expect(groundCover(142803917, 0)).toBe(0);
    bridges.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
    let probes = 0;
    // začátek nájezdu od východu, deska je tu nejvýš 0,2 m nad zemí
    for (let t = .15; t < .7; t += .05) for (const off of [-1.8, 0, 1.8]) {
      const x = 3470.2 + (3448.1 - 3470.2) * t + off * .23, z = -523.5 + (-517.9 + 523.5) * t + off * .97;
      const deck = bridges.deckAt(x, z);
      if (deck === null || deck - terrain.heightAt(x, z) < -.02 || deck - terrain.heightAt(x, z) > .2) continue;
      ray.set(new THREE.Vector3(x, deck + 1, z), down);
      expect(ray.intersectObject(bridges.group, true)[0]!.point.y - terrain.heightAt(x, z), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThanOrEqual(.12);
      probes++;
    }
    expect(probes).toBeGreaterThan(5);
  });

  // Na konci nájezdu v ulici 5. května prosvítalo pod hranou vozovky kamenné tělo desky.
  it('5. května: na konci nájezdu je nahoře po celé šířce vozovka a pokračuje k ulici', async () => {
    const { bridges, terrain } = await built;
    bridges.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
    let ends = 0;
    // Jižní spojka má vlastní test jízdy (jizniSpojka.test.ts): většina jejích nájezdů končí na další desce, ne na ulici
    for (const id of ROAD_DECK_IDS.filter((road) => road !== 25925537 && !JIZNI.includes(road))) {
      const item = items.find((b) => b.id === id)!, high = highDeck(id, item.p, item.w / 2, terrain)!;
      for (const pieces of high.approaches) {
        const end = pieces.at(-1);
        if (!end) continue;
        ends++;
        const length = Math.hypot(end.bx - end.ax, end.bz - end.az), ux = (end.bx - end.ax) / length, uz = (end.bz - end.az) / length;
        for (const ahead of [-1, -.25, .5, 1.5, 2.75]) for (let off = -item.w / 2 + .6; off <= item.w / 2 - .6; off += 1.6) {
          const x = end.bx + ux * ahead + uz * off, z = end.bz + uz * ahead - ux * off;
          ray.set(new THREE.Vector3(x, end.hb + 3, z), down);
          // Nejvyšší plocha pod zábradlím (i se shodnou výškou) je asfalt nebo čára, ne kámen desky.
          // U Těšnova končí nájezd na příčném svahu: na vyšší straně leží vozovka na terénu nad výškou osy.
          const top = Math.max(end.hb, terrain.heightAt(x, z)) + .5;
          const hits = ray.intersectObject(bridges.group, true).filter((h) => h.point.y < top);
          const road = hits.filter((h) => h.point.y > hits[0]!.point.y - .01).some((h) => {
            const red = (h.object as THREE.Mesh).geometry.getAttribute('color')?.getX(h.face!.a);
            return red !== undefined && (red < .1 || red > .5);
          });
          expect(road, `${id} ${ahead}/${off.toFixed(1)}`).toBe(true);
        }
        // Ve spáře mezi deskou a náběhem není schod: výška vozovky těsně před koncem a za ním se shoduje.
        const edge = Math.min(3, item.w / 2 - .6);
        for (const off of [-edge, -1, 1, edge]) {
          const [before, after] = [-.2, .02].map((ahead) => {
            const x = end.bx + ux * ahead + uz * off, z = end.bz + uz * ahead - ux * off;
            ray.set(new THREE.Vector3(x, end.hb + 3, z), down);
            return ray.intersectObject(bridges.group, true).find((h) => {
              const red = (h.object as THREE.Mesh).geometry.getAttribute('color')?.getX(h.face!.a);
              return h.point.y < Math.max(end.hb, terrain.heightAt(x, z)) + .5 && red !== undefined && red < .1;
            })!.point.y;
          });
          // Severní rampa u Těšnova končí na příčném svahu, náběh se tam od desky liší o 2–3 cm (mez v pruhu je 5 cm).
          expect(Math.abs(after - before), `${id} spára ${off}`).toBeLessThan(id === 34185881 ? .03 : .02);
        }
      }
    }
    expect(ends).toBe(25); // z toho 4 u mostů nad Michelskou a 3 u ramp magistrály u Těšnova
  });

  it('Pod Krejcárkem se z ulice na most v pruzích neskáče', async () => {
    const { bridges, terrain } = await built;
    const collision = new Collision(terrain, bridges, [], [], []);
    const a = [3470.2, -523.5], b = [3448.1, -517.9], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    for (const off of [-1.8, 0, 1.8]) {
      let y = collision.groundAt(a[0] - uz * off, a[1] + ux * off, 61).y;
      for (let d = .25; d < length + 8; d += .25) {
        const next = collision.groundAt(a[0] + ux * d - uz * off, a[1] + uz * d + ux * off, y).y;
        expect(Math.abs(next - y), `odsazení ${off}, ${d} m`).toBeLessThanOrEqual(.05);
        y = next;
      }
    }
  });

  // Jen Povltavská: pevný parapet, chodník za čelem a trolej. Pásy Jižní spojky mají dál svodidlo jako ostatní
  // mosty rychlostních silnic a zkouší je underpassDecks.test.ts.
  for (const id of [134468539]) {
    const item = items.find((b) => b.id === id)!, hw = item.w / 2, p = item.p;
    // Vozovka pod mostem a půdorys desky, po kterém se měří vůle.
    const near = (x: number, z: number) => p.some((_, k) => k > 1 && k % 2 === 0 && distance(x, z, p[k - 2], p[k - 1], p[k], p[k + 1]) < hw + .3);

    // Na nízkých koncích by pád na svah měřil asi 2 m, ze zvednuté části na vozovku 5 až 7 m.
    it(`${id}: z desky se po celé délce nedá spadnout`, { timeout: 120_000 }, async () => {
      const { bridges, terrain } = await built;
      const player = walker(new Collision(terrain, bridges, [], [], []));
      let worst = 0, probes = 0;
      const open: string[] = [];
      const west = Math.min(p[0], p[p.length - 2]), east = Math.max(p[0], p[p.length - 2]);
      // Deska je s chodníky širší než cesta v datech; parapet vede 25 cm od hrany.
      const rail = bridges.segsAt(p[4], p[5]).find((s) => s.id === id)!.hw - .25;
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, length = Math.hypot(dx, dz), ux = dx / length, uz = dz / length;
        for (let d = .5; d < length - .25; d += .1) for (const side of [-1, 1]) {
          const x = ax + ux * d + uz * side * rail, z = az + uz * d - ux * side * rail;
          if (!bridges.deckGuards.some((g) => distance(x, z, g.ax, g.az, g.bx, g.bz) < .12)) open.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
        for (let d = 1; d < length; d += 2) for (const side of [-1, 1]) for (const skew of [0, .9, -.9]) {
          const x = ax + ux * d, z = az + uz * d, y = bridges.deckAt(x, z)!, yaw = Math.atan2(uz * side, -ux * side) + skew;
          player.spawn(x, z, yaw, y);
          let from = y, left = x;
          for (let n = 0; n < 160; n++) {
            player.update(.05, yaw);
            if (!player.onGround) continue;
            // Jen pád z boku mostu. Za jeho čely pokračuje ulice po terénu, tam parapet být nemůže.
            if (left > west && left < east) worst = Math.max(worst, from - player.pos.y);
            from = player.pos.y; left = player.pos.x;
          }
          probes++;
        }
      }
      expect(open.slice(0, 10)).toEqual([]);
      expect(probes).toBeGreaterThan(100);
      expect(worst).toBeLessThan(1);
    });

    it(`${id}: z jižního chodníku se za východním čelem sejde bez skoku přes metr`, async () => {
      const { bridges, terrain } = await built;
      const player = walker(new Collision(terrain, bridges, [], [], []));
      for (const z of [-2597.5, -2597, -2596.5]) {
        const yaw = Math.atan2(1, .026), y = bridges.deckAt(3769, z)!;
        player.spawn(3769, z, yaw, y);
        let from = y, worst = 0;
        for (let n = 0; n < 90; n++) { player.update(.05, yaw); if (player.onGround) { worst = Math.max(worst, from - player.pos.y); from = player.pos.y; } }
        expect(player.pos.x, `z ${z}`).toBeGreaterThan(3778);
        expect(worst, `z ${z}`).toBeLessThan(.8);
      }
    });

    it(`${id}: trolej tramvaje i trolejbusu je aspoň 0,3 m pod deskou`, { timeout: 60_000 }, async () => {
      const { bridges, terrain } = await built;
      const collision = new Collision(terrain, bridges, [], [], []), ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0);
      bridges.group.updateMatrixWorld(true);
      const soffit = (x: number, z: number) => {
        ray.set(new THREE.Vector3(x, collision.standAt(x, z) + 2, z), up);
        return ray.intersectObject(bridges.group, true)[0]?.point.y;
      };
      let tram = 0, trolley = 0;
      const wire: number[][] = [];
      const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
      const tx = Math.floor((Math.min(...xs) + Math.max(...xs)) / 1000), tz = Math.floor((Math.min(...zs) + Math.max(...zs)) / 1000);
      for (const track of decodeTile(bytes(`t_${tx}_${tz}.bin`)).rails) {
        if (track.t !== 'tram') continue;
        for (let i = 2; i < track.p.length; i += 2) {
          const ax = track.p[i - 2], az = track.p[i - 1], length = Math.hypot(track.p[i] - ax, track.p[i + 1] - az);
          for (let d = 0; d < length; d += .5) {
            const x = ax + (track.p[i] - ax) * d / length, z = az + (track.p[i + 1] - az) * d / length;
            if (!near(x, z)) continue;
            const under = soffit(x, z);
            if (under === undefined) continue;
            tram++;
            expect(under - collision.standAt(x, z) - contactHeight(x, z), `tramvaj ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThanOrEqual(.3);
          }
        }
      }
      // Drát trolejbusu stejně, jako ho staví Transit: vrcholy z wireStations, mezi nimi tětiva.
      for (const path of TROLLEY.wires) {
        const track = new Polyline(path);
        let prev: number[] | null = null;
        for (const s of wireStations(track)) {
          const [x, z, h] = track.sample(s);
          const y: number = collision.groundAt(x, z, prev ? prev[1] - 3.6 : 1e9).y + wireLift(x, z), nx = Math.cos(h), nz = -Math.sin(h);
          if (prev) for (let t = 0; t <= 1; t += .02) wire.push([prev[0] + (x - prev[0]) * t, prev[1] + (y - prev[1]) * t, prev[2] + (z - prev[2]) * t]);
          if (prev) for (const o of [-.3, .3]) for (let t = 0; t <= 1; t += .02) {
            const qx = prev[0] + (x - prev[0]) * t + nx * o, qy = prev[1] + (y - prev[1]) * t, qz = prev[2] + (z - prev[2]) * t + nz * o;
            if (!near(qx, qz)) continue;
            const under = soffit(qx, qz);
            if (under === undefined) continue;
            trolley++;
            expect(under - qy, `trolejbus ${qx.toFixed(1)}, ${qz.toFixed(1)}`).toBeGreaterThanOrEqual(.3);
          }
          prev = [x, y, z];
        }
      }
      expect(tram).toBeGreaterThan(0);
      expect(trolley).toBeGreaterThan(0);
      // Výložník stožáru sedí těsně nad drátem i tam, kde je drát snížený.
      let arms = 0;
      for (let i = 0; i < TROLLEY.poles.length; i += 4) {
        const [, , x, z] = TROLLEY.poles.slice(i, i + 4);
        if (!p.some((_, k) => k % 2 === 0 && Math.hypot(x - p[k], z - p[k + 1]) < 25)) continue;
        const best = wire.reduce((a, b) => Math.hypot(b[0] - x, b[2] - z) < Math.hypot(a[0] - x, a[2] - z) ? b : a);
        if (Math.hypot(best[0] - x, best[2] - z) > 3) continue;
        arms++;
        const arm = armHeight(collision, x, z), under = soffit(x, z);
        expect(arm - best[1], `výložník ${x}, ${z}`).toBeGreaterThan(0);
        expect(arm - best[1], `výložník ${x}, ${z}`).toBeLessThan(.6);
        if (under !== undefined) expect(under - arm, `výložník pod deskou ${x}, ${z}`).toBeGreaterThan(0);
      }
      expect(arms).toBeGreaterThan(0);
    });
  }

  it('dlouhý most: nad Strakonickou a Nádražní je aspoň 4,2 m, sklon nejvýš 6 % a konce sedí na zemi', async () => {
    const { bridges, terrain } = await built;
    for (const id of LINE_IDS) {
      const item = [...items, ...decodeBase(bytes('base.bin')).bridgeRails].find((b) => b.id === id)!;
      const p = crestAxis(id, Array.from(item.p));
      for (let i = 0; i < p.length; i += 2) expect(bridges.deckAt(p[i], p[i + 1]), `${id} x ${p[i].toFixed(0)}`).not.toBeNull();
      for (const i of [0, p.length - 2]) expect(Math.abs(bridges.deckAt(p[i], p[i + 1])! - terrain.heightAt(p[i], p[i + 1])), `${id} konec ${p[i].toFixed(0)}`).toBeLessThan(.4);
      // Sklon po krocích nejvýš 3 m přes celou délku, tedy i na obou krajních dílech.
      for (let i = 2; i < p.length; i += 2) {
        const run = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        if (run < .5) continue;
        const rise = bridges.deckAt(p[i], p[i + 1])! - bridges.deckAt(p[i - 2], p[i - 1])!;
        expect(Math.abs(rise / run), `${id} sklon x ${p[i].toFixed(0)}`).toBeLessThan(.065);
      }
      // Strakonická (dva směry) a Nádražní (dvě větve); deska je 0,8 m silná.
      const z = item.p[1]; // Na západě vede osa rovně, jen východní konce stezek uhýbají.
      for (const x of [-793, -784, -768, -757]) expect(bridges.deckAt(x, z)! - .8 - terrain.heightAt(x, z), `${id} x ${x}`).toBeGreaterThan(4.2);
    }
  });

  it('dlouhý most: po ose vozovky se přejede ze země na zem bez skoku', async () => {
    const { bridges, terrain } = await built;
    const collision = new Collision(terrain, bridges, [], [], []);
    const item = items.find((b) => b.id === LINE_IDS.find((id) => id === 1038337191))!, z = item.p[1];
    let y = collision.groundAt(-860, z, terrain.heightAt(-860, z) + .5).y;
    for (let x = -859; x <= -410; x++) {
      const next = collision.groundAt(x, z, y + .5).y;
      expect(Math.abs(next - y), `x ${x}`).toBeLessThan(.35);
      y = next;
    }
  });

  it('dlouhý most: stojí na pilířích a mezi pásy na mostě nevedou zdi', async () => {
    const { bridges } = await built;
    const piers = bridges.supportAudit.filter((p) => p.bridge === 'Most nad Strakonickou');
    expect(piers.map((p) => p.x)).toEqual(LINE_PIERS.map((p) => p.x));
    for (const pier of piers) expect(pier.top - pier.bottom).toBeGreaterThan(3);
    const guards = bridges.deckGuards.filter((g) => g.ax > -828 && g.ax < -434 && g.az > 4120 && g.az < 4160);
    expect(guards.length).toBeGreaterThan(50);
    for (const g of guards) expect(Math.abs((g.az + g.bz) / 2 - 4143), `zeď u ${g.ax.toFixed(0)}, ${g.az.toFixed(1)}`).toBeGreaterThan(5);
  });

  // Zhuštěná osa nemá díl tak dlouhý, aby na něj obecný pilíř vyšel; nad vodou to hlídá tenhle test.
  it('zvednuté mosty: nad vodou není místo dál než 50 m od podpory', async () => {
    const { bridges, terrain } = await built;
    const base = decodeBase(bytes('base.bin'));
    const all = [...base.bridges, ...base.bridgeRails];
    const axes = [...[...LINE_IDS, ...CREST_IDS, ...HIGH_DECK_IDS].map((id) => ({ id, p: crestAxis(id, Array.from(all.find((b) => b.id === id)!.p)) })), ...rokytkaTracks];
    const bare: string[] = [];
    let wet = 0;
    for (const { id, p } of axes) for (let i = 2; i < p.length; i += 2) {
      const count = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 4));
      for (let k = 0; k <= count; k++) {
        const x = p[i - 2] + (p[i] - p[i - 2]) * k / count, z = p[i - 1] + (p[i + 1] - p[i - 1]) * k / count;
        if (!terrain.isWater(x, z)) continue;
        wet++;
        if (!bridges.supportAudit.some((s) => Math.hypot(s.x - x, s.z - z) <= 50)) bare.push(`${id} ${x.toFixed(0)},${z.toFixed(0)}`);
      }
    }
    expect(wet).toBeGreaterThan(100);
    expect(bare.slice(0, 10)).toEqual([]);
  });

  it('dlouhý most: před západním koncem koleje nespadnou do prohlubně', async () => {
    const { bridges, terrain } = await built;
    const collision = new Collision(terrain, bridges, [], [], []);
    for (const z of [4141, 4144.5]) {
      let y = collision.groundAt(-846, z, terrain.heightAt(-846, z) + .5).y;
      for (let x = -844; x <= -780; x += 2) {
        const next = collision.groundAt(x, z, y + 1.5).y;
        expect(Math.abs(next - y) / 2, `sklon u x ${x}, z ${z}`).toBeLessThan(.085);
        // Z křižovatky se klesá nejvýš k začátku desky, pod něj ne.
        expect(next, `prohlubeň u x ${x}, z ${z}`).toBeGreaterThan(14.6);
        y = next;
      }
    }
  });

  // Pásy vedou vedle sebe; z žádného se nesmí dát spadnout dolů.
  it('dlouhý most: z desky se nedá spadnout', { timeout: 120_000 }, async () => {
    const { bridges, terrain } = await built;
    const player = walker(new Collision(terrain, bridges, [], [], []));
    const worst: string[] = [];
    let probes = 0;
    for (const id of LINE_IDS) {
      const item = [...items, ...decodeBase(bytes('base.bin')).bridgeRails].find((b) => b.id === id)!;
      const p = crestAxis(id, Array.from(item.p));
      for (let i = 2; i < p.length; i += 8) {
        const ax = p[i - 2], az = p[i - 1], length = Math.hypot(p[i] - ax, p[i + 1] - az), ux = (p[i] - ax) / length, uz = (p[i + 1] - az) / length;
        for (const side of [-1, 1]) for (const skew of [0, .9, -.9]) {
          const y = bridges.deckAt(ax, az)!, yaw = Math.atan2(uz * side, -ux * side) + skew;
          player.spawn(ax, az, yaw, y);
          let from = y;
          for (let n = 0; n < 160; n++) {
            player.update(.05, yaw);
            if (player.onGround) { if (from - player.pos.y > 2.4) worst.push(`${id} ${ax.toFixed(0)},${az.toFixed(0)} → ${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)} ${(from - player.pos.y).toFixed(1)}`); from = player.pos.y; }
          }
          probes++;
        }
      }
    }
    expect(probes).toBeGreaterThan(300);
    expect(worst.slice(0, 20)).toEqual([]);
  });
});
