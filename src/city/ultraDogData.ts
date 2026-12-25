// Sítě podrobných psů z `public/people-ultra/dogs.bin` (`tools/dogs/build-dogs.ts`): tělo, dvě slupky srsti a k nim oči,
// čenich a obojek v jedné geometrii na typ psa.
import * as THREE from 'three';
import { DOG_BONES, DOG_TYPES, dogForm, type DogForm, type DogType } from './dogRig';

interface Part { n: number; tris: number; position: number; normal: number; flow: number; skinIndex: number; skinWeight: number; look: number; index: number }
interface Head { type: DogType; min: number[]; max: number[]; base: Part; shell: Part }
export interface DogData { geometry: THREE.BufferGeometry; form: DogForm }

/** `aShell`: 0 = kůže, 0,5 a 1 = slupky srsti, dál celé díly */
export const DOG_PART = { EYE: 2, NOSE: 3, COLLAR: 4, METAL: 5 } as const;
const HEAD = DOG_BONES.indexOf('head'), NECK = DOG_BONES.indexOf('neck');

/** oči, čenich, obojek s kroužkem */
function extras(f: DogForm): { g: THREE.BufferGeometry; bone: number; part: number }[] {
  const ball = (at: readonly number[], r: readonly number[], w: number, h: number) => new THREE.SphereGeometry(1, w, h).scale(r[0], r[1], r[2]).translate(at[0], at[1], at[2]);
  const { eye, nose, collar } = f, e = [eye.r, eye.r, eye.r], tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...collar.dir).normalize());
  const thick = 0.006 + collar.r[1] * 0.03, ring = new THREE.TorusGeometry(1, thick / collar.r[1], 5, 18).scale(collar.r[0] + 0.002, collar.r[1] + 0.002, collar.r[1] * 1.7).applyQuaternion(tilt).translate(...collar.at);
  const top = new THREE.Vector3(0, collar.r[1] + thick, 0).applyQuaternion(tilt).add(new THREE.Vector3(...collar.at)), loop = new THREE.TorusGeometry(0.007 + thick * 0.4, 0.0018, 4, 8).rotateY(Math.PI / 2).translate(top.x, top.y + 0.004, top.z);
  return [{ g: ball(eye.at, e, 8, 6), bone: HEAD, part: DOG_PART.EYE }, { g: ball([-eye.at[0], eye.at[1], eye.at[2]], e, 8, 6), bone: HEAD, part: DOG_PART.EYE }, { g: ball(nose.at, nose.r, 8, 6), bone: HEAD, part: DOG_PART.NOSE }, { g: ring, bone: NECK, part: DOG_PART.COLLAR }, { g: loop, bone: NECK, part: DOG_PART.METAL }];
}

export function parseDogs(file: ArrayBuffer): Record<DogType, DogData> {
  const size = new DataView(file).getUint32(0, true), heads = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Head[], start = 4 + size;
  if (heads.length !== DOG_TYPES.length) throw new Error('Data psů neodpovídají verzi hry');
  return Object.fromEntries(heads.map((h) => {
    const form = dogForm(h.type), more = extras(form), parts = [{ p: h.base, shell: 0 }, { p: h.shell, shell: 0.5 }, { p: h.shell, shell: 1 }];
    const n = parts.reduce((a, b) => a + b.p.n, 0) + more.reduce((a, b) => a + b.g.getAttribute('position').count, 0), tris = parts.reduce((a, b) => a + b.p.tris, 0) + more.reduce((a, b) => a + b.g.getIndex()!.count / 3, 0);
    const position = new Float32Array(n * 3), normal = new Int8Array(n * 3), flow = new Int8Array(n * 3), skinIndex = new Uint8Array(n * 4), skinWeight = new Uint8Array(n * 4), look = new Uint8Array(n * 4), shell = new Float32Array(n), index = new Uint16Array(tris * 3);
    let v = 0, i = 0;
    for (const { p, shell: s } of parts) {
      const q = new Uint16Array(file, start + p.position, p.n * 3);
      for (let k = 0; k < q.length; k++) position[v * 3 + k] = h.min[k % 3] + (q[k] / 65535) * (h.max[k % 3] - h.min[k % 3]);
      normal.set(new Int8Array(file, start + p.normal, p.n * 3), v * 3); flow.set(new Int8Array(file, start + p.flow, p.n * 3), v * 3);
      skinIndex.set(new Uint8Array(file, start + p.skinIndex, p.n * 4), v * 4); skinWeight.set(new Uint8Array(file, start + p.skinWeight, p.n * 4), v * 4);
      look.set(new Uint8Array(file, start + p.look, p.n * 4), v * 4); shell.fill(s, v, v + p.n);
      const ix = new Uint16Array(file, start + p.index, p.tris * 3); for (const w of ix) index[i++] = w + v;
      v += p.n;
    }
    for (const { g, bone, part } of more) {
      const a = g.getAttribute('position'), b = g.getAttribute('normal'), ix = g.getIndex()!;
      for (let k = 0; k < ix.count; k++) index[i++] = ix.getX(k) + v;
      for (let k = 0; k < a.count; k++, v++) {
        position.set([a.getX(k), a.getY(k), a.getZ(k)], v * 3); normal.set([b.getX(k) * 127, b.getY(k) * 127, b.getZ(k) * 127], v * 3);
        skinIndex[v * 4] = bone; skinWeight[v * 4] = 255; look[v * 4 + 1] = 255; shell[v] = part;
      }
      g.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)).setAttribute('normal', new THREE.BufferAttribute(normal, 3, true)).setAttribute('aFlow', new THREE.BufferAttribute(flow, 3, true))
      .setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4)).setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4, true)).setAttribute('aLook', new THREE.BufferAttribute(look, 4, true)).setAttribute('aShell', new THREE.BufferAttribute(shell, 1)).setIndex(new THREE.BufferAttribute(index, 1));
    return [h.type, { geometry, form }];
  })) as Record<DogType, DogData>;
}
