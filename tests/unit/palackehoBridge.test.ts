import { readFileSync } from 'node:fs';
import { type BatchedMesh, type BufferAttribute, Color, type InterleavedBufferAttribute, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { layoutLamps } from '../../src/city/lampLayout';
import { Bridges, strip } from '../../src/world/Bridges';
import { archAt } from '../../src/world/charlesLayout';
import { Collision } from '../../src/world/Collision';
import {
  onPalackehoApron, PALACKEHO, PALACKEHO_APRON, PALACKEHO_FRAME as f, PALACKEHO_PARAPET, PALACKEHO_PIERS, palackehoLamps, palackehoProfile, palackehoSpans,
} from '../../src/world/palackehoLayout';
import { BRIDGE_COURSE, BRIDGE_PATTERN, buildPalackehoBridge, PALACKEHO_STONE, palackehoDeck } from '../../src/world/palackehoModel';
import { DECK_ENDS } from '../../src/world/streetLevels';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const local = (p: ArrayLike<number>) => Array.from({ length: p.length / 2 }, (_, i) =>
  [f.station(p[i * 2], p[i * 2 + 1]), f.offset(p[i * 2], p[i * 2 + 1])]);
const onBridge = (r: { p: ArrayLike<number> }) => local(r.p).some(([s, o]) => s > -3 && s < f.length + 3 && Math.abs(o) < 10);
const bridges = new Bridges({ ...base, bridges: base.bridges.filter(onBridge), bridgeRails: base.bridgeRails.filter(onBridge) }, terrain);
const collision = new Collision(terrain, bridges);
const deck = palackehoDeck(terrain);
const spans = palackehoSpans(deck.height, deck.level, archAt);

describe('Palackého most', () => {
  it('drží výšky ze zaměření a na obou koncích navazuje na ulici bez schodu', () => {
    const [east, west] = DECK_ENDS.palackeho, p = palackehoProfile(185.1, [east, west]);
    expect(p.height(110)).toBeGreaterThan(11.7);
    expect(p.height(150)).toBeCloseTo(12.11, 2);
    expect(p.height(0)).toBeCloseTo(east, 6);
    expect(p.height(f.length)).toBeCloseTo(west, 6);
    const slopes: number[] = [];
    for (let i = 1; i < p.breaks.length; i++) {
      const [a, b] = [p.breaks[i - 1], p.breaks[i]];
      expect(b).toBeGreaterThan(a);
      slopes.push((p.height(b) - p.height(a)) / (b - a));
      // mezi zlomy je profil přímý, deska proto sedí na kolizi
      expect(p.height((a + b) / 2)).toBeCloseTo((p.height(a) + p.height(b)) / 2, 6);
    }
    // výšky ulice jsou z DMR 5G u konců mostu (197,57 a 197,30 m n. m.)
    expect(east + 185.1).toBeCloseTo(197.57, 1);
    expect(west + 185.1).toBeCloseTo(197.3, 1);
    expect(Math.max(...slopes.map(Math.abs))).toBeLessThan(0.05);
    slopes.slice(1).forEach((s, i) => expect(Math.abs(s - slopes[i]), `zlom ${p.breaks[i + 1]} m`).toBeLessThan(0.03));
  });

  it('předmostí na náměstí je ve výšce mostu a široké jako ústí křižovatky', () => {
    expect(onPalackehoApron(-3, 8)).toBe(true);
    expect(onPalackehoApron(-3, 12)).toBe(false);
    expect(onPalackehoApron(-6.8, 13)).toBe(true);
    expect(onPalackehoApron(3, 0)).toBe(false);
    for (const [s, o] of [[-1, 0], [-1, 7], [-5, -10], [-6, 11]]) {
      const { x, z } = f.at(s, o);
      expect(bridges.deckAt(x, z)).toBeCloseTo(deck.height(0), 2);
    }
  });

  it('leží celý na jedné desce v ose mezi oběma směry i kolejemi', () => {
    const lanes = base.bridges.filter(r => r.name === PALACKEHO && r.p.length >= 8).map(r => local(r.p));
    const offsets = lanes.map(l => l.filter(([s]) => s > 5 && s < 240).map(([, o]) => o)).flat();
    expect(Math.min(...offsets)).toBeLessThan(-3.5);
    expect(Math.max(...offsets)).toBeGreaterThan(3.5);
    for (let s = 10; s < 240; s += 7) for (const o of [-7, -4, 0, 4, 7]) {
      const { x, z } = f.at(s, o);
      expect(bridges.deckAt(x, z)).toBeCloseTo(deck.height(s), 3);
    }
    for (const o of [-8.2, 8.2]) {
      const { x, z } = f.at(120, o);
      expect(bridges.deckAt(x, z)).toBeNull();
    }
  });

  it('má sedm kleneb mezi pilíři a pod nimi volný průjezd pro lodě', () => {
    expect(spans).toHaveLength(7);
    for (const { a, b, crown, rise } of spans) {
      expect(b - a).toBeGreaterThan(22);
      expect(rise).toBeGreaterThan(2);
      for (let k = 0; k <= 20; k++) {
        const s = a + (b - a) * k / 20;
        expect(deck.height(s) - archAt(a, b, crown, rise, s).y).toBeGreaterThan(1.65);
      }
      const { x, z } = f.at((a + b) / 2);
      expect(collision.hitsBridgeNavigation(x, z, 1.8, terrain.waterLevelAt(x, z), 3.4)).toBe(false);
    }
    for (const s of PALACKEHO_PIERS) for (const o of [-8, -5, 5, 8]) {
      const { x, z } = f.at(s, o);
      expect(collision.hitsBridgeNavigation(x, z, 2.7, terrain.waterLevelAt(x, z), 1)).toBe(true);
    }
    expect(bridges.supportAudit.filter(a => a.bridge === PALACKEHO)).toHaveLength(6);
    expect(bridges.supportAudit.some(a => a.source === 'generic')).toBe(false);
  });

  it('nepustí chodce přes zábradlí a v arkýři mu nechá místo', () => {
    const walk = (s: number, o: number) => {
      const { x, z } = f.at(s, o);
      return collision.resolve(x, z, 0.35, deck.height(s)).hit;
    };
    for (let s = 12; s < 240; s += 5.3) for (const side of [-1, 1]) {
      expect(walk(s, side * 6)).toBe(false);
      if (PALACKEHO_PIERS.every(p => Math.abs(p - s) > 2.5)) expect(walk(s, side * (PALACKEHO_PARAPET.offset - 0.3))).toBe(true);
    }
    for (const s of PALACKEHO_PIERS) for (const side of [-1, 1]) {
      expect(walk(s, side * 7.4)).toBe(false);
      expect(walk(s, side * 8.5)).toBe(true);
    }
  });

  it('má v arkýřích podlahu všude, kam zábradlí postavu pustí', () => {
    let beyond = 0;
    for (const s of PALACKEHO_PIERS) for (const side of [-1, 1]) {
      for (let ds = -2.4; ds <= 2.4; ds += 0.1) for (let o = 6; o <= 9; o += 0.05) {
        const { x, z } = f.at(s + ds, side * o);
        if (collision.resolve(x, z, 0.35, deck.height(s)).hit) continue;
        // za zdí, mimo dosah postavy z mostu
        if (o > 7.1 && Math.hypot(ds, o - 6.75) > 1.75) continue;
        const floor = bridges.deckAt(x, z);
        expect(floor, `pilíř ${s}, ${ds.toFixed(1)} / ${(side * o).toFixed(2)}`).not.toBeNull();
        expect(Math.abs(floor! - deck.height(s + ds))).toBeLessThan(0.25);
        expect(Math.abs(collision.groundAt(x, z, deck.height(s)).y - floor!)).toBeLessThan(0.1);
        if (o > 7.65) beyond++;
      }
      // podlaha nepřesahuje arkýř a deska se po stranách nerozšířila
      for (const [ds, o] of [[0, 8.9], [2.3, 7.8], [-2.3, 7.8]]) {
        const { x, z } = f.at(s + ds, side * o);
        expect(bridges.deckAt(x, z)).toBeNull();
      }
    }
    expect(beyond).toBeGreaterThan(200);
  });

  it('dvanáct lamp stojí v arkýřích, svítí nad vozovku a nenahrazují je generované', () => {
    const lamps = palackehoLamps();
    expect(bridges.palackehoLamps).toHaveLength(12);
    for (const { x, z, side, yaw } of lamps) {
      const tip = f.offset(x + Math.sin(yaw), z + Math.cos(yaw));
      expect(f.offset(x, z) - tip).toBeCloseTo(side, 6);
    }
    const generated = layoutLamps(base.bridges.filter(onBridge), []);
    expect(generated.filter(l => f.station(l.x, l.z) > 5 && f.station(l.x, l.z) < 240 && Math.abs(f.offset(l.x, l.z)) < 9)).toEqual([]);
  });

  it('zůstává v rozpočtu a vzory mají platnou souřadnici', () => {
    const { pieces } = buildPalackehoBridge(deck, terrain, strip);
    const count = (list: typeof pieces) => list.reduce((n, p) => n + (p.geo.index?.count ?? p.geo.attributes.position.count) / 3, 0);
    expect(count(pieces)).toBeLessThan(2700);
    expect(count(pieces.filter(p => p.far))).toBeLessThan(1900);
    const greens = new Set<number>(), bays = new Set<number>();
    for (const { geo } of pieces.filter(p => p.geo.userData.ownColor)) {
      const c = geo.attributes.color;
      for (let i = 0; i < c.count; i++) {
        // oblý arkýř nese v zelené polohu po obvodu, ne v normále (jinak se vzor rozpadne na šum)
        if (Math.abs(c.getX(i) - BRIDGE_PATTERN.red) > 0.01) continue; // zdivo s vlastní barvou
        const green = c.getY(i), bay = (green - BRIDGE_PATTERN.bay) / BRIDGE_PATTERN.bayWidth;
        if (bay > -0.01) {
          expect(bay).toBeLessThan(1.01);
          bays.add(Math.round(bay * 100) / 100);
        } else greens.add(Math.round(green * 100) / 100);
        expect(c.getZ(i)).toBeGreaterThanOrEqual(0);
        // kuželky pokračují nad hlavicí dovnitř krycí desky
        expect(c.getZ(i)).toBeLessThanOrEqual(bay > -0.01 || Math.abs(green - BRIDGE_PATTERN.baluster) < 1e-4 ? 1.16 : 1);
      }
    }
    expect([...greens].sort()).toEqual([BRIDGE_PATTERN.ring, BRIDGE_PATTERN.baluster, BRIDGE_PATTERN.console]);
    expect([...bays].sort()).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('nemá mezi pilířem a vyšší patou klenby průhled', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
    const steps = PALACKEHO_PIERS.map((_, i) => [spans[i].crown - spans[i].rise, spans[i + 1].crown - spans[i + 1].rise]);
    expect(Math.max(...steps.map(([a, b]) => Math.abs(a - b)))).toBeGreaterThan(0.5);
    steps.forEach(([a, b], i) => {
      const side = b > a ? 1 : -1, y = (a + b) / 2, p = f.at(PALACKEHO_PIERS[i] + side * 8), q = f.at(PALACKEHO_PIERS[i]), from = new Vector3(p.x, y, p.z);
      bridges.updateVisibility(from);
      const hit = new Raycaster(from, new Vector3(q.x, y, q.z).sub(from).normalize()).intersectObject(mesh, false)[0];
      expect(hit && Math.abs(f.station(hit.point.x, hit.point.z) - PALACKEHO_PIERS[i])).toBeCloseTo(2.2, 1);
    });
  });

  it('z hladiny není pod hlavou pilíře vidět skrz', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
    PALACKEHO_PIERS.forEach((s, i) => {
      const top = Math.min(spans[i].crown - spans[i].rise, spans[i + 1].crown - spans[i + 1].rise);
      for (const end of [-1, 1]) for (const side of [-1, 1]) {
        // z boku mimo klenbu: každý paprsek kolem spodku hlavy (0,3 m) skončí na bližším líci dříku nebo hlavy
        const p = f.at(s + end * 10.8, side * 16), q = f.at(s + end * 2.2, side * 7), from = new Vector3(p.x, top - 2.3, p.z);
        bridges.updateVisibility(from);
        for (let y = -0.36; y < -0.24; y += 0.01) {
          const hit = new Raycaster(from, new Vector3(q.x, top + y, q.z).sub(from).normalize()).intersectObject(mesh, false)[0];
          expect(hit && (f.station(hit.point.x, hit.point.z) - s) * end, `pilíř ${s}, konec ${end}, strana ${side}, výška ${y}`).toBeGreaterThan(2.1);
        }
      }
    });
  });

  it('má pilíře nad vodou zaoblené a rozhraní kamenů ve spáře', () => {
    const { pieces } = buildPalackehoBridge(deck, terrain, strip);
    const tone = (hex: string) => new Color(hex), near = (c: BufferAttribute | InterleavedBufferAttribute, i: number, t: Color) =>
      Math.abs(c.getX(i) - t.r) + Math.abs(c.getY(i) - t.g) + Math.abs(c.getZ(i) - t.b) < 1e-4;
    const granite = tone(PALACKEHO_STONE.roundGranite), pink = tone(PALACKEHO_STONE.roundPink), angles = new Set<number>();
    let low = 0;
    for (const { geo } of pieces) {
      const c = geo.attributes.color, p = geo.attributes.position, n = geo.attributes.normal;
      if (!c) continue;
      for (let i = 0; i < p.count; i++) {
        if (near(c, i, pink) && !((p.getY(i) / BRIDGE_COURSE) % 1 < 1e-3 || (p.getY(i) / BRIDGE_COURSE) % 1 > 0.999)) low++;
        if (!near(c, i, granite)) continue;
        expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 5);
        const o = f.offset(p.getX(i), p.getZ(i)), across = n.getX(i) * f.uz - n.getZ(i) * f.ux;
        // normála míří od osy zhlaví ven, takže se dílky stínují jako válec
        expect(across * Math.sign(o)).toBeGreaterThan(-1e-6);
        angles.add(Math.round(Math.abs(across) * 100));
      }
      // růžová nahoře končí pod arkýřem, dole ve spáře: mimo násobek řady je nejvýš horní polovina vrcholů
      if (c && near(c, 0, pink)) { expect(low).toBeLessThanOrEqual(p.count / 2); low = 0; }
    }
    expect(angles.size).toBeGreaterThan(3);
  });

  it('nemá na pravém břehu pod chodníkem otevřený bok', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh, y = deck.height(0) - 0.7;
    for (const side of [-1, 1]) {
      const p = f.at(-0.4, side * 6.6), q = f.at(3, side * 6.6), a = new Vector3(p.x, y, p.z);
      bridges.updateVisibility(a);
      const ray = new Raycaster(a, new Vector3(q.x, y, q.z).sub(a).normalize(), 0, 6);
      const first = ray.intersectObject(mesh, false)[0];
      expect(first && f.station(first.point.x, first.point.z)).toBeCloseTo(0, 1);
    }
  });

  it('neukazuje vodu dutým koncem krycí desky ani schodem pod podlahou arkýře', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
    for (const p of PALACKEHO_PIERS) for (const side of [-1, 1]) for (const end of [-1, 1]) {
      const y = deck.height(p);
      // předmostí už klesá nejvýš o 3 %, schod pod podlahou arkýře je proto jen u strmějšího sklonu
      expect(Math.abs(y - deck.height(p + end * 1.6))).toBeLessThan(0.05);
      for (const [s, h] of [[1.76, y + 1.02]]) {
        const a = f.at(p + end * s, side * 6), b = f.at(p + end * s, side * 9), from = new Vector3(a.x, h, a.z);
        bridges.updateVisibility(from);
        const hit = new Raycaster(from, new Vector3(b.x, h, b.z).sub(from).normalize(), 0, 3).intersectObject(mesh, false)[0];
        expect(hit, `arkýř ${p}, strana ${side}, konec ${end}, výška ${h - y}`).toBeDefined();
        expect(f.offset(hit.point.x, hit.point.z) * side).toBeCloseTo(6.75, 1);
      }
    }
  });

  it('nemá mezi rovným zábradlím a arkýřem mezeru', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
    for (const p of PALACKEHO_PIERS) for (const side of [-1, 1]) for (const end of [-1, 1]) {
      const h = deck.height(p) + 0.6;
      // z chodníku kolmo na konec oblouku a podél zábradlí na bok koncového sloupku
      for (const [s0, o0, s1, o1, at] of [[1.97, 6, 1.97, 9, [1.97, 6.75]], [3.2, 6.87, 0, 6.87, [2.15, 6.87]]] as const) {
        const a = f.at(p + end * s0, side * o0), b = f.at(p + end * s1, side * o1), from = new Vector3(a.x, h, a.z);
        bridges.updateVisibility(from);
        const hit = new Raycaster(from, new Vector3(b.x, h, b.z).sub(from).normalize(), 0, 3).intersectObject(mesh, false)[0];
        expect(hit, `arkýř ${p}, strana ${side}, konec ${end}`).toBeDefined();
        expect((f.station(hit.point.x, hit.point.z) - p) * end).toBeCloseTo(at[0], 1);
        expect(f.offset(hit.point.x, hit.point.z) * side).toBeCloseTo(at[1], 1);
      }
    }
  });

  it('kreslí líc zdí, pilířů i zábradlí směrem ven', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
    const ray = new Raycaster();
    const hit = (from: [number, number, number], to: [number, number, number]) => {
      const p = f.at(from[0], from[1]), q = f.at(to[0], to[1]);
      const a = new Vector3(p.x, from[2], p.z), b = new Vector3(q.x, to[2], q.z);
      bridges.updateVisibility(a);
      ray.set(a, b.clone().sub(a).normalize());
      ray.far = a.distanceTo(b) + 1;
      const first = ray.intersectObject(mesh, false)[0];
      expect(first, `${from} → ${to}`).toBeDefined();
      return f.offset(first.point.x, first.point.z);
    };
    const mid = (spans[3].a + spans[3].b) / 2, y = deck.height(mid);
    for (const side of [-1, 1]) {
      expect(Math.abs(hit([mid, side * 30, y - 0.9], [mid, 0, y - 0.9]))).toBeGreaterThan(5.5);
      expect(Math.abs(hit([mid, side * 30, y + 0.5], [mid, 0, y + 0.5]))).toBeCloseTo(7.22, 1);
      expect(Math.abs(hit([mid, 0, y + 0.5], [mid, side * 30, y + 0.5]))).toBeCloseTo(6.98, 1);
      const p = PALACKEHO_PIERS[3];
      expect(Math.abs(hit([p, side * 30, 4], [p, 0, 4]))).toBeCloseTo(8, 0);
      expect(Math.abs(hit([p, side * 30, 9], [p, 0, 9]))).toBeCloseTo(6.9, 0);
      expect(Math.abs(hit([p, side * 30, deck.height(p) + 0.5], [p, 0, deck.height(p) + 0.5]))).toBeCloseTo(8.7, 1);
    }
  });

  it('kreslí zídky předmostí na náměstí z obou stran směrem ven a drží na nich kolizi', () => {
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh;
    const ray = new Raycaster();
    const { far: [s1, , w1] } = PALACKEHO_APRON;
    const y = deck.height(0), midS = s1 / 2;
    for (const side of [-1, 1]) {
      const oMid = side * (7.1 + (w1 - 0.25)) / 2;
      for (const [fromO, toO, want] of [[0, side * 20, Math.abs(oMid) - 0.225], [side * 20, 0, Math.abs(oMid) + 0.225]] as const) {
        const p = f.at(midS, fromO), q = f.at(midS, toO);
        const a = new Vector3(p.x, y + 0.55, p.z), b = new Vector3(q.x, y + 0.55, q.z);
        bridges.updateVisibility(a);
        ray.set(a, b.clone().sub(a).normalize());
        ray.far = a.distanceTo(b) + 1;
        const first = ray.intersectObject(mesh, false)[0];
        expect(first, `předmostí side=${side} ${fromO}→${toO}`).toBeDefined();
        expect(Math.abs(f.offset(first.point.x, first.point.z)), `předmostí side=${side} ${fromO}→${toO}`).toBeCloseTo(want, 1);
      }
      const m = f.at(midS, oMid);
      expect(collision.resolve(m.x, m.z, 0.35, y, 1.8).hit, `kolize zídky side=${side}`).toBe(true);
    }
    // Smíchovská opěra (s = 251,4) má rovněž líc ven směrem k řece.
    const pa = f.at(240, 0), pb = f.at(254, 0), from = new Vector3(pa.x, deck.height(251.4) - 1.5, pa.z);
    bridges.updateVisibility(from);
    ray.set(from, new Vector3(pb.x, from.y, pb.z).sub(from).normalize());
    ray.far = 20;
    const hitAbut = ray.intersectObject(mesh, false)[0];
    expect(hitAbut && f.station(hitAbut.point.x, hitAbut.point.z)).toBeCloseTo(251.4, 1);
  });

  it('smíchovská opěra sahá po šířku mostovky, má líc ven a odstín opěrné zdi', () => {
    const { pieces } = buildPalackehoBridge(deck, terrain, strip);
    const tone = new Color('#918675');
    const abut = pieces.find(p => {
      const pos = p.geo.attributes.position;
      for (let i = 0; i < pos.count; i++) if (f.station(pos.getX(i), pos.getZ(i)) > 251 && pos.getY(i) < 6) return true;
      return false;
    });
    expect(abut, 'smíchovská opěra').toBeDefined();
    let minO = Infinity, maxO = -Infinity;
    const pos = abut!.geo.attributes.position, col = abut!.geo.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const o = f.offset(pos.getX(i), pos.getZ(i));
      minO = Math.min(minO, o); maxO = Math.max(maxO, o);
    }
    expect(minO).toBeLessThanOrEqual(-f.hw + 0.01);
    expect(maxO).toBeGreaterThanOrEqual(f.hw - 0.01);
    expect(col.getX(0)).toBeCloseTo(tone.r, 3);
    expect(col.getY(0)).toBeCloseTo(tone.g, 3);
    expect(col.getZ(0)).toBeCloseTo(tone.b, 3);
    // Čelní líc opěry (s = 251,4) míří ven v celé nové šířce ±hw a nad ní na cestě 397818269 není kolize.
    const mesh = bridges.group.getObjectByName('bridges') as BatchedMesh, ray = new Raycaster();
    for (const o of [-7.0, 0, 7.0]) {
      const pa = f.at(240, o), pb = f.at(254, o), from = new Vector3(pa.x, deck.height(251.4) - 1.5, pa.z);
      bridges.updateVisibility(from);
      ray.set(from, new Vector3(pb.x, from.y, pb.z).sub(from).normalize());
      ray.far = 20;
      const hitAbut = ray.intersectObject(mesh, false)[0];
      expect(hitAbut && f.station(hitAbut.point.x, hitAbut.point.z), `opěra o=${o}`).toBeCloseTo(251.4, 1);
    }
    const yWalk = deck.height(252) + 0.05;
    for (let s = 248; s <= 258; s += 1) {
      const p = f.at(s, -6.2); // mimo zábradlí (o = -6,87), přímo nad rozšířenou opěrou
      expect(collision.resolve(p.x, p.z, 0.35, yWalk, 1.8).hit, `cesta 397818269 s=${s}`).toBe(false);
    }
  });
});
