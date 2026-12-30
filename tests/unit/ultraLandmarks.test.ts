import { preparedTest } from '../lib/preparedTest';
import { setImmediate } from 'node:timers/promises';
// Podrobné památky Ultra: každý model se postaví z vydaných dat, je bez vadných čísel, drží půdorys a rozpočet.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { SIDES, streetPlan } from '../../src/world/municipalPlan';
import { wallFrame } from '../../src/world/ultra/landmarks/palace';
import { TOWERS } from '../../src/world/landmarkRules';
import { modelBox, ultraBox } from '../../src/world/modelBox';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { stoneMaterial } from '../../src/world/ultra/landmarks/stone';
import { STATUE_LAMP } from '../../src/world/floodlight';
import { bridgeLampUniforms, lampUniforms } from '../../src/world/lampLight';
import { surfaceUniforms } from '../../src/world/surfaceWeather';
import { KIND, Mason, STAINED_ROUGH, type PackedGeometry } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues, type Statues } from '../../src/world/ultra/landmarks/statues';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

const sets = new Map<string, Statues>();
function statues(set?: string): Statues {
  if (!set) return new Map();
  if (!sets.has(set)) {
    const raw = inflateSync(readFileSync(`public/models/ultra/sochy-${set}.bin`));
    sets.set(set, parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer));
  }
  return sets.get(set)!;
}
/** nejvyšší bod modelu (m nad patou) podle běžného modelu a zdrojů u památek */
const TOP: Record<string, [number, number]> = {
  trinityColumn: [19.9, 20.3],
  stGeorge: [41.2, 41.5], kohlFountain: [7.8, 8.4], castleWell: [5.4, 5.8], fantaStation: [41.5, 42.1], stationHall: [20, 22.5], stUrsula: [29.5, 30.6], svJakub: [60, 61.2], jubileeSynagogue: [26, 26.9], maiselSynagogue: [29, 29.6], klausSynagogue: [23.3, 23.6], pinkasSynagogue: [19.8, 20.4], jewishTownHall: [30.4, 31.2], svIgnac: [45.8, 46.3], sitkovWater: [51.3, 51.8], emauzy: [49.8, 50.3], brevnovMargaret: [58.8, 59.3], pannaMarieSnezna: [51.8, 52.3], agnesConvent: [38, 39], marianColumn: [14, 18], hus: [7.5, 8.6], stoneBell: [32, 35], tynNorth: [79, 82], tynSouth: [80, 83], townHall: [58, 72], orloj: [15, 32], mikulasOldTown: [46, 50], nationalTheatre: [48, 49], nationalMuseum: [66, 67.5], vysehradChurch: [57.5, 58.6], leopoldGate: [17.8, 18.5], taborGate: [11.2, 12.3], brickGate: [11.6, 11.8], newTownHall: [67.4, 68.4], wallenstein: [24, 25.5], schwarzenberg: [29.5, 30.5], kinsky: [26, 27], stateOpera: [33.5, 35], czernin: [40, 41], tomas: [62, 63], krizovnici: [45.5, 45.9], staronovaSynagogue: [19.5, 19.9], rudolfinum: [36, 37.2], powder: [60, 61.2], municipalHouse: [39, 40.5], klementinum: [55, 56], salvator: [43.5, 45], loreta: [37, 38], strahovMonastery: [56, 57.5], estatesTheatre: [32.5, 34], mikulas: [74, 75], belfry: [75, 76], oldTownBridge: [50, 51.2], courtyardGate: [25, 26],
  belvedere: [22.4, 22.7], vitusMain: [94, 97.5], vitusNorth: [81, 85], vitusSouth: [81, 85],
};

/** o kolik metrů nejvíc vyčnívá model Ultra z obálky, podle které kamera pozná, že je u památky (viewNear.ts) */
function overhang(key: string, p: ReturnType<Mason['pack']>): number {
  const k = new TowerKit(), v = new THREE.Vector3(), still = new THREE.Matrix4();
  TOWER_MODELS[key](k);
  const b = ultraBox(key, modelBox(k.group, 0, 0, 0, 0));
  let worst = -Infinity;
  const add = (g: PackedGeometry | null, m: THREE.Matrix4) => {
    if (g) for (let i = 0; i < g.position.length; i += 3) {
      v.fromArray(g.position, i).applyMatrix4(m);
      worst = Math.max(worst, b.x0 - v.x, v.x - b.x1, b.z0 - v.z, v.z - b.z1, v.y - b.top);
    }
  };
  add(p.base, still); add(p.fine, still);
  for (const part of p.parts) add(part.geometry, new THREE.Matrix4().fromArray(part.matrix));
  return worst;
}

describe('podrobné památky Ultra', () => {
  it('sochy mají normály, světlost koutů a indexy v rozsahu', () => {
    for (const set of ['namesti', 'svati', 'divadlo', 'muzeum', 'vysehrad', 'brana', 'nadvori2', 'hrad']) for (const [id, s] of statues(set)) {
      const n = s.geometry.getAttribute('position').count, idx = s.geometry.getIndex()!;
      expect(n, id).toBeGreaterThan(id.endsWith('~') ? 300 : 1000); // „~“ je hrubá podoba do dálky
      expect(Math.max(...Array.from(idx.array)), id).toBeLessThan(n);
      expect(s.max.y - s.min.y, id).toBeGreaterThan(/^feston/.test(id) ? 0.5 : 0.75); // reliéfy nádrže jsou nižší než postavy
    }
  });

  // mosty, Hrad a sochy na římsách kaple mají vlastní testy (ultraCharles, ultraPalackeho, ultraCech, ultraLegii, ultraCastle, ultraCourtyard)
  for (const [key, model] of Object.entries(MODELS)) if (!/^(charles|palackeho|cech|legii|hrad|holyCross)/.test(key)) {
    it(`${key} se postaví a drží rozměry`, () => {
      const site = TOWERS.find((t) => t.key === key)!;
      expect(site, 'památka v landmarkRules.TOWERS').toBeTruthy();
      const m = new Mason(2);
      model.build(m, statues(model.statues));
      const p = m.pack();
      if (key === 'trinityColumn') { // tatáž síť jako v LOD0, navíc jen povrch kamene
        expect(p.triangles).toBeGreaterThan(1000);
        expect(p.triangles).toBeLessThanOrEqual(2000);
      } else expect(p.triangles).toBeGreaterThan(key === 'taborGate' ? 3000 : 5000);
      expect(p.triangles).toBeLessThan(420_000);
      let top = -Infinity, low = Infinity, bad = 0;
      const check = (g: PackedGeometry | null, moving = false) => {
        if (!g) return;
        const n = g.position.length / 3;
        for (let i = 0; i < g.position.length; i++) if (!Number.isFinite(g.position[i])) bad++;
        for (let i = 0; i < g.aTex.length; i++) if (!Number.isFinite(g.aTex[i])) bad++;
        for (let i = 0; i < g.index.length; i++) if (g.index[i] >= n) bad++;
        if (!moving) for (let i = 1; i < g.position.length; i += 3) { top = Math.max(top, g.position[i]); low = Math.min(low, g.position[i]); }
        // shodné vrcholy sousedních ploch jsou svařené
        expect(n).toBeLessThan(g.index.length);
      };
      check(p.base); check(p.fine);
      for (const part of p.parts) { check(part.geometry, true); expect(part.matrix.every(Number.isFinite), part.name).toBe(true); }
      expect(bad).toBe(0);
      expect(top).toBeGreaterThan(TOP[key][0]); expect(top).toBeLessThan(TOP[key][1]);
      // hmota sahá pod dlažbu, aby na svahu nevznikla mezera
      expect(low).toBeLessThan(-1);
      // kamera s blízkou rovinou 1 m drží od obálky aspoň 4 m
      expect(overhang(key, p), 'přesah přes obálku, viz ULTRA_REACH v modelBox.ts').toBeLessThan(2);
    }, 30_000);
  }
  preparedTest('municipalHouse nemá bronzové sousoší procházející štítem u Prašné brány', 2, function* () {
    const m = new Mason(2), model = MODELS.municipalHouse;
    model.build(m, statues(model.statues));
    yield;
    const { base, fine, far } = m.pack(), side = SIDES[8];
    yield;
    const local = wallFrame(side.a, side.b).m.invert(), centre = streetPlan(side).gables[0];
    const v = new THREE.Vector3();
    for (const g of [base, fine, far]) {
      if (!g) continue;
      for (let i = 0; i < g.position.length / 3; i++) {
        if (g.aKind[i * 4] !== KIND.bronze) continue;
        v.fromArray(g.position, i * 3).applyMatrix4(local);
        if (Math.abs(v.x + centre) < 2.2 && v.y > 21.5 && v.y < 23.5) expect(v.z).toBeLessThan(0.08);
      }
    }
  });
  it('sochy a štít kaple sv. Kříže nevyčnívají z obálky pro kameru', () => {
    const m = new Mason(2); MODELS.holyCrossSaints.build(m, statues(MODELS.holyCrossSaints.statues));
    expect(overhang('holyCrossSaints', m.pack())).toBeLessThan(2);
  });
  it('druhy povrchu mají každý své číslo', () => {
    expect(new Set(Object.values(KIND)).size).toBe(Object.keys(KIND).length);
  });
  const unglazed = ['stationHall', 'maiselSynagogue', 'nationalMuseum', 'rudolfinum'] as const;
  for (const key of unglazed) preparedTest(`${key} – kresbu vitráže má jen sklo katedrály, ne koule lamp se stejnou drsností`, 1, function* () {
    const m = new Mason(3); MODELS[key].build(m, statues(MODELS[key].statues));
    yield;
    const { base, fine } = m.pack();
    for (const g of [base, fine]) if (g) for (let v = 0; v < g.aKind.length / 4; v++) {
      if (g.aKind[v * 4] === KIND.glass && Math.abs(g.aSurf[v * 4 + 2] / 255 - STAINED_ROUGH) < 0.02) expect.fail(`${key}: vrchol ${v}`);
    }
  });
  it('zastínění lamp podle kamene platí až po výpočtu jejich světla', () => {
    const tex = { color: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), detail: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), means: [] };
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    stoneMaterial(tex).material.onBeforeCompile(sh as never, null as never);
    const light = sh.vertexShader.indexOf('vLampL = c *'), shade = sh.vertexShader.indexOf('vLampL *= 1.0 - aKind.z');
    expect(light).toBeGreaterThan(0);
    expect(shade).toBeGreaterThan(light);
  });
  it('sníh, déšť a noční reflektory se do materiálu kamene opravdu dostanou', () => {
    const tex = { color: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), detail: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), means: [] };
    const sh = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    stoneMaterial(tex).material.onBeforeCompile(sh as never, null as never);
    expect(sh.uniforms.uSnowTop).toBe(surfaceUniforms.uSnowTop);
    // použití v těle, ne jen deklarace
    for (const name of ['uPaneRough', 'uSnowTop', 'uStoneWet', 'uStoneIce', 'uWindTime', 'uFloodNight', 'uDoor']) expect(sh.fragmentShader.split(name).length, name).toBeGreaterThan(2);
    // po půlnoci zhasíná místo (areál Hradu), ne příznak farFlood, který mají i jiné památky
    expect(sh.vertexShader).toContain('vNoFlood = aKind.w;');
    expect(sh.fragmentShader).toContain('e *= (1.0 - vNoFlood) * castleOn(vStoneP.xz, uFloodUltra.y);');
    expect(sh.fragmentShader).not.toMatch(/uFloodFar[^;]*uFloodUltra\.y/);
    expect(sh.fragmentShader).not.toContain('${');
    expect(sh.fragmentShader).toContain('max(uLit - 0.10, 0.0)'); // sklo zavřené památky je v noci tmavé
    // odraz zdí dvora v nádrži: každý nahrazený kus se v shaderu našel
    expect(sh.fragmentShader).toContain('mix(reflectedLight.indirectSpecular, mirrorWall');
    expect(sh.vertexShader).toContain('atan(modelMatrix[0].z, modelMatrix[0].x)');
  });
  it('sochy Karlova mostu v Ultra chytí lucernu jen v noci, ostatní kámen ne', () => {
    const tex = { color: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), detail: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), means: [] };
    const compile = (statue: boolean) => {
      const sh = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
      stoneMaterial(tex, 0, 0, 0, statue).material.onBeforeCompile(sh as never, null as never);
      return sh;
    };
    const night = compile(true);
    expect(night.fragmentShader).toContain('statueLampGlow(diffuseColor.rgb, vStoneN, vStoneP.xz)');
    expect(night.fragmentShader).toContain('vec3 statueLampGlow(');
    expect(night.fragmentShader).toContain('#include <emissivemap_fragment>');
    expect(night.fragmentShader).toContain('float stoneLamp = 1.0;');
    expect(night.fragmentShader).toMatch(/(^|\n)#define LAMP_FETCH/);
    expect(night.fragmentShader).toMatch(/#if defined\(NIGHT_ON\)[\s\S]*vec3 statueLampGlow\([\s\S]*#endif/);
    expect(night.fragmentShader).toContain(`vec3(${STATUE_LAMP.floor.toFixed(2)}, ${(STATUE_LAMP.floor * 0.82).toFixed(2)}, ${(STATUE_LAMP.floor * 0.62).toFixed(2)})`);
    const day = night.fragmentShader.split('#if defined(NIGHT_ON) || !defined(NIGHT_VARIANT)').map((part, i) => (i ? part.slice(part.lastIndexOf('#endif') + 6) : part)).join('');
    expect(day).not.toMatch(/statueLamp|lampAt/);
    expect(compile(false).fragmentShader).not.toContain('statueLampGlow');
    expect(MODELS['charles:1326714464'].statueLamp).toBe(true);
    expect(MODELS.charlesBridge.statueLamp).toBeFalsy();
    expect(stoneMaterial(tex, 0, 0, 0, true).material.customProgramCacheKey()).toContain('ultra-landmark-statue');
    expect(stoneMaterial(tex).material.customProgramCacheKey()).toContain('ultra-landmark');
    expect(stoneMaterial(tex).material.customProgramCacheKey()).not.toContain('statue');
  });
  it('těleso Karlova mostu v Ultra čte mapu mostních lamp se stejným shaderem jako ostatní kámen', () => {
    const tex = { color: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), detail: new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), means: [] };
    const compile = (key: string) => {
      const { flood, farFlood, statueLamp, lampMap } = MODELS[key];
      const { material } = stoneMaterial(tex, 0, flood, farFlood, statueLamp, lampMap);
      const shader = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
      material.onBeforeCompile(shader as never, null as never);
      return { ...shader, key: material.customProgramCacheKey() };
    };
    const bridges = ['charlesBridge', 'legiiBridge', 'palackehoBridge'];
    expect(Object.keys(MODELS).filter(key => MODELS[key].lampMap === 'bridge').sort()).toEqual(bridges);
    const street = compile('cechBridge');
    for (const key of bridges) {
      const bridge = compile(key);
      for (const sampler of ['uLampNear', 'uLampFar'] as const) {
        expect(bridge.uniforms[sampler], key).toBe(bridgeLampUniforms[sampler]);
        expect(street.uniforms[sampler], key).toBe(lampUniforms[sampler]);
      }
      expect(bridge.uniforms.uLampK, key).toBe(street.uniforms.uLampK);
      expect(bridge.uniforms.uLampRect, key).toBe(street.uniforms.uLampRect);
      expect(bridge.key, key).toBe(street.key);
      expect(bridge.vertexShader, key).toBe(street.vertexShader);
      expect(bridge.fragmentShader, key).toBe(street.fragmentShader);
    }
  });
  it('hladina strahovské nádrže nese místo od středu dvora ve stejných osách jako model a leží uvnitř dvora', () => {
    const m = new Mason(3); MODELS.strahovMonastery.build(m, statues(MODELS.strahovMonastery.statues));
    const g = m.pack().base!, water = [...g.index].filter((i) => g.aKind[i * 4] === KIND.water);
    expect(water).toHaveLength(6);
    for (const i of water) {
      expect(g.position[i * 3] - g.aTex[i * 2]).toBeCloseTo(-13.95, 1);
      expect(g.position[i * 3 + 2] - g.aTex[i * 2 + 1]).toBeCloseTo(8.35, 1);
      const half = g.aKind[i * 4 + 1] / 255 * 64;
      expect(Math.max(Math.abs(g.aTex[i * 2]), Math.abs(g.aTex[i * 2 + 1]))).toBeLessThan(half);
      expect(g.aSurf[i * 4 + 1] / 255 * 32).toBeCloseTo(9.75, 0);
    }
  });
});
