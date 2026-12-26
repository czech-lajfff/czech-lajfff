import * as THREE from 'three';
import { RepaintTexture } from '../render/repaintTexture';
import type { BaseData } from '../data/types';
import type { RoadGeo } from '../roads/roadGeometry';
import { applyLampLight } from './lampLight';
import { applyRoadwaySnow } from './surfaceWeather';
import { ultraCover } from './ultra/bridgeSwitch';
import { stefanikApproach, stefanikRefuge } from './stefanikApproach';
import { stefanikAxis, stefanikPlan } from './stefanikProfile';
import type { prepareStefanik } from './stefanikBridge';
import { joinRoads, paintStefanikSurface, stefanikBasePaint, stefanikRailHeads, type SurfacePaint } from './stefanikRoadSurface';

type Installed = NonNullable<ReturnType<typeof prepareStefanik>>;

function texture(paint: SurfacePaint, resolution = 1) {
  const map = new RepaintTexture(canvas => paintStefanikSurface(canvas, paint, resolution));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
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
  const roads = quads.map(({ g, vertices, indices }, i) => joinRoads(joinRoads(g, upper[i], vertices, indices), heads[i]));
  return { roads, paint };
}

/** Jeden líc i při výměně dlaždice. Podrobná mapa žije jen s ní. */
export class StefanikSurface {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly base: THREE.CanvasTexture;
  /** podrobná mapa bez kolejnic (leží na krytu jako pásky) a hrubá s nimi pro pohled z výšky, odkud se pásky nekreslí */
  private detail: { near: THREE.CanvasTexture; high: THREE.CanvasTexture } | null = null;
  private high = false;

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
    applyLampLight(mat, 'deck');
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
    this.show();
  }
}
