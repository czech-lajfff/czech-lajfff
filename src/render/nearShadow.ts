// Nízké předměty jen v podrobné stínové mapě (Ultra). V jejím čtverci před kamerou čte shader pouze ji (`cascadeInside`
// v core/cityLighting.ts dá 1), takže předmět, který v něm z pohledu světla leží celý, nemusí být i v mapě 90 m: jeho stín
// by z ní nikdo nečetl. Výjimky: stromy (world/trees.ts) čtou vždy mapu 90 m, proto jen pro předměty nižší než koruny,
// a čtou ji i paprsky ve vzduchu (UltraPipeline.ts): postavy a stánky v podrobném čtverci je už nezastíní.
import * as THREE from 'three';

/** `matrix` = svět → [0, 1] podrobné mapy; `size` = strana jejího čtverce v metrech, 0 = kaskády nejsou zapnuté */
export const cascades = {
  size: 0,
  matrix: new THREE.Matrix4(),
  mid: null as THREE.DirectionalLightShadow | null,
  /** podrobná mapa */
  near: null as THREE.DirectionalLightShadow | null,
  /** hrubá mapa ulic v dálce */
  far: null as THREE.DirectionalLightShadow | null,
  /** Prostor, který až do příští obnovy vzdálené mapy celý pokryje prostřední mapa. */
  midCoverage: new THREE.Sphere(),
};

/** od středu čtverce k okraji 0–1: shader začíná přecházet na 0,86, zbytek je rezerva na měkký okraj a posun po normále */
const INSIDE = 0.8;
const p = new THREE.Vector3(), p2 = new THREE.Vector3();

/** leží koule z pohledu světla celá tam, kde se čte jen podrobná mapa? */
export function insideNear(center: THREE.Vector3, radius: number): boolean {
  if (!cascades.size) return false;
  p.copy(center).applyMatrix4(cascades.matrix);
  const edge = (INSIDE - 2 * radius / cascades.size) / 2;
  return Math.abs(p.x - 0.5) < edge && Math.abs(p.y - 0.5) < edge && p.z > 0 && p.z < 1;
}

const sphere = new THREE.Sphere(), instance = new THREE.Matrix4();
/** Statická dávka: pokud je celá uvnitř prostřední mapy, její vzdálený stín se nikde nečte. */
export function skipCoveredShadow(mesh: THREE.InstancedMesh): void {
  const own = mesh.intersectsFrustum;
  mesh.intersectsFrustum = function (this: THREE.InstancedMesh, frustum: THREE.Frustum) {
    if (!own.call(this, frustum)) return false;
    if (frustum !== cascades.far?.getFrustum()) return true;
    // Společná koule může výrazně přesahovat i tam, kde žádná instance neleží.
    const { center, radius } = cascades.midCoverage;
    if (!this.geometry.boundingSphere) this.geometry.computeBoundingSphere();
    for (let i = 0; i < this.count; i++) {
      this.getMatrixAt(i, instance);
      sphere.copy(this.geometry.boundingSphere!).applyMatrix4(instance).applyMatrix4(this.matrixWorld);
      if (sphere.center.distanceTo(center) + sphere.radius >= radius) return true;
    }
    return false;
  };
}

/** V jedné dávce s provozem jsou i statická auta. Ve vzdálené mapě lze vynechat jen jejich pokrytá místa. */
export function skipParkedShadows(mesh: THREE.BatchedMesh, slots: readonly number[]): void {
  // Jako u památek: setVisibleAt by náhradě multi_draw hlásilo změnu i pro barevný průchod.
  const info = (mesh as unknown as { _instanceInfo: { visible: boolean }[] })._instanceInfo;
  const hidden: number[] = [];
  mesh.onBeforeShadow = (...args) => {
    try {
      if (args[3] === cascades.far?.camera) {
        const { center, radius } = cascades.midCoverage;
        for (const id of slots) {
          if (!info[id].visible) continue;
          mesh.getMatrixAt(id, instance);
          mesh.getBoundingSphereAt(mesh.getGeometryIdAt(id), sphere);
          sphere.applyMatrix4(instance).applyMatrix4(mesh.matrixWorld);
          if (sphere.center.distanceTo(center) + sphere.radius < radius) {
            hidden.push(id);
            info[id].visible = false;
          }
        }
      }
      THREE.BatchedMesh.prototype.onBeforeShadow.apply(mesh, args);
    } finally {
      for (const id of hidden) info[id].visible = true;
      hidden.length = 0;
    }
  };
}

/**
 * Díl podrobné postavy: z mapy 90 m se vynechá, když ho celý pokryje podrobná. Do vzdálené mapy nepatří nikdy, čte se až za
 * okrajem mapy 90 m, kam podrobné postavy nesahají. `aboard` = jede uvnitř vozu: dál než podrobná mapa jeho stín splyne se stínem vozu.
 */
export function nearShadowOnly(mesh: THREE.Mesh, aboard?: { readonly value: boolean }): void {
  const own = mesh.intersectsFrustum;
  mesh.intersectsFrustum = function (this: THREE.Mesh, frustum: THREE.Frustum) {
    if (cascades.far !== null && frustum === cascades.far.getFrustum()) return false;
    if (cascades.mid !== null && frustum === cascades.mid.getFrustum()) {
      if (aboard?.value && cascades.size) return false;
      const s = (this as THREE.SkinnedMesh).boundingSphere ?? this.geometry.boundingSphere;
      if (s && insideNear(sphere.copy(s).applyMatrix4(this.matrixWorld).center, sphere.radius)) return false;
    }
    return own.call(this, frustum);
  };
}

/**
 * Velký předmět, který se smí do stínu kreslit nejvýš jednou: podle svého středu buď do podrobné mapy, nebo do mapy 90 m.
 * Leží-li střed těsně za mezí podrobné mapy, shader v jejím dosahu čte dál jen ji a tam stín chybí: u osmimetrového
 * vrchlíku až zhruba polovina, která při pohybu kamery naskočí najednou. Podrobná mapa má střed asi 12 m před kamerou,
 * takže je to vidět hlavně při odchodu od předmětu.
 */
export function singleShadow(mesh: THREE.Mesh): void {
  const own = mesh.intersectsFrustum;
  mesh.intersectsFrustum = function (this: THREE.Mesh, frustum: THREE.Frustum) {
    if (cascades.far !== null && frustum === cascades.far.getFrustum()) return false;
    const mid = cascades.mid !== null && frustum === cascades.mid.getFrustum(), near = cascades.near !== null && frustum === cascades.near.getFrustum();
    if (!this.geometry.boundingSphere) this.geometry.computeBoundingSphere();
    if ((mid || near) && insideNear(p2.copy(this.geometry.boundingSphere!.center).applyMatrix4(this.matrixWorld), 0) !== near) return false;
    return own.call(this, frustum);
  };
}

/** dávka: totéž po instancích; `spheres` = obálky instancí ve světě podle id */
export function nearShadowBatch(mesh: THREE.BatchedMesh, spheres: readonly THREE.Sphere[]): void {
  const own = mesh.onBeforeShadow, hidden: number[] = [];
  mesh.onBeforeShadow = function (this: THREE.BatchedMesh, ...a) {
    if (cascades.mid !== null && a[3] === cascades.mid.camera) {
      for (let id = 0; id < spheres.length; id++) if (this.getVisibleAt(id) && insideNear(spheres[id].center, spheres[id].radius)) hidden.push(id);
    }
    for (const id of hidden) this.setVisibleAt(id, false);
    own.apply(this, a);
    for (const id of hidden) this.setVisibleAt(id, true);
    hidden.length = 0;
  };
}
