import * as THREE from 'three';
import { RepaintTexture } from '../render/repaintTexture';
import type { BaseData } from '../data/types';
import { KIND, RAIL_STEADY, type RoadGeo } from '../roads/roadGeometry';
import { applyLampLight } from './lampLight';
import { applyRoadwaySnow } from './surfaceWeather';
import { ultraCover } from './ultra/bridgeSwitch';
import { redrawnFaces } from '../roads/raisedFaces';
import type { RaisedFaces } from './raisedRoads';
import { stefanikApproach, stefanikRefuge } from './stefanikApproach';
import { stefanikAxis, stefanikPlan } from './stefanikProfile';
import type { prepareStefanik } from './stefanikBridge';
import { joinRoads, paintStefanikSurface, STEFANIK_COVER_LIFT, STEFANIK_SURFACE_SIZE, stefanikBasePaint, stefanikRailHeads, stefanikUncovered, type SurfacePaint } from './stefanikRoadSurface';

type Installed = NonNullable<ReturnType<typeof prepareStefanik>>;

function texture(paint: SurfacePaint, resolution = 1) {
  const map = new RepaintTexture(
    canvas => paintStefanikSurface(canvas, paint, resolution),
    { width: STEFANIK_SURFACE_SIZE.width * resolution, height: STEFANIK_SURFACE_SIZE.height * resolution },
  );
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Zídky pásů, které stojí nad zemí, by na desce trčely z vozovky: kryt je níž než ulice před ním.
 * Koruna smí sahat nejvýš k desce, tedy 4 cm pod líc. */
function wallsUnderDeck(g: RoadGeo, deckAt: (x: number, z: number) => number | null): RoadGeo {
  for (let i = 0; i < g.mask.length; i++) {
    const code = g.road[4 * i + 3];
    if (code >> 8 !== KIND.curb || !(code & 8)) continue;
    const y = deckAt(g.position[3 * i], g.position[3 * i + 2]);
    if (y !== null && g.position[3 * i + 1] > y) g.position[3 * i + 1] = y;
  }
  return g;
}

function steadyRails<T extends RoadGeo | null>(g: T): T {
  if (g) for (let i = 3; i < g.road.length; i += 4) if (g.road[i] >> 8 === KIND.tram) g.road[i] |= RAIL_STEADY;
  return g;
}

/** Dokončit až nad skutečně osazeným lícem a shodnou sítí země.
 * Při chybě není změněn žádný z původních kvadrantů. */
export function stefanikRoads(bridge: Installed, list: (RoadGeo | null)[]) {
  const quads = list.flatMap(g => g?.stefanik ? [{ g, ...g.stefanik }] : []);
  if (quads.length !== 4 || list.length !== 4) return null;
  const paint = quads[0].surface;
  if (!quads.every(q => q.surface === paint)) return null;
  const cut = quads.map(q => q.cut && stefanikRefuge(q.cut, paint.rails));
  const upper = stefanikApproach(bridge.join, bridge.faces.position, cut, bridge.deckAt);
  const heads = stefanikRailHeads(paint.rails, bridge.deckAt);
  const roads = quads.map(({ g, vertices, indices }, i) =>
    stefanikUncovered(wallsUnderDeck(joinRoads(joinRoads(g, steadyRails(upper[i]), vertices, indices), steadyRails(heads[i])), bridge.deckAt), bridge.deckAt));
  // vyvýšené plochy z workeru platí pro pásy před oříznutím a nese je jen jeden kvadrant (joinRoads je nepřenáší)
  const old = list.find(g => g?.raised)?.raised;
  const raised = old ? redrawnFaces(old, roads, { faces: bridge.faces.position, lift: STEFANIK_COVER_LIFT, at: bridge.deckAt }) : null;
  return { roads, paint, raised };
}

/** Jeden líc i při výměně dlaždice. Podrobná mapa žije jen s ní. */
export class StefanikSurface {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly base: THREE.CanvasTexture;
  /** podrobná mapa bez kolejnic (leží na krytu jako pásky) a hrubá s nimi pro pohled z výšky, odkud se pásky nekreslí */
  private detail: { near: THREE.CanvasTexture; high: THREE.CanvasTexture } | null = null;
  private high = false;
  /** výpočet vyvýšených ploch k naposledy upraveným pásům; `RoadMeshes` ho krokuje po snímcích */
  raised: Generator<void, RaisedFaces> | null = null;

  constructor(private bridge: Installed, world: BaseData) {
    const { position, uv } = bridge.faces;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.base = texture(stefanikBasePaint(world, bridge.ids), 0.25);
    const mat = new THREE.MeshStandardMaterial({ map: this.base, roughness: 0.9, alphaTest: 0.5,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const [x, z] = stefanikAxis.point(0, 0), [ex, ez] = stefanikAxis.point(1, 0);
    applyRoadwaySnow(mat, { x, z, ux: ex - x, uz: ez - z, turn: stefanikPlan.widen + 8 }); // bez toho by křižovatka byla souvisle bílá a hrana sítě u Letenského tunelu ostrá
    applyLampLight(mat, 'bridge');
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'stefanik-surface';
    this.mesh.receiveShadow = true;
    ultraCover(mat, this.mesh);
  }

  load(list: (RoadGeo | null)[]) {
    const detail = stefanikRoads(this.bridge, list);
    if (!detail) return list;
    this.unload();
    this.detail = { near: texture({ ...detail.paint, rails: [] }), high: texture(detail.paint, 0.25) };
    this.show();
    this.raised = detail.raised;
    return detail.roads;
  }

  /** `high` = kamera je tak vysoko, že se pásy silnic ani kolejnice nekreslí */
  setHigh(high: boolean) {
    if (high === this.high) return;
    this.high = high;
    this.show();
  }

  private show() { this.mesh.material.map = this.detail ? this.high ? this.detail.high : this.detail.near : this.base; }

  unload() {
    this.detail?.near.dispose();
    this.detail?.high.dispose();
    this.detail = null;
    this.raised = null;
    this.show();
  }
}
