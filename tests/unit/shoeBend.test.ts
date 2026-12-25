// Bota v Ultra při odrazu: ohnutá špička nesmí stáhnout lem boty ani nohavici, jinak před nohou zeje díra.
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { bodyOf } from '../../src/people/ultra/ultraAssets';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE } from '../../src/player/avatarPose';

it.each(BODIES.map((b) => b.id))('%s: prsty hýbou jen špičkou boty, pata drží s chodidlem a lem s holení', async (id) => {
  const file = readFileSync(`public/people-ultra/${id}.glb`), body = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, ''));
  const toes = [ultraBone('L_TOES'), ultraBone('R_TOES')], shins: number[] = [BONE.L_SHIN, BONE.R_SHIN], ankle = body.bones[BONE.L_FOOT][1], ball = body.bones[toes[0]][2], k = body.bones[BONE.L_THIGH][1] / 0.93;
  const share = (g: { getAttribute(n: string): any }, i: number, bones: number[]) => { let w = 0; for (let c = 0; c < 4; c++) if (bones.includes(g.getAttribute('skinIndex').getComponent(i, c))) w += g.getAttribute('skinWeight').getComponent(i, c); return w; };
  const shoes = body.parts.get('shoes')!.geometry, p = shoes.getAttribute('position');
  let tip = 0, collar = 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i), w = shoes.getAttribute('skinWeight');
    expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 6);
    if (z < ball - 0.023 * k || y > ankle + 0.05 * k) expect(share(shoes, i, toes)).toBe(0);
    if (z > ball + 0.023 * k && y < ankle - 0.03 * k) { tip++; expect(share(shoes, i, toes)).toBe(1); }
    if (y < ankle - 0.03 * k) expect(share(shoes, i, shins)).toBe(0);
    if (y > ankle + 0.05 * k) { collar++; expect(share(shoes, i, shins)).toBe(1); }
  }
  expect(tip).toBeGreaterThan(50); expect(collar).toBeGreaterThan(20);
  const jeans = body.parts.get('jeans')!.geometry;
  for (let i = 0; i < jeans.getAttribute('position').count; i++) expect(share(jeans, i, toes)).toBe(0);
});
