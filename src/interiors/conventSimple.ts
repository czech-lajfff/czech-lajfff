// Anežský klášter v nízké až vysoké úrovni: rajský dvůr a výbava kostela z několika ploch ve stejných barvách a na stejných místech jako v Ultra.
// Všechno patří do jedné sítě s architekturou kláštera, takže nepřibývá žádný draw call.
import * as THREE from 'three';
import { part } from '../attractions/common';
import { leafState } from '../world/seasons';
import { surfaceUniforms } from '../world/surfaceWeather';
import { RING, TREE } from './conventPlan';

/** půlky dvora k líci skla; `EAVE` = výška okapu */
const YARD = { x: 5.97, z: 5.82 }, EAVE = 8;
/** výška dlažby kostela, podle ní ji pozná shader */
const FLOOR = 0.024;
const PLASTER = '#ddd2bb', TIMBER = '#3a281d', BARK = '#5a4c40', TILES = ['#8a5443', '#7c4b3c'];

/** líc zdi s otvory oken, okénka patra, okap a střecha; v místních souřadnicích míří z do dvora */
function side(half: number, centers: readonly number[], open: number): THREE.BufferGeometry[] {
  // líc stojí 3 cm za sklem, o to je delší, aby se v rozích potkal se sousedním
  const end = half + 0.03, wall = new THREE.Shape([new THREE.Vector2(-end, 0.92), new THREE.Vector2(end, 0.92), new THREE.Vector2(end, EAVE), new THREE.Vector2(-end, EAVE)]);
  // obrys stejný jako lomený oblouk rámu okna v anezskyConvent.ts
  for (const u of centers) wall.holes.push(new THREE.Path().moveTo(u - open, 0.94).lineTo(u - open, 4.2).quadraticCurveTo(u - open * 0.19, 5.957, u, 6.11).quadraticCurveTo(u + open * 0.19, 5.957, u + open, 4.2).lineTo(u + open, 0.94));
  const out = [part(new THREE.ShapeGeometry(wall, 5), { color: PLASTER, pos: [0, 0, -0.03] }), part(new THREE.BoxGeometry(half * 2, 0.07, 0.1), { color: '#b7a07a', pos: [0, 6.36, 0] })];
  for (const u of centers) {
    out.push(part(new THREE.PlaneGeometry(0.7, 1.12), { color: '#b7a07a', pos: [u, 7.12, -0.015] }), part(new THREE.PlaneGeometry(0.42, 0.84), { color: '#1d1c1c', pos: [u, 7.12, 0] }));
  }
  out.push(part(new THREE.BoxGeometry(half * 2, 0.16, 0.5), { color: TIMBER, pos: [0, EAVE - 0.08, 0.22] }), part(new THREE.BoxGeometry(half * 2 - 1, 0.11, 0.12), { color: '#3b3834', pos: [0, EAVE - 0.02, 0.52] }));
  // řady tašek naznačuje střídání odstínu
  for (let r = 0; r < 8; r++) {
    const z = 0.5 - r * 0.53, y = EAVE + 0.02 + r * 0.477, a = half - z, c = a + 0.53, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-a, y, z, a, y, z, c, y + 0.477, z - 0.53, -c, y + 0.477, z - 0.53], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    out.push(part(g, { color: TILES[r % 2] }));
  }
  return out;
}

/** strom rozložený do šířky: větve se k špičce zužují a třikrát větví */
function tree(day: number): THREE.BufferGeometry[] {
  const season = leafState('ovocny', day), last = season.leaf > 0.6 ? 2 : 3; // drobné větvičky zakryje listí
  const out: THREE.BufferGeometry[] = [], tips: THREE.Vector3[] = [], up = new THREE.Vector3(0, 1, 0);
  const limb = (a: THREE.Vector3, dir: THREE.Vector3, length: number, r0: number, r1: number, sides: number): THREE.Vector3 => {
    const g = new THREE.CylinderGeometry(r1, r0, length, sides, 1, true).translate(0, length / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    out.push(part(g, { color: BARK, pos: [a.x, a.y, a.z] })); return a.clone().addScaledVector(dir, length);
  };
  // koncové poloměry navazují na začátek dalšího řádu
  const LEN = [1.35, 1.05, 0.8, 0.6], R = [0.12, 0.075, 0.042, 0.022, 0.007], SIDES = [6, 5, 4, 3], RISE = [0.62, 0.45, 0.5, 0.35];
  const grow = (from: THREE.Vector3, turn: number, order: number, rise: number) => {
    const tip = limb(from, new THREE.Vector3(Math.cos(turn), rise, Math.sin(turn)).normalize(), LEN[order], R[order], R[order + 1], SIDES[order]);
    if (order === 1) tips.push(tip);
    if (order < last) for (const e of [-1, 1]) grow(tip, turn + e * (0.5 + 0.06 * order) + 0.12 * Math.sin(turn * 5 + order), order + 1, RISE[order + 1] + 0.32 * Math.sin(turn * 3 + e * 1.7 + order));
  };
  const crotch = limb(new THREE.Vector3(TREE.x, 0, TREE.z), up, 0.8, 0.2, 0.15, 7);
  for (let i = 0; i < 5; i++) grow(crotch, i * Math.PI * 0.4 + 0.4, 0, RISE[0] + 0.16 * Math.sin(i * 2.4));
  grow(crotch, 2.1, 0, 2.6);
  if (season.leaf > 0.15) {
    const crown = `#${new THREE.Color().setRGB(...season.color).lerp(new THREE.Color().setRGB(...season.bloomColor), season.bloom * 0.6).getHexString()}`, size = Math.sqrt(season.leaf);
    for (const [i, p] of tips.entries()) out.push(part(new THREE.SphereGeometry((1.05 + 0.2 * Math.sin(i * 2.7)) * size, 9, 6).scale(1, 0.7, 1), { color: crown, pos: [p.x, p.y + 0.15, p.z] }));
  }
  return out;
}

/** díly dvora pro společnou síť; `day` je den v roce */
export function conventCourt(day: number): THREE.BufferGeometry[] {
  const out = tree(day);
  for (const [m, half, centers, open] of [
    [new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, YARD.z), YARD.x, [-4.1, 0, 4.1], 1.58], [new THREE.Matrix4().setPosition(0, 0, -YARD.z), YARD.x, [-4.1, 0, 4.1], 1.58],
    [new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(YARD.x, 0, 0), YARD.z, [-4, 0, 4], 1.63], [new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(-YARD.x, 0, 0), YARD.z, [-4, 0, 4], 1.63],
  ] as const) out.push(...side(half, centers, open).map((g) => g.applyMatrix4(m)));
  const { x, z, r, h } = RING;
  out.push(part(new THREE.LatheGeometry([[r + 0.04, 0], [r, h - 0.02], [r - 0.02, h], [r - 0.12, h], [r - 0.14, h - 0.14]].map(([u, v]) => new THREE.Vector2(u, v)), 20), { color: '#a9a498', pos: [x, 0, z] }),
    part(new THREE.CircleGeometry(r - 0.13, 16).rotateX(-Math.PI / 2), { color: '#4a3b2e', pos: [x, h - 0.13, z] }));
  return out;
}

/** kostel: stejný obrys, pole klenby a okna jako v ultra/roomConvent.ts */
export const CHURCH = { x0: -19.66, x1: -10.87, z: 13.53, bay: 5.412 }, CHURCH_WINDOW = { half: 0.72, foot: 3.2, spring: 8, rise: 1.5 };

/** lomený obrys s patou v `foot`, vrchol ve `spring + rise` */
const pointed = (half: number, foot: number, spring: number, rise: number) => new THREE.Shape().moveTo(-half, foot).lineTo(half, foot).lineTo(half, spring).quadraticCurveTo(half * 0.62, spring + rise * 0.72, 0, spring + rise).quadraticCurveTo(-half * 0.62, spring + rise * 0.72, -half, spring);

/** dlažba kostela (spáry a odstíny kreslí `conventMaterial`), mřížky podél dlouhých zdí, sedilia a výklenky v závěru */
export function conventChurch(): THREE.BufferGeometry[] {
  const { x0, x1, z } = CHURCH, mid = (x0 + x1) / 2, out = [part(new THREE.PlaneGeometry(x1 - x0, z * 2).rotateX(-Math.PI / 2), { color: '#8c5244', pos: [mid, FLOOR, 0] })];
  for (const [x, a, c] of [[x0 + 0.75, 1 - z, z - 1], [x1 - 0.75, 1 - z, -1.9], [x1 - 0.75, 1.9, z - 1]]) out.push(part(new THREE.PlaneGeometry(0.18, c - a).rotateX(-Math.PI / 2), { color: '#34312d', pos: [x, FLOOR + 0.004, (a + c) / 2] }));
  const niche = (m: THREE.Matrix4, half: number, foot: number, spring: number, rise: number, color: string) => {
    out.push(part(new THREE.ShapeGeometry(pointed(half + 0.06, foot - 0.06, spring, rise + 0.08), 4), { color: '#b7a582', pos: [0, 0, 0.012] }).applyMatrix4(m), part(new THREE.ShapeGeometry(pointed(half, foot, spring, rise), 4), { color, pos: [0, 0, 0.022] }).applyMatrix4(m));
  };
  for (const k of [-1, 0, 1]) niche(new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(x1, 0, -10.8 + k * 0.92), 0.43, 0.62, 1.95, 0.5, '#cfc3aa');
  for (const u of [-2.7, 0, 2.3, 2.85]) niche(new THREE.Matrix4().setPosition(mid + u, 0, -z), 0.2, 1.2, 1.6, 0.2, '#8f8268');
  return out;
}

let material: THREE.MeshStandardMaterial | null = null;
/** povrch architektury kláštera: spáry dlažby kostela a sníh; ten leží jen pod širým nebem, tedy na zemi, stromě a prstenci dvora a na střeše, pod okapem tenčí */
export function conventMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const mat = material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  mat.userData.shared = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCourt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCourt = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnowTop; varying vec3 vCourt;')
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vCourt.x < ${CHURCH.x1.toFixed(2)} && abs(vCourt.y - ${FLOOR}) < 0.0015) {
  // čtvercové dlaždice po 20 cm, z dálky spára splyne do průměru
  vec2 tile = (vCourt.xz - vec2(${CHURCH.x0.toFixed(2)}, ${(-CHURCH.z).toFixed(2)})) / 0.2, id = floor(tile), gap = 0.5 - abs(fract(tile) - 0.5), wide = fwidth(tile);
  float tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453), far = clamp(max(wide.x, wide.y) * 1.6 - 0.4, 0.0, 1.0);
  vec2 cut = (1.0 - smoothstep(vec2(0.015), vec2(0.015) + wide, gap)) * min(vec2(1.0), 0.03 / max(wide, vec2(0.0001)));
  diffuseColor.rgb *= mix(tone < 0.14 ? 0.66 : 0.8 + 0.28 * tone, 0.92, far) * (1.0 - 0.5 * max(cut.x, cut.y) * (1.0 - far));
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uSnowTop > 0.0) {
  float edge = min(${YARD.x} - abs(vCourt.x), ${YARD.z} - abs(vCourt.z)), roof = step(${(EAVE - 0.02).toFixed(2)}, vCourt.y) * step(abs(vCourt.x), 10.2) * step(abs(vCourt.z), 9.8);
  float open = max(roof, step(0.0, edge) * mix(0.45, 1.0, smoothstep(0.25, 0.7, edge)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.865, 0.91), uSnowTop * open * smoothstep(0.3, 0.62, dot(normal, viewMatrix[1].xyz)));
}`);
  };
  mat.customProgramCacheKey = () => 'convent-court-snow';
  return mat;
}
