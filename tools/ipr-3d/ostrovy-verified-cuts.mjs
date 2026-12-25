// Pouze offline pro IPRB. List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba 30286926 © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

const slot = 652;
const input = 'a9a5b1be68bc74225372e8f3782be01396522c8d9493f3e667526e68228f7224';
const output = '6c03c4b8c1f30d4a6d936a7521ed9f3fd74a0e84e6f254044b93c94a598a2de0';
const hash = faces => createHash('sha256').update(JSON.stringify(faces)).digest('hex');

// verified-roof-cuts pro jediného vlastníka s pokračováním: otisky celých
// ploch před dělením. borderRoofs a encodeTiles nadále ověřují originál.
// Bez IPRB se vydávají neupravené díly i pro kontrolní převod.
export function ostrovyVerifiedCuts(objects, borders) {
  const proof = borders.get(slot);
  if (!proof) return objects;
  const source = objects.find(o => o.slot === slot);
  assert(proof.owner === 't_-2_1.bin' && proof.neighbour === 't_-2_0.bin' &&
    proof.ipr === 86162 && source?.id === proof.ipr && source.sheet === '57-1' &&
    !source.invalid.length && proof.input === input && hash(source.faces) === input, 'Jiný vstup přesahu 652.');
  const faces = source.faces.slice();
  const skin = faces.map(f => f.points);
  assert(skin.every(t => cross(t)[1] < 0) && coverage(skin).overlap < 1e-8, 'Nečistý zdroj 652.');

  // PolygonZ 25994: při osazení se sjednocení tří oříznutých částí
  // neuzavře, začne-li od hřebene. Začít od řezu z = 500. Jen permutace
  // dvou celých trojúhelníků; beze změny úhlopříčky, vrcholů i kót.
  [faces[4], faces[5]] = [faces[5], faces[4]];
  assert.equal(hash(faces), output, 'Jiný výstup přesahu 652.');
  return objects.map(o => o === source ? { ...o, faces } : o);
}
