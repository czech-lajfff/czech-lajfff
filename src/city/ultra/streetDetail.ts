// Mobiliář, značky, označníky a lampy u kamery v úrovni Ultra: podrobné instancované modely na místech běžných.
// Vzdálené kusy dál kreslí společná geometrie (StreetFurniture) a běžné stožáry (StreetLamps); obě o převzatých kusech
// rozhodují při svých vlastních přestavbách, takže se žádný kus nekreslí dvakrát.
import * as THREE from 'three';
import { skipCoveredShadow } from '../../render/nearShadow';
import { FURN, furnitureMeshes } from '../furnitureModels';
import type { FurnitureDetail, MergeMesh, StreetFurniture } from '../StreetFurniture';
import type { LampDetail, StreetLamps } from '../StreetLamps';
import { signMeshes } from '../../roads/signModels';
import { SIGN_KINDS } from '../../roads/signs';
import { stopPoleLook } from '../../transit/stopProps';
import { shelterPanes, ultraFurniture, ultraLamp, ultraSign, ultraStopPole } from './ultraFurniture';
import type { LightSource } from '../../world/lampLight';
import { applySeeThrough } from '../../world/seeThrough';
import { objectMaterial, paneMaterial } from './ultraMaterials';
import { snowCap, SnowGroup, snowMaterial } from './ultraSnow';
import { ultraTexture } from './ultraTextures';

/** podrobně do této vzdálenosti (m) od středu přestavby (ta je po 15 m) a lampy od kamery (přestavba po 12 m) */
const NEAR = 48, SHELTER_NEAR = 75, LAMP_NEAR = 60;

/** zářivky přístřešků svítí do mapy lamp až sem (m), dál už podrobný přístřešek ani jeho světlo není poznat */
const LIGHT_NEAR = 160, LIGHTS_KEY = 'ultra:pristresky';
/** dvě zářivky pod střechou přístřešku otočeného o `h`: osvětlí lavičku, dlažbu pod sebou a čekající lidi */
export const shelterLights = (x: number, z: number, h: number): LightSource[] => [-0.95, 0.95].map((dx) => ({
  x: x + Math.cos(h) * dx + Math.sin(h) * 0.1, z: z - Math.sin(h) * dx + Math.cos(h) * 0.1, h: 2.4, power: 0.42, color: [1, 0.86, 0.66], fan: null,
}));

/** instance jednoho modelu; pole roste podle potřeby */
class Pool {
  mesh: THREE.InstancedMesh | null = null;
  /** sněhová pokrývka týchž kusů, sdílí s nimi matice */
  private cap: THREE.InstancedMesh | null = null;
  private count = 0;
  private items: number[] = [];
  private readonly m = new THREE.Matrix4();
  constructor(private parent: THREE.Object3D, private make: () => THREE.BufferGeometry, private material: THREE.Material, private shadow = true, private snow?: { parent: THREE.Object3D; material: THREE.Material }) {}
  begin(): void { this.count = 0; this.items.length = 0; }
  add(x: number, y: number, z: number, h: number): void { this.items.push(x, y, z, h); this.count++; }
  end(): void {
    if (this.count && (!this.mesh || this.mesh.instanceMatrix.count < this.count)) {
      const geo = this.mesh?.geometry ?? this.make();
      if (this.mesh) { this.parent.remove(this.mesh); this.mesh.dispose(); }
      this.mesh = new THREE.InstancedMesh(geo, this.material, Math.max(8, this.count * 2));
      this.mesh.castShadow = this.shadow; this.mesh.receiveShadow = true;
      if (this.shadow) skipCoveredShadow(this.mesh);
      else this.mesh.renderOrder = 1;
      this.parent.add(this.mesh);
      if (this.snow) {
        const g = this.cap?.geometry ?? snowCap(geo, { cell: 0.025, round: 0.06, depth: 0.075, floor: 0.2 });
        if (this.cap) { this.snow.parent.remove(this.cap); this.cap.dispose(); }
        this.cap = new THREE.InstancedMesh(g, this.snow.material, 1);
        this.cap.instanceMatrix = this.mesh.instanceMatrix;
        this.cap.receiveShadow = true;
        this.snow.parent.add(this.cap);
      }
    }
    if (!this.mesh) return;
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, this.m.makeRotationY(this.items[i * 4 + 3]).setPosition(this.items[i * 4], this.items[i * 4 + 1], this.items[i * 4 + 2]));
    this.mesh.instanceMatrix.needsUpdate = true;
    // obalová koule se počítá z instancí, po přesunu je potřeba nová
    this.mesh.boundingSphere = null;
    if (this.cap) { this.cap.count = this.count; this.cap.visible = this.mesh.visible; this.cap.boundingSphere = null; }
  }
}

export class StreetDetail {
  readonly root = new THREE.Group();
  private readonly lampRoot = new THREE.Group();
  private on = false;

  constructor(private scene: THREE.Scene, private furniture: StreetFurniture, private lamps: StreetLamps, wood: THREE.Texture, woodNormal: THREE.Texture, private prepare?: (o: THREE.Object3D) => Promise<unknown>) {
    this.root.name = 'ultra-street';
    this.lampRoot.name = 'ultra-lamps';
    const mat = objectMaterial(wood, woodNormal, { worn: true }), lampMat = objectMaterial(wood, woodNormal, { glow: lamps.on, worn: true }), glass = paneMaterial(), snowMat = snowMaterial(), snow = new SnowGroup(), lampSnow = new SnowGroup(), lampSnowMat = snowMaterial();
    // lampa u kamery zmizí celá, i se sněhem
    applySeeThrough(lampMat); applySeeThrough(lampSnowMat);
    this.glass = glass;
    this.root.add(snow); this.lampRoot.add(lampSnow);
    const pools = new Map<string, Pool>(), byMesh = new Map<MergeMesh, { pool: Pool; far2: number; glass?: Pool }>();
    const pool = (key: string, make: () => THREE.BufferGeometry, m: THREE.Material = mat, shadow = true) => { let p = pools.get(key); if (!p) pools.set(key, p = new Pool(this.root, make, m, shadow, shadow ? { parent: snow.inner, material: snowMat } : undefined)); return p; };
    // běžné modely jsou sdílené objekty: podle nich se pozná druh kusu, posouvané sloupky (kopie) zůstanou běžné
    FURN.forEach((kind, i) => {
      const entry = { pool: pool(kind, () => ultraFurniture(kind)), far2: (kind === 'shelter' ? SHELTER_NEAR : NEAR) ** 2, ...(kind === 'shelter' && { glass: pool('shelter-glass', shelterPanes, glass, false) }) };
      for (const lod of [0, 1] as const) byMesh.set(furnitureMeshes(lod)[i], entry);
    });
    SIGN_KINDS.forEach((kind, i) => { for (const lod of [0, 1] as const) byMesh.set(signMeshes(lod)[i], { pool: pool(`sign:${kind}`, () => ultraSign(kind)), far2: NEAR * NEAR }); });
    let cx = 0, cz = 0;
    const furnitureDetail: FurnitureDetail = {
      show: (on) => { this.root.visible = on; },
      begin: (x, z) => { cx = x; cz = z; for (const p of pools.values()) p.begin(); },
      take: (m, x, y, z, h) => {
        let e = byMesh.get(m);
        if (!e) {
          const look = stopPoleLook.get(m);
          if (!look) return false;
          byMesh.set(m, e = { pool: pool(`stop:${look.color}:${look.schedule}`, () => ultraStopPole(look.color, look.schedule)), far2: NEAR * NEAR });
        }
        if ((x - cx) ** 2 + (z - cz) ** 2 > e.far2) return false;
        e.pool.add(x, y, z, h);
        e.glass?.add(x, y, z, h);
        return true;
      },
      end: () => { for (const p of pools.values()) p.end(); this.light(cx, cz); },
    };
    const poles = [true, false].map((historic) => new Pool(this.lampRoot, () => ultraLamp(historic), lampMat, true, { parent: lampSnow.inner, material: lampSnowMat }));
    const lampDetail: LampDetail = {
      begin: () => { for (const p of poles) p.begin(); },
      take: (historic, x, y, z, yaw, d2) => { if (d2 > LAMP_NEAR * LAMP_NEAR) return false; poles[historic ? 0 : 1].add(x, y, z, yaw); return true; },
      end: () => { for (const p of poles) p.end(); },
    };
    this.hooks = { furnitureDetail, lampDetail };
  }
  private readonly hooks: { furnitureDetail: FurnitureDetail; lampDetail: LampDetail };

  private lit = '';
  private glass: THREE.Material | null = null;
  /** sklo přístřešku se poprvé kreslí až zblízka: program se přeloží, když je přístřešek v okolí */
  private warmGlass(): void {
    if (!this.glass || !this.prepare) return;
    const probe = new THREE.InstancedMesh(shelterPanes(), this.glass, 1);
    this.glass = null;
    void this.prepare(probe).catch(() => {}).finally(() => { probe.geometry.dispose(); probe.dispose(); });
  }
  /** světlo zářivek jde stávající mapou lamp, tedy bez světel ve scéně; přepočítá se jen při změně přístřešků v okolí */
  private light(x: number, z: number): void {
    const list: { y: number; light: LightSource; first: true }[] = [];
    this.furniture.forEachNear(x, z, LIGHT_NEAR, (kind, sx, sz, h, y) => { if (kind === 'shelter') for (const light of shelterLights(sx, sz, h)) list.push({ y, light, first: true }); });
    if (list.length) this.warmGlass();
    const key = list.map((l) => `${l.light.x.toFixed(1)},${l.light.z.toFixed(1)}`).sort().join(';');
    if (key === this.lit) return;
    this.lit = key;
    if (list.length) this.lamps.addMapLights(LIGHTS_KEY, list); else this.lamps.removeMapLights(LIGHTS_KEY);
  }

  install(): void {
    if (this.on) return;
    this.on = true;
    this.scene.add(this.root, this.lampRoot);
    this.furniture.setDetail(this.hooks.furnitureDetail);
    this.lamps.setDetail(this.hooks.lampDetail);
  }
  uninstall(): void {
    if (!this.on) return;
    this.on = false;
    this.scene.remove(this.root, this.lampRoot);
    this.furniture.setDetail(null);
    this.lamps.removeMapLights(LIGHTS_KEY);
    this.lit = '';
    this.lamps.setDetail(null);
  }
}

export async function createStreetDetail(scene: THREE.Scene, furniture: StreetFurniture, lamps: StreetLamps, prepare?: (o: THREE.Object3D) => Promise<unknown>): Promise<StreetDetail> {
  const [wood, normal] = await Promise.all([ultraTexture('prkna', true, true), ultraTexture('prkna-n', false, true)]);
  return new StreetDetail(scene, furniture, lamps, wood, normal, prepare);
}
