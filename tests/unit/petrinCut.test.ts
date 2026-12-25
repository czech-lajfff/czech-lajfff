// Zářez lanovky pod lávkou u Hladové zdi: průjezd vozu, plynulý sklon, nehybné stanice a stejný obrys ve shaderu i v kolizích.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { inUjezdCut, UJEZD_CUT_GLSL } from '../../src/world/ujezdCut';
import { FUNICULAR_TRACK_GLSL, inPetrinCut, onFunicularTrack, PETRIN_CUT_FLOOR, PETRIN_CUT_FROM, PETRIN_CUT_GLSL, PETRIN_CUT_TO, petrinAt, petrinAxis, petrinEdges, petrinPoint } from '../../src/world/petrinCut';
import { FOOTBRIDGES, WALL_FOOTBRIDGE } from '../../src/world/funicularFootbridge';
import { FunicularCut, CUT_WALL } from '../../src/transit/funicularCut';
import { funicularShape, PetrinCut } from '../../src/transit/petrinCutBanks';
import { funicularPose } from '../../src/transit/funicularPlatforms';
import { FUNICULAR_DOCK, funicularPassingOffset, FUNICULAR_ROUTE_METRES } from '../../src/transit/funicularDutyLogic';
import { SLAB_HALF } from '../../src/transit/funicularTrack';
import { Transit } from '../../src/transit/Transit';
import { FUNICULAR, funicularRoof } from '../../src/transit/models';

const dem = decodeTerrain(readFileSync('public/data/terrain.bin')), raw = (x: number, z: number) => sampleHeight(dem, x, z), drawn = (x: number, z: number) => Math.max(raw(x, z), terrainSurface(dem, x, z));
const variants: { shape: number[]; stops: { name: string; x: number; z: number }[] }[] = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.find((r: { mode: string }) => r.mode === 'funicular').variants;
const up = variants.find((v) => v.stops[0].name === 'Újezd')!, pid = new Polyline(up.shape), track = new Polyline(funicularShape(up.shape));
const low = new FunicularCut(track, 1.75, raw), cut = new PetrinCut(drawn), ground = (x: number, z: number) => { const y = cut.surface(x, z, drawn(x, z)); return low.surface(x, z, y); };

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

  it('sklon trati se mění plynule a dno nikde nevystupuje nad terén', () => {
    let before = NaN;
    for (let s = 340; s < 470; s += 3) {
      const y = (q: number) => { const [x, z] = track.sample(q); return ground(x, z); }, grade = (y(s + 3) - y(s)) / 3, [x, z] = track.sample(s);
      expect(grade).toBeLessThan(0.47);
      if (!Number.isNaN(before)) expect(Math.abs(grade - before), `${s} m`).toBeLessThan(0.1); // jako terén před zářezem a za ním
      expect(y(s)).toBeLessThanOrEqual(drawn(x, z) + 0.02);
      before = grade;
    }
    const [x, z] = petrinPoint(420, petrinAxis(420));
    expect(drawn(x, z) - cut.height(x, z)!).toBeGreaterThan(3);
  });

  it('stanice zůstaly na místě a osa drží kolej z OSM', () => {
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

  it('z betonové desky trati ani výhybny neroste tráva a vedle ní zůstává', () => {
    const body = /vec2 e = vec2\((-?[\d.]+), (-?[\d.]+)\);([\s\S]*)return u/.exec(FUNICULAR_TRACK_GLSL)!, knots = [...body[3].matchAll(/vec2\((-?[\d.]+), (-?[\d.]+)\), clamp\(\(s - (-?[\d.]+)\) \/ ([\d.]+)/g)].map((m) => m.slice(1).map(Number));
    const glsl = (x: number, z: number): boolean => { const { s, u } = petrinAt(x, z); let a = Number(body[1]), b = Number(body[2]); for (const [p, q, from, len] of knots) { const t = Math.min(1, Math.max(0, (s - from) / len)); a += (p - a) * t; b += (q - b) * t; } return u > a && u < b; };
    expect(knots.length).toBeGreaterThan(12);
    for (let s = 1; s < track.length - 1; s += 1.5) for (const lane of [0, 1] as const) {
      const [x, z, h] = track.sample(s), off = funicularPassingOffset(s * FUNICULAR_ROUTE_METRES / track.length, FUNICULAR_ROUTE_METRES, lane), at = (u: number): [number, number] => [x + Math.cos(h) * u, z - Math.sin(h) * u];
      for (const u of [-SLAB_HALF, 0, SLAB_HALF]) { expect(onFunicularTrack(...at(off + u)), `${s} ${lane} ${u}`).toBe(true); expect(glsl(...at(off + u))).toBe(true); }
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
    for (let s = 376; s < 468; s += 0.7) for (let u = -9; u < 7; u += 0.33) {
      const [x, z] = petrinPoint(s, u);
      if (inPetrinCut(x, z, 0.01) !== inPetrinCut(x, z, -0.01)) continue;
      expect(glsl(x, z)).toBe(inPetrinCut(x, z)); expect(inUjezdCut(x, z)).toBe(inPetrinCut(x, z)); expect(cut.height(x, z) !== undefined).toBe(inPetrinCut(x, z));
      if (inPetrinCut(x, z)) inside++;
    }
    expect(inside).toBeGreaterThan(2500);
    for (let s = 381; s < 464; s += 1.3) petrinEdges(s).forEach((e, side) => { const [x, z] = petrinPoint(s, e - (side ? 0.01 : -0.01)); expect(Math.abs(cut.height(x, z)! - drawn(x, z)), `${s}`).toBeLessThan(0.12); });
    // síť: každý trojúhelník míří ven z hmoty a leží u obrysu
    expect(cut.position.length / 9).toBeLessThan(3600);
    for (let i = 0; i < cut.normal.length; i += 3) expect(cut.normal[i + 1]).toBeGreaterThan(0);
    for (const v of cut.position) expect(Number.isFinite(v)).toBe(true);
  });
});
