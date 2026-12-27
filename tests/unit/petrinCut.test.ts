import * as THREE from 'three';
// Zářez lanovky pod lávkou u Hladové zdi: průjezd vozu, plynulý sklon, nehybné stanice a stejný obrys ve shaderu i v kolizích.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { inUjezdCut, UJEZD_CUT_GLSL } from '../../src/world/ujezdCut';
import { FUNICULAR_TRACK_GLSL, inPetrinCut, onFunicularTrack, PETRIN_BRICK_FROM, PETRIN_WALLS, PETRIN_CUT_FLOOR, PETRIN_CUT_FROM, PETRIN_CUT_GLSL, PETRIN_CUT_TO, PETRIN_PORTAL, petrinAt, petrinAxis, petrinEdges, petrinPoint, UNDER_BRIDGE } from '../../src/world/petrinCut';
import { FOOTBRIDGES, WALL_FOOTBRIDGE } from '../../src/world/funicularFootbridge';
import { CUT_WALL } from '../../src/transit/funicularCut';
import { funicularShape } from '../../src/transit/petrinCutBanks';
import { funicularPose } from '../../src/transit/funicularPlatforms';
import { FUNICULAR_DOCK, funicularPassingOffset, FUNICULAR_ROUTE_METRES } from '../../src/transit/funicularDutyLogic';
import { SLAB_HALF } from '../../src/transit/funicularTrack';
import { Transit } from '../../src/transit/Transit';
import { FUNICULAR, funicularRoof } from '../../src/transit/models';
import { drawn, ground, track, up, upper, variants } from './lib/funicularSite';

const pid = new Polyline(up.shape), cut = upper;

describe('zářez lanovky pod lávkou u Hladové zdi', () => {
  it('vůz projede pod všemi lávkami přes trať s rezervou nahoře i po stranách', () => {
    // všechny mosty a lávky z dlaždic, které trať kříží
    const over = new Map<number, { s: number; p: number[] }>();
    for (const f of readdirSync('public/data/world').filter((n) => /^t_-[34]_[01]\.bin$/.test(n))) for (const r of decodeTile(readFileSync(`public/data/world/${f}`)).roads) {
      if (!r.bridge) continue;
      for (let i = 2; i < r.p.length; i += 2) for (let k = 0; k <= 20; k++) {
        const x = r.p[i - 2] + (r.p[i] - r.p[i - 2]) * k / 20, z = r.p[i - 1] + (r.p[i + 1] - r.p[i - 1]) * k / 20, q = track.project(x, z);
        if (q.d < 0.6) over.set(r.id, { s: q.s, p: Array.from(r.p) });
      }
    }
    expect([...over.keys()].sort()).toEqual(FOOTBRIDGES.map((b) => b.id).sort());
    for (const b of FOOTBRIDGES) {
      const { s: bridge, p: [ax, az, bx, bz] } = over.get(b.id)!, len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      let top = -Infinity;
      for (let s = bridge - 12; s <= bridge + 12; s += 0.5) {
        const [x, z, h] = track.sample(s), p = funicularPose(ground, x, z, h + Math.PI);
        for (let d = -6; d <= 6; d += 0.25) {
          const along = s - d * Math.cos(p.tilt), y = p.y + (funicularRoof(d) + 0.08) * Math.cos(p.tilt) - d * Math.sin(p.tilt);
          // střed i oba boky vozu proti skutečnému půdorysu desky
          for (const side of [-FUNICULAR.width / 2, 0, FUNICULAR.width / 2]) {
            const [px, pz, ph] = track.sample(along), wx = px + Math.cos(ph) * side, wz = pz - Math.sin(ph) * side;
            if (Math.abs((wz - az) * ux - (wx - ax) * uz) < b.hw) top = Math.max(top, y);
          }
        }
      }
      expect(b.soffit - top, String(b.id)).toBeGreaterThan(0.25);
      expect(CUT_WALL - FUNICULAR.width / 2).toBeGreaterThan(0.8);
    }
    // opěry u Hladové zdi: dno je volné i vedle vozu a výřez nezasahuje pod nájezdy (od osy OSM 3,1 m)
    const s = petrinAt(...track.sample(over.get(WALL_FOOTBRIDGE.id)!.s).slice(0, 2) as [number, number]).s, [right, left] = petrinEdges(s);
    expect(PETRIN_CUT_FLOOR - FUNICULAR.width / 2).toBeGreaterThan(0.8);
    for (const e of [right, left]) expect(Math.abs(e - petrinAxis(s))).toBeLessThan(3.1);
  });

  it('dno zářezu je všude pod terénem a před mostem přejde v násep', () => {
    for (let s = 402; s < 482; s += 3) { const [x, z] = track.sample(s); expect(ground(x, z), `${s} m`).toBeLessThan(drawn(x, z)); }
    const [x, z] = petrinPoint(420, petrinAxis(420));
    expect(drawn(x, z) - cut.height(x, z)!).toBeGreaterThan(3);
  });

  it('půdorys stanic zůstal na místě a osa drží kolej z OSM', () => {
    expect(Math.abs(track.length - pid.length)).toBeLessThan(0.4);
    for (const s of [0, 1.75, 40, 200, 272, 284]) { const a = track.sample(s), b = pid.sample(s); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.02); }
    for (const d of [2, FUNICULAR_DOCK['Petřín'], 25]) { const a = track.sample(track.length - d), b = pid.sample(pid.length - d); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.02); }
    const back = variants.find((v) => v.stops[0].name === 'Petřín')!, t = new Polyline(funicularShape(back.shape));
    // trasa dolů má v datech PID jiné body, od trasy nahoru se liší do 5 cm
    for (let s = 15; s < t.length - 5; s += 10) { const [x, z] = t.sample(s); expect(track.project(x, z).d).toBeLessThan(0.06); }
    const rails = decodeTile(readFileSync('public/data/world/t_-4_1.bin')).rails.find((r) => r.id === 377656138)!;
    const osm = new Polyline(Array.from(rails.p)), [x, z] = track.sample(421);
    expect(osm.project(x, z).d).toBeLessThan(0.2);
  });

  it('z betonové desky trati ani výhybny neroste tráva, vedle ní a pod mostem zůstává', () => {
    const body = /vec2 e = vec2\((-?[\d.]+), (-?[\d.]+)\);([\s\S]*)return u/.exec(FUNICULAR_TRACK_GLSL)!, gap = /s > ([\d.]+) && s < ([\d.]+)\)\) return false/.exec(FUNICULAR_TRACK_GLSL)!, knots = [...body[3].matchAll(/vec2\((-?[\d.]+), (-?[\d.]+)\), clamp\(\(s - (-?[\d.]+)\) \/ ([\d.]+)/g)].map((m) => m.slice(1).map(Number));
    const glsl = (x: number, z: number): boolean => { const { s, u } = petrinAt(x, z); if (s > Number(gap[1]) && s < Number(gap[2])) return false; let a = Number(body[1]), b = Number(body[2]); for (const [p, q, from, len] of knots) { const t = Math.min(1, Math.max(0, (s - from) / len)); a += (p - a) * t; b += (q - b) * t; } return u > a && u < b; };
    expect(knots.length).toBeGreaterThan(12);
    for (let s = 1; s < track.length - 1; s += 1.5) for (const lane of [0, 1] as const) {
      const [x, z, h] = track.sample(s), off = funicularPassingOffset(s * FUNICULAR_ROUTE_METRES / track.length, FUNICULAR_ROUTE_METRES, lane), at = (u: number): [number, number] => [x + Math.cos(h) * u, z - Math.sin(h) * u];
      for (const u of [-SLAB_HALF, 0, SLAB_HALF]) { const under = petrinAt(...at(off + u)).s, grass = under > UNDER_BRIDGE[0] && under < UNDER_BRIDGE[1]; expect(onFunicularTrack(...at(off + u)), `${s} ${lane} ${u}`).toBe(!grass); expect(glsl(...at(off + u))).toBe(!grass); }
      if (lane) expect(onFunicularTrack(...at(off + 3.2)), `${s} vlevo`).toBe(false);
      expect(onFunicularTrack(...at(-3.2)), `${s} vpravo`).toBe(false);
    }
    expect(UJEZD_CUT_GLSL).toContain('margin > 0.1 && onFunicularTrack');
  });

  it('ve výřezu nezůstane žádný strom viset nad svahem', () => {
    const transit = Object.assign(Object.create(Transit.prototype), { lines: [], funicularPoses: new Map() }) as Transit;
    Object.defineProperty(transit, 'funicularTrack', { value: track });
    for (let s = 382; s < 463; s += 3) { const [right, left] = petrinEdges(s); for (const u of [right + 0.1, (right + left) / 2, left - 0.1]) expect(transit.blocksFunicular(...petrinPoint(s, u), 1), `${s} ${u}`).toBe(true); }
    expect(transit.blocksFunicular(...petrinPoint(440, 12), 5)).toBe(false);
  });

  it('shader, kolize i svahy mají stejný obrys a svah navazuje na terén', () => {
    expect(UJEZD_CUT_GLSL).toContain(PETRIN_CUT_GLSL);
    // výraz ze shaderu přepsaný do JS
    const knots = [...PETRIN_CUT_GLSL.matchAll(/mix\(e, vec2\((-?[\d.]+), (-?[\d.]+)\), clamp\(\(s - ([\d.]+)\) \/ ([\d.]+)/g)].map((m) => m.slice(1).map(Number)), first = /vec2 e = vec2\((-?[\d.]+), (-?[\d.]+)\)/.exec(PETRIN_CUT_GLSL)!.slice(1).map(Number);
    const glsl = (x: number, z: number): boolean => { const { s, u } = petrinAt(x, z); if (s <= PETRIN_CUT_FROM || s >= PETRIN_CUT_TO || Math.abs(u) > 9) return false; let [a, b] = first; for (const [p, q, from, len] of knots) { const t = Math.min(1, Math.max(0, (s - from) / len)); a += (p - a) * t; b += (q - b) * t; } return u > a && u < b; };
    let inside = 0;
    for (let s = 360; s < 486; s += 0.7) for (let u = -9; u < 7; u += 0.33) {
      const [x, z] = petrinPoint(s, u);
      if (inPetrinCut(x, z, 0.01) !== inPetrinCut(x, z, -0.01)) continue;
      expect(glsl(x, z)).toBe(inPetrinCut(x, z)); expect(inUjezdCut(x, z)).toBe(inPetrinCut(x, z)); expect(cut.height(x, z) !== undefined).toBe(inPetrinCut(x, z));
      if (inPetrinCut(x, z)) inside++;
    }
    expect(inside).toBeGreaterThan(2500);
    for (let s = 365; s < PETRIN_PORTAL; s += 1.3) petrinEdges(s).forEach((e, side) => { const [x, z] = petrinPoint(s, e - (side ? 0.01 : -0.01)); expect(Math.abs(cut.height(x, z)! - drawn(x, z)), `${s}`).toBeLessThan(0.12); });
    // okraj svahu nikde nepodběhne nakreslený terén: mezerou by bylo vidět skrz (dřív u 408. metru)
    const P = cut.position;
    for (let s = 365; s < PETRIN_PORTAL - 0.1; s += 0.23) petrinEdges(s).forEach((e, side) => {
      const brick = s > PETRIN_BRICK_FROM[side] && s < PETRIN_WALLS[0][0], [x, z] = petrinPoint(s, e), y = drawn(x, z);
      let top = -Infinity;
      for (let i = 0; i < P.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = P.slice(i, i + 9), det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(det) < 1e-9) continue;
        const p = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, q = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
        if (p > -1e-3 && q > -1e-3 && p + q < 1.001) top = Math.max(top, p * ay + q * by + (1 - p - q) * cy);
      }
      // koruna cihlové zdi stojí nad terénem
      expect(top - y, `${s} ${e}`).toBeGreaterThan(brick ? 0.1 : 0.005); expect(top - y, `${s} ${e}`).toBeLessThan(brick ? 0.75 : 0.2);
    });
    // síť: každý trojúhelník míří ven z hmoty a leží u obrysu
    expect(cut.position.length / 9).toBeLessThan(2900); expect(cut.uv.length / 2).toBe(cut.position.length / 3);
    // svahy a dno míří nahoru, dolů jen podhled přesahu koruny, svislá je opěra mostu (a koruna cihlových zdí s plotem)
    let upright = 0; for (let i = 1; i < cut.normal.length; i += 3) { if (cut.normal[i] < -1e-6) { expect(cut.normal[i]).toBeLessThan(-0.9); expect(cut.uv[(i - 1) / 3 * 2 + 1]).toBeGreaterThan(-1); } if (cut.normal[i] < 1e-6 && petrinAt(cut.position[i - 1], cut.position[i + 1]).s < PETRIN_CUT_FROM + 0.1) upright++; }
    expect(upright).toBe(2 * 7 * 6);
    expect(cut.position.every(Number.isFinite)).toBe(true);
  });
});

it('cihlové zdi vedou od náspu až k opěrám lávky, koruna přečnívá terén v celé šířce a má stupně', () => {
  const P = cut.position, bricks: number[][] = [];
  for (let i = 0; i < P.length; i += 9) if (cut.uv[i / 3 * 2 + 1] > -1) bricks.push(P.slice(i, i + 9));
  for (const side of [0, 1] as const) {
    const sign = side ? 1 : -1, crown: number[] = [];
    for (let s = PETRIN_BRICK_FROM[side] + 0.05; s < PETRIN_WALLS[0][0]; s += 0.1) for (const over of [0.02, 0.15, 0.3]) {
      const [x, z] = petrinPoint(s, petrinEdges(s)[side] + sign * over);
      let top = -Infinity;
      for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of bricks) {
        const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(det) < 1e-9) continue;
        const p = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, q = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
        if (p > -1e-3 && q > -1e-3 && p + q < 1.001) top = Math.max(top, p * ay + q * by + (1 - p - q) * cy);
      }
      expect(top - drawn(x, z), `${side} ${s.toFixed(1)} ${over}`).toBeGreaterThan(0.03);
      if (over === 0.15) crown.push(top);
    }
    const jumps = crown.slice(1).filter((y, i) => y - crown[i] > 0.25).length;
    expect(jumps, `stupně ${side}`).toBe(side ? 3 : 2);
  }
});

it('přesah koruny je zespodu zavřený a na každém stupni drží dráty plotu sloupek', () => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cut.position, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster();
  const hit = (from: THREE.Vector3, to: THREE.Vector3, past = 0): THREE.Intersection | undefined => { const d = to.clone().sub(from), l = d.length(); ray.set(from, d.normalize()); ray.far = l + past; return ray.intersectObject(mesh)[0]; };
  const at = (s: number, u: number, y: number) => { const [x, z] = petrinPoint(s, u); return new THREE.Vector3(x, y, z); };
  for (const side of [0, 1] as const) {
    const sign = side ? 1 : -1;
    // koruna shora, spára mezi lícem a pásem z osy trati
    const crown = (s: number) => hit(at(s, petrinEdges(s)[side] + sign * 0.1, 200), at(s, petrinEdges(s)[side] + sign * 0.1, 100))!.point.y;
    for (let s = PETRIN_BRICK_FROM[side] + 0.13; s < PETRIN_WALLS[0][0]; s += 0.37) for (const over of [-0.04, -0.025, -0.01]) {
      const to = at(s, petrinEdges(s)[side] + sign * over, crown(s) - 0.25), from = at(s, petrinAxis(s), to.y - 0.8);
      expect(hit(from, to, 0.1), `podhled ${side} ${s.toFixed(2)} ${over}`).toBeDefined();
    }
    for (const s of side ? [396, 403, 409] : [403, 409]) {
      const u = petrinEdges(s)[side] + sign * 0.2, low = crown(s - 0.01), high = crown(s + 0.01);
      expect(high - low).toBeGreaterThan(0.25);
      for (const y of [low + 0.8, low + 1.17, high + 0.4, high + 1.17]) expect(hit(at(s, u - sign, y), at(s, u, y), 0.05), `sloupek ${side} ${s} ${y.toFixed(2)}`).toBeDefined();
    }
  }
});

it('z trati není skrz cihlové zdi vidět: líce na stupních i u opěry lávky na sebe navazují', () => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cut.position, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster(), holes: string[] = [];
  const at = (s: number, u: number, y: number) => { const [x, z] = petrinPoint(s, u); return new THREE.Vector3(x, y, z); }, floor = (s: number) => { const [x, z] = petrinPoint(s, petrinAxis(s)); return cut.surface(x, z, drawn(x, z)); };
  for (const joint of [396, 403, 409, 414.6]) for (const side of [0, 1] as const) {
    if (joint === PETRIN_BRICK_FROM[side]) continue;
    const sign = side ? 1 : -1;
    // pohled z kopce i do kopce, cíle těsně kolem spáry ve třetinách výšky zdi
    for (const from of [joint - 14, joint - 5, joint + 5]) { const eye = at(from, petrinAxis(from), floor(from) + 1.7);
      for (let d = -0.3; d <= 0.3; d += 0.02) for (const h of [0.15, 0.4, 0.7, 1, 1.3]) {
        const s = joint + d, to = at(s, petrinEdges(s)[side] + sign * 0.02, floor(s) + h * (side ? 0.55 : 0.85)), dir = to.clone().sub(eye), l = dir.length();
        ray.set(eye, dir.normalize()); ray.far = l + 0.6;
        if (!ray.intersectObject(mesh).length) holes.push(`${side} ${joint} z ${from} ${d.toFixed(2)} ${h}`);
      } }
  }
  expect(holes).toEqual([]);
});
