// Karoserie Ultra (src/vehicles/ultra): rozměry a kotvy z CarSpec, čistá síť, rozložení laků.
import { carInfo } from './carInfo';
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, ShaderLib, Vector3, type WebGLRenderer, PerspectiveCamera } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { SHELL_BODIES } from '../../src/vehicles/ultra/carShell';
import { carBodyMaterial, carGlassUltra } from '../../src/vehicles/ultra/carMaterials';
import { INNER, MAT } from '../../src/vehicles/ultra/parts';
import { packFleet, packShell, octDecode, wheelValue, HUB_CODE, WHEEL_SCALE, type PackedShell, type ShellLevel } from '../../src/vehicles/ultra/shellPack';
import { convex, Surface } from '../../src/vehicles/ultra/meshCutter';
import { MOVING_RESERVE, realisticPaint } from '../../src/vehicles/carUltra';
import { LAMPS_OFF, UltraCars } from '../../src/vehicles/ultra/UltraCars';

const mid = new Map(SHELL_BODIES.map((b) => [b, packShell(b, 'mid')]));
// Stejně jako střední modely se i podrobné karoserie ve všech kontrolách jen čtou.
const detailed = new Map(SHELL_BODIES.map((b) => [b, packShell(b, 'near')]));
function shell(body: typeof SHELL_BODIES[number], level: ShellLevel) {
  if (level === 'far') return packShell(body, level);
  return (level === 'mid' ? mid : detailed).get(body)!;
}
const range = (a: ArrayLike<number>, k: number, n = 3) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < a.length; i += n) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); } return [lo, hi]; };
function valid(s: PackedShell): void {
  for (const m of [s.solid, s.glass]) {
    const n = m.position.length / 3;
    expect(m.position.every(Number.isFinite)).toBe(true);
    expect(m.index.every((i) => i < n)).toBe(true);
    expect(carInfo(m.aInfo, 0).every((v) => (v & 127) <= Math.max(...Object.values(MAT)))).toBe(true);
  }
}

describe('karoserie Ultra', () => {
  it('spáry mají vlastní materiál a jsou jen na autech zblízka', () => {
    const count = (s: PackedShell): number => carInfo(s.solid.aInfo, 0).reduce((n, v) => n + ((v & 127) === MAT.SEAM ? 1 : 0), 0);
    expect(count(detailed.get('sedan')!)).toBeGreaterThan(100); expect(count(mid.get('sedan')!)).toBe(0);
  });

  it('spára kapoty jde podél čelního skla a uprostřed se neláme dopředu', () => {
    for (const body of SHELL_BODIES.filter((b) => b !== 'fire')) {
      const m = detailed.get(body)!.solid, { shape, length, width } = BODY_SPECS[body], glass = length / 2 - shape.hood, rear: number[] = [];
      for (let i = 0; i < m.position.length / 3; i++) {
        const [x, y, z] = [Math.abs(m.position[i * 3]), m.position[i * 3 + 1], m.position[i * 3 + 2]], k = Math.floor(x / 0.1);
        if ((m.aInfo[i * 4] & 127) === MAT.SEAM && z > glass - 0.1 && y > shape.hoodFront - 0.05 && x < width / 2 * 0.6) rear[k] = Math.min(rear[k] ?? Infinity, z - glass);
      }
      for (const v of rear) expect(Math.abs(v), body).toBeLessThan(0.09);
    }
  });

  it('spára v pruhu vozu IZS zná barvu pruhu, aby na něm z dálky nezbyla světlá čárka', () => {
    for (const [body, mat, y0, y1, low] of [['responseVan', MAT.LAK_BLUE, 1.09, 1.19, 0.98], ['police', MAT.LAK_BLUE, 0.71, 0.81, 0.6], ['ambulance', MAT.SIGNAL_RED, 0.8, 1.04, 0.8]] as const) {
      const m = detailed.get(body)!.solid, wrong: string[] = []; let inStripe = 0;
      for (let i = 0; i < m.index.length; i += 3) {
        const v = [m.index[i], m.index[i + 1], m.index[i + 2]];
        if ((m.aInfo[v[0] * 4] & 127) !== MAT.SEAM) continue;
        const [x, y, z] = [0, 1, 2].map((k) => (m.position[v[0] * 3 + k] + m.position[v[1] * 3 + k] + m.position[v[2] * 3 + k]) / 3);
        expect(new Set(v.map((n) => m.uv[n * 2])).size).toBe(1);
        if (Math.abs(x) < 0.7 || z < -1 || z > 1.7) continue;
        const under = m.uv[v[0] * 2], inside = y > y0 + 0.004 && y < y1 - 0.004;
        if (inside) inStripe++;
        if (inside ? under !== mat : under === mat && (y < low - 0.004 || y > y1 + 0.004)) wrong.push(`${y.toFixed(3)} ${z.toFixed(2)} ${under}`);
      }
      expect(inStripe, body).toBeGreaterThan(10); expect(wrong, body).toEqual([]);
    }
  });

  it('posádka dodávky je přímo z boku za sklem, ne za plechem', () => {
    const side = new Raycaster(), left = new Vector3(-1, 0, 0), material = new MeshBasicMaterial({ side: DoubleSide });
    for (const body of ['van', 'responseVan', 'ambulance'] as const) {
      const { solid, glass } = detailed.get(body)!, { seatZ, camera } = BODY_SPECS[body].cockpit;
      const meshes = [solid, glass].map((m) => new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(m.position, 3)).setIndex(new BufferAttribute(m.index, 1)), material));
      // hlava (výška očí) i s přesahem dozadu a dopředu
      for (const dz of [-0.2, -0.1, 0, 0.1]) for (const dy of [-0.1, 0, 0.08]) {
        side.set(new Vector3(3, camera[1] + dy, seatZ + dz), left);
        // porovnává se jen ano/ne: rozdíl celých sítí by se při selhání vypisoval minuty
        expect(side.intersectObjects(meshes)[0]?.object === meshes[1], `${body} ${dz} ${dy}`).toBe(true);
      }
    }
  });

  it('drží rozměry CarSpec, aby seděly kolize a parkování', () => {
    for (const [body, s] of mid) {
      const spec = BODY_SPECS[body], p = s.solid.position;
      valid(s);
      const [z0, z1] = range(p, 2), [x0, x1] = range(p, 0), [y0, y1] = range(p, 1);
      expect(z1 - z0, body).toBeGreaterThan(spec.length - 0.05); expect(z1 - z0, body).toBeLessThan(spec.length + 0.06);
      expect(x1, body).toBeCloseTo(-x0, 2);
      // šířka se zrcátky
      expect(x1 * 2, body).toBeLessThan(spec.width + 0.36);
      expect(y0, body).toBeGreaterThan(-0.01); expect(y1, body).toBeLessThan(spec.shape.roof + 0.25);
    }
  });

  it('svítilny leží u kotev, ze kterých vychází kužely světel a poškození', () => {
    for (const [body, s] of mid) {
      const { head, tail } = BODY_SPECS[body].lights, p = s.solid.position;
      [...head, ...tail].forEach(([x, y, z], i) => {
        let best = Infinity;
        for (let v = 0; v < s.solid.position.length / 3; v++) if (s.solid.aInfo[v * 4 + 1] === i + 1) best = Math.min(best, Math.hypot(p[v * 3] - x, p[v * 3 + 1] - y, p[v * 3 + 2] - z));
        expect(best, `${body} svítilna ${i}`).toBeLessThan(0.3);
      });
    }
  });

  function checkPlates(level: ShellLevel, bodies: readonly (typeof SHELL_BODIES)[number][]) {
    for (const body of bodies) {
      const { position: p, index, aInfo } = shell(body, level).solid, aMat = carInfo(aInfo, 0), plate = (v: number) => (aMat[v] & 127) === MAT.PLATE;
      for (const dir of [1, -1]) {
        let y0 = Infinity, y1 = -Infinity, z = 0;
        for (let v = 0; v < aMat.length; v++) if (plate(v) && p[v * 3 + 2] * dir > 0) { y0 = Math.min(y0, p[v * 3 + 1]); y1 = Math.max(y1, p[v * 3 + 1]); z = p[v * 3 + 2]; }
        expect(y1 - y0, `${body} ${dir}`).toBeCloseTo(0.11, 2);
        // jen trojúhelníky, které do obrysu značky mohou zasáhnout a mají aspoň jeden vrchol před ní
        const front: number[] = [];
        for (let t = 0; t < index.length; t += 3) {
          const v = [index[t], index[t + 1], index[t + 2]], of = (k: number) => v.map((i) => p[i * 3 + k]);
          if (plate(v[0]) || Math.max(...of(2).map((q) => q * dir)) <= z * dir || Math.min(...of(0)) > 0.26 || Math.max(...of(0)) < -0.26 || Math.min(...of(1)) > y1 || Math.max(...of(1)) < y0) continue;
          front.push(t);
        }
        const covered: string[] = [];
        for (let x = -0.2503; x < 0.26; x += 0.05) for (let k = 0; k <= 6; k++) {
          const y = y0 + 0.004 + (y1 - y0 - 0.008) * k / 6;
          for (const t of front) {
            const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], bx = p[b] - p[a], by = p[b + 1] - p[a + 1], cx = p[c] - p[a], cy = p[c + 1] - p[a + 1], area = bx * cy - by * cx;
            if (Math.abs(area) < 1e-12) continue;
            const u = ((x - p[a]) * cy - (y - p[a + 1]) * cx) / area, w = (bx * (y - p[a + 1]) - by * (x - p[a])) / area;
            if (u < 0 || w < 0 || u + w > 1) continue;
            if ((p[a + 2] + u * (p[b + 2] - p[a + 2]) + w * (p[c + 2] - p[a + 2]) - z) * dir > 0.0002) covered.push(`${x.toFixed(2)};${y.toFixed(2)}`);
          }
        }
        expect(covered, `${body} ${dir > 0 ? 'vpředu' : 'vzadu'}`).toEqual([]);
      }
    }
  }
  it.each(SHELL_BODIES)('značky vpředu i vzadu nic nezakrývá: near, %s', body => checkPlates('near', [body]));
  it.each(['mid', 'far'] as const)('značky vpředu i vzadu nic nezakrývá: %s', level => checkPlates(level, SHELL_BODIES));

  it('zadní svítilny jsou i ve středním modelu vidět zezadu', () => {
    for (const [body, s] of mid) {
      const { position: p, index } = s.solid, aMat = carInfo(s.solid.aInfo, 0), lit: number[] = [MAT.TAIL, MAT.BRAKE, MAT.BLINK];
      let area = 0;
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
        if (p[a] < 0 || p[a + 2] > -1 || !lit.includes(aMat[index[t]] & 127)) continue;
        area += Math.abs((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])) / 2;
      }
      expect(area, body).toBeGreaterThan(0.01);
    }
  });

  it('okna mají druh pro rozbití a kola střed z CarSpec', () => {
    for (const [body, s] of mid) {
      expect([...new Set(carInfo(s.glass.aInfo, 2))].filter(Boolean).sort((a, b) => a - b), body).toEqual(body === 'fire' ? [1, 4, 8] : [1, 2, 4, 8]);
      const spec = BODY_SPECS[body], hubs = new Set<string>();
      for (let i = 0; i < s.solid.aInfo.length / 4; i++) {
        const w3 = wheelValue(s.solid, i, 3);
        if (w3) hubs.add(`${Math.sign(wheelValue(s.solid, i, 0))}|${Math.round(wheelValue(s.solid, i, 2) / 32767 * WHEEL_SCALE * 100) / 100}|${Math.round(w3 / 32767 * WHEEL_SCALE)}`);
      }
      const z = Math.round(spec.axleZ * 100) / 100;
      expect([...hubs].sort(), body).toEqual([`-1|${z}|2`, `-1|-${z}|1`, `1|${z}|2`, `1|-${z}|1`].sort());
    }
  });

  it('sanitka má na zádi šachovnici, červené pruhy a dva modré majáky ve všech úrovních', () => {
    for (const level of ['near', 'mid', 'far'] as const) {
      const { solid: s } = shell('ambulance', level), half = BODY_SPECS.ambulance.length / 2, area = new Map<number, number>();
      let beacons = 0;
      for (let t = 0; t < s.index.length; t += 3) {
        const v = [0, 1, 2].map((k) => s.index[t + k]), [a, b, c] = v.map((i) => [s.position[i * 3], s.position[i * 3 + 1], s.position[i * 3 + 2]]), mat = s.aInfo[v[0] * 4];
        if (Math.min(-a[2], -b[2], -c[2]) < half - 0.25) continue;
        if (mat === MAT.BEACON) { beacons |= a[0] > 0 ? 1 : 2; continue; }
        area.set(mat, (area.get(mat) ?? 0) + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2);
      }
      expect(beacons, level).toBe(3);
      // osm polí 0,17 × 0,17 m; pruhy 0,16 a 0,05 m přes celou šířku
      expect(area.get(MAT.SIGNAL_LIME), level).toBeCloseTo(8 * 0.17 ** 2, 2);
      expect(area.get(MAT.SIGNAL_RED), level).toBeGreaterThan(8 * 0.17 ** 2 + 0.25);
    }
  });

  it('policejní dodávka má na zádi modrý pruh se čtyřmi žlutozelenými poli a dva modré majáky ve všech úrovních', () => {
    for (const level of ['near', 'mid', 'far'] as const) {
      const { solid: s } = shell('responseVan', level), half = BODY_SPECS.responseVan.length / 2;
      let lime = 0, blue = 0, beacons = 0;
      for (let t = 0; t < s.index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => { const i = s.index[t + k]; return [s.position[i * 3], s.position[i * 3 + 1], s.position[i * 3 + 2]]; }), mat = s.aInfo[s.index[t] * 4];
        if (Math.min(-a[2], -b[2], -c[2]) < half - 0.25) continue;
        const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
        if (mat === MAT.BEACON) beacons |= a[0] > 0 ? 1 : 2; else if (mat === MAT.SIGNAL_LIME) lime += area; else if (mat === MAT.LAK_BLUE) blue += area;
      }
      expect(beacons, level).toBe(3); expect(lime, level).toBeCloseTo(4 * 0.2 * 0.105, 2); expect(blue, level).toBeGreaterThan(0.2);
    }
  });

  it.each(['ambulance', 'fire', 'police'] as const)('podrobný model %s je platný a drží rozpočet', body => {
    const s = detailed.get(body)!, n = (s.solid.index.length + s.glass.index.length) / 3;
    valid(s);
    expect(n, body).toBeGreaterThan(30_000); expect(n, body).toBeLessThan(190_000);
    expect(carInfo(s.solid.aInfo, 0).includes(MAT.BEACON), body).toBe(true);
  });

  it('podrobný model kombi je platný a podstatně jemnější než střední', () => {
    const near = detailed.get('estate')!;
    valid(near);
    expect(near.solid.index.length).toBeGreaterThan(mid.get('estate')!.solid.index.length * 4);
    expect((near.solid.index.length + near.glass.index.length) / 3).toBeLessThan(170_000);
    expect((mid.get('estate')!.solid.index.length + mid.get('estate')!.glass.index.length) / 3).toBeLessThan(18_500);
  });
});

describe('kabina řidiče Ultra', () => {
  it('přístroje míří k očím řidiče a volant se kloní od něj', () => {
    for (const body of ['police', 'ambulance', 'responseVan', 'fire', 'estate'] as const) {
      const { solid: s } = detailed.get(body)!, c = BODY_SPECS[body].cockpit, eye = c.camera;
      let gauges = 0, topY = -Infinity, topZ = 0, tilt = 0;
      for (let i = 0; i < s.position.length / 3; i++) {
        const [x, y, z] = [s.position[i * 3], s.position[i * 3 + 1], s.position[i * 3 + 2]];
        if (s.aInfo[i * 4] === MAT.GAUGE + INNER) {
          gauges++;
          const [nx, ny, nz] = octDecode(s.normal, i);
          expect(((eye[0] - x) * nx + (eye[1] - y) * ny + (eye[2] - z) * nz) / Math.hypot(eye[0] - x, eye[1] - y, eye[2] - z), body).toBeGreaterThan(0.75);
          expect(ny, body).toBeGreaterThan(0);
        }
        const w = wheelValue(s, i, 3) / 32767 * WHEEL_SCALE;
        if (w > 2.5 && w < 3.5 && y > topY) { topY = y; topZ = z; tilt = (w - HUB_CODE) * 2; }
      }
      expect(gauges, body).toBe(4);
      expect(topZ - c.wheel[2], body).toBeGreaterThan(0.04);
      expect(Math.abs(Math.atan2(topZ - c.wheel[2], topY - c.wheel[1]) - tilt), body).toBeLessThan(0.12);
      expect(topY, body).toBeLessThan(eye[1]);
    }
  });
});

describe('řezání povrchu', () => {
  const plane = () => {
    const s = new Surface(), n = 6, patch: number[] = [];
    for (let i = 0; i <= n; i++) for (let k = 0; k <= n; k++) s.vertex(i / n, k / n, 0, 0, 0, 1);
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const a = i * (n + 1) + k; patch.push(a, a + n + 1, a + n + 2, a, a + n + 2, a + 1); }
    return { s, patch };
  };
  const area = (s: Surface, p: number[]) => { let t = 0; for (let i = 0; i < p.length; i += 3) { const [a, b, c] = [p[i] * 3, p[i + 1] * 3, p[i + 2] * 3], q = s.pos; t += Math.abs((q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[c] - q[a]) * (q[b + 1] - q[a + 1])) / 2; } return t; };
  it('řez ani zjemnění nemění plochu', () => {
    const { s, patch } = plane(), f = convex([[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]], 0.05);
    const fine = s.refine(patch, (x, y) => f(x, y), 0.03), [inside, outside] = s.cut(fine, (x, y) => f(x, y));
    expect(fine.length).toBeGreaterThan(patch.length);
    expect(area(s, inside) + area(s, outside)).toBeCloseTo(1, 6);
    expect(area(s, inside)).toBeGreaterThan(0.34); expect(area(s, inside)).toBeLessThan(0.36);
  });
  it('zjemněná síť je souvislá: každá vnitřní hrana patří dvěma trojúhelníkům', () => {
    const { s, patch } = plane(), fine = s.refine(patch, (x, y) => Math.hypot(x - 0.5, y - 0.5) - 0.3, 0.03), edges = new Map<string, number>();
    for (let i = 0; i < fine.length; i += 3) for (let k = 0; k < 3; k++) { const a = fine[i + k], b = fine[i + (k + 1) % 3], key = `${Math.min(a, b)}-${Math.max(a, b)}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
    const rim = (v: number) => [0, 1].some((c) => [0, 1].some((e) => Math.abs(s.pos[v * 3 + c] - e) < 1e-9));
    for (const [key, n] of edges) if (n === 1) expect(key.split('-').every((v) => rim(+v)), key).toBe(true);
  });
});

it('laky odpovídají českým silnicím: většina aut je bílá, šedá, stříbrná nebo černá', () => {
  let grey = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const c = realisticPaint(i * 6.3 - 900, i * 2.7 + 40), v = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
    if (Math.max(...v) - Math.min(...v) < 14) grey++;
  }
  expect(grey / N).toBeGreaterThan(0.6); expect(grey / N).toBeLessThan(0.78);
  expect(realisticPaint(12.3, -45.6)).toBe(realisticPaint(12.3, -45.6));
});

it('spára karoserie se podle velikosti bodu obrazu mění v lak', () => {
  const g = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 40 }) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
  try {
    const m = carBodyMaterial(null), sh = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as Parameters<typeof m.onBeforeCompile>[0];
    m.onBeforeCompile(sh, null as unknown as WebGLRenderer);
    expect(sh.fragmentShader).toMatch(new RegExp(`else if \\(vMat == ${MAT.SEAM}\\) \\{[^}]*smoothstep\\(0\\.\\d+, 0\\.\\d+, length\\(fwidth\\(vCarP\\)\\)\\)`));
  } finally { vi.unstubAllGlobals(); }
});

it('oblohu z mapy odlesků započte shader auta jednou: vlastním odrazem, vestavěný lesk vynechá', () => {
  const g = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 40 }) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
  try {
    for (const m of [carBodyMaterial(null, true), carGlassUltra(null, true)]) {
      const sh = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as Parameters<typeof m.onBeforeCompile>[0];
      m.onBeforeCompile(sh, null as unknown as WebGLRenderer);
      expect(sh.fragmentShader, m.name).not.toContain('#include <lights_fragment_maps>');
      // odrazy na povrchu berou oblohu z jednoho místa; denní světlo v kabině je zvlášť a platí jen pro díly uvnitř
      expect(sh.fragmentShader.replace(/vec3 carDaylight\(\) \{[\s\S]*?\n\}/, '').split('getIBLRadiance(').length - 1, m.name).toBe(1);
      expect(sh.fragmentShader, m.name).toContain('outgoingLight');
      // denní stěna v odrazu okolí nepoužívá mřížku tmavých oken (`pane`), která na laku dělala hranaté skvrny
      expect(sh.fragmentShader, m.name).toContain('tone *= 0.89;');
      expect(sh.fragmentShader, m.name).not.toContain('pane * 0.27');
    }
  } finally { vi.unstubAllGlobals(); }
});

it('nejpodrobnější model má vzdalující se auto i auto před kamerou, ne auta za ní', () => {
  const g = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 40 }) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
  try {
    const cars = new UltraCars(packFleet((['near', 'mid', 'far'] as const).map((level) => ({ ...mid.get('hatchback')!, level }))));
    const cam = new PerspectiveCamera(), at = (id: number, z: number) => cars.level(z * z, id, 0, 0, z);
    // kamera v počátku hledí k −z; pět aut stojí blíž, šesté ujíždí 60 km/h při 20 snímcích za sekundu
    const parked = [-4, -4.5, -5, -5.5, -6];
    for (let f = 0; f < 6; f++) {
      cars.frame(cam);
      parked.forEach((z, i) => expect(at(i, z)).toBe('near'));
      expect(at(5, -7 - f * 0.83), `snímek ${f}`).toBe('near');
      if (f) expect(at(6, -12.5)).toBe('mid'); else at(6, -12.5);
    }
    // osm aut hned za kamerou místo nezabere, auto před ní zůstane podrobné
    for (let f = 0; f < 3; f++) {
      cars.frame(cam);
      for (let i = 0; i < 8; i++) expect(at(10 + i, 4 + i * 0.1)).toBe('mid');
      expect(at(5, -9)).toBe('near');
    }
    // dvojí dotaz v jednom snímku zabere jedno místo
    for (let f = 0; f < 2; f++) { cars.frame(cam); for (let i = 0; i < 4; i++) { at(i, -4); at(i, -4); } expect(at(5, -9)).toBe('near'); }
  } finally { vi.unstubAllGlobals(); }
});

it('zaparkovaná auta nezaberou místa provozu: jedoucí auto dostane karoserii Ultra i v plné ulici', () => {
  const g = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 40 }) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
  try {
    const cars = new UltraCars(packFleet((['near', 'mid', 'far'] as const).map((level) => ({ ...mid.get('hatchback')!, level })))), m = new Matrix4(), white = new Color('#fff');
    const parked = cars.source(MOVING_RESERVE), traffic = cars.source();
    parked.begin();
    let n = 0;
    while (n < 5000 && parked.add('hatchback', m, white, 1e4, 1)) n++;
    parked.end();
    expect(n).toBeGreaterThan(500); expect(n).toBeLessThan(5000);
    traffic.begin();
    for (let i = 0; i < 48; i++) expect(traffic.add('hatchback', m, white, 64, i, 0, 0, undefined, LAMPS_OFF)).toBe(true);
    traffic.end();
  } finally { vi.unstubAllGlobals(); }
});
