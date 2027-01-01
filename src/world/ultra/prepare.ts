// Překlad shaderů Ultra předem: první snímek s novým materiálem by jinak hru na okamžik zastavil.
import * as THREE from 'three';

/** vykreslovač hry; nastaví ho Buildings.skipEmptyTileDraws */
export const ultraRenderer: { current: THREE.WebGLRenderer | null } = { current: null };

type MaterialProgram = { program: WebGLProgram; isReady?: () => boolean };
export type LinkStatus = 'linked' | 'failed' | 'pending';

function materialPrograms(r: THREE.WebGLRenderer, materials: readonly THREE.Material[]): MaterialProgram[] {
  return materials.flatMap((m) => [...((r.properties.get(m) as { programs?: Map<string, MaterialProgram> }).programs?.values() ?? [])]);
}

/** stav sestavení programů materiálů: nehotový program neblokuje `LINK_STATUS`, ale neprohlásí se za platný */
export function programsLinkedStatus(r: THREE.WebGLRenderer, materials: readonly THREE.Material[]): LinkStatus {
  const gl = r.getContext();
  if (gl.isContextLost()) return 'linked'; // o ztrátu kontextu se stará Game, karta za ni nemůže
  let pending = false;
  for (const p of materialPrograms(r, materials)) {
    // nehotový program by na `LINK_STATUS` zablokoval vlákno; `prepareUltra` na všechny nejdřív počká
    if (typeof p.isReady === 'function' && !p.isReady()) { pending = true; continue; }
    if (gl.getProgramParameter(p.program, gl.LINK_STATUS) === false) return 'failed';
  }
  return pending ? 'pending' : 'linked';
}

/** sestavily se všechny programy materiálů? Slabší karta podrobný shader neunese (uniformy, textury) a plocha by zčernala */
export function programsLinked(r: THREE.WebGLRenderer, materials: readonly THREE.Material[]): boolean {
  return programsLinkedStatus(r, materials) === 'linked';
}

/** počká na všechny programy materiálů (vč. denní varianty přepsané v `currentProgram` při souběžném překladu) */
async function waitProgramsReady(r: THREE.WebGLRenderer, materials: readonly THREE.Material[], current: () => boolean): Promise<void> {
  const gl = r.getContext();
  const deadline = Date.now() + 30_000;
  while (current() && !gl.isContextLost() && Date.now() < deadline) {
    if (materialPrograms(r, materials).every((p) => typeof p.isReady !== 'function' || p.isReady())) return;
    await new Promise<void>((done) => setTimeout(done, 10));
  }
}

/** přeloží denní i noční program materiálů, zůstanou v mezipaměti vykreslovače; rozliší selhání od nevyřešeného čekání */
export async function prepareUltraStatus(geometry: THREE.BufferGeometry | undefined, materials: THREE.Material[], node: THREE.Object3D | null,
  make: (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Object3D = (g, m) => new THREE.Mesh(g, m),
  current = () => true): Promise<LinkStatus> {
  const r = ultraRenderer.current;
  let scene = node;
  while (scene?.parent) scene = scene.parent;
  if (!r || !geometry || !(scene instanceof THREE.Scene)) return 'linked';
  const probe = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  for (const m of materials) { const o = make(geometry, m); o.receiveShadow = true; probe.add(o); }
  // materiál bez noční varianty má den i noc v jednom programu
  const defines = (m: THREE.Material) => (m as unknown as { defines?: Record<string, string> }).defines ?? {}, varied = materials.filter((m) => 'NIGHT_VARIANT' in defines(m));
  const jobs: Promise<unknown>[] = [];
  for (let i = 0; i < (varied.length ? 2 : 1); i++) {
    // druhá varianta (den ↔ noc) a zpět
    jobs.push(r.compileAsync(probe, camera, scene).catch(() => {}));
    for (const m of varied) {
      const d = defines(m);
      if ('NIGHT_ON' in d) delete d.NIGHT_ON; else d.NIGHT_ON = '';
      m.needsUpdate = true;
    }
  }
  await Promise.all(jobs);
  await waitProgramsReady(r, materials, current);
  return current() ? programsLinkedStatus(r, materials) : 'pending';
}

/** přeloží denní i noční program materiálů, zůstanou v mezipaměti vykreslovače; vrací, jestli jsou jistě připravené */
export async function prepareUltra(geometry: THREE.BufferGeometry | undefined, materials: THREE.Material[], node: THREE.Object3D | null,
  make: (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Object3D = (g, m) => new THREE.Mesh(g, m),
  current = () => true): Promise<boolean> {
  return (await prepareUltraStatus(geometry, materials, node, make, current)) === 'linked';
}
