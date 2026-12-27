// II. nádvoří Hradu v Ultra: podrobná kašna, studna a sochy sedí v obrysu běžných modelů, jejichž kolize platí i v Ultra.
import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KOHL, WELL } from '../../src/world/castle/courtyardModels';
import { CHAPEL, CHAPEL_NICHE } from '../../src/world/castle/castlePlan';
import { fountainSeason } from '../../src/world/ultra/landmarks/landmarkField';
import { KIND, Mason, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

const raw = inflateSync(readFileSync('public/models/ultra/sochy-nadvori2.bin'));
const statues = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const model = (key: string) => { const m = new Mason(2); MODELS[key].build(m, statues); return m.pack(); };
const points = (...list: (PackedGeometry | null)[]): THREE.Vector3[] => list.flatMap((g) => (g ? Array.from({ length: g.position.length / 3 }, (_, i) => new THREE.Vector3().fromArray(g.position, i * 3)) : []));

describe('II. nádvoří Hradu v Ultra', () => {
  preparedTest('kašna a studna nepřesahují běžný model a jeho kolize', 2, function* () {
    const fountain = model('kohlFountain'), f = points(fountain.base, fountain.fine);
    yield;
    expect(Math.max(...f.map((p) => Math.hypot(p.x, p.z)))).toBeLessThan(KOHL.steps * 1.035 + 0.06);
    // nad stupni nic nevyčnívá z nádrže o víc než výzdoba
    expect(Math.max(...f.filter((p) => p.y > 0.6).map((p) => Math.hypot(p.x, p.z)))).toBeLessThan(KOHL.basin + 0.45);
    yield;
    const well = model('castleWell'), w = points(well.base, well.fine);
    expect(Math.max(...w.map((p) => Math.hypot(p.x, p.z)))).toBeLessThan(WELL.r + 0.5);
  });
  it('sv. Petr a Pavel stojí na římse, čelem do nádvoří a s nápisy nad výklenkem', () => {
    const saints = model('holyCrossSaints'), p = points(saints.base, saints.fine);
    expect(Math.min(...p.map((q) => q.y))).toBeGreaterThan(6.45);
    expect(Math.max(...p.map((q) => q.y))).toBeLessThan(CHAPEL.eave - CHAPEL.ground - 0.8); // pod hlavní římsou kaple
    // klíč v napřažené pravici je nejdál od zdi: směrem ven ze závěru (−z v rámci Hradu)
    const figures = p.filter((q) => q.y > 7.1 && q.y < 9.3), words = p.filter((q) => q.y > 10.5 && q.y < 11.7);
    expect(Math.min(...figures.map((q) => q.z))).toBeLessThan(Math.min(...words.map((q) => q.z)));
  });
  it('stín ve výklenku tmavne od paty k vrcholu', () => {
    const g = model('holyCrossSaints').base!, foot: number[] = [], top: number[] = [];
    for (let i = 0; i < g.position.length / 3; i++) {
      if ([201, 196, 181].some((c, k) => Math.abs(g.color[i * 4 + k] - c) > 1)) continue; // omítka uvnitř výklenku
      const y = g.position[i * 3 + 1], ao = g.aSurf[i * 4 + 3];
      if (y < 6.7) foot.push(ao); else if (y > 10.1) top.push(ao);
    }
    expect(foot.length).toBeGreaterThan(0); expect(top.length).toBeGreaterThan(0);
    const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
    expect(mean(top)).toBeLessThan(mean(foot) * 0.9);
    expect(Math.min(...foot)).toBeLessThan(Math.max(...foot) * 0.7); // i do hloubky
  });
  it('hrubá klenba výklenku neprorazí jemnou a otvor zakryje ostění', () => {
    // střed plošky hrubé klenby leží blíž o cos² poloviny kroku (30° na plošku)
    const near = Math.cos(Math.PI / 12) ** 2, { hw, depth } = CHAPEL_NICHE;
    expect(hw * near).toBeGreaterThan(0.62); expect(hw).toBeLessThan(0.72); // ostění sahá od 0,62 do 0,72 m
    expect(depth * near).toBeGreaterThan(depth - 0.1);
  });
  it('voda teče z chrličů do nádrže a mísy, v zimě je vypuštěná', () => {
    const [water] = model('kohlFountain').parts, g = water.geometry, p = points(g);
    expect(water.name).toBe('water');
    // proudy nepřepadnou přes obrubu a končí na hladině
    expect(Math.max(...p.map((q) => Math.hypot(q.x, q.z)))).toBeLessThan(KOHL.basin);
    expect(Math.min(...p.map((q) => q.y))).toBeGreaterThan(KOHL.water - 0.1);
    // plochy proudů míří ven, ne do sebe
    let inside = 0, n = 0;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k]);
      if (g.aKind[a * 4] !== KIND.jet) continue;
      const face = p[b].clone().sub(p[a]).cross(p[c].clone().sub(p[a])), normal = new THREE.Vector3(g.normal[a * 4], g.normal[a * 4 + 1], g.normal[a * 4 + 2]);
      n++; if (face.dot(normal) < 0) inside++;
    }
    expect(n).toBe(12 * 12 * 5 * 2); expect(inside).toBe(0);
    expect([1, 3, 4, 10, 11, 12].map(fountainSeason)).toEqual([false, false, true, true, false, false]);
  });
  it('do dálky zbývá zjednodušená podoba postav', () => {
    const f = model('kohlFountain'), far = f.far!.index.length / 3, fine = f.fine!.index.length / 3;
    expect(far).toBeGreaterThan(5000); expect(far).toBeLessThan(fine * 0.2);
    expect(f.triangles).toBeLessThan(170_000);
  });
});
