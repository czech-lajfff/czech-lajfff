import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Color, MeshStandardMaterial, PerspectiveCamera, ShaderLib, Vector2, Vector3 } from 'three';
import { applyGroundWeather } from '../../src/city/Weather';
import { cellRange, GRASS_RINGS, grassCells, grassGeometry, viewArc } from '../../src/world/ultra/grass';
import { greenCells } from '../../src/world/greenCells';
import { GROUND_MATERIAL } from '../../src/world/groundMaterialMask';
import type { AreaRec } from '../../src/data/types';
import { AREA_COLORS, areaMaterial, GROUND_COLOR, PATH_COLOR, TURF_FAR, TURF_LINEAR, TURF_NEAR } from '../../src/world/groundPaint';
import { TURF_BASE, TURF_TINT } from '../../src/world/turfShade';
import { pitchCommon } from '../../src/world/ultra/pitchShader';
import { GROUND_SURFACE_COLORS } from '../../src/world/groundSurface';

describe('tráva Ultra', () => {
  it('pásma na sebe navazují a vejdou se do rozumného počtu trojúhelníků', () => {
    let tris = 0;
    GRASS_RINGS.forEach((r, i) => {
      const g = grassGeometry(r), n = g.getAttribute('position').count;
      expect(Math.max(...(g.getIndex()!.array as Uint16Array))).toBe(n - 1);
      expect(g.getAttribute('aBlade').count).toBe(n);
      if (i) expect(r.from).toBe(GRASS_RINGS[i - 1].to);
      tris += (g.getIndex()!.count / 3) * g.instanceCount;
    });
    expect(tris).toBeLessThan(800_000);
  });

  it('zeleň v malované zemi: trávník a park ano, dlažba, voda a umělý trávník ne', () => {
    const rgba = [AREA_COLORS.park, AREA_COLORS.grass, '#8b8374', AREA_COLORS.water, '#55575b', AREA_COLORS.pitch_turf].flatMap((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(255));
    expect([...greenCells(rgba)]).toEqual([1, 1, 0, 0, 0, 0]);
  });

  // Trávu shader pozná jen podle barvy (stébla i období), proto tu je výčet podle druhu plochy: změna barvy ani nový druh
  // tak nemůže potichu přidat nebo ubrat živou trávu (#1604).
  it('živou trávou jsou barvou právě travnaté druhy ploch', () => {
    const living = ['park', 'grass', 'forest', 'cemetery', 'pitch', 'vineyard', 'orchard', 'scrub', 'allotments', 'povrch:grass'];
    const colors = [...Object.entries(AREA_COLORS), ...Object.entries(GROUND_SURFACE_COLORS).map(([k, h]) => [`povrch:${k}`, h]), ['ground', GROUND_COLOR], ['path', PATH_COLOR]];
    const rgba = colors.flatMap(([, h]) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(255));
    const green = greenCells(rgba);
    expect(colors.filter((_, i) => green[i]).map(([k]) => k).sort()).toEqual(living.sort());
  });

  it('plný sníh pozná umělý trávník a nic jiného v malované zemi', () => {
    const lin = (h: string) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const away = (h: string) => Math.hypot(...lin(h).map((c, i) => c - TURF_LINEAR[i]));
    // zaokrouhlení na čtyři místa ve shaderu a na 1/255 v textuře se do meze pohodlně vejde
    expect(away(AREA_COLORS.pitch_turf)).toBeLessThan(TURF_NEAR / 4);
    const others = [...Object.entries(AREA_COLORS).filter(([k]) => k !== 'pitch_turf').map(([, h]) => h), ...Object.values(GROUND_SURFACE_COLORS), GROUND_COLOR, PATH_COLOR];
    for (const h of others) expect(away(h), h).toBeGreaterThan(TURF_FAR);
    // i pevné barvy silnic, kolejí a značení, které malování země píše přímo do kódu (nejblíž je asfalt)
    const painted = new Set(readFileSync('src/world/groundPaint.ts', 'utf8').match(/#[0-9a-f]{6}/g));
    painted.delete(AREA_COLORS.pitch_turf);
    expect(painted.size).toBeGreaterThan(20);
    for (const h of painted) expect(away(h), h).toBeGreaterThan(TURF_FAR);
    // dřív by krytí určil jen rozdíl zelené a červené a pod plným sněhem vyšlo asi 64 %
    const [r, g] = TURF_LINEAR, t = (g - r - 0.02) / 0.08, green = t * t * (3 - 2 * t);
    expect(0.55 + 0.45 * green).toBeLessThan(0.7);
    const mat = new MeshStandardMaterial(), sh = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    applyGroundWeather(mat, { uWet: { value: 0 }, uSnowCover: { value: 1 }, uWetSky: { value: new Color() }, uWetNight: { value: 0 }, uRoof: { value: null }, uRoofAt: { value: new Vector3() }, uRoofBase: { value: new Vector2() } });
    mat.onBeforeCompile(sh as never, null as never);
    expect(sh.fragmentShader).toContain('green = max(green, max(seasonGreen, seasonTurf));');
    // tlumená barva spadá i do odhadu silnice podle barvy, ten by krytí srazil asi na polovinu
    const [, , b] = TURF_LINEAR, lum = 0.299 * r + 0.587 * g + 0.114 * b, sat = Math.max(r, g, b) - Math.min(r, g, b);
    const step = (lo: number, hi: number, v: number) => { const k = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return k * k * (3 - 2 * k); };
    expect((1 - step(0.1, 0.2, lum)) * (1 - step(0.03, 0.08, sat))).toBeGreaterThan(0.5);
    const at = (t: string) => sh.fragmentShader.indexOf(t);
    expect(at('road *= 1.0 - seasonTurf;')).toBeGreaterThan(at('road = (1.0 - smoothstep(0.1, 0.2, lumW))'));
    expect(at('road *= 1.0 - seasonTurf;')).toBeLessThan(at('snowMask = snowHere * mix(0.55, 1.0, green) * (1.0 - road * 0.6);'));
  });

  for (const r of GRASS_RINGS) describe(`výsek od ${r.from} m nevynechá žádnou buňku, kterou kamera může vidět`, () => {
    const heights = [0.4, 1.7, 9];
    const c = grassCells(r), all = c.cells.length;
    const counts = new Map<number, { drawn: number; views: number }>();
    function check(height: number) {
      const cached = counts.get(height);
      if (cached) return cached;
      const cam = new PerspectiveCamera(60, 16 / 9, 0.1, 100), p = new Vector3();
      let drawn = 0, views = 0;
      for (const pitch of [-1.4, -0.9, -0.5, 0, 0.4]) for (let k = 0; k < 12; k++) {
        const yaw = k * Math.PI / 6 + 0.1;
        cam.position.set(0, height, 0);
        cam.rotation.set(pitch, yaw, k % 3 === 2 ? 0.1 : 0, 'YXZ');
        cam.updateMatrixWorld();
        const { first, count } = cellRange(c, viewArc(cam)), rest = all - c.core, kept = new Set<number>();
        for (let i = 0; i < c.core; i++) kept.add(i);
        for (let i = 0; i < count; i++) kept.add(c.core + (first + i) % rest);
        expect(kept.size).toBe(c.core + count);
        if (pitch === 0) { drawn += kept.size; views++; }
        c.cells.forEach(([i, j], id) => {
          if (id % 3 || kept.has(id)) return;
          // střed buňky i místa o 0,7 m vedle jsou mimo záběr
          for (const [dx, dz] of [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) for (const y of [-0.5, 0, 0.3]) {
            p.set(i * r.step + dx, y, j * r.step + dz).project(cam);
            if (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z >= -1 && p.z <= 1) throw new Error(`chybí buňka ${i}, ${j}: výška ${height}, sklon ${pitch}, směr ${yaw}`);
          }
        });
      }
      const result = { drawn, views };
      counts.set(height, result);
      return result;
    }
    it.each(heights)('výška %s m', height => {
      expect(check(height).views).toBe(12);
    });
    it('buňky jsou jedinečné a celkový podíl kreslených zůstává pod mezí', () => {
      expect(new Set(c.cells.map(String)).size).toBe(all);
      const results = heights.map(check);
      const drawn = results.reduce((sum, r) => sum + r.drawn, 0), views = results.reduce((sum, r) => sum + r.views, 0);
      expect(drawn / views / all).toBeLessThan(r.from ? 0.36 : 0.56);
    });
  });
  it('pohled kolmo dolů kreslí celý kruh', () => {
    const cam = new PerspectiveCamera(60, 16 / 9, 0.1, 100);
    cam.rotation.set(-Math.PI / 2, 0, 0); cam.updateMatrixWorld();
    expect(viewArc(cam)).toBeNull();
    const c = grassCells(GRASS_RINGS[1]);
    expect(cellRange(c, null).count).toBe(c.cells.length - c.core);
  });
});

it('umělý trávník má v masce vlastní materiál, živé hřiště ne', () => {
  const area = (k: AreaRec['k']) => areaMaterial({ k, p: [] } as unknown as AreaRec);
  expect(area('pitch_turf')).toBe(GROUND_MATERIAL.turf);
  expect(area('pitch')).toBe(GROUND_MATERIAL.none);
});

it('kraj hřiště spočítaný v bodě obrazu nechá umělému trávníku jeho povrch', () => {
  expect(pitchCommon).toContain(`< ${TURF_NEAR} ? ${GROUND_MATERIAL.turf} : ${GROUND_MATERIAL.none};`);
  expect(pitchCommon).toContain('pitchMaterial = plot < 0.5 ? pitchMaskAt(far) : own;');
  expect(pitchCommon).toContain('pitchMaterial = k > 0.5 ? pitchMaskAt(far) : own;');
});

describe('umělý trávník mimo Ultra', () => {
  // stejný výpočet jako TURF_BASE; čísla se berou ze shaderu, aby se s ním test nerozešel
  const n = (re: RegExp) => Number(TURF_BASE.match(re)![1]);
  const blue = n(/diffuseColor\.b - ([\d.]+)/), up = n(/max\(turfBlue \/ ([\d.]+)/), down = n(/-turfBlue \/ ([\d.]+)/);
  const [from, full] = TURF_BASE.match(/smoothstep\(([\d.]+), ([\d.]+), snowHere\)/)!.slice(1).map(Number);
  const step = (lo: number, hi: number, v: number) => { const k = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return k * k * (3 - 2 * k); };
  const lin = (h: string) => new Color(h).toArray();
  const shade = (c: number[], snow: number) => {
    const over = c[2] - blue, line = step(0, 0.03, over) * step(from, full, snow);
    const tint = Math.max(line, 1 - Math.min(1, Math.max(over / up, -over / down, 0)));
    return c.map((v, i) => (v + (TURF_LINEAR[i] - v) * line) * (1 + (TURF_TINT[i] - 1) * tint));
  };
  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);
  const turf = lin(AREA_COLORS.pitch_turf), white = lin('#f5f2e7'), grass = lin(AREA_COLORS.grass);

  it('je zelený a bílé čáry ani okolní trávu nepřebarví', () => {
    const [r, g, b] = shade(turf, 0);
    expect(g / r).toBeGreaterThan(1.6); expect(g / b).toBeGreaterThan(1.7);
    shade(white, 0).forEach((v, i) => expect(v).toBeCloseTo(white[i], 1));
    shade(grass, 0).forEach((v, i) => expect(v).toBeCloseTo(grass[i], 1));
    // rozmazaný okraj čáry nesmí být tmavší než trávník ani čára
    for (let k = 0; k <= 1; k += 0.05) expect(shade(mix(turf, white, k), 0)[1]).toBeGreaterThan(g - 0.005);
  });

  it('čáry mizí se sněhem plynule a pod souvislou pokrývkou nejsou', () => {
    const plain = shade(turf, 1), contrast = (snow: number) => Math.max(...[1, 0.5, 0.2].map((k) => Math.hypot(...shade(mix(turf, white, k), snow).map((v, i) => v - shade(turf, snow)[i]))));
    const row = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, full].map(contrast);
    row.slice(1).forEach((v, i) => expect(v).toBeLessThanOrEqual(row[i]));
    expect(row[0]).toBeGreaterThan(0.8); expect(row[3]).toBeGreaterThan(0.2);
    for (const k of [0.1, 0.3, 0.6, 1]) shade(mix(turf, white, k), 1).forEach((v, i) => expect(v).toBeCloseTo(plain[i], 2));
  });

  it('platí jen ve střední kvalitě a níž, Ultra má vlastní povrch', () => {
    const src = readFileSync('src/world/Terrain.ts', 'utf8');
    expect(src).toContain('#ifndef USE_ENVMAP\n${TURF_BASE}\n#endif');
    expect(src.indexOf('${TURF_BASE}')).toBeGreaterThan(src.indexOf('int materialId ='));
  });
});
