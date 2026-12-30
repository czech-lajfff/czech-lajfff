import * as THREE from 'three';
import { withBatchColors } from '../world/colorBatch';

/** materiál, jehož mesh vznikne až za běhu (např. dávka zástavby okolí po načtení) */
export interface WarmupMaterial {
  material: THREE.Material;
  kind: 'batched' | 'mesh' | 'instanced' | 'points';
  receiveShadow?: boolean;
  /** stínový materiál meshe (předkompiluje se i jeho program stínového průchodu) */
  depthMaterial?: THREE.Material;
  /**
   * vzor geometrie s vlastními atributy (např. `aRig` postav, barvy RGBA); stačí jeden trojúhelník, rozhodují
   * názvy a velikosti atributů. Bez něj position, normal a color (RGB).
   */
  geometry?: THREE.BufferGeometry;
}

/**
 * Předkompilace programů při načítání (#28, #39): jinak se program kompiluje až při prvním vykreslení objektu a snímek
 * se protáhne o desítky ms (první nástup do letadla: materiál vzdálené zástavby okolí ~85 ms, světla letiště ~35 ms).
 *
 * Dočasně zviditelní skryté modely (vozidla, letadlo, postavy bez instancí), zachová skutečně viditelná světla a přidá
 * zástupné objekty pro materiály, jejichž meshe ještě neexistují, a zavolá `compileAsync` (s KHR_parallel_shader_compile
 * se programy linkují na pozadí). Pak stejně připraví programy stínového průchodu (`warmupDepthPrograms`). Samotné
 * vytvoření programů je synchronní, takže se viditelnost vrátí hned; vrací promise, která se splní, až jsou programy
 * hotové.
 *
 * Běží nad scénou, kterou dostane: hlavní scéna při načítání (Game.preload). Vlastní scény (interiéry, metro) mají jiná
 * světla, a tedy jiné klíče programů; kdo do nich přidá nový materiál, zavolá warmup i pro ně.
 */
export function warmupPrograms(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, extra: WarmupMaterial[] = []): Promise<unknown> {
  // Odkrytí modelu nesmí zapnout světlo v jeho skupině. Počet světel mění klíč programu celé scény.
  const activeLights = new Set<THREE.Object3D>();
  scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) activeLights.add(o); });
  const visibilityChanges: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const visible = !(o as THREE.Light).isLight || activeLights.has(o);
    if (o.visible === visible) return;
    visibilityChanges.push(o);
    o.visible = visible;
  });
  const tmp = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
  geo.setIndex([0, 1, 2]);
  const made: { dispose(): void }[] = [];
  for (const e of extra) {
    let o: THREE.Object3D;
    const g = e.geometry ? triangleLike(e.geometry) : geo;
    if (g !== geo) made.push(g);
    if (e.kind === 'batched') {
      const b = new THREE.BatchedMesh(1, 3, 3, e.material);
      b.addInstance(b.addGeometry(g));
      made.push(b);
      o = b;
    } else if (e.kind === 'instanced') {
      const im = new THREE.InstancedMesh(g, e.material, 1);
      made.push(im);
      o = im;
    } else if (e.kind === 'points') o = new THREE.Points(g, e.material);
    else o = new THREE.Mesh(g, e.material);
    o.receiveShadow = e.receiveShadow ?? false;
    if (e.depthMaterial) { o.castShadow = true; (o as THREE.Mesh).customDepthMaterial = e.depthMaterial; }
    o.frustumCulled = false;
    tmp.add(o);
  }
  scene.add(tmp);
  let done: Promise<unknown>;
  try {
    done = Promise.all([withBatchColors(scene, () => renderer.compileAsync(scene, camera)), warmupDepthPrograms(renderer, scene, camera)]);
  } finally {
    scene.remove(tmp);
    for (const o of visibilityChanges) o.visible = !o.visible;
  }
  return done.then(() => firstUsePrograms(renderer)).finally(() => { for (const m of made) m.dispose(); geo.dispose(); });
}

/** maximální čekání na dokončení pozastavených programů v `firstUsePrograms` (ms) */
const FIRST_USE_WAIT_MS = 30_000;
const FIRST_USE_POLL_MS = 10;

type ReadyProgram = THREE.WebGLProgram & { isReady?: () => boolean; getUniforms(): unknown };
interface PendingFirstUse { pending: Set<ReadyProgram>; timer: ReturnType<typeof setTimeout> | null; since: number }
const pendingFirstUse = new WeakMap<THREE.WebGLRenderer, PendingFirstUse>();

/**
 * „První použití“ všech hotových programů hned po předkompilaci: three.js při něm čte logy programu a shaderů
 * a seznam uniformů (synchronní dotazy). Ve Firefoxu běží WebGL v procesu GPU, takže synchronní dotaz počká, než
 * GPU zpracuje vše ve frontě; při prvním vykreslení dávky zástavby okolí (po nahrání ~4 MB) to byly desítky ms.
 * Při načítání je fronta prázdná a dotaz je levný.
 *
 * S `KHR_parallel_shader_compile` přeskočí programy, které ještě nemají `isReady() === true`, a dočte je po
 * dokončení na pozadí, aby se nečekalo na cizí překlad ani se nezůstalo viset až na první kreslení ve hře.
 * Bez rozšíření vrací three.js `isReady() === true` hned (chování jako dřív).
 */
export function firstUsePrograms(renderer: THREE.WebGLRenderer): void {
  const programs = (renderer.info?.programs ?? []) as ReadyProgram[];
  let state = pendingFirstUse.get(renderer);
  for (const p of programs) {
    if (typeof p.isReady === 'function' && !p.isReady()) {
      if (!state) { state = { pending: new Set(), timer: null, since: Date.now() }; pendingFirstUse.set(renderer, state); }
      if (!state.pending.has(p)) { state.pending.add(p); state.since = Date.now(); }
      continue;
    }
    state?.pending.delete(p);
    p.getUniforms();
  }
  if (!state || !state.pending.size || state.timer !== null) return;
  const drain = () => {
    state!.timer = null;
    if (renderer.getContext?.()?.isContextLost?.() || Date.now() - state!.since > FIRST_USE_WAIT_MS) {
      state!.pending.clear();
      pendingFirstUse.delete(renderer);
      return;
    }
    const live = new Set((renderer.info?.programs ?? []) as ReadyProgram[]);
    for (const p of [...state!.pending]) {
      if (!live.has(p)) { state!.pending.delete(p); continue; }
      if (typeof p.isReady !== 'function' || p.isReady()) {
        state!.pending.delete(p);
        p.getUniforms();
      }
    }
    if (state!.pending.size) state!.timer = setTimeout(drain, FIRST_USE_POLL_MS);
    else pendingFirstUse.delete(renderer);
  };
  state.timer = setTimeout(drain, FIRST_USE_POLL_MS);
}

/** jeden trojúhelník se stejnými atributy (názvy, velikosti, normalizace) jako `src` a s indexem */
function triangleLike(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const attr = a as THREE.BufferAttribute;
    const arr = new Float32Array(3 * attr.itemSize);
    if (name === 'position') arr.set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    g.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize, attr.normalized));
  }
  g.setIndex([0, 1, 2]);
  return g;
}

const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/**
 * Předkompilace stínových (depth) programů objektů s `customDepthMaterial` (C0 #61, C1b #63). `renderer.compile`
 * připraví jen `object.material`, depth program by se tak kompiloval až v prvním stínovém průchodu (první stín
 * postavy, vozidla). Klíč programu ve stínovém průchodu se liší od hlavního průchodu: render target stínové mapy
 * (lineární barevný prostor, bez tone mappingu), scéna bez mlhy a strana materiálu převrácená (FrontSide → BackSide).
 * Proto se zástupné objekty (stejný druh meshe, stejné příznaky barev instancí, stejné atributy geometrie) kompilují
 * do dočasného render targetu, se světly scény a s vypnutou mlhou. Morph textury instancí přeskakuje.
 * SkinnedMesh hráče má vlastní depth materiál; bez něj se stínový program přeloží až při odkrytí postavy v úvodním letu.
 */
export function warmupDepthPrograms(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<unknown> {
  const tmp = new THREE.Scene();
  const made: { dispose(): void }[] = [];
  const seen = new Set<string>();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const dm = mesh.customDepthMaterial;
    if (!dm || !o.castShadow || !mesh.isMesh) return;
    const im = o as THREE.InstancedMesh, bm = o as THREE.BatchedMesh, sm = o as THREE.SkinnedMesh;
    if (im.isInstancedMesh && im.morphTexture) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    // stejné úpravy jako WebGLShadowMap.getDepthMaterial
    dm.side = mat.shadowSide ?? SHADOW_SIDE[mat.side];
    const d = dm as THREE.MeshDepthMaterial;
    d.alphaMap = mat.alphaMap ?? null; d.alphaTest = mat.alphaToCoverage ? 0.5 : mat.alphaTest; d.map = mat.map ?? null;
    const batchColor = bm.isBatchedMesh && !!(bm as THREE.BatchedMesh & { _colorsTexture: unknown })._colorsTexture;
    const kind = bm.isBatchedMesh ? 'batched' : im.isInstancedMesh ? 'instanced' : sm.isSkinnedMesh ? 'skinned' : 'mesh';
    const attrs = Object.entries(mesh.geometry.attributes).map(([k, a]) => `${k}${a.itemSize}`).sort().join(',');
    const key = `${dm.uuid}|${dm.side}|${kind}|${batchColor || !!im.instanceColor}|${attrs}`;
    if (seen.has(key)) return;
    seen.add(key);
    let proxy: THREE.Mesh;
    if (bm.isBatchedMesh) {
      const g = triangleLike(mesh.geometry);
      const b = new THREE.BatchedMesh(1, 3, 3, dm);
      b.addInstance(b.addGeometry(g));
      if (batchColor) b.setColorAt(0, new THREE.Color(1, 1, 1));
      g.dispose();
      proxy = b;
    } else if (im.isInstancedMesh) {
      const p = new THREE.InstancedMesh(mesh.geometry, dm, 1);
      if (im.instanceColor) p.setColorAt(0, new THREE.Color(1, 1, 1));
      proxy = p;
    } else if (sm.isSkinnedMesh) {
      const p = new THREE.SkinnedMesh(mesh.geometry, dm);
      p.bind(sm.skeleton, sm.bindMatrix);
      proxy = p;
    } else proxy = new THREE.Mesh(mesh.geometry, dm);
    proxy.frustumCulled = false;
    if ('dispose' in proxy) made.push(proxy as THREE.Mesh & { dispose(): void });
    tmp.add(proxy);
  });
  if (!tmp.children.length) return Promise.resolve();
  const fog = scene.fog, prev = renderer.getRenderTarget();
  const rt = new THREE.WebGLRenderTarget(1, 1);
  let done: Promise<unknown>;
  scene.fog = null;
  renderer.setRenderTarget(rt);
  try {
    done = renderer.compileAsync(tmp, camera, scene);
  } finally {
    renderer.setRenderTarget(prev);
    scene.fog = fog;
  }
  return done.finally(() => { for (const m of made) m.dispose(); rt.dispose(); });
}
