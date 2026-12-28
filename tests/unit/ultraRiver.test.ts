import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLITTER_COLS, GLITTER_RANGE, GLITTER_ROWS, stampGlitter } from '../../src/world/ultra/water/lampGlitter';
import { WAVE_TILES, peakLength, slopeVariance, tileWaves, waveSlopes, waveSpeed } from '../../src/world/ultra/water/waves';
import { VisibleQuery, clipBelow, mirrorCamera } from '../../src/world/ultra/water/RiverMirror';
import { weirEdges } from '../../src/world/river';
import { RiverMarks, piersInWater } from '../../src/world/ultra/water/riverMarks';
import { DEPTH_MAX, riverDepth } from '../../src/world/ultra/water/riverDepth';
import { RIVER_FRAGMENT } from '../../src/world/ultra/water/riverShader';
import { foamPattern } from '../../src/world/ultra/water/riverFoam';
import { MIRROR_IDLE_MS, UltraRiver } from '../../src/world/ultra/water/UltraRiver';

describe('vlny hladiny v Ultra', () => {
  it('dlaždice navazuje a vlny mají skutečnou rychlost', () => {
    for (const w of tileWaves(WAVE_TILES[1], 5)) {
      expect(Number.isInteger(w.x) && Number.isInteger(w.z)).toBe(true);
      expect(w.omega).toBeCloseTo(waveSpeed(w.k), 9);
    }
    // metrová vlna běží asi 1,25 m/s
    const k = 2 * Math.PI;
    expect(waveSpeed(k) / k).toBeCloseTo(1.25, 1);
  });
  it('s větrem jsou vlny delší a strmější a běží po větru', () => {
    expect(peakLength(8)).toBeGreaterThan(peakLength(3));
    expect(slopeVariance(10)).toBeGreaterThan(2 * slopeVariance(3));
    const waves = tileWaves(WAVE_TILES[0], 5), s = waveSlopes(waves, 6, 0, 0.5);
    const east = waves.reduce((sum, w, i) => sum + s[i] ** 2 * Math.cos(w.angle), 0);
    expect(east).toBeGreaterThan(0);
    const sum = (wind: number) => waveSlopes(waves, wind, 0, 0.5).reduce((a, x) => a + x * x / 2, 0);
    expect(sum(9)).toBeGreaterThan(sum(2));
    expect(sum(9)).toBeLessThan(slopeVariance(9));
  });
});

describe('zrcadlový obraz řeky', () => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000), out = new THREE.PerspectiveCamera();
  camera.position.set(12, 9, -30);
  camera.lookAt(80, 2, 60);
  camera.updateMatrixWorld();
  it('bod na hladině vidí obě kamery na stejném paprsku, jen převráceně', () => {
    mirrorCamera(camera, 1.5, out);
    expect(out.position.toArray()).toEqual([12, -6, -30]);
    // bod nad hladinou a jeho obraz pod ní: překlopená kamera vidí bod tam, kde by hlavní viděla obraz
    const real = new THREE.Vector3(60, 14, 40), image = new THREE.Vector3(60, -11, 40);
    const a = image.clone().applyMatrix4(camera.matrixWorldInverse), b = real.clone().applyMatrix4(out.matrixWorldInverse);
    expect(b.z).toBeCloseTo(a.z, 5);
    expect(Math.abs(b.x)).toBeCloseTo(Math.abs(a.x), 5);
    expect(Math.abs(b.y)).toBeCloseTo(Math.abs(a.y), 5);
  });
  it('ořezová rovina zahodí všechno pod hladinou', () => {
    mirrorCamera(camera, 1.5, out);
    clipBelow(out, 1.5);
    const depth = (y: number) => new THREE.Vector4(70, y, 50, 1).applyMatrix4(out.matrixWorldInverse).applyMatrix4(out.projectionMatrix);
    const above = depth(2), below = depth(1);
    expect(above.z).toBeGreaterThan(-above.w);
    expect(below.z).toBeLessThan(-below.w);
  });
});

describe('dotaz, zda je řeka vidět', () => {
  /** náhrada WebGL: výsledek je k dispozici, až když ho test dodá */
  const fakeGl = () => {
    const state: { result: boolean | null; begun: number } = { result: null, begun: 0 };
    const gl = {
      QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, ANY_SAMPLES_PASSED_CONSERVATIVE: 3,
      createQuery: () => ({}), beginQuery: () => { state.begun++; }, endQuery: () => {},
      getQueryParameter: (_: unknown, what: number) => what === 1 ? state.result !== null : state.result,
    } as unknown as WebGL2RenderingContext;
    return { gl, state };
  };
  it('než přijde první výsledek, kreslí se zrcadlo i vlny', () => {
    const { gl, state } = fakeGl(), q = new VisibleQuery();
    for (let i = 0; i < 3; i++) { expect(q.visible).toBe(true); q.begin(gl); q.end(gl); }
    expect(state.begun).toBe(1);
    state.result = false;
    q.begin(gl);
    expect(q.visible).toBe(false);
  });
  it('po střihu kamery se skrytá řeka hned kreslí, při běžném pohybu ne', () => {
    const { gl, state } = fakeGl(), q = new VisibleQuery();
    const eye = (x: number, turn: number) => new THREE.Matrix4().makeRotationY(turn).setPosition(x, 2, 0);
    const frame = (view: THREE.Matrix4) => { q.look(view); const drawn = q.visible; q.begin(gl); q.end(gl); return drawn; };
    frame(eye(0, 0));
    state.result = false;
    frame(eye(0, 0));
    expect(frame(eye(1.5, 0.1))).toBe(false);
    expect(frame(eye(300, 0.1))).toBe(true);
    frame(eye(300, 0.1));
    expect(frame(eye(300, 0.1))).toBe(false);
    expect(frame(eye(300, 1.5))).toBe(true);
  });
  it('po vypnutí Ultra neplatí starý výsledek ani rozběhnutý dotaz', () => {
    const { gl, state } = fakeGl(), q = new VisibleQuery();
    q.begin(gl); q.end(gl);
    state.result = false;
    q.reset();
    q.begin(gl);
    expect(q.visible).toBe(true);
    expect(state.begun).toBe(2);
  });
});
describe('stopy a hloubka řeky', () => {
  const river = { pool: (x: number) => (x > 0 ? 1 : 0), levelAt: () => 0 };
  const box = (x: number, z: number, top = 8) => [[x - 2, z - 6], [x + 2, z - 6], [x + 2, z + 6], [x - 2, z + 6]]
    .map(([ax, az], i, r) => ({ ax, az, bx: r[(i + 1) % 4][0], bz: r[(i + 1) % 4][1], base: -4, top }));
  it('pilíř je uzavřený obrys ve vodě, který sahá nad hladinu', () => {
    const flow = (): [number, number, number] => [0, 0, 1];
    const piers = piersInWater([...box(20, 0), ...box(-20, 0), ...box(40, 0, -1), { ax: 5, az: 0, bx: 9, bz: 0, base: -4, top: 8 }, ...box(60, 5)], river, flow);
    expect(piers.map((p) => p.x)).toEqual([20, 60]);
    expect(piers[0]).toMatchObject({ along: 6, across: 2 });
  });
  it('jez teče k nižší hladině', () => {
    const levels = new Float32Array([0, 3, 1]), cuts = [{ name: 'j', kind: 'weir' as const, ext: 0, p: [0, 0, 30, 0] }, { name: 'k', kind: 'lock' as const, ext: 0, p: [0, 0, 30, 0] }];
    const [edge, ...rest] = weirEdges({ cuts, levels, poolNear: (_x: number, z: number) => (z < 0 ? 1 : 2) });
    expect(rest).toHaveLength(0);
    expect(edge.nz).toBeCloseTo(1);
    expect(edge.drop).toBeCloseTo(2);
  });
  it('hloubka se bere z terénu a za břeh pokračuje, aby mělčina nekončila skokem', () => {
    const labels = new Uint8Array(100);
    for (let j = 3; j < 7; j++) for (let i = 3; i < 7; i++) labels[j * 10 + i] = 1;
    const map = riverDepth({ labels, nx: 10, nz: 10, cell: 4, bbox: { minX: 0, minZ: 0, maxX: 40, maxZ: 40 }, levels: new Float32Array([0, 2]) }, (x) => (x < 16 ? 1 : -9));
    const at = (i: number, j: number) => map.data[(j + 2) * map.width + i + 2];
    expect([map.x, map.width]).toEqual([-8, 14]);
    expect(at(3, 4)).toBe(Math.round(255 / DEPTH_MAX));
    expect(at(2, 4)).toBe(at(3, 4));
    expect(at(0, 4)).toBe(at(3, 4)); // pod lemem hladiny (shoreWater.ts) až ke břehu
    expect(at(5, 4)).toBe(255);
  });
  it('pruhy lamp míří k okamžité kameře, ne k poloze posledního přepočtu atlasu', () => {
    for (const file of ['ultra/water/riverShader.ts', 'Environment.ts']) {
      const code = readFileSync(`src/world/${file}`, 'utf8');
      expect(code, file).toContain('vec2 off = p - cameraPosition.xz;');
      expect(code, file).not.toContain('uLightEye');
    }
  });
  it('vzor pěny má rovnoměrně rozložené hodnoty', () => {
    const d = foamPattern(64), below = (v: number) => d.filter((x) => x < v).length / d.length;
    expect(below(64)).toBeCloseTo(0.25, 2);
    expect(below(192)).toBeCloseTo(0.75, 2);
  });
});

describe('odrazy lamp ve vlnách', () => {
  const GOLD = [1, 0.58, 0.22] as const;
  const stamp = (...lamps: [number, number][]) => {
    const data = new Uint8Array(GLITTER_COLS * GLITTER_ROWS * 4);
    for (const [x, z] of lamps) stampGlitter(data, x, z, 3.5, 12, GOLD, 0.85);
    return data;
  };
  const row = (r: number) => Math.round(Math.log2(1 + r) * GLITTER_ROWS / GLITTER_RANGE - 0.5);
  const line = (data: Uint8Array, r: number) => Array.from({ length: 400 }, (_, i) => data[(row(r) * GLITTER_COLS + ((i - 200) & (GLITTER_COLS - 1))) * 4]);
  const width = (data: Uint8Array, r: number) => { const l = line(data, r), half = Math.max(...l) / 2; return l.filter((v) => v > half).length; };

  it('sloupec je u břehu úzký, ke kameře se rozšiřuje a slábne', () => {
    const data = stamp([260, 0]);
    expect(width(data, 200)).toBeLessThan(width(data, 15));
    expect(Math.max(...line(data, 100))).toBeGreaterThan(2 * Math.max(...line(data, 8)));
    expect(Math.max(...line(data, 300))).toBe(0);
  });
  it('má barvu lampy a vzdálenější lampa je slabší', () => {
    const near = stamp([150, 0]), far = stamp([450, 0]), i = (row(80) * GLITTER_COLS) * 4;
    expect(near[i]).toBeGreaterThan(2 * far[i]);
    expect(near[i + 1] / near[i]).toBeCloseTo(0.58, 1);
    expect(near[i + 2] / near[i]).toBeCloseTo(0.22, 1);
  });
  it('překryté odlesky u konce Karlova mostu směrem k oku vyhasínají', () => {
    const data = new Uint8Array(GLITTER_COLS * GLITTER_ROWS * 4);
    // Z terasy u Křižovnického náměstí se krajní lucerna a lampa na Kampě kryjí.
    stampGlitter(data, -451.3, -63.1, 9, 10.7, GOLD, 0.85);
    stampGlitter(data, -374.1, -52.9, 9, 8.1, GOLD, 0.85);
    const peak = (r: number) => Math.max(...data.subarray(row(r) * GLITTER_COLS * 4, (row(r) + 1) * GLITTER_COLS * 4));
    expect(peak(290)).toBeGreaterThan(0);
    expect(peak(100)).toBeLessThan(peak(290) / 3);
  });
  it('ze 100 m je u zrcadlového odrazu sklon nulový a na obě strany mění znaménko', () => {
    const j = row(320), r = 2 ** ((j + 0.5) * GLITTER_RANGE / GLITTER_ROWS) - 1;
    const d = r * (1 + 12 / 100);
    const data = new Uint8Array(GLITTER_COLS * GLITTER_ROWS * 4);
    stampGlitter(data, d, 0, 100, 12, GOLD, 0.85);
    const tilt = (k: number) => {
      const i = k * GLITTER_COLS * 4;
      expect(data[i]).toBeGreaterThan(0);
      return 0.5 * data[i + 3] / data[i] - 0.25;
    };
    // Před Fresnelovým členem zbývá i z výšky alespoň polovina vzdálenostního zisku.
    expect(data[j * GLITTER_COLS * 4]).toBeGreaterThan(0.5 * 255 * 1.25 * 0.85 / (1 + (d / 170) ** 1.7));
    expect(Math.abs(tilt(j))).toBeLessThan(0.03);
    expect(tilt(j - 1)).toBeGreaterThan(0.04);
    // Lampu posuneme blíž, aby měřená řádka ležela za zrcadlovým bodem.
    data.fill(0);
    stampGlitter(data, r + 20, 0, 100, 12, GOLD, 0.85);
    expect(tilt(j)).toBeLessThan(-0.04);
  });
  it('lampy 8 m od sebe na protějším břehu zůstanou oddělené', () => {
    const l = line(stamp([260, -4], [260, 4]), 180), peak = Math.max(...l);
    expect(l[200]).toBeLessThan(peak * 0.2);
  });
});

describe('neplatné hodnoty v mapách hladiny (Smetanovo nábřeží 27. 12.)', () => {
  /** náhrada vykreslovače: zapíše, v jakém stavu se mapa mazala a kreslila */
  const fakeRenderer = () => {
    const log: string[] = [];
    const r = {
      autoClear: false, clear: new THREE.Color(0x336699), alpha: 0.5, fail: false,
      getClearColor: (c: THREE.Color) => c.copy(r.clear), getClearAlpha: () => r.alpha,
      setClearColor: (c: THREE.ColorRepresentation, a: number) => { r.clear.set(c); r.alpha = a; },
      setRenderTarget: () => { log.push('cíl'); },
      render: () => { log.push(`mazání ${r.autoClear} barva ${r.clear.getHex()} ${r.alpha}`); if (r.fail) throw new Error('kreslení'); },
    };
    return { r, log, renderer: r as unknown as THREE.WebGLRenderer };
  };
  it('mapa stop se před kreslením vždy vymaže, i když má okolní průchod mazání vypnuté', () => {
    const marks = new RiverMarks([], []), { r, log, renderer } = fakeRenderer();
    marks.update(renderer, 10, 20);
    expect(log).toEqual(['cíl', 'mazání true barva 0 0']);
    expect([r.autoClear, r.clear.getHex(), r.alpha]).toEqual([false, 0x336699, 0.5]);
    marks.update(renderer, 20, 20);
    expect(log).toHaveLength(2); // v dosahu se nepřekresluje
    r.fail = true;
    expect(() => marks.update(renderer, 500, 20)).toThrow('kreslení');
    expect([r.autoClear, r.clear.getHex(), r.alpha]).toEqual([false, 0x336699, 0.5]);
    marks.dispose();
  });
  it('shader hladiny čte poloplovoucí mapy sklonu jen přes kontrolu platnosti', () => {
    // neplatný sklon by celou plochu vybarvil jediným bodem zrcadla: ve dne hnědě, v noci černě
    const body = RIVER_FRAGMENT.replace(/vec4 checkedTap\([\s\S]*?\n}/, '');
    expect(body).not.toBe(RIVER_FRAGMENT);
    expect(body).not.toMatch(/texture(2D|Lod)?\((uMarks|uWaves\d|map)\b/);
    expect(body).toMatch(/checkedTap\(uMarks,/);
    expect(body).toMatch(/checkedTap\(map,/);
  });
});

describe('uvolnění map hladiny', () => {
  it('po uvolnění se stopy nakreslí znovu i na stejném místě', () => {
    const marks = new RiverMarks([], []);
    let drawn = 0;
    const renderer = { getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {}, setRenderTarget: () => {}, render: () => { drawn++; }, autoClear: true } as unknown as THREE.WebGLRenderer;
    marks.update(renderer, 0, 0);
    marks.update(renderer, 0, 0);
    expect(drawn).toBe(1);
    marks.release();
    marks.update(renderer, 0, 0);
    expect(drawn).toBe(2);
  });
});

describe('mapy hladiny před scénou', () => {
  // Napodobenina pořadí `WebGLRenderer.render`: vynulování počítadel, stíny, vymazání cíle, objekty.
  const setup = () => {
    const log: string[] = [];
    const shadowMap = { render: (..._a: unknown[]) => { log.push('stíny'); } };
    const renderer = { shadowMap, info: { autoReset: true }, getRenderTarget: () => null, setRenderTarget: () => {}, getContext: () => ({ createQuery: () => null }) } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene(), mesh = new THREE.Mesh(), camera = new THREE.PerspectiveCamera(), own = shadowMap.render;
    const river = Object.assign(Object.create(UltraRiver.prototype) as object, {
      ctx: { water: { mesh } }, busy: false, mirrorAt: 0, uniforms: { uMirrorInfo: { value: new THREE.Vector3() } },
      mirror: { release: () => { log.push('zrcadlo uvolněno'); } }, waves: { release: () => {} }, marks: { release: () => {} }, saved: null, scene: null, shadowMap: null, unhook: () => {}, drawnFor: null, preparedFor: null,
      visible: { begin: () => {}, end: () => {}, reset: () => {} },
      prepare: () => { log.push('mapy a zrcadlo'); },
    }) as unknown as UltraRiver;
    river.install();
    const frame = ({ water = true, view = camera as THREE.Camera, world = scene, fail = false } = {}) => {
      log.length = 0;
      shadowMap.render([], world, view);
      log.push('cíl scény');
      if (fail) throw new Error('snímek spadl');
      if (water) (mesh.onBeforeRender as (...a: unknown[]) => void)(renderer, world, view);
      return log.join(', ');
    };
    return { river, frame, shadowMap, own, log };
  };

  it('zrcadlo dlouho bez hladiny vrátí paměť, vypnutí ji vrátí hned', () => {
    const { river, frame, log } = setup();
    const state = river as unknown as { uniforms: { uMirrorInfo: { value: THREE.Vector3 } }; mirrorAt: number };
    frame();
    frame({ water: false });
    state.uniforms.uMirrorInfo.value.x = 1;
    state.mirrorAt = performance.now();
    expect(frame({ water: false })).toBe('stíny, cíl scény');
    state.mirrorAt = performance.now() - MIRROR_IDLE_MS - 1;
    expect(frame({ water: false })).toBe('stíny, zrcadlo uvolněno, cíl scény');
    expect(state.uniforms.uMirrorInfo.value.x).toBe(0);
    expect(frame({ water: false })).toBe('stíny, cíl scény');
    log.length = 0;
    river.uninstall();
    expect(log).toEqual(['zrcadlo uvolněno']);
  });

  it('hladina za domy zrcadlo po uvolnění znovu nezaloží', () => {
    const { river, frame, log } = setup();
    const state = river as unknown as Record<string, unknown> & { uniforms: Record<string, { value: unknown }>; mirrorAt: number; visible: VisibleQuery };
    // skutečné prepare i dotaz na viditelnost, jen kreslení je napodobené
    delete state.prepare;
    Object.assign(state.uniforms, { uWave: { value: new THREE.Vector4() }, uWaveDir: { value: new THREE.Vector2() }, uTime: { value: 0 }, uRain: { value: 0 }, uRiverLamp: { value: 0 } });
    const mirror = { stats: { calls: 0, triangles: 0 }, target: { height: 100 }, render: () => { log.push('zrcadlo'); }, release: () => { log.push('zrcadlo uvolněno'); } };
    state.mirror = mirror;
    state.visible = new VisibleQuery();
    Object.assign(state, { nearestLevel: () => 0, hideLights: () => {}, hidden: [], sun: new THREE.Color(), dir: new THREE.Vector3() });
    Object.assign(state.ctx as object, { rain: () => 0, sky: { skyUniforms: { uSunCol: { value: new THREE.Color() } } } });
    Object.assign(state.waves as object, { render: () => {} });
    Object.assign(state.marks as object, { update: () => {} });
    const view = new THREE.PerspectiveCamera();
    view.position.y = 10;
    view.updateMatrixWorld();
    frame({ view });
    expect(frame({ view })).toContain('zrcadlo');
    state.visible.visible = false;
    state.mirrorAt = performance.now() - MIRROR_IDLE_MS - 1;
    expect(frame({ view })).toContain('zrcadlo uvolněno');
    for (let i = 0; i < 3; i++) expect(frame({ view })).toBe('stíny, cíl scény');
    expect((state.uniforms.uMirrorInfo.value as THREE.Vector3).x).toBe(0);
  });

  it('první snímek s vodou kreslí postaru, další mezi stíny a cílem scény', () => {
    const { frame } = setup();
    expect(frame()).toBe('stíny, cíl scény, mapy a zrcadlo');
    expect(frame()).toBe('stíny, mapy a zrcadlo, cíl scény');
  });

  it('bez vody v dohledu přibude jen jeden snímek po jejím zmizení', () => {
    const { frame } = setup();
    expect(frame({ water: false })).toBe('stíny, cíl scény');
    frame();
    frame();
    expect(frame({ water: false })).toBe('stíny, mapy a zrcadlo, cíl scény');
    expect(frame({ water: false })).toBe('stíny, cíl scény');
  });

  it('jiná kamera a jiná scéna mapy před cílem nedostanou', () => {
    const { frame } = setup();
    frame();
    expect(frame({ world: new THREE.Scene(), water: false })).toBe('stíny, cíl scény');
    expect(frame({ view: new THREE.PerspectiveCamera() })).toBe('stíny, cíl scény, mapy a zrcadlo');
  });

  it('po pádu snímku a vypnutí Ultra je stínový průchod zase původní', () => {
    const { river, frame, shadowMap, own } = setup();
    frame();
    expect(() => frame({ fail: true })).toThrow();
    river.uninstall();
    expect(shadowMap.render).toBe(own);
  });

  it('starý obal pod cizím po novém zapnutí mapy podruhé nekreslí', () => {
    const { river, frame, shadowMap } = setup();
    frame();
    const inner = shadowMap.render;
    shadowMap.render = (...a) => inner(...a);
    river.uninstall();
    river.install();
    frame();
    expect(frame()).toBe('stíny, mapy a zrcadlo, cíl scény');
  });
});
