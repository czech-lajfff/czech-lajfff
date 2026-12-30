// Náhrada WEBGL_multi_draw pro BatchedMesh (Firefox rozšíření nemá). three.js pak kreslí každou viditelnou
// instanci zvlášť (uniform _gl_DrawID + drawElements): ve Firefoxu 180–630 draw callů místo 60–110 (budget.mjs,
// docs/PERF.md). Bez rozšíření se seznam kreslení BatchedMesh po výpočtu three (culling, řazení) upraví:
//  - stejné rozsahy indexů (stejná geometrie, např. postavy davu) jdou za sebou a nakreslí se jedním
//    drawElementsInstanced; shader bere instanci jako _gl_DrawID + gl_InstanceID,
//  - sousední geometrie (rozsah další začíná hned za rezervou předchozí; zbytek rezervy three plní
//    degenerovanými trojúhelníky) se stejnou maticí a barvou instance se sloučí do jednoho rozsahu (bloky budov,
//    mosty, památky).
//  - u vybraných dynamických dávek se unikátní rozsahy spojí s odkazem z vrcholu na původní instanci
//    (jiné matice, barvy nebo animace); opakované geometrie zůstanou instancované.
// Čistá logika je v planFallbackDraws, compactPlan a fallbackInstancePlan, napojení na three a WebGL v installMultiDrawFallback.
import * as THREE from 'three';
import { InstancePlanBuilder, InstancePlanInput } from './fallbackInstancePlan';

/** plán kreslení: položky v pořadí kreslení, `instances` = počet instancí hlavy skupiny, 0 = člen skupiny (nekreslí se) */
export interface FallbackPlan { count: number; starts: Int32Array; counts: Int32Array; ids: Uint32Array; instances: Int32Array }

export function newPlan(capacity: number): FallbackPlan {
  return { count: 0, starts: new Int32Array(capacity), counts: new Int32Array(capacity), ids: new Uint32Array(capacity), instances: new Int32Array(capacity) };
}

/**
 * Plán kreslení bez multi_draw. Vstup je seznam three: `starts` v bajtech, `counts` v prvcích indexu, `ids` = instance
 * (indirect), `bpe` = bajtů na index. `geoStart(id)`/`geoEnd(id)` = začátek a konec rezervy geometrie instance
 * (prvky indexu). `same(a, b)`: instance mají stejnou matici i barvu, smějí se kreslit jedním rozsahem s maticí
 * první (null = nikdy, např. vlastní shader s daty po instancích). `sort`: neprůhledný materiál, pořadí se smí
 * změnit (stabilně podle začátku rozsahu). Členové instanční skupiny zůstávají v seznamu hned za hlavou, aby
 * indirect[hlava + k] byla k-tá instance (gl_InstanceID).
 */
export function planFallbackDraws(
  n: number, starts: ArrayLike<number>, counts: ArrayLike<number>, ids: ArrayLike<number>, bpe: number,
  geoStart: (id: number) => number, geoEnd: (id: number) => number,
  same: ((a: number, b: number) => boolean) | null, sort: boolean, plan: FallbackPlan = newPlan(n),
): FallbackPlan {
  if (plan.starts.length < n) plan = newPlan(n);
  const order = new Array<number>(n);
  for (let i = 0; i < n; i++) order[i] = i;
  if (sort) order.sort((a, b) => starts[a] - starts[b] || a - b);
  let m = 0;
  let head = -1, lastId = 0, merged = false;
  for (let k = 0; k < n; k++) {
    const i = order[k], s = starts[i], c = counts[i], id = ids[i];
    if (head >= 0) {
      // další instance téže geometrie: člen skupiny hlavy
      if (!merged && plan.starts[head] === s && plan.counts[head] === c) {
        plan.starts[m] = s; plan.counts[m] = c; plan.ids[m] = id; plan.instances[m] = 0;
        plan.instances[head]++;
        m++;
        continue;
      }
      // geometrie hned za rezervou předchozí se stejnou maticí a barvou: jeden delší rozsah
      if (same && plan.instances[head] === 1 && s / bpe === geoEnd(lastId) && geoStart(id) === s / bpe && same(plan.ids[head], id)) {
        plan.counts[head] = s / bpe + c - plan.starts[head] / bpe;
        lastId = id;
        merged = true;
        continue;
      }
    }
    plan.starts[m] = s; plan.counts[m] = c; plan.ids[m] = id; plan.instances[m] = 1;
    head = m; lastId = id; merged = false;
    m++;
  }
  plan.count = m;
  return plan;
}

/**
 * Složení rozsahů plánu do jednoho seznamu indexů (dávky se stejnou maticí a barvou všech instancí, např. bloky
 * budov a mosty ve světových souřadnicích): nesousední rozsahy pak jdou jedním kreslením z pomocného bufferu.
 * null = nejde (instanční skupina, různé matice/barvy, jediný rozsah). `out` se použije, je-li dost velký.
 */
export function compactPlan(
  plan: FallbackPlan, index: ArrayLike<number>, bpe: number, same: (a: number, b: number) => boolean,
  out?: Uint32Array | Uint16Array,
): { data: Uint32Array | Uint16Array; count: number } | null {
  if (plan.count < 2) return null;
  let total = 0;
  for (let i = 0; i < plan.count; i++) {
    if (plan.instances[i] !== 1 || !same(plan.ids[0], plan.ids[i])) return null;
    total += plan.counts[i];
  }
  const Ctor = bpe === 2 ? Uint16Array : Uint32Array;
  const data = out && out.length >= total && out.BYTES_PER_ELEMENT === bpe ? out : new Ctor(Math.max(total, Math.ceil((out?.length ?? 0) * 1.5)));
  const typed = index instanceof Uint16Array || index instanceof Uint32Array;
  let k = 0;
  for (let i = 0; i < plan.count; i++) {
    const s = plan.starts[i] / bpe, c = plan.counts[i];
    if (typed) { data.set(index.subarray(s, s + c), k); k += c; }
    else for (let j = 0; j < c; j++) data[k++] = index[s + j];
  }
  return { data, count: total };
}

/** počet skutečných volání kreslení podle plánu (pro testy a měření) */
export function planDrawCalls(plan: FallbackPlan): number {
  let n = 0;
  for (let i = 0; i < plan.count; i++) if (plan.instances[i] > 0) n++;
  return n;
}

type Batched = THREE.BatchedMesh & {
  _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number;
  _indirectTexture: THREE.DataTexture; _matricesTexture: THREE.DataTexture; _colorsTexture: THREE.DataTexture | null;
  _instanceInfo: { geometryIndex: number }[];
  _geometryInfo: { indexStart: number; reservedIndexCount: number; vertexStart: number }[];
  _visibilityChanged: boolean;
};

/** složené indexy dávky (`userData.fallbackCompact`): buffer na GPU, počet a typ indexů */
interface Compact {
  buffer: WebGLBuffer; generation: number; data: Uint32Array | Uint16Array | null; count: number; type: number;
  /** seznam rozsahů, ze kterého jsou složené indexy (porovnání bez alokace) */
  starts: Int32Array; counts: Int32Array; n: number;
  /** verze viditelnosti a matic dávky při složení */
  visibility?: number; matrices?: number;
}

/** stejný seznam rozsahů jako při složení indexů */
function sameRanges(cp: Compact, plan: FallbackPlan): boolean {
  if (cp.n !== plan.count) return false;
  for (let i = 0; i < plan.count; i++) if (cp.starts[i] !== plan.starts[i] || cp.counts[i] !== plan.counts[i]) return false;
  return true;
}

/**
 * Vstup posledního plánu dávky v jednom průchodu. Stojící dávky (bloky, mosty, památky) mají snímek za snímkem stejný
 * seznam i matice, plán se pak nemusí znovu řadit a skládat.
 */
export class PlanInput {
  private n = -1;
  private ids = new Uint32Array(0);
  private starts = new Int32Array(0);
  private counts = new Int32Array(0);
  private key = [-1, -1, -1, -1];

  /** true = seznam nebo některá z verzí (matice, barvy, indexy, řazení) se od minula změnily; nový stav si zapamatuje */
  update(n: number, ids: Uint32Array, starts: Int32Array, counts: Int32Array, matrices: number, colors: number, index: number, sort: boolean): boolean {
    const k = this.key, sorted = sort ? 1 : 0;
    let same = this.n === n && k[0] === matrices && k[1] === colors && k[2] === index && k[3] === sorted;
    for (let i = 0; same && i < n; i++) same = this.ids[i] === ids[i] && this.starts[i] === starts[i] && this.counts[i] === counts[i];
    if (same) return false;
    if (this.ids.length < n) { this.ids = new Uint32Array(ids.length); this.starts = new Int32Array(starts.length); this.counts = new Int32Array(counts.length); }
    for (let i = 0; i < n; i++) { this.ids[i] = ids[i]; this.starts[i] = starts[i]; this.counts[i] = counts[i]; }
    this.n = n;
    k[0] = matrices; k[1] = colors; k[2] = index; k[3] = sorted;
    return true;
  }
}

/**
 * Obsahují složené indexy všechny rozsahy plánu a navíc nejvýš `spare` jejich délky? Při otáčení kamery geometrie průběžně
 * vypadávají ze záběru; mimo obraz nic nenakreslí, takže se kvůli nim seznam nemusí skládat a nahrávat znovu. Oba seznamy
 * jsou seřazené podle začátku. Platí jen, když rozsahy zmizely výběrem podle záběru, ne skrytím instance.
 */
export function coversPlan(starts: ArrayLike<number>, counts: ArrayLike<number>, n: number, plan: FallbackPlan, bpe: number, spare: number): boolean {
  let have = 0, need = 0, j = 0;
  for (let i = 0; i < n; i++) have += counts[i];
  for (let i = 0; i < plan.count; i++) {
    const s = plan.starts[i] / bpe, e = s + plan.counts[i];
    need += plan.counts[i];
    while (j < n && starts[j] / bpe + counts[j] < e) j++;
    if (j === n || starts[j] / bpe > s) return false;
  }
  return have <= need * (1 + spare);
}

interface IndexedCompact extends Compact { index: THREE.BufferAttribute; version: number; release: () => void }
type Indices = Uint16Array | Uint32Array;
interface InstancePass {
  generation: number;
  first: number;
  geometries: number;
  geometry: THREE.BufferGeometry;
  texture: THREE.DataTexture;
  input: InstancePlanInput;
  builder: InstancePlanBuilder;
  state: Active;
  single: FallbackPlan;
  views: Map<number, Indices>;
  index: THREE.BufferAttribute;
  version: number;
  matrixVersion: number;
  visibilityVersion: number;
  projection: THREE.Matrix4;
  view: THREE.Matrix4;
  world: THREE.Matrix4;
  coordinateSystem: number;
  reversedDepth: boolean;
  culling: boolean;
  release: () => void;
}

function rememberRanges(cp: Compact, plan: FallbackPlan): void {
  if (cp.starts.length < plan.count) {
    cp.starts = new Int32Array(plan.starts.length); cp.counts = new Int32Array(plan.counts.length);
  }
  for (let i = 0; i < plan.count; i++) { cp.starts[i] = plan.starts[i]; cp.counts[i] = plan.counts[i]; }
  cp.n = plan.count;
}

function uploadCompact(gl: WebGL2RenderingContext, cp: Compact, plan: FallbackPlan, data: Indices, count: number, keep: boolean): void {
  // společný začátek seznamu (rozsahy jsou seřazené) už v bufferu je
  let same = 0, kept = 0;
  if (keep && cp.data === data) while (same < plan.count && same < cp.n && cp.starts[same] === plan.starts[same] && cp.counts[same] === plan.counts[same]) kept += plan.counts[same++];
  if (kept > count) kept = 0;
  rememberRanges(cp, plan);
  cp.count = count;
  // COPY_WRITE_BUFFER nepřepíná indexovou vazbu VAO a nevyžaduje synchronní getParameter.
  // Není součástí stavu three.WebGLRenderer, používá jej tu jen náhrada multi_draw.
  const target = gl.COPY_WRITE_BUFFER;
  gl.bindBuffer(target, cp.buffer);
  if (cp.data !== data) { cp.data = data; gl.bufferData(target, data.byteLength, gl.DYNAMIC_DRAW); }
  if (count > kept) gl.bufferSubData(target, kept * data.BYTES_PER_ELEMENT, data, kept, count - kept);
  gl.bindBuffer(target, null);
}

/** stav aktivní dávky: plán posledního výpočtu seznamu (instance na položku), složené indexy (jinak null) */
interface Active { mesh: Batched; plan: FallbackPlan; compact: Compact | null; compactAt: number; texture?: THREE.DataTexture }

/** statistika náhrady (window.game.multiDrawFallback): kreslení ušetřená skupinami a sloučením */
export interface FallbackStats { active: boolean; forced: boolean; skipped: number; instanced: number; merged: number; compacted: number }

/** Zapne zhuštění unikátních geometrií s daty po instancích (před prvním addGeometry, pouze bez multi_draw). */
export function compactFallbackInstances(mesh: THREE.BatchedMesh): void {
  mesh.userData.fallbackInstances = true;
  mesh.userData.noFallbackMerge = true;
  const batch = mesh as Batched;
  const setGeometryId = batch.setGeometryIdAt;
  batch.setGeometryIdAt = function (id, geometryId) {
    if (this._instanceInfo[id]?.geometryIndex !== geometryId) this._visibilityChanged = true;
    return setGeometryId.call(this, id, geometryId);
  };
}

/**
 * Zapne náhradu, pokud WebGL nemá WEBGL_multi_draw (nebo je vynucená, `force`: ladění v Chromiu přes
 * `?multidraw=0`). Volat hned po vytvoření rendereru, než se zkompiluje první shader s BatchedMesh.
 */
export function installMultiDrawFallback(renderer: THREE.WebGLRenderer, force = false): FallbackStats {
  const stats: FallbackStats = { active: false, forced: force, skipped: 0, instanced: 0, merged: 0, compacted: 0 };
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (force) {
    const getExt = gl.getExtension.bind(gl);
    (gl as { getExtension: (name: string) => unknown }).getExtension = (name: string) => (name === 'WEBGL_multi_draw' ? null : getExt(name));
  }
  if (gl.getExtension('WEBGL_multi_draw')) return stats;
  stats.active = true;

  // shader: bez rozšíření je gl_DrawID uniform; u instančního kreslení skupiny k němu přičíst gl_InstanceID
  THREE.ShaderChunk.batching_pars_vertex = THREE.ShaderChunk.batching_pars_vertex.replace(
    '#define gl_DrawID _gl_DrawID', `attribute float aFallbackGeometry;
    #define gl_DrawID ( _gl_DrawID < 0 ? -1 - _gl_DrawID + int( aFallbackGeometry ) : _gl_DrawID + gl_InstanceID )`);

  // WebGL: kde je uniform _gl_DrawID, jeho poslední hodnota (three ho nastavuje před každým kreslením instance)
  const drawIdLoc = new WeakMap<WebGLProgram, WebGLUniformLocation>();
  const drawIdValue = new WeakMap<WebGLUniformLocation, number>();
  const drawIds = new WeakSet<WebGLUniformLocation>();
  let denseDraws = false;
  let deferredDrawId: WebGLUniformLocation | null = null;
  let program: WebGLProgram | null = null;
  let active: Active | null = null;
  const getLoc = gl.getUniformLocation.bind(gl);
  gl.getUniformLocation = (p: WebGLProgram, name: string) => {
    const loc = getLoc(p, name);
    if (loc && name === '_gl_DrawID') { drawIdLoc.set(p, loc); drawIds.add(loc); }
    return loc;
  };
  const useProgram = gl.useProgram.bind(gl);
  gl.useProgram = (p: WebGLProgram | null) => { program = p; useProgram(p); };
  const uniform1i = gl.uniform1i.bind(gl);
  gl.uniform1i = (loc: WebGLUniformLocation | null, v: number) => {
    if (loc && drawIds.has(loc)) {
      drawIdValue.set(loc, v);
      if (denseDraws) return; // při drawElements nastavíme skutečný offset v nepřímé textuře
    }
    uniform1i(loc, v);
  };
  // Three váže původní index přes WebGLBindingStates. Sledujeme vazbu po VAO, abychom ji
  // po složeném kreslení vrátili bez synchronního gl.getParameter v každé dávce.
  let vao: WebGLVertexArrayObject | null = null;
  let defaultIndex: WebGLBuffer | null = null;
  let boundIndices = new WeakMap<WebGLVertexArrayObject, WebGLBuffer | null>();
  let deletedBuffers = new WeakSet<WebGLBuffer>();
  const bindVao = gl.bindVertexArray.bind(gl);
  const bindBuffer = gl.bindBuffer.bind(gl);
  const deleteVao = gl.deleteVertexArray.bind(gl);
  const deleteBuffer = gl.deleteBuffer.bind(gl);
  gl.bindVertexArray = (v) => { bindVao(v); vao = v; };
  gl.bindBuffer = (target, buffer) => {
    bindBuffer(target, buffer);
    if (target === gl.ELEMENT_ARRAY_BUFFER) {
      if (vao) boundIndices.set(vao, buffer);
      else defaultIndex = buffer;
    }
  };
  gl.deleteVertexArray = (v) => { deleteVao(v); if (vao === v) vao = null; };
  gl.deleteBuffer = (buffer) => { deleteBuffer(buffer); if (buffer) deletedBuffers.add(buffer); };
  const trackedIndex = (buffer: WebGLBuffer | null | undefined) => buffer && !deletedBuffers.has(buffer) ? buffer : null;

  const drawElements = gl.drawElements.bind(gl);
  const drawInstanced = gl.drawElementsInstanced.bind(gl);
  gl.drawElements = (mode: number, count: number, type: number, offset: number) => {
    const loc = active && program ? drawIdLoc.get(program) : undefined;
    if (loc !== undefined && active) {
      const i = drawIdValue.get(loc) ?? -1, plan = active.plan;
      // kontrola, že jde o kreslení této dávky podle plánu (jinak beze změny)
      if (i >= 0 && i < plan.count && plan.starts[i] === offset && plan.counts[i] === count) {
        const cp = active.compact;
        if (cp && (denseDraws ? i === active.compactAt : active.compactAt < 0)) {
          // složené rozsahy: první položka nakreslí všechny z pomocného bufferu (vazba indexů patří k VAO, vrátit)
          if (active.compactAt < 0 && i > 0) { stats.skipped++; renderer.info.render.calls--; return; }
          const prev = trackedIndex(vao ? boundIndices.get(vao) : defaultIndex);
          bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cp.buffer);
          if (active.compactAt >= 0) uniform1i(loc, -1 - active.mesh.maxInstanceCount);
          drawElements(mode, cp.count, cp.type, 0);
          if (active.compactAt >= 0) deferredDrawId = loc;
          bindBuffer(gl.ELEMENT_ARRAY_BUFFER, prev);
          stats.compacted++;
          return;
        }
        if (denseDraws) {
          uniform1i(loc, plan.ids[i]);
          deferredDrawId = loc;
        }
        const k = plan.instances[i];
        if (k === 0) { stats.skipped++; renderer.info.render.calls--; return; }
        if (k > 1) {
          if (denseDraws) {
            renderer.info.update(count, mode, k - 1);
            renderer.info.render.calls--;
            stats.skipped += k - 1;
          }
          stats.instanced++;
          drawInstanced(mode, count, type, offset, k);
          return;
        }
      }
    }
    drawElements(mode, count, type, offset);
  };

  // Textura a hustý seznam patří průchodu, nikoli sdíleným pracovním polím three. Do meshe je
  // zapůjčíme jen při kreslení; setInstanceCount a dispose dál spravují původní data three.
  const direct = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    const batch = active?.mesh === object ? active : null;
    if (!batch?.texture) return direct.call(this, camera, scene, geometry, material, object, group);
    const mesh = batch.mesh, starts = mesh._multiDrawStarts, counts = mesh._multiDrawCounts;
    const texture = mesh._indirectTexture, n = mesh._multiDrawCount;
    mesh._multiDrawStarts = batch.plan.starts;
    mesh._multiDrawCounts = batch.plan.counts;
    mesh._multiDrawCount = batch.plan.count;
    mesh._indirectTexture = batch.texture;
    denseDraws = true;
    try { direct.call(this, camera, scene, geometry, material, object, group); }
    finally {
      denseDraws = false;
      if (deferredDrawId) {
        // Three si pamatuje pořadové číslo posledního draw. Vrátit ho pouze pokud jsme jej změnili.
        const loc = deferredDrawId, id = drawIdValue.get(loc)!;
        if (id === batch.compactAt || batch.plan.ids[id] !== id) uniform1i(loc, id);
        deferredDrawId = null;
      }
      mesh._multiDrawStarts = starts;
      mesh._multiDrawCounts = counts;
      mesh._multiDrawCount = n;
      mesh._indirectTexture = texture;
    }
  };

  // BatchedMesh: po výpočtu seznamu three (culling, řazení) ho nahradit plánem
  const proto = THREE.BatchedMesh.prototype as unknown as Batched;
  // Zdrojové geometrie jsou sdílené s dalšími systémy; nepřidávat do nich atribut dávky.
  const tagged = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    const src = new THREE.BufferGeometry();
    src.attributes = { ...geo.attributes, aFallbackGeometry: new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1) };
    src.index = geo.index;
    src.boundingBox = geo.boundingBox;
    src.boundingSphere = geo.boundingSphere;
    return src;
  };
  const tag = (mesh: Batched, id: number, count: number): void => {
    const start = mesh._geometryInfo[id].vertexStart;
    const attr = mesh.geometry.getAttribute('aFallbackGeometry') as THREE.BufferAttribute;
    (attr.array as Float32Array).fill(id, start, start + count);
  };
  const addGeometry = proto.addGeometry;
  proto.addGeometry = function (this: Batched, geo, ...a) {
    if (!this.userData.fallbackInstances) return addGeometry.call(this, geo, ...a);
    const id = addGeometry.call(this, tagged(geo), ...a);
    tag(this, id, geo.attributes.position.count);
    return id;
  };
  const setGeometryAt = proto.setGeometryAt;
  proto.setGeometryAt = function (this: Batched, id, geo) {
    if (!this.userData.fallbackInstances) return setGeometryAt.call(this, id, geo);
    setGeometryAt.call(this, id, tagged(geo));
    // nahrávaný rozsah už three označilo, atribut stačí dopsat před kreslením
    tag(this, id, geo.attributes.position.count);
    return id;
  };
  const original = proto.onBeforeRender;
  // stínový průchod: fallback volá onBeforeRender s kamerou světla, seznam dávky je pro
  // každý průchod jiný; plán i složené indexy proto zvlášť po průchodech (jinak by se složené indexy přestavovaly
  // a nahrávaly dvakrát za snímek)
  let shadowPass = false;
  proto.onBeforeShadow = function (renderer, object, camera, shadowCamera, geometry, depthMaterial, group) {
    shadowPass = true;
    try { this.onBeforeRender(renderer, object, shadowCamera, geometry, depthMaterial, group); }
    finally { shadowPass = false; }
  };
  const passPlans = () => [new WeakMap<Batched, FallbackPlan>(), new WeakMap<Batched, FallbackPlan>()];
  let plansByPass = passPlans();
  const inputsByPass = [new WeakMap<Batched, PlanInput>(), new WeakMap<Batched, PlanInput>()];
  const compactsByPass = [new WeakMap<Batched, IndexedCompact>(), new WeakMap<Batched, IndexedCompact>()];
  const visibilityVersions = new WeakMap<Batched, number>();
  /** kolikrát se změnila viditelnost nebo geometrie instancí dávky se složenými indexy */
  const visibleVersions = new WeakMap<Batched, number>();
  const instancesByPass = [new WeakMap<Batched, InstancePass>(), new WeakMap<Batched, InstancePass>()];
  const releaseInstancePasses = new Set<() => void>();
  let generation = 0;
  renderer.domElement.addEventListener('webglcontextlost', () => {
    generation++;
    active = null;
    // DataTexture má dispose listener původního rendereru; odpojit jej ještě před obnovou
    // kontextu, jinak by dispose volal deleteTexture se starým WebGL objektem.
    for (const release of releaseInstancePasses) release();
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    // GPU buffery (i renderer.info) patří předchozímu kontextu. CPU plány nesmí potlačit nový výpočet three.
    generation++;
    active = null;
    program = null;
    plansByPass = passPlans();
    vao = defaultIndex = null;
    boundIndices = new WeakMap();
    deletedBuffers = new WeakSet();
  });
  const createCompact = (geometry: THREE.BufferGeometry, index: THREE.BufferAttribute): IndexedCompact => {
    const buffer = gl.createBuffer()!;
    // WebGL si podle první vazby zapamatuje typ bufferu. COPY_WRITE_BUFFER smí indexy
    // nahrávat až poté, co buffer poprvé označíme jako ELEMENT_ARRAY_BUFFER.
    bindVao(null);
    bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    bindBuffer(gl.ELEMENT_ARRAY_BUFFER, trackedIndex(defaultIndex));
    bindVao(vao);
    const cp: IndexedCompact = {
      buffer, generation, data: null, count: 0,
      type: index.array.BYTES_PER_ELEMENT === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
      starts: new Int32Array(0), counts: new Int32Array(0), n: 0, index, version: -1,
      release: () => {
        if (cp.generation === generation) gl.deleteBuffer(cp.buffer);
        geometry.removeEventListener('dispose', cp.release);
        cp.generation = -1;
      },
    };
    geometry.addEventListener('dispose', cp.release);
    return cp;
  };
  const setInstances = (mesh: Batched, pass: number, renderer: THREE.WebGLRenderer, scene: THREE.Scene,
    camera: THREE.Camera, geometry: THREE.BufferGeometry, material: THREE.Material, group: THREE.Group,
    index: THREE.BufferAttribute) => {
    let visibilityVersion = visibilityVersions.get(mesh) ?? 0;
    if (mesh._visibilityChanged) visibilityVersions.set(mesh, ++visibilityVersion);
    const cache = instancesByPass[pass], first = mesh.maxInstanceCount, geometries = mesh._geometryInfo.length;
    let p = cache.get(mesh);
    if (!p || p.generation !== generation || p.geometry !== geometry || p.index !== index ||
        p.first !== first || p.geometries !== geometries) {
      const retained = p?.generation === generation && p.geometry === geometry && p.index === index ? p.state.compact : null;
      if (p && retained) p.state.compact = null;
      p?.release();
      const plan = newPlan(first);
      const size = Math.ceil(Math.sqrt(first + geometries));
      const texture = new THREE.DataTexture(new Uint32Array(size * size), size, size, THREE.RedIntegerFormat, THREE.UnsignedIntType);
      const state: Active = { mesh, plan, compact: retained, compactAt: -1, texture };
      p = { generation, first, geometries, geometry, index, state, texture, input: new InstancePlanInput(first),
        builder: new InstancePlanBuilder(first, geometries), single: newPlan(geometries), views: new Map(),
        version: -1, matrixVersion: -1, visibilityVersion: -1, projection: new THREE.Matrix4(), view: new THREE.Matrix4(), world: new THREE.Matrix4(),
        coordinateSystem: -1, reversedDepth: false, culling: false, release: () => {
          texture.dispose();
          geometry.removeEventListener('dispose', release);
          (state.compact as IndexedCompact | null)?.release();
          cache.delete(mesh);
          releaseInstancePasses.delete(release);
        } };
      const release = p.release;
      geometry.addEventListener('dispose', release);
      releaseInstancePasses.add(release);
      cache.set(mesh, p);
    }
    const state = p.state, culling = mesh.perObjectFrustumCulled, matrixVersion = mesh._matricesTexture.version;
    if (p.visibilityVersion === visibilityVersion && p.version === index.version && p.culling === culling && (!culling ||
        (p.matrixVersion === matrixVersion && p.projection.equals(camera.projectionMatrix) &&
          p.view.equals(camera.matrixWorldInverse) && p.world.equals(mesh.matrixWorld) &&
          p.coordinateSystem === camera.coordinateSystem && p.reversedDepth === camera.reversedDepth))) {
      mesh.userData.fallbackDraws = state.plan.count;
      active = state;
      return;
    }
    // Culling používá skutečný stav právě tohoto průchodu (vrhači a LOD postav ve stínu se dočasně mění).
    // Nemění-li pohyb výsledný seznam slotů a rozsahů, není co znovu plánovat ani nahrávat.
    mesh._visibilityChanged = true;
    original.call(mesh, renderer, scene, camera, geometry, material, group);
    const n = mesh._multiDrawCount, raw = mesh._indirectTexture.image.data as Uint32Array;
    const starts = mesh._multiDrawStarts, counts = mesh._multiDrawCounts, slots = mesh._instanceInfo;
    const changed = p.input.update(n, raw, starts, counts, slots);
    p.visibilityVersion = visibilityVersion;
    p.culling = culling;
    p.matrixVersion = matrixVersion;
    if (culling) {
      p.projection.copy(camera.projectionMatrix); p.view.copy(camera.matrixWorldInverse); p.world.copy(mesh.matrixWorld);
      p.coordinateSystem = camera.coordinateSystem; p.reversedDepth = camera.reversedDepth;
    }
    if (changed) {
      p.builder.build(n, raw, starts, counts, slots, state.plan, p.single, p.texture.image.data as Uint32Array, first);
      p.texture.needsUpdate = true;
    }
    const single = p.single;
    if (p.version !== index.version) p.views.clear();
    if (single.count) {
      const cp = (state.compact ??= createCompact(geometry, index)) as IndexedCompact;
      // Rozsahy jsou nezávislé na maticích i ID slotů. Je-li jiná jen mapa, buffer ponecháme.
      if (cp.version !== index.version || (changed && !sameRanges(cp, single))) {
        const src = index.array as Indices, bpe = src.BYTES_PER_ELEMENT;
        let size = 0;
        for (let i = 0; i < single.count; i++) size += single.counts[i];
        const data = cp.data && cp.data.length >= size ? cp.data :
          new (bpe === 2 ? Uint16Array : Uint32Array)(Math.max(size, Math.ceil((cp.data?.length ?? 0) * 1.5)));
        let at = 0;
        for (let i = 0; i < single.count; i++) {
          const start = single.starts[i] / bpe, count = single.counts[i];
          let view = p.views.get(start);
          if (!view || view.length !== count) { view = src.subarray(start, start + count); p.views.set(start, view); }
          data.set(view, at);
          at += count;
        }
        uploadCompact(gl, cp, single, data, size, cp.version === index.version);
        cp.version = index.version;
      }
    }
    if (changed || (single.count && p.version !== index.version)) {
      const plan = state.plan;
      if (!changed && state.compactAt >= 0) plan.count--;
      state.compactAt = -1;
      if (single.count) {
        const i = state.compactAt = plan.count++;
        plan.starts[i] = 0; plan.counts[i] = state.compact!.count; plan.instances[i] = 1;
      }
    }
    p.version = index.version;
    mesh.userData.fallbackDraws = state.plan.count;
    active = state;
  };
  proto.onBeforeRender = function (this: Batched, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
    geometry: THREE.BufferGeometry, material: THREE.Material, group: THREE.Group) {
    const pass = shadowPass ? 1 : 0, plans = plansByPass[pass], compacts = compactsByPass[pass];
    const index = geometry.getIndex();
    if (index && this.userData.fallbackInstances && !material.transparent && !this.sortObjects &&
      !(camera as THREE.ArrayCamera).isArrayCamera && geometry.hasAttribute('aFallbackGeometry')) {
      setInstances(this, pass, renderer, scene, camera, geometry, material, group, index);
      return;
    }
    // Průhledný materiál (nebo dočasně jiný režim cullingu) může spotřebovat společný dirty příznak.
    if (instancesByPass[0].has(this) || instancesByPass[1].has(this)) {
      visibilityVersions.set(this, (visibilityVersions.get(this) ?? 0) + 1);
    }
    let plan = plans.get(this);
    if (!plan) this._visibilityChanged = true;
    if (this._visibilityChanged) visibleVersions.set(this, (visibleVersions.get(this) ?? 0) + 1);
    const visibility = visibleVersions.get(this) ?? 0;
    const recompute = this._visibilityChanged || this.perObjectFrustumCulled || this.sortObjects;
    original.call(this, renderer, scene, camera, geometry, material, group);
    if (!index) { active = null; return; }
    const kept = this.userData.fallbackCompact ? compacts.get(this) : undefined;
    let compact: Compact | null = kept?.generation === generation && kept.count ? kept : null;
    const compactAt = -1;
    if (recompute || !plan) {
      const n = this._multiDrawCount, bpe = index.array.BYTES_PER_ELEMENT;
      const ids = this._indirectTexture.image.data as Uint32Array;
      const inst = this._instanceInfo, geo = this._geometryInfo;
      const mtx = this._matricesTexture.image.data as Float32Array;
      const col = this._colorsTexture ? this._colorsTexture.image.data as Float32Array : null;
      const same = this.userData.noFallbackMerge ? null : (p: number, q: number) => {
        for (let j = 0; j < 16; j++) if (mtx[p * 16 + j] !== mtx[q * 16 + j]) return false;
        if (col) for (let j = 0; j < 4; j++) if (col[p * 4 + j] !== col[q * 4 + j]) return false;
        return true;
      };
      let input = inputsByPass[pass].get(this);
      if (!input) inputsByPass[pass].set(this, input = new PlanInput());
      const changed = input.update(n, ids, this._multiDrawStarts, this._multiDrawCounts, this._matricesTexture.version,
        this._colorsTexture?.version ?? -1, index.version, !material.transparent);
      if (changed || !plan) plan = planFallbackDraws(n, this._multiDrawStarts, this._multiDrawCounts, ids, bpe,
        (id) => geo[inst[id].geometryIndex].indexStart,
        (id) => { const g = geo[inst[id].geometryIndex]; return g.indexStart + g.reservedIndexCount; },
        same, !material.transparent, plan);
      const planned = plan.count;
      plans.set(this, plan);
      // seznam three = plán (členové skupin zůstávají kvůli indirect, kreslení přeskočí gl.drawElements)
      this._multiDrawStarts.set(plan.starts.subarray(0, plan.count));
      this._multiDrawCounts.set(plan.counts.subarray(0, plan.count));
      ids.set(plan.ids.subarray(0, plan.count));
      stats.merged += n - planned;
      // ladění a měření: skutečná kreslení dávky v posledním průchodu
      this.userData.fallbackDraws = planDrawCalls(plan);
      this._multiDrawCount = plan.count;
      this._indirectTexture.needsUpdate = true;
      // nesousední rozsahy se stejnou maticí a barvou: jedno kreslení ze složených indexů (nový buffer jen při
      // změně seznamu rozsahů)
      if (this.userData.fallbackCompact && same) {
        const prev = compacts.get(this);
        const valid = prev?.generation === generation && prev.index === index ? prev : undefined;
        const culledOnly = valid && valid.count > 0 && valid.visibility === visibility && valid.matrices === this._matricesTexture.version;
        if (valid && valid.version === index.version && (sameRanges(valid, plan) ||
          (culledOnly && plan.count > 0 && coversPlan(valid.starts, valid.counts, valid.n, plan, bpe, 0.03)))) compact = valid.count ? valid : null;
        else {
          const c = compactPlan(plan, index.array, bpe, same, valid?.data ?? undefined);
          if (!valid) prev?.release();
          if (c || valid) {
            const cp = valid ?? createCompact(geometry, index);
            if (c) uploadCompact(gl, cp, plan, c.data, c.count, cp.count > 0 && cp.version === index.version);
            else { rememberRanges(cp, plan); cp.count = 0; }
            cp.version = index.version;
            cp.visibility = visibility; cp.matrices = this._matricesTexture.version;
            compacts.set(this, cp);
            compact = cp.count ? cp : null;
          }
        }
        if (compact) this.userData.fallbackDraws = 1;
      }
    }
    active = { mesh: this, plan, compact, compactAt };
  };
  return stats;
}
