// Vlastní modely gotických věží (#45): rámce v landmarkRules.TOWERS odpovídají OSM částem v datech dlaždic,
// nahrazené části jsou skryté v dlaždicích i LOD a kolize modelů nechává průjezdy bran volné.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { decodeTile, decodeLod, decodeTerrain, unpackTerrainSync, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { TOWERS, isHiddenBuilding } from '../../src/world/landmarkRules';
import { TOWER_MODELS, TowerKit, clipZ } from '../../src/world/towerModels';
import { GATE, crestPath, fitBrickGateTerrain, wallX } from '../../src/world/brickGatePlan';
import { sampleHeight } from '../../src/world/heightfield';

const dir = new URL('../../public/data/', import.meta.url);
const buf = (f: string) => readFileSync(new URL(f, dir));
const near = (x: number, z: number, r: number): BuildingRec[] => {
  const out: BuildingRec[] = [];
  for (let tz = Math.floor((z - r) / TILE_SIZE); tz <= Math.floor((z + r) / TILE_SIZE); tz++)
    for (let tx = Math.floor((x - r) / TILE_SIZE); tx <= Math.floor((x + r) / TILE_SIZE); tx++)
      for (const b of decodeTile(buf(`world/${tileFile(tx, tz)}`)).buildings) if (Math.hypot(b.p[0] - x, b.p[1] - z) < r) out.push(b);
  return out;
};
/** obrys v rámci věže (lokální u podél osy a, v kolmo) */
const toFrame = (p: ArrayLike<number>, c: [number, number], a: number) => {
  const cs = Math.cos(a), sn = Math.sin(a), out: number[] = [];
  for (let i = 0; i < p.length; i += 2) { const x = p[i] - c[0], z = p[i + 1] - c[1]; out.push(x * cs + z * sn, -x * sn + z * cs); }
  return out;
};
const extent = (p: number[]) => {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { u0 = Math.min(u0, p[i]); u1 = Math.max(u1, p[i]); v0 = Math.min(v0, p[i + 1]); v1 = Math.max(v1, p[i + 1]); }
  return { cu: (u0 + u1) / 2, cv: (v0 + v1) / 2, w: u1 - u0, d: v1 - v0 };
};

describe('gotické věže místo OSM bloků (#45)', () => {
  it('rámec věže odpovídá OSM části ref a nahrazené části v datech existují', () => {
    // pomník Jana Husa nemá OSM část (rámec podle uzlu sochy, tests/unit/monuments.test.ts)
    for (const t of TOWERS.filter((x) => x.ref !== undefined)) {
      const parts = near(t.c[0], t.c[1], t.reach ?? Math.max(40, Math.hypot(t.w, t.d) / 2 + 10));
      const ref = parts.find((b) => b.id === t.ref);
      expect(ref, t.key).toBeDefined();
      const e = extent(toFrame(ref!.p, t.c, t.a));
      // vitusMain: rámec podle jádra renesančního patra 462765679 (14,5 × 15,05 m); od #100 má obrys části i oblé
      // nárožní věžičky na třech rozích (dřív je zjednodušení ukouslo), obalový obdélník je o ně větší
      const tol = t.key === 'vitusMain' ? 1.3 : 0.15;
      expect(Math.hypot(e.cu, e.cv), `${t.key} střed`).toBeLessThan(tol);
      expect(Math.abs(e.w - t.w), `${t.key} šířka`).toBeLessThan(tol);
      expect(Math.abs(e.d - t.d), `${t.key} hloubka`).toBeLessThan(tol);
      expect(e.w, `${t.key} šířka`).toBeGreaterThan(t.w - 0.15);
      expect(e.d, `${t.key} hloubka`).toBeGreaterThan(t.d - 0.15);
      for (const id of t.ids) expect(parts.some((b) => b.id === id), `${t.key}: část ${id}`).toBe(true);
    }
  });
  it('všechny OSM části věže jsou skryté (žádné zdvojení s vlastním modelem), sousední budovy ne', () => {
    for (const name of ['Staroměstská mostecká věž', 'Malostranská mostecká věž', 'Juditina věž', 'Prašná brána', 'Svatomikulášská městská zvonice']) {
      const t = TOWERS.find((x) => x.name === name)!;
      const named = near(t.c[0], t.c[1], 40).filter((b) => b.name === name);
      expect(named.length, name).toBeGreaterThan(0);
      expect(named.filter((b) => !isHiddenBuilding(b)).map((b) => b.id), name).toEqual([]);
    }
    // radniční věž: celá i s kaplí, arkýřem a torzem novogotického křídla je vlastní model, ostatní křídla radnice zůstávají
    const hall = near(-45, 50, 30);
    for (const id of [391354925, 321115101, 482235437, 462411198]) expect(hall.filter((b) => b.id === id).every((b) => isHiddenBuilding(b)), String(id)).toBe(true);
    for (const id of [462411199, 754559124]) expect(hall.find((b) => b.id === id && !isHiddenBuilding(b)), String(id)).toBeDefined();
    // krytý most do Obecního domu je součástí modelu Prašné brány, presbytář sv. Mikuláše pod kopulí součástí modelu kostela
    expect(near(462, 28, 30).filter((b) => b.id === 225234255).every((b) => isHiddenBuilding(b))).toBe(true);
    const choir = near(-1280, -50, 40).filter((b) => b.id === 420783556);
    expect(choir.length).toBeGreaterThan(0);
    expect(choir.every((b) => isHiddenBuilding(b))).toBe(true);
  });
  it('skryje se každá budova ze seznamu ids, i když první bod obrysu leží daleko od rámce', () => {
    const shown: string[] = [];
    for (const f of readdirSync(new URL('../../public/data/world', import.meta.url)).filter((n) => n.startsWith('t_'))) for (const b of decodeTile(buf(`world/${f}`)).buildings) for (const t of TOWERS) if (t.ids.includes(b.id) && !isHiddenBuilding(b)) shown.push(`${t.key} ${b.id}`);
    expect(shown).toEqual([]);
  });

  it('LOD bloky nahrazených věží jsou skryté', () => {
    const lod = decodeLod(buf('world/lod.bin')).tiles.flatMap((t) => t.buildings);
    // skříň orloje s fiálou není v LOD blocích (malá část u věže), stejně tak Mariánský sloup,
    // opěráky katedrály, pomníky také ne (podstavec sv. Václava je pod prahem LOD bloků, Hus a Karel IV. nemají OSM části),
    // ani obě lodi kolejové haly hlavního nádraží lod.bin neobsahuje
    for (const t of TOWERS.filter((x) => x.ids.length && !['orloj', 'wenceslas', 'marianColumn', 'vitusButtress', 'stationHall'].includes(x.key))) {
      const ours = lod.filter((b) => t.ids.includes(b.id) && Math.hypot(b.p[0] - t.c[0], b.p[1] - t.c[1]) < Math.max(30, Math.hypot(t.w, t.d) / 2 + 2));
      expect(ours.length, t.key).toBeGreaterThan(0);
      expect(ours.every((b) => isHiddenBuilding(b)), t.key).toBe(true);
    }
    // stejné id jinde ve městě se neskrývá
    expect(isHiddenBuilding({ id: 93479848, p: [1000, 1000, 1010, 1000, 1010, 1010], h: 30 })).toBe(false);
  });
  it('výzdoba mostního průčelí se vejde do původního počtu trojúhelníků ve všech LOD', () => {
    for (const [lod, budget] of [1674, 666, 446].entries()) {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.oldTownBridge(k);
      let tris = 0;
      k.group.traverse(o => {
        if (o instanceof THREE.Mesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      });
      expect(tris, `LOD ${lod}`).toBeLessThanOrEqual(budget);
    }
  });
  it('kolize modelů: průjezdy bran volné pro auto (r 1 m)', () => {
    // průjezd v lokálním rámci: úsečka podél osy x ve výšce z = v
    const gates: [string, number, number][] = [['oldTownBridge', 0, 2.3], ['powder', 0.1, 3], ['lesserBridge', 9, 1.5]];
    for (const [key, v, slack] of gates) {
      const k = new TowerKit();
      TOWER_MODELS[key](k);
      for (const wall of k.walls) {
        const n = wall.p.length / 2;
        for (let i = 0; i < n; i++) {
          const az = wall.p[i * 2 + 1], bz = wall.p[((i + 1) % n) * 2 + 1];
          // každá hrana leží celá mimo pás průjezdu v ± (1 m + slack)
          const ok = (az >= v + 1 + slack && bz >= v + 1 + slack) || (az <= v - 1 - slack && bz <= v - 1 - slack);
          expect(ok, `${key}: hrana z ${az.toFixed(2)}–${bz.toFixed(2)}`).toBe(true);
        }
      }
    }
  });
  // Sochy ve výklencích kaple stojí 6,6 m nad zemí a kolizi drží sama kaple.
  it.each(Object.keys(TOWER_MODELS).filter(key => key !== 'holyCrossSaints'))('kolize modelů: %s má geometrii i stěny', key => {
    const k = new TowerKit();
    TOWER_MODELS[key](k);
    // opěráky katedrály jsou jedna spojená geometrie
    expect(k.group.children.length, key).toBeGreaterThan(key === 'vitusButtress' ? 0 : 5);
    expect(k.walls.length, key).toBeGreaterThan(0);
  });
  it('Staroměstská radniční věž: doložených 69,5 m, okna jen výjimečně a rozpočet trojúhelníků', () => {
    // torzo křídla 462411198 kreslí model radnice; dům z OSM měl 49 trojúhelníků (stěny 17 hran a plochá střecha).
    // Radnice s orlojem, které jsou vždy v témže záběru, spolu nesmějí přesáhnout dřívější součet i s tímto domem.
    for (const [lod, budget] of [2012 + 6727 + 49, 980 + 960 + 49, 448 + 344 + 49].entries()) {
      const k = new TowerKit(), clock = new TowerKit();
      k.lod = clock.lod = lod;
      TOWER_MODELS.townHall(k);
      TOWER_MODELS.orloj(clock);
      let tris = 0;
      clock.group.traverse((o) => { if (o instanceof THREE.Mesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
      const box = new THREE.Box3();
      k.group.updateMatrixWorld(true);
      k.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
        box.expandByObject(o);
      });
      expect(box.max.y, `LOD ${lod}`).toBeCloseTo(69.5, 1);
      expect(tris, `LOD ${lod}`).toBeLessThanOrEqual(budget);
    }
  });
  it('Týnský chrám (F5 B1): věže nahrazují 22 OSM částí, loď a drobné části zůstávají', () => {
    const tyn = near(80, -18, 45).filter((b) => b.name === 'Matka Boží před Týnem');
    // + 2 kusy zbytku obrysu 379512802 (0–20 m) podél lodi: boční lodě, které části nepokrývají (#100)
    expect(tyn.length).toBe(29);
    expect(tyn.filter((b) => !isHiddenBuilding(b)).map((b) => b.id).sort((a, b) => a - b)).toEqual([379512802, 379512802, 455314032, 462196624, 950050198, 950050199, 951078829]);
    // sousední Týnská škola a dům U Bílého jednorožce zůstávají
    for (const id of [30825032, 30825030]) expect(near(70, -10, 40).find((b) => b.id === id && !isHiddenBuilding(b)), String(id)).toBeDefined();
  });
  it('Týnský chrám: výšky, štít mezi věžemi a hrubší úrovně detailu', () => {
    const build = (key: string, lod: number) => {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS[key](k);
      let tris = 0;
      const box = new THREE.Box3();
      k.group.updateMatrixWorld(true);
      k.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        box.expandByObject(m);
      });
      return { k, tris, box };
    };
    const n = build('tynNorth', 0), s = build('tynSouth', 0);
    // Eva do 80 m, Adam o 1 m vyšší (vrchol makovice), obě věže s ochozem nad 53 m
    expect(n.box.max.y).toBeCloseTo(80, 0);
    expect(s.box.max.y - n.box.max.y).toBeCloseTo(1, 1);
    // štít severní věže sahá k jižní věži (v rámci severní věže 15,6 m od osy), jižní věž je bez štítu
    expect(n.box.max.z).toBeGreaterThan(15);
    expect(n.box.max.z).toBeLessThan(16);
    expect(s.box.max.z).toBeLessThan(6.5);
    // kolize: těleso do 55 m a jádro helmice
    expect(Math.max(...n.k.walls.map((w) => w.top))).toBeGreaterThan(65);
    for (const key of ['tynNorth', 'tynSouth']) {
      const t = [0, 1, 2].map((l) => build(key, l).tris);
      console.log(key, 'trojúhelníky', t.join(' / '));
      expect(t[0], key).toBeLessThan(4000);
      expect(t[1], key).toBeLessThan(t[0] * 0.7);
      expect(t[2], key).toBeLessThan(t[1]);
    }
  });
  it('hlavní věž sv. Víta a kostel na Vyšehradě: nahrazené části skryté', () => {
    const vitus = near(-1494, -353, 60).filter((b) => b.name === 'Katedrála svatého Víta, Václava a Vojtěcha' || b.name === 'Velká jižní věž katedrály sv. Víta');
    const main = TOWERS.find((t) => t.key === 'vitusMain')!;
    for (const id of main.ids) expect(vitus.find((b) => b.id === id && isHiddenBuilding(b)), String(id)).toBeDefined();
    // loď, příčná loď a střechy kaplí kolem věže zůstávají
    for (const id of [565398669, 279536188, 532171883, 243800050]) expect(vitus.find((b) => b.id === id && !isHiddenBuilding(b)), String(id)).toBeDefined();
    const vys = near(-260, 2566, 45).filter((b) => b.name === 'svatý Petr a Pavel');
    expect(vys.map((b) => b.id).sort((a, b) => a - b)).toEqual([454748868, 454748869, 454748870, 511065344, 511065345]);
    expect(vys.every((b) => isHiddenBuilding(b))).toBe(true);
  });
  it('hlavní věž sv. Víta 96,5 m, věže na Vyšehradě 58 m, kolize a hrubší úrovně detailu', () => {
    const build = (key: string, lod: number) => {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS[key](k);
      let tris = 0;
      const box = new THREE.Box3();
      k.group.updateMatrixWorld(true);
      k.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        box.expandByObject(m);
      });
      return { k, tris, box };
    };
    for (const lod of [1, 2]) {
      const { k } = build('vitusMain', lod);
      const openings = k.group.children.filter(o => o.position.y === 55);
      expect(openings).toHaveLength(12);
      expect(openings.filter(o => o.position.z > 7.5)).toHaveLength(3);
    }
    const v = build('vitusMain', 0);
    const piers = build('vitusButtress', 0);
    // Před členěním III. nádvoří 4 272 + 800 trojúhelníků.
    expect(v.tris + piers.tris).toBeLessThanOrEqual(4272 + 800 + 6000);
    expect(piers.k.group.children).toHaveLength(1);
    expect(piers.tris).toBe(2720);
    expect(v.box.max.y).toBeCloseTo(96.5, 1);
    // předsazená část v obrysu OSM tělesa (jižní líc z ≈ 16 m), renesanční patro a helmice v ose rámce
    expect(v.box.max.z).toBeLessThan(16.6);
    expect(v.box.min.z).toBeGreaterThan(-11.2);
    expect(Math.max(...v.k.walls.map((w) => w.top))).toBeGreaterThan(80);
    const c = build('vysehradChurch', 0), site = TOWERS.find((x) => x.key === 'vysehradChurch')!;
    expect(c.box.max.y).toBeCloseTo(58, 1);
    // průčelí s opěráky a sokl přesahují obrys OSM nejvýš o vyložení opěráků
    expect(c.box.max.x - c.box.min.x).toBeLessThan(site.w + 4);
    expect(c.box.max.z - c.box.min.z).toBeLessThan(site.d + 4);
    expect(Math.max(...c.k.walls.map((w) => w.top))).toBeGreaterThan(36);
    for (const key of ['vitusMain', 'vysehradChurch']) {
      const t = [0, 1, 2].map((l) => build(key, l).tris);
      console.log(key, 'trojúhelníky', t.join(' / '));
      expect(t[0], key).toBeLessThan(key === 'vitusMain' ? 6000 : 4732);
      expect(t[1], key).toBeLessThan(t[0] * 0.75);
      expect(t[2], key).toBeLessThan(t[1]);
    }
  });
  it('clipZ ořízne obrys polorovinou', () => {
    const sq = [-1, -1, 1, -1, 1, 1, -1, 1];
    expect(clipZ(sq, 0, 1)).toEqual([1, 0, 1, 1, -1, 1, -1, 0]);
    expect(clipZ(sq, 0, -1)).toEqual([-1, -1, 1, -1, 1, 0, -1, 0]);
  });
});

it('Národní divadlo: osm skrytých částí, bez zásahu do Nové scény', () => {
  const site = TOWERS.find(t => t.key === 'nationalTheatre')!;
  const parts = near(...site.c, 90);
  expect(parts.filter(b => site.ids.includes(b.id) && isHiddenBuilding(b))).toHaveLength(8);
  // Obrys 27247992 nahrazuje pět OSM částí; geometrie se nesmí skrýt bez ohledu na jméno.
  for (const id of [542222507, 1191761313, 1191761314, 1191761315, 1191761316]) {
    const part = parts.find(b => b.id === id);
    expect(part, `Nová scéna: část ${id}`).toBeDefined();
    expect(isHiddenBuilding(part!), `Nová scéna: část ${id}`).toBe(false);
  }
  const counts = [0, 1, 2].map(lod => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS[site.key](k);
    return k.group.children.reduce((sum, o) => {
      const g = (o as THREE.Mesh).geometry;
      return sum + (g.index?.count ?? g.attributes.position.count) / 3;
    }, 0);
  });
  console.log('Národní divadlo, trojúhelníky LOD0/1/2:', counts.join(' / '));
  expect(counts[0]).toBeLessThan(8700);
  expect(counts[1]).toBeLessThan(3000);
  expect(counts[2]).toBeLessThan(1200);
});

it('Kostel sv. Voršily: obrys i vyšší střešní část nahrazují dvě obecné OSM hmoty', () => {
  const site = TOWERS.find(t => t.key === 'stUrsula')!;
  const parts = near(...site.c, 50);
  for (const id of site.ids) {
    const part = parts.find(b => b.id === id);
    expect(part, `OSM část ${id}`).toBeDefined();
    expect(isHiddenBuilding(part!), `OSM část ${id}`).toBe(true);
  }
  expect(parts.find(b => b.id === 27804980 && !isHiddenBuilding(b)), 'sousední školní křídlo').toBeDefined();
});

describe('novorenesanční paláce (#215)', () => {
  for (const key of ['rudolfinum', 'nationalMuseum']) it(key + ': všechny části skryté, silueta zachována', () => {
    const site = TOWERS.find(s => s.key === key)!;
    const named = near(...site.c, 90).filter(b => b.name === site.name);
    expect(new Set(named.map(b => b.id))).toEqual(new Set(site.ids));
    expect(named.every(isHiddenBuilding)).toBe(true);
    const levels = [0, 1, 2].map(lod => {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS[key](k);
      const top = new THREE.Box3().setFromObject(k.group).max.y;
      const tris = k.group.children.reduce((sum, mesh) => {
        const g = (mesh as THREE.Mesh).geometry;
        return sum + (g.index?.count ?? g.attributes.position.count) / 3;
      }, 0);
      return { top, tris };
    });
    expect(levels[2].top).toBeCloseTo(levels[0].top, 0);
    expect(levels[0].tris).toBeLessThan(20000);
    expect(levels[1].tris).toBeLessThan(levels[0].tris);
    expect(levels[2].tris).toBeLessThan(levels[1].tris);
  });
});

it('Národní muzeum: žádná úroveň nemá víc trojúhelníků než dřív, rampa je pochozí', () => {
  // počty modelu před přestavbou (#1412)
  const before = [12182, 2410, 1176];
  before.forEach((limit, lod) => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.nationalMuseum(k);
    const tris = k.group.children.reduce((sum, mesh) => {
      const g = (mesh as THREE.Mesh).geometry;
      for (const v of g.attributes.position.array) if (!Number.isFinite(v)) throw new Error('vadná souřadnice');
      return sum + (g.index?.count ?? g.attributes.position.count) / 3;
    }, 0);
    expect(tris, `LOD${lod}`).toBeLessThanOrEqual(limit);
    expect(k.floorAt!(0, 45)).toBeCloseTo(4.4, 5); // plošina před vchodem
    expect(k.floorAt!(28, 45)).toBeLessThan(k.floorAt!(20, 45)!); // nájezd klesá od portiku
    expect(k.floorAt!(0, 70)).toBeUndefined(); // kašna a náměstí
  });
});

it('Klementinum: skryje obě části věže, nikoli kolej s nádvořími; výšky odpovídají modelu IPR', () => {
  const site = TOWERS.find(s => s.key === 'klementinum')!;
  const parts = near(...site.c, 175);
  for (const id of site.ids) expect(parts.some(b => b.id === id && isHiddenBuilding(b))).toBe(true);
  expect(parts.some(b => b.id === 3366616 && !isHiddenBuilding(b))).toBe(true);
  const tris = [0, 1, 2].map(lod => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS[site.key](k);
    expect(new THREE.Box3().setFromObject(k.group).max.y).toBeCloseTo(55.3, 1);
    expect(k.walls[0].top).toBeCloseTo(35.8, 1);
    return k.group.children.reduce((sum, mesh) => {
      const g = (mesh as THREE.Mesh).geometry;
      return sum + (g.index?.count ?? g.attributes.position.count) / 3;
    }, 0);
  });
  console.log('Klementinum, trojúhelníky LOD0/1/2:', tris.join(' / '));
  expect(tris[0]).toBeLessThan(4000);
  expect(tris[1]).toBeLessThan(tris[0] / 2);
  // zástupce drží ochoz a okna: hladký hranol byl vidět přes střechy jako holý sloup
  expect(tris[2]).toBeLessThanOrEqual(96);
});

it('Klementinum: báň má normály plynulé po výšce, hrany osmiúhelníku zůstávají', () => {
  const k = new TowerKit(); TOWER_MODELS.klementinum(k);
  const domes = (k.group.children as THREE.Mesh[]).filter((m) => { const b = new THREE.Box3().setFromObject(m); return Math.abs(b.min.y - 43.1) < 0.01 && Math.abs(b.max.y - 49) < 0.01; });
  expect(domes).toHaveLength(1);
  const p = domes[0].geometry.attributes.position, n = domes[0].geometry.attributes.normal, v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i), seen = new Map<string, Set<string>>();
  for (let i = 0; i < p.count; i += 3) {
    const face = new THREE.Triangle(v(i), v(i + 1), v(i + 2)).getNormal(new THREE.Vector3());
    for (let j = i; j < i + 3; j++) {
      const m = new THREE.Vector3().fromBufferAttribute(n, j);
      expect(m.length()).toBeCloseTo(1, 4);
      expect(m.dot(face)).toBeGreaterThan(0.2); // míří ven stejně jako plocha
      const key = [p.getX(j), p.getY(j), p.getZ(j)].map((c) => c.toFixed(3)).join();
      (seen.get(key) ?? seen.set(key, new Set()).get(key)!).add([m.x, m.y, m.z].map((c) => c.toFixed(3)).join());
    }
  }
  // v každém vrcholu se potkávají jen dvě strany osmiúhelníku, sousední pásy mají normálu společnou
  for (const s of seen.values()) expect(s.size).toBe(2);
});

it('Cihelná brána: průjezd i průchody jsou volné, nad nimi vede pochozí koruna a terén leží pod oběma', () => {
  const site = TOWERS.find((t) => t.key === 'brickGate')!, k = new TowerKit(); TOWER_MODELS.brickGate(k);
  const inside = (p: number[], x: number, z: number): boolean => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const cs = Math.cos(site.a), sn = Math.sin(site.a);
  const raw = decodeTerrain(unpackTerrainSync(buf('terrain.bin'))); fitBrickGateTerrain(raw);
  const ground = (x: number, z: number) => sampleHeight(raw, site.c[0] + x * cs - z * sn, site.c[1] + x * sn + z * cs) - site.datum!;
  for (const z of [0, 1.1, -1.1, 3.65, -3.65]) for (let x = -14; x < 16; x += 0.25) {
    expect(k.walls.some((w) => inside(w.p, x, z)), `x ${x} z ${z}`).toBe(false);
    if (x > GATE.xi && x < GATE.xo) {
      expect(ground(x, z), `terén x ${x} z ${z}`).toBeLessThan(k.floorAt!(x, z)!);
      expect(k.crownAt!(x, z, k.floorAt!(x, z)!)).toBeUndefined();
      expect(k.crownAt!(x, z, GATE.deck)).toBe(GATE.deck);
    }
  }
  // cesta po hradbě nemá schod vyšší než 0,4 m a nikde nezapadá do terénu
  for (let z = -90, y = NaN; z <= 96; z += 0.5) {
    const x = crestPath(z), next = k.crownAt!(x, z, Infinity)!;
    expect(next, `koruna z ${z}`).toBeGreaterThan(ground(x, z) - 0.1);
    if (!Number.isNaN(y)) expect(Math.abs(next - y), `krok z ${z}`).toBeLessThan(0.4);
    y = next;
  }
  // zeď je zvenku vidět aspoň v polovině výšky, na většině délky skoro celá
  let open = 0, n = 0;
  for (let z = -72; z <= 85; z += 3) if (Math.abs(z) > 8) { n++; if (ground(wallX(z) + 1.5, z) < 1.5) open++; }
  expect(open / n).toBeGreaterThan(0.85);
  expect(near(...site.c, 40).some((b) => b.id === 51700613 && isHiddenBuilding(b))).toBe(true);
});

it('Leopoldova a Táborská brána: průjezd i průchody pro pěší zůstávají volné, části OSM jsou skryté', () => {
  const inside = (p: number[], x: number, z: number): boolean => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  for (const [key, lanes] of [['leopoldGate', [0, 1.8, -1.8, 5.05, -5.05]], ['taborGate', [0, 1.6, -1.6, 7.3]]] as [string, number[]][]) {
    const site = TOWERS.find((t) => t.key === key)!, k = new TowerKit(); TOWER_MODELS[key](k);
    for (const z of lanes) for (let x = -6.5; x < 14; x += 0.25) expect(k.walls.some((w) => inside(w.p, x, z)), `${key} x ${x} z ${z}`).toBe(false);
    const parts = near(...site.c, 40);
    for (const id of site.ids) expect(parts.some((b) => b.id === id && isHiddenBuilding(b)), String(id)).toBe(true);
  }
});
