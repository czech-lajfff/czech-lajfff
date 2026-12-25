// Prosklené kopule nad halou hlavního nádraží: sklo v ocelové mříži na bubnu i na zaoblené střeše.
import { expect, it } from 'vitest';
import { buildingStyle, buildTileGeometry } from '../../src/world/buildingGeometry';
import { PROFILE_FLAG } from '../../src/world/modernFacadeProfile';
import { footDatum, GLASS_DOME_FACADE } from '../../src/world/terminalFacade';

const ring = (ccw: boolean) => new Float32Array(Array.from({ length: 16 }, (_, i) => { const a = (ccw ? 1 : -1) * i / 16 * Math.PI * 2; return [Math.cos(a) * 2.5 + 940, Math.sin(a) * 2.5 + 460]; }).flat());

it.each([true, false])('kopule je oblá, celá prosklená a obrácená lícem ven (obrys %s)', (ccw) => {
  const base = footDatum(839316634, 0), rec = { id: 839316634, p: ring(ccw), h: 15, minH: 6.6, roof: 'dome', rm: 'glass', t: 'service' };
  expect(buildingStyle(rec)).toMatchObject({ facade: GLASS_DOME_FACADE.color, roof: GLASS_DOME_FACADE.roof });
  const g = buildTileGeometry([{ rec, base, top: base + 15 }], () => false)!;
  let top = -Infinity, low = Infinity;
  for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => Array.from(g.position.slice(g.index[i + k] * 3, g.index[i + k] * 3 + 3)));
    const u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = [(a[0] + b[0] + c[0]) / 3 - 940, 0, (a[2] + b[2] + c[2]) / 3 - 460];
    expect(n[0] * out[0] + n[2] * out[2] + Math.max(0, n[1]) * 0.1).toBeGreaterThan(0);
    for (const p of [a, b, c]) { top = Math.max(top, p[1]); low = Math.min(low, p[1]); }
    for (let k = 0; k < 3; k++) { const q = g.index[i + k] * 4; expect(Math.floor(g.extra[q + 2] / PROFILE_FLAG)).toBe(GLASS_DOME_FACADE.code); expect(g.extra[q + 1]).toBeGreaterThan(6); }
  }
  expect(top).toBeCloseTo(base + 15, 3); expect(low).toBeCloseTo(base + 6.6, 3);
  expect(g.index.length / 3).toBeLessThan(220);
});
