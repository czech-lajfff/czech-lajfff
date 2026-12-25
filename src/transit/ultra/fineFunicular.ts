// Přepíná vůz lanovky mezi běžným a podrobným modelem Ultra (`vehicles/ultra/funicular.ts`): podvozek, okna, dveře a světla
// zůstávají na stejných uzlech, mění se jen jejich geometrie a materiál; skříň a svítidla jsou navíc.
import * as THREE from 'three';
import { applyLampLight } from '../../world/lampLight';
import { funicularBody, funicularGlass, funicularLamps, funicularLeaf, funicularUnder } from '../../vehicles/ultra/funicular';
import { cabinLight, vcMat } from '../models';

interface Kit {
  body: THREE.BufferGeometry; under: THREE.BufferGeometry; glass: THREE.BufferGeometry; lamps: THREE.BufferGeometry; head: THREE.BufferGeometry;
  leaves: { frame: THREE.BufferGeometry; glass: THREE.BufferGeometry }[]; paint: THREE.Material; pane: THREE.Material; lit: THREE.Material;
}
let kit: Kit | null = null;

/** lak a vnitřek jedním materiálem: `aRoom` = plochy osvětlené stropními svítidly */
function paintMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05 });
  m.name = 'funicular-ultra';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCabin = cabinLight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRoom; varying float vRoom;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom = aRoom * (0.72 + 0.28 * abs(normal.y));');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCabin; varying float vRoom;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.93, 0.8) * vRoom * (0.05 + 0.5 * uCabin);');
  };
  m.customProgramCacheKey = () => 'funicular-ultra';
  applyLampLight(m, 'object');
  return m;
}

function makeKit(): Kit {
  const leaves = [funicularLeaf(-1), funicularLeaf(1)];
  const lit = new THREE.MeshBasicMaterial({ color: '#fff3dc' });
  // svítilna: kruhová čočka na stejném místě jako hranatá u běžného vozu
  const head = new THREE.CylinderGeometry(0.075, 0.075, 0.03, 28).rotateX(Math.PI / 2);
  return { body: funicularBody(), under: funicularUnder(), glass: funicularGlass(), lamps: funicularLamps(), head, leaves, paint: paintMaterial(), lit,
    pane: new THREE.MeshStandardMaterial({ color: '#0c1416', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false }) };
}

interface Plain { mesh: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; fine: THREE.BufferGeometry; paint: THREE.Material | null }

/** postaví díly předem (při načítání Ultra), aby první přiblížení k lanovce neseklo snímek */
export const prepareFunicular = (): void => { kit ??= makeKit(); };

/** Zapne nebo vypne podrobný vůz; vrací, jestli se kreslí. Geometrie se postaví jednou a sdílí ji oba vozy. */
export function showFineFunicular(node: THREE.Object3D, on: boolean): boolean {
  if (!!node.userData.fineFunicular === on) return on;
  node.userData.fineFunicular = on;
  const k = kit ??= makeKit();
  let swap = node.userData.funicularSwap as { plain: Plain[]; extra: THREE.Object3D[] } | undefined;
  if (!swap) {
    const plain: Plain[] = [], extra: THREE.Object3D[] = [];
    const add = (mesh: THREE.Mesh, fine: THREE.BufferGeometry, paint: THREE.Material | null) => plain.push({ mesh, geometry: mesh.geometry, material: mesh.material, fine, paint });
    add(node.getObjectByName('funicular-windows') as THREE.Mesh, k.glass, k.pane);
    add(node.getObjectByName('funicular-chassis') as THREE.Mesh, k.under, vcMat);
    (node.userData.funicularDoors as THREE.Mesh[]).forEach((door, i) => {
      add(door, k.leaves[i].frame, k.paint);
      const glass = new THREE.Mesh(k.leaves[i].glass, k.pane);
      glass.renderOrder = 1; door.add(glass); extra.push(glass);
    });
    for (const lamps of node.userData.funicularLights as THREE.Mesh[]) add(lamps, k.head, null);
    const body = new THREE.Mesh(k.body, k.paint), strips = new THREE.Mesh(k.lamps, k.lit);
    body.name = 'funicular-ultra-body'; body.castShadow = body.receiveShadow = true;
    node.add(body, strips); extra.push(body, strips);
    node.userData.funicularSwap = swap = { plain, extra };
  }
  for (const p of swap.plain) {
    p.mesh.geometry = on ? p.fine : p.geometry;
    // čelní a koncová světla mění materiál podle směru jízdy, ten se nepřepíná
    if (p.paint) p.mesh.material = on ? p.paint : p.material;
  }
  for (const e of swap.extra) e.visible = on;
  return on;
}
