// Plášť jižního průčelí Hradu v Ultra: úplná geometrie, rozpočet a poloha těsně před hmotou z castlePlan.ts.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CASTLE_ULTRA, FRONT, PALACE_PARTS } from '../../src/world/castle/castlePlan';
import { palacePortals } from '../../src/world/castle/castleMesh';
import { Mason, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

const keys = Object.keys(CASTLE_ULTRA) as (keyof typeof CASTLE_ULTRA)[];
const raw = inflateSync(readFileSync('public/models/ultra/sochy-hrad.bin')), statues = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const built = new Map(keys.map((key) => { const m = new Mason(0); MODELS[key].build(m, statues); return [key, m.pack()] as const; }));
const tris = (g: PackedGeometry | null) => (g ? g.index.length / 3 : 0);

describe('Pražský hrad v Ultra', () => {
  it.each(keys)('%s nemá vadná čísla a vejde se do obalu', (key) => {
    const p = built.get(key)!, r = CASTLE_ULTRA[key].r;
    for (const g of [p.base!, p.fine!]) {
      expect(g.position.every(Number.isFinite) && g.aTex.every(Number.isFinite)).toBe(true);
      expect(g.index.every((i) => i < g.position.length / 3)).toBe(true);
      let reach = 0, top = 0;
      for (let i = 0; i < g.position.length; i += 3) { reach = Math.max(reach, Math.hypot(g.position[i], g.position[i + 2])); top = Math.max(top, g.position[i + 1]); }
      expect(reach).toBeLessThan(r + 4); expect(top).toBeLessThan(key === 'hradKatedrala' ? 128 : 101);
    }
  });

  it('jižní průčelí drží rozpočet do 350 tis. trojúhelníků, z mostu nejvýš 120 tis., katedrála do 600 tis.', () => {
    const palaces = keys.filter((k) => k !== 'hradKatedrala'), all = tris(built.get('hradKatedrala')!.base) + tris(built.get('hradKatedrala')!.fine);
    expect(all).toBeLessThan(600_000); expect(tris(built.get('hradKatedrala')!.base)).toBeLessThan(all * 0.35);
    const base = palaces.reduce((s, k) => s + tris(built.get(k)!.base), 0), fine = palaces.reduce((s, k) => s + tris(built.get(k)!.fine), 0);
    console.info(`Hrad Ultra: hmota ${base}, výzdoba ${fine}`, keys.map((k) => `${k} ${tris(built.get(k)!.base)} + ${tris(built.get(k)!.fine)}`).join(', '));
    expect(base).toBeLessThan(120_000); expect(base + fine).toBeLessThan(350_000);
  });

  it.each(['hradJih', 'hradNadvori2'] as const)('%s: líc stojí před zdmi hmoty a nikde neklesne za ně', (key) => {
    // body líce (normála ven) proti obrysu zdí
    const all = PALACE_PARTS.get(3367557)!().walls, walls = key === 'hradJih' ? all.filter((w) => w.front === FRONT.south) : all.slice(7, 10), [cu, cv] = CASTLE_ULTRA[key].c, model = built.get(key)!;
    const portals = palacePortals(); let checked = 0;
    for (const g of [model.base!, model.fine!]) for (let i = 0; i < g.position.length / 3; i++) {
      if (Math.abs(g.normal[i * 4 + 1]) > 20 || g.position[i * 3 + 1] > 86) continue;
      const u = g.position[i * 3] + cu, v = g.position[i * 3 + 2] + cv;
      // jižní průčelí má vnější rohy (platí nejvzdálenější úsek), dvůr vnitřní: tam rozhoduje nejbližší zeď, před protějšími stojí každý bod
      const yard = key === 'hradNadvori2';
      // ostění průjezdů sahá záměrně až za líc hmoty, kde začíná chodba
      if (yard && portals.some((q) => Math.hypot(u - q.at[0], v - q.at[1]) < q.half + 0.3 && g.position[i * 3 + 1] < q.crown + 0.2)) continue;
      let out = yard ? Infinity : -Infinity;
      for (const { p } of walls) for (let k = 0; k + 1 < p.length; k++) {
        const [a, b] = [p[k], p[k + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), t = ((u - a[0]) * (b[0] - a[0]) + (v - a[1]) * (b[1] - a[1])) / l;
        if (t <= -0.5 || t >= l + 0.5) continue;
        const d = (-(u - a[0]) * (b[1] - a[1]) + (v - a[1]) * (b[0] - a[0])) / l; if (yard ? Math.abs(d) < Math.abs(out) : d > out) out = d;
      }
      expect(out).toBeGreaterThan(0.05); checked++;
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('stěny jsou lícem ven', () => {
    const g = built.get('hradJih')!.base!;
    let south = 0, north = 0;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k] * 3), P = g.position;
      const nz = (P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a]);
      if (nz > 0) south += nz; else north -= nz;
    }
    expect(south).toBeGreaterThan(north * 8);
  });
});
