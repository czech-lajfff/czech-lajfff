import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyContactShade } from '../../src/vehicles/contactShade';
import { applyCarGlass } from '../../src/vehicles/carGeometry';
import { carBatchMaterial } from '../../src/vehicles/carBatch';
import { avatarMaterial } from '../../src/player/avatarRig';
import { canopyMaterial } from '../../src/sports/canopyMaterial';
import { conventMaterial } from '../../src/interiors/conventSimple';
import { paneMaterial } from '../../src/city/ultra/ultraMaterials';
import { bankMaterial } from '../../src/transit/petrinCutBanks';
import { brickWall } from '../../src/transit/funicularCutWalls';
import { applyCabinLight } from '../../src/transit/models';
import { canalMaterial } from '../../src/world/canalMesh';
import { applyGroundWeather } from '../../src/city/Weather';
import { ultraGround } from '../../src/world/ultra/groundPatch';
import { applyFloodlight } from '../../src/world/floodlight';
import { applyLampLight } from '../../src/world/lampLight';
import { applyRoadwaySnow, applySnow } from '../../src/world/surfaceWeather';
import { applyFade, applySeeThrough } from '../../src/world/seeThrough';
import { withAshlar, withGlassSnow, withLandmarkSurface } from '../../src/world/landmarkSurface';
import { withDoor } from '../../src/world/lodDither';
import { roofPropMaterial } from '../../src/world/ultra/roofProps';
import { roadMaterial } from '../../src/roads/RoadMeshes';
import { foldingUmbrellaMaterial } from '../../src/city/umbrella';
import { roomGlassMaterial, streetWindowMaterial, leadedGlassMaterial } from '../../src/interiors/ultra/roomMaterial';
import { trimMaterial, collarMaterial } from '../../src/people/ultra/ultraMaterials';
import { snowMaterial } from '../../src/city/ultra/ultraSnow';
import { furMaterial } from '../../src/city/ultraDogs';
import { regionFarMaterial } from '../../src/airport/regionMaterials';
import { animalMaterial } from '../../src/attractions/animals';
import { needleMaterial } from '../../src/world/adventTree';
import type { WorldManifest } from '../../src/data/types';
import { StreetLamps } from '../../src/city/StreetLamps';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { fairMaterial } from '../../src/attractions/fairMaterial';
import { Buildings } from '../../src/world/Buildings';
import { Embankments } from '../../src/world/embankment';
import { stallShadows, stallBulbs } from '../../src/world/marketStalls';
import { petrinTower } from '../../src/world/petrinTower';
import { createTreeTile } from '../../src/world/trees';
import { vysehradRock } from '../../src/world/vysehradRock';
import { Vineyards } from '../../src/world/vineyards';
import { SwimRacers } from '../../src/sports/SwimRacers';
import { PaddleSplash } from '../../src/vehicles/Paddling';
import { TireMarks } from '../../src/vehicles/tireMarks';
import { Sawdust } from '../../src/effects/sawdust';
import { WetPatch } from '../../src/effects/wetPatch';
import { MigratingGeese } from '../../src/city/migratingGeese';
import { applyCarDamageTexture } from '../../src/vehicles/carDamageShader';
import { stallMaterial } from '../../src/physics/PhysicsProps';
import { lightBird } from '../../src/birds/light';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { ultraMode } from '../../src/render/ultraMode';
import { undeclared } from '../lib/glslNames';

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => new THREE.Texture() }));
vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceStack: async () => new THREE.DataArrayTexture() }));

/** defines, které k programu přidá three podle materiálu; medium má navíc stíny */
function variants(m: THREE.Material): Record<string, string>[] {
  const std = m as THREE.MeshStandardMaterial;
  const base: Record<string, string> = { STANDARD: '', USE_FOG: '', ...(std.defines as Record<string, string> | undefined) };
  if (std.vertexColors) base.USE_COLOR = '';
  if (std.map) Object.assign(base, { USE_MAP: '', USE_UV: '', MAP_UV: 'uv', vMapUv: 'vUv' });
  const list = [base, { ...base, USE_SHADOWMAP: '', USE_INSTANCING: '', USE_INSTANCING_COLOR: '' }, { ...base, USE_BATCHING: '' }];
  // noční varianta se překládá zvlášť (world/nightVariant.ts)
  return 'NIGHT_VARIANT' in base ? list.flatMap((d) => [d, { ...d, NIGHT_ON: '' }]) : list;
}

function check(name: string, m: THREE.Material) {
  const type = (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ? 'physical'
    : (m as THREE.MeshStandardMaterial).isMeshStandardMaterial ? 'standard'
    : (m as THREE.MeshLambertMaterial).isMeshLambertMaterial ? 'lambert'
    : (m as THREE.MeshDepthMaterial).isMeshDepthMaterial ? 'depth'
    : (m as THREE.MeshDistanceMaterial).isMeshDistanceMaterial ? 'distance' : 'basic';
  const lib = THREE.ShaderLib[type];
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  m.onBeforeCompile(shader as never, {} as never);
  // kód, který se ptá na číslo instance v dávce, se kreslí jen v BatchedMesh
  const batched = shader.vertexShader.includes('getIndirectIndex(');
  for (const defines of variants(m).filter((d) => !batched || 'USE_BATCHING' in d)) {
    expect(undeclared(shader.vertexShader, defines), `${name}, vertex shader`).toEqual([]);
    expect(undeclared(shader.fragmentShader, defines), `${name}, fragment shader`).toEqual([]);
  }
}

const standard = (patch: (m: THREE.MeshStandardMaterial) => void, params?: THREE.MeshStandardMaterialParameters) => {
  const m = new THREE.MeshStandardMaterial(params);
  patch(m);
  return m;
};

const weather = { uWet: { value: 0 }, uSnowCover: { value: 0 }, uWetSky: { value: new THREE.Color() }, uWetNight: { value: 0 },
  uRoof: { value: null }, uRoofAt: { value: new THREE.Vector3() }, uRoofBase: { value: new THREE.Vector2() } };

/** vozovka tak, jak ji kreslí hra: s počasím a s připraveným povrchem Ultra */
function road() {
  const m = roadMaterial();
  ultraGround(m, () => undefined, () => null);
  applyGroundWeather(m, weather as never);
  return m;
}

/** materiály stavěné uvnitř objektu: vezmou se ze sítí, které objekt vytvoří (ShaderMaterial se neskládá z knihovny) */
function objectMaterials(root: THREE.Object3D): THREE.Material[] {
  const found = new Set<THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    for (const m of [mesh.material, mesh.customDepthMaterial, mesh.customDistanceMaterial].flat()) {
      if (m && !(m as THREE.ShaderMaterial).isShaderMaterial) found.add(m);
    }
  });
  return [...found];
}

function fromObject(root: THREE.Object3D): THREE.Material[] {
  const materials = objectMaterials(root);
  expect(materials.length).toBeGreaterThan(0);
  return materials;
}

/** náhrada kolizí: každá metoda nic nedělá */
const anything = () => new Proxy({}, { get: () => () => undefined }) as never;
const buildings = () => new Buildings({ tileSize: 256 } as WorldManifest) as unknown as Record<string, THREE.Material>;
const stalls = [{ x: 0, z: 0, y: 0, h: 0, hx: 2, hz: 1, height: 3 }] as never;
const collision = { terrain: {}, addSegs() {}, addVehicleObstacles() {}, removeTile() {}, bridges: {} } as never;

/** síť nebo skupina, kterou objekt drží v některém ze svých polí */
function ofGroup(owner: object): THREE.Object3D {
  if (owner instanceof THREE.Object3D) return owner;
  const root = new THREE.Group();
  for (const v of Object.values(owner)) if (v instanceof THREE.Object3D) root.children.push(v);
  return root;
}

/** skutečná data města, zem a mosty se bez nich nepostaví */
function city() {
  const data = (f: string) => readFileSync(`public/data/${f}`);
  const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
  return { base, dmr, river: new RiverMask(base.water, readRiver(), base.bbox) };
}

// Mosty se staví při načtení souboru. Jejich registrace by při zkoušce
// silnice v Ultra začaly stahovat textury, proto je po stavbě odebereme.
const bridgeMaterials = (() => {
  const registrations = vi.spyOn(ultraMode, 'register');
  try {
    const { base, dmr, river } = city(), height = (x: number, z: number) => sampleHeight(dmr, x, z);
    const terrain = { bbox: base.bbox, water: river, data: dmr, streetTop: () => undefined, heightAt: height, bankAt: height,
      isWater: (x: number, z: number) => river.isWater(x, z), waterLevelAt: (x: number, z: number) => river.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl };
    const bridges = new Bridges(base, terrain as unknown as Terrain);
    applyGroundWeather(bridges.weatherMaterial, weather as never, false); // jako CityLife, jen mokro
    return objectMaterials(bridges.group);
  } finally {
    for (const result of registrations.mock.results) if (result.type === 'return') result.value();
    registrations.mockRestore();
  }
})();

const OBJECTS: Record<string, () => THREE.Material[]> = {
  buildings: () => { const b = buildings(); return [b.material, b.lodMaterial]; },
  buildingsFading: () => { const b = buildings(); return [b.fadingMaterial, b.fadingLodMaterial]; },
  trees: () => fromObject(createTreeTile({ matrices: new Float32Array(160), infos: new Float32Array(30), count: 10, fixed: 4 })),
  people: () => fromObject(new PeopleRenderer({ capacity: 4 }).mesh),
  streetLamps: () => fromObject((new StreetLamps(collision) as unknown as { group: THREE.Object3D }).group),
  embankment: () => [(Embankments.prototype as unknown as { makeMaterial(): THREE.Material }).makeMaterial.call({ stone: new THREE.Texture() })],
  stalls: () => [...fromObject(stallShadows(stalls)), ...fromObject(stallBulbs(stalls).mesh)],
  petrinTower: () => [...fromObject(petrinTower(0)), ...fromObject(petrinTower(1))],
  vysehradRock: () => fromObject(vysehradRock(anything()) as unknown as THREE.Object3D),
  swimRacers: () => fromObject(ofGroup(new SwimRacers())),
  paddling: () => { const scene = new THREE.Scene(); new PaddleSplash(scene); return fromObject(scene); },
  tireMarks: () => { const scene = new THREE.Scene(); new TireMarks(scene); return fromObject(scene); },
  sawdust: () => fromObject(ofGroup(new Sawdust(0, 0, 0, [{ x: 0, z: 0 }], () => 0))),
  wetPatch: () => fromObject(ofGroup(new WetPatch(0, 0, 0, 2, 1, () => 0))),
  migratingGeese: () => fromObject(ofGroup(new MigratingGeese())),
  terrain: () => {
    const { base, dmr, river } = city();
    const t = new Terrain(dmr, base.bbox, river, 1);
    applyGroundWeather(t.mesh.material as THREE.MeshStandardMaterial, weather as never); // jako CityLife
    return fromObject(ofGroup(t));
  },
  bridges: () => {
    expect(bridgeMaterials.length).toBeGreaterThan(0);
    return bridgeMaterials;
  },
  vineyards: () => {
    const vines = new Vineyards({
      world: { onTileLoaded: [], onTileRoads: [], onTileUnloaded: [], forEachTile() {} },
      time: { onDay: [], date: new Date(2026, 5, 1) },
      scene: new THREE.Scene(),
    } as never);
    return [vines.warmupMaterial().material];
  },
};

const MATERIALS: Record<string, () => THREE.Material> = {
  contactShade: () => standard((m) => applyContactShade(m, 'vec3(0.0)')),
  carGlass: () => standard(applyCarGlass, { vertexColors: true }),
  carBatch: () => carBatchMaterial(),
  avatar: () => avatarMaterial(Array.from({ length: 12 }, () => new THREE.Color())),
  canopy: () => canopyMaterial(false),
  canopyUltra: () => canopyMaterial(true),
  convent: () => conventMaterial(),
  pane: () => paneMaterial(),
  bank: () => bankMaterial(),
  brickWall: () => standard(brickWall),
  cabinLight: () => applyCabinLight(new THREE.MeshStandardMaterial({ vertexColors: true })),
  canal: () => canalMaterial(),
  floodlight: () => standard((m) => applyFloodlight(m, 'landmarks')),
  lampGround: () => standard((m) => applyLampLight(m, 'ground')),
  lampWall: () => standard((m) => applyLampLight(m, 'wall', 3)),
  snow: () => standard((m) => applySnow(m)),
  roadwaySnow: () => standard((m) => applyRoadwaySnow(m, { x: 0, z: 0, ux: 1, uz: 0, turn: 0 })),
  seeThrough: () => applySeeThrough(new THREE.MeshStandardMaterial()),
  fade: () => applyFade(new THREE.MeshStandardMaterial()),
  landmark: () => standard(withLandmarkSurface),
  glassSnow: () => standard(withGlassSnow),
  ashlar: () => standard(withAshlar, { vertexColors: true }),
  door: () => standard(withDoor),
  roofProp: () => roofPropMaterial(),
  umbrella: () => foldingUmbrellaMaterial(),
  roomGlass: () => roomGlassMaterial(),
  streetWindow: () => streetWindowMaterial({ value: new THREE.Color() }, { value: 1 }),
  leadedGlass: () => leadedGlassMaterial({ value: new THREE.Color() }, { value: 1 }),
  trim: () => trimMaterial(0.5),
  collar: () => collarMaterial(0xffffff),
  collarFine: () => collarMaterial(0xffffff, true),
  ultraSnow: () => snowMaterial(),
  fur: () => furMaterial({ base: new THREE.Color(), dark: new THREE.Color(), light: new THREE.Color() }, { value: 1 }),
  regionFar: () => regionFarMaterial({ value: 0 }),
  animal: () => animalMaterial({ value: 0 }, 1),
  fair: () => fairMaterial({ key: 'zkouska', snowY: 2, lamp: 'vec3(0.0)' }).material,
  needles: () => needleMaterial(new THREE.Texture()).material,
  needleDepth: () => needleMaterial(new THREE.Texture()).depth,
  carDamage: () => { const m = carBatchMaterial(); applyCarDamageTexture(m, new THREE.DataTexture()); return m; },
  physicsStall: () => stallMaterial({} as never),
  road: () => road(),
  birdLight: () => { const m = new THREE.MeshLambertMaterial({ vertexColors: true }); lightBird(m); return m; },
};

/** Soubory s úpravou shaderu, jejichž materiál tady zatím nikdo nesloží. Nový soubor patří do MATERIALS, ne sem. */
const NOT_COVERED = [
  'vehicles/ultra/carMaterials', 'world/ultra/quay', // potřebují document nebo shader od jiného materiálu
  'activities/taxiWindow', 'airport/airportGeometry',
  'attractions/crowdProps', 'attractions/rinkIce',
  'city/pigeons', 'city/skyBirds', 'city/smallAnimals',
  'city/waterfowl', 'effects/hoseLine',
  'interiors/fantaHall', 'interiors/roomMaterials', 'interiors/ultra/courtLeaves',
  'missions/TechnicalHelp', 'missions/technical/ultraTree', 'modes/GodCharacters',
  'people/ultra/ultraMirror', 'people/ultra/ultraShade',
  'player/Skiing', 'roads/tunnelMesh', 'sports/WaterSports', 'transit/Cruises',
  'transit/tramOverhead', 'transit/ultra/fineFunicular', 'transit/ultra/stationMaterial', 'transit/ultra/tunnel',
  'vehicles/helicopterModel',
  'world/MooredShips',
  'world/bridgeSnow',
  'world/ultra/bridgeSwitch', 'world/ultra/grass', 'world/ultra/green/flowerBeds',
  'world/ultra/green/treeShaders', 'world/ultra/landmarks/stone',
];
/** soubory, které pokrývají MATERIALS a test silnice */
const COVERED = [
  'birds/light',
  'world/Bridges',
  'world/Terrain',
  'physics/PhysicsProps',
  'vehicles/carDamageShader',
  'city/migratingGeese',
  'effects/wetPatch',
  'effects/sawdust',
  'vehicles/tireMarks',
  'vehicles/Paddling',
  'sports/SwimRacers',
  'attractions/fairMaterial',
  'world/vineyards',
  'world/vysehradRock',
  'world/petrinTower',
  'world/marketStalls',
  'world/embankment',
  'city/StreetLamps',
  'people/PeopleRenderer',
  'world/trees',
  'world/Buildings',
  'world/adventTree',
  'attractions/animals',
  'airport/regionMaterials',
  'city/ultraDogs',
  'city/ultra/ultraSnow',
  'people/ultra/ultraMaterials',
  'interiors/ultra/roomMaterial',
  'city/umbrella',
  'vehicles/contactShade', 'vehicles/carGeometry', 'vehicles/carBatch', 'player/avatarRig',
  'sports/canopyMaterial', 'interiors/conventSimple', 'city/ultra/ultraMaterials', 'transit/petrinCutBanks',
  'transit/funicularCutWalls', 'transit/models', 'world/canalMesh', 'world/floodlight', 'world/lampLight',
  'world/surfaceWeather', 'world/seeThrough', 'world/landmarkSurface', 'world/lodDither',
  'world/ultra/roofProps', 'roads/RoadMeshes', 'city/Weather', 'world/ultra/groundPatch',
];

describe('jména v upravených shaderech', () => {
  it('o každém souboru s úpravou shaderu se ví, zda je zkontrolovaný', () => {
    const files = (readdirSync('src', { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.ts') && /onBeforeCompile *=/.test(readFileSync(`src/${f}`, 'utf8'))).map((f) => f.slice(0, -3));
    expect(files.filter((f) => !COVERED.includes(f)).sort()).toEqual([...NOT_COVERED].sort());
  });

  it('čisté shadery three.js projdou', () => {
    for (const name of ['standard', 'physical', 'lambert', 'basic', 'depth', 'distance', 'points'] as const) {
      const lib = THREE.ShaderLib[name];
      const sets: Record<string, string>[] = [{}, { STANDARD: '', USE_COLOR: '', USE_FOG: '', USE_SHADOWMAP: '', USE_UV: '', USE_MAP: '', MAP_UV: 'uv' }];
      for (const defines of sets) {
        expect(undeclared(lib.vertexShader, defines), `${name} vertex`).toEqual([]);
        expect(undeclared(lib.fragmentShader, defines), `${name} fragment`).toEqual([]);
      }
    }
  });

  it('najde jméno použité mimo rozsah deklarace', () => {
    expect(undeclared('void main() { if (true) { vec3 base = vec3(1.0); } else if (false) { gl_FragColor = vec4(base, 1.0); } }')).toEqual(['base']);
  });

  it.each(Object.keys(MATERIALS))('%s', (name) => check(name, MATERIALS[name]()));

  it('světlo ptáka se do shaderu opravdu vloží', () => {
    const lib = THREE.ShaderLib.lambert, shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
    MATERIALS.birdLight().onBeforeCompile(shader as never, {} as never);
    expect(shader.fragmentShader).toContain('vLampL * uBirdLamp');
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += uBirdSky');
  });

  it('silnice v Ultra', async () => {
    const m = road(), key = m.customProgramCacheKey();
    ultraMode.set(true);
    await ultraMode.settled();
    await vi.waitFor(() => expect(m.customProgramCacheKey()).not.toBe(key));
    check('road ultra', m);
    ultraMode.set(false);
  });

  // až po Ultra: postavené objekty by při jejím zapnutí začaly stahovat vlastní textury
  it.each(Object.keys(OBJECTS))('%s', (name) => {
    for (const m of OBJECTS[name]()) check(name, m);
  });
});
