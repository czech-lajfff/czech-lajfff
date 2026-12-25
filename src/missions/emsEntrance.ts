import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { onLanguageChange, t } from '../i18n';
import { applyLampLight } from '../world/lampLight';
import type { Entrance } from './emsSceneLogic';

const WIDTH = 2.6, HEIGHT = 2.4, SIGN = { w: 3.2, h: 0.62 };

/** Vchod příjmu: posuvné prosklené dveře, stříška a svítící nápis. Obecný, bez znaku a názvu nemocnice. */
export function makeEntrance(e: Entrance, ground: number): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z), n = g.attributes.position.count, c = new THREE.Color(hex);
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c.toArray()[i % 3]), 3));
    parts.push(g);
  };
  const frame = 0xb9c0c4;
  box(WIDTH, HEIGHT, 0.05, 0, HEIGHT / 2, 0.02, 0x7fa0a8);
  for (const x of [-WIDTH / 2, 0, WIDTH / 2]) box(0.08, HEIGHT, 0.12, x, HEIGHT / 2, 0.06, frame);
  box(WIDTH + 0.08, 0.12, 0.12, 0, HEIGHT, 0.06, frame);
  box(WIDTH, 0.14, 0.13, 0, 0.07, 0.06, frame);
  for (const x of [-0.14, 0.14]) box(0.03, 0.9, 0.05, x, 1.15, 0.14, 0x3a4145);
  box(WIDTH + 1, 0.1, 1.3, 0, HEIGHT + 0.22, 0.65, 0xdfe3e4);
  box(SIGN.w + 0.08, SIGN.h + 0.08, 0.1, 0, HEIGHT + 0.66, 0.1, 0x2b3236);
  const geometry = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
  applyLampLight(material, 'object');
  const door = new THREE.Mesh(geometry, material);
  door.castShadow = door.receiveShadow = true;

  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 100;
  const c = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const draw = () => {
    c.fillStyle = '#b3202a'; c.fillRect(0, 0, 512, 100);
    c.fillStyle = '#ffffff'; c.font = 'bold 70px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(t('ems.entrance'), 256, 54, 470);
    map.needsUpdate = true;
  };
  draw();
  onLanguageChange.push(draw);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(SIGN.w, SIGN.h), new THREE.MeshBasicMaterial({ map }));
  sign.position.set(0, HEIGHT + 0.66, 0.16);

  const group = new THREE.Group();
  group.name = 'ems-entrance';
  group.userData.stop = () => { const i = onLanguageChange.indexOf(draw); if (i >= 0) onLanguageChange.splice(i, 1); };
  group.add(door, sign);
  group.position.set(e.wall.x, ground, e.wall.z);
  group.rotation.y = e.heading;
  return group;
}

export function disposeEntrance(group: THREE.Group): void {
  group.userData.stop();
  group.removeFromParent();
  group.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const m = o.material as THREE.MeshBasicMaterial;
    m.map?.dispose(); m.dispose();
  });
}
