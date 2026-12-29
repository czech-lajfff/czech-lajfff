import { atOnce } from '../../src/people/ultra/ultraPace';
import { pulledCapSteps } from '../../src/people/ultra/ultraBun';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { bodyOf, edgedHair, edgedHairSteps, looseHair, looseHairSteps } from '../../src/people/ultra/ultraAssets';
import { ultraBone } from '../../src/people/ultra/ultraRig';

it('účes se staví po částech a souběžná stavba skončí jednou sdílenou sítí', async () => {
  const body = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync('public/people-ultra/woman.glb')).buffer, ''));
  const eye = body.bones[ultraBone('L_EYE')], make = () => looseHairSteps('steps', 'hair-long', body.parts.get('hair-long')!, 0, body.parts.get('skin')!, eye, eye[1] - 0.1);
  const a = make(), b = make(), done: unknown[] = [];
  let parts = 0;
  for (const running = new Set([a, b]); running.size;) for (const g of running) {
    const r = g.next();
    if (r.done) { done.push(r.value); running.delete(g); } else if (g === a) parts++;
  }
  expect(parts).toBeGreaterThanOrEqual(4);
  expect(done[1]).toBe(done[0]);
  expect(looseHair('steps', 'hair-long', body.parts.get('hair-long')!, 0, body.parts.get('skin')!, eye, eye[1] - 0.1)).toBe(done[0]);
});

it('stažené vlasy se zveřejní až po dokončení a sdílejí hranici s kůží', async () => {
  const body = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync('public/people-ultra/woman.glb')).buffer, ''));
  const eye = body.bones[ultraBone('L_EYE')], hair = body.parts.get('hair-bun')!;
  const args = ['bun-steps', 'hair-bun', hair, 0, eye, body.parts.get('skin')!, eye[1] - 0.1] as const;
  const a = edgedHairSteps(...args), b = edgedHairSteps(...args);
  for (let i = 0; i < 4; i++) {
    expect(a.next()).toEqual({ done: false, value: undefined });
    expect(b.next()).toEqual({ done: false, value: undefined });
  }
  const done = atOnce(a);
  expect(done.getAttribute('aCap')).toBeDefined();
  expect(atOnce(b)).toBe(done);
  expect(edgedHair(...args)).toBe(done);
  const cached = pulledCapSteps(hair, eye).next();
  expect(cached.done).toBe(true);
  expect(atOnce(pulledCapSteps(hair, eye))).toBe(cached.value);
});
