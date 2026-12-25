// Kresba srsti: podíl tmavé (sedlo, skvrny, maska) a světlé barvy (náprsenka, břicho, nohy) ve vrcholu.
import type { DogType } from '../../src/city/dogRig';
import type { Shape } from './shapes';

const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export function coatZones(type: DogType, s: Shape, x: number, y: number, z: number): [number, number] {
  const [chest, pelvis, , head, tail] = s.bones, h = chest[1], top = Math.max(chest[1], pelvis[1]);
  const L = chest[2] - pelvis[2], u = (z - pelvis[2]) / L, onHead = step(head[2] - h * 0.02, head[2] + h * 0.1, z) * step(head[1] - h * 0.32, head[1] - h * 0.12, y);
  const muzzle = step(s.eye.at[2] + h * 0.04, s.nose.at[2] - h * 0.02, z), under = 1 - step(h * 0.62, h * 0.86, y), leg = 1 - step(h * 0.42, h * 0.72, y);
  const back = step(top * 0.98, top * 1.16, y) * (1 - onHead), isTail = 1 - step(tail[2] - h * 0.02, tail[2] + h * 0.05, z), wave = Math.sin(z * 19 / h + Math.abs(x) * 9 / h) * 0.05 * h;
  const blob = (cx: number, cu: number, cy: number, r: number) => 1 - step(r * 0.8, r, Math.hypot((x - cx * h), (z - (pelvis[2] + cu * L)), (y - cy * h) * 0.85) + wave * 0.5);
  switch (type) {
    case 'terrier': return [Math.max(back * 0.85, isTail * 0.4), Math.max(leg * 0.7, onHead * 0.55)];
    case 'dachshund': return [back * 0.6, Math.max(muzzle * step(-s.nose.at[1], -s.nose.at[1] * 0.9, -y), (1 - step(h * 0.2, h * 0.38, y)), onHead * 0.12)];
    // strakatý: skvrny na boku, zádi a přes oči, lysina uprostřed čela zůstává
    case 'mutt': return [Math.max(blob(0.3, 0.55, 1.05, 0.42 * h), blob(-0.25, 0.1, 1.1, 0.4 * h), blob(-0.32, 0.95, 0.9, 0.24 * h), onHead * (1 - muzzle) * step(0.05 * h, 0.09 * h, Math.abs(x) + wave * 0.2), isTail * (1 - step(tail[1] + h * 0.1, tail[1] + h * 0.22, y))), Math.max(leg * 0.9, muzzle * 0.8, (1 - onHead) * step(chest[2] + h * 0.18, chest[2] + h * 0.34, z) * under)];
    case 'retriever': return [Math.max(back * 0.35, onHead * step(h * 0.1, h * 0.13, Math.abs(x)) * 0.8), Math.max(under * 0.55, isTail * step(-tail[1] + h * 0.03, -tail[1] + h * 0.12, -y) * 0.8)];
    case 'shepherd': return [Math.max(step(top * 0.86, top * 0.98, y + wave) * step(-0.75, -0.25, u) * (1 - onHead) * (1 - step(1.35, 1.7, u) * 0.75), muzzle * 0.92, onHead * step(s.eye.at[1] + h * 0.1, s.eye.at[1] + h * 0.16, y) * 0.55, isTail * 0.75 * step(h * 0.55, h * 0.8, y)), Math.max(leg * 0.65, under * step(1.0, 1.3, u) * 0.6)];
  }
}
