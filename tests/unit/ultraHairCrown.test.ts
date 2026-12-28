import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect } from 'vitest';
import { bodyOf, edgedHair, looseHair } from '../../src/people/ultra/ultraAssets';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { preparedTest } from '../lib/preparedTest';

/** vrcholů jedné stužky: plná a zjednodušená podoba */
const RIBBON = { ultra: 16, light: 10 } as const;
const CASES = [['ultra', 'woman'], ['ultra', 'woman-bob'], ['ultra', 'senior-woman'], ['ultra', 'girl'], ['light', 'woman']] as const;

for (const [kind, id] of CASES) preparedTest(`volné vlásky se nevznášejí nad temenem: ${kind} ${id}`, kind === 'light' ? 2 : 3, async function* () {
  const file = new Uint8Array(readFileSync(`public/people-${kind}/${id}.glb`)).buffer;
  await setImmediate();
  const body = bodyOf(await new GLTFLoader().parseAsync(file, '')), eye = body.bones[ultraBone('L_EYE')], skin = body.parts.get('skin')!;
  // culík jen v plné podobě: zjednodušený vlásky nemá
  for (const style of kind === 'light' ? ['bob', 'long'] : ['bob', 'long', 'ponytail']) {
    yield;
    const part = body.parts.get(`hair-${style}`)!, key = kind === 'light' ? `light:${id}` : id;
    const g = style === 'ponytail' ? edgedHair(key, `hair-${style}`, part, 0, eye, skin, eye[1] - 0.1) : looseHair(key, `hair-${style}`, part, 0, skin, eye, eye[1] - 0.1);
    const p = g.getAttribute('position'), base = part.geometry.getAttribute('position').count, per = RIBBON[kind], head = new THREE.Vector3(0, eye[1] + 0.02, eye[2] - 0.08);
    expect((p.count - base) % per).toBe(0);
    // vlásků zůstává dost, ať obrys není hladký jako přilba; zjednodušenému `long` ubyly stužky s prameny užšími
    // než 6 mm, které model záměrně vypouští (tools/people-light, `loose`)
    expect((p.count - base) / per, `${style}: stužek`).toBeGreaterThanOrEqual(kind === 'light' ? style === 'long' ? 7 : 8 : 30);
    const hair = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', p).setIndex(Array.from(g.getIndex()!.array).filter((_, k, all) => all[k - k % 3] < base)), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    let top = -Infinity, high = 0, crown = 0;
    for (const i of hair.geometry.getIndex()!.array) top = Math.max(top, p.getY(i));
    const ray = new THREE.Raycaster(), at = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = base; i < p.count; i += 2) {
      at.fromBufferAttribute(p, i).add(b.fromBufferAttribute(p, i + 1)).multiplyScalar(0.5);
      if (at.y < top - 0.03) continue;
      crown++;
      ray.set(head, b.subVectors(at, head).normalize());
      const hit = ray.intersectObject(hair).at(-1);
      if (hit) high = Math.max(high, at.distanceTo(head) - hit.distance);
    }
    // u dlouhých vlasů nesmí kontrola temene projít naprázdno
    if (style === 'long') expect(crown, `${style}: měřené úseky na temeni`).toBeGreaterThan(0);
    expect(high, `${style}: odstup na temeni (m)`).toBeLessThan(0.003);
  }
});
