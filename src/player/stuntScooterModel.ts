import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';

/** Osa řízení před stupátkem; kolem ní se točí řídítka i stupátko. */
export const STEM_Z = 0.33;
/** Výška stupátka a řídítek nad zemí. */
export const DECK_Y = 0.095;
export const BAR_Y = 0.92;

export interface StuntScooter { root: T.Group; deck: T.Mesh; bars: T.Mesh }

function merged(parts: [T.BufferGeometry, number][], mat: T.Material): T.Mesh {
  for (const [geo, color] of parts) {
    const c = new T.Color(color), n = geo.attributes.position.count, rgb = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) c.toArray(rgb, 3 * i);
    geo.setAttribute('color', new T.BufferAttribute(rgb, 3));
  }
  const mesh = new T.Mesh(mergeGeometries(parts.map(p => p[0])), mat);
  mesh.castShadow = true;
  return mesh;
}

/** Pevná freestyle koloběžka bez motoru: stupátko a řídítka s předním kolem, dva meshe s počátkem v ose řízení. */
export function stuntScooterModel(): StuntScooter {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  applyLampLight(mat, 'object');
  const wheel = (z: number): [T.BufferGeometry, number][] => [
    [new T.CylinderGeometry(0.055, 0.055, 0.024, 18).rotateZ(Math.PI / 2).translate(0, 0.055, z), 0x1b1b1e],
    [new T.CylinderGeometry(0.034, 0.034, 0.027, 12).rotateZ(Math.PI / 2).translate(0, 0.055, z), 0x9aa4ac],
  ];
  const deck = merged([
    [new T.BoxGeometry(0.12, 0.024, 0.5).translate(0, DECK_Y - 0.014, -0.33), 0x2c6f8f],
    [new T.BoxGeometry(0.116, 0.003, 0.48).translate(0, DECK_Y, -0.33), 0x29292c],
    [new T.BoxGeometry(0.035, 0.035, 0.17).rotateX(-0.75).translate(0, DECK_Y + 0.045, -0.045), 0x2c6f8f],
    [new T.BoxGeometry(0.05, 0.006, 0.12).rotateX(0.35).translate(0, 0.118, -0.62), 0x9aa4ac],
    ...wheel(-0.62),
  ], mat);
  const bars = merged([
    [new T.CylinderGeometry(0.017, 0.017, BAR_Y - 0.12, 12).translate(0, (BAR_Y + 0.12) / 2, 0), 0xb8c0c6],
    [new T.CylinderGeometry(0.026, 0.026, 0.09, 12).translate(0, 0.21, 0), 0x29292c],
    [new T.CylinderGeometry(0.015, 0.015, 0.4, 12).rotateZ(Math.PI / 2).translate(0, BAR_Y, 0), 0xb8c0c6],
    ...[-1, 1].map((s): [T.BufferGeometry, number] => [new T.CylinderGeometry(0.02, 0.02, 0.13, 12).rotateZ(Math.PI / 2).translate(s * 0.21, BAR_Y, 0), 0x1b1b1e]),
    ...[-1, 1].map((s): [T.BufferGeometry, number] => [new T.BoxGeometry(0.008, 0.12, 0.03).translate(s * 0.022, 0.1, 0), 0x9aa4ac]),
    ...wheel(0),
  ], mat);
  const root = new T.Group();
  root.name = 'stunt-scooter';
  deck.position.z = bars.position.z = STEM_Z;
  root.add(deck, bars);
  return { root, deck, bars };
}
