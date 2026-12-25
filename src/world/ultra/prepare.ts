// Překlad shaderů Ultra předem: první snímek s novým materiálem by jinak hru na okamžik zastavil.
import * as THREE from 'three';

/** vykreslovač hry; nastaví ho Buildings.skipEmptyTileDraws */
export const ultraRenderer: { current: THREE.WebGLRenderer | null } = { current: null };

/** sestavily se všechny programy materiálů? Slabší karta podrobný shader neunese (uniformy, textury) a plocha by zčernala */
export function programsLinked(r: THREE.WebGLRenderer, materials: readonly THREE.Material[]): boolean {
  const gl = r.getContext();
  if (gl.isContextLost()) return true; // o ztrátu kontextu se stará Game, karta za ni nemůže
  return materials.every((m) => [...((r.properties.get(m) as { programs?: Map<string, { program: WebGLProgram }> }).programs?.values() ?? [])]
    .every((p) => gl.getProgramParameter(p.program, gl.LINK_STATUS) !== false));
}

/** přeloží denní i noční program materiálů, zůstanou v mezipaměti vykreslovače; vrací, jestli je karta unese */
export async function prepareUltra(geometry: THREE.BufferGeometry | undefined, materials: THREE.Material[], node: THREE.Object3D | null,
  make: (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Object3D = (g, m) => new THREE.Mesh(g, m)): Promise<boolean> {
  const r = ultraRenderer.current;
  let scene = node;
  while (scene?.parent) scene = scene.parent;
  if (!r || !geometry || !(scene instanceof THREE.Scene)) return true;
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
  return programsLinked(r, materials);
}
