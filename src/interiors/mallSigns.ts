import * as THREE from 'three';
import { getLanguage, t, type TKey } from '../i18n';

export interface MallSign { text: TKey; x: number; y: number; z: number; yaw: number; width: number }

/** Všechny nápisy v jednom atlasu a jedné geometrii; po změně jazyka se přepíše jen atlas. */
export function mallSigns(signs: MallSign[]) {
  const canvas = document.createElement('canvas'), row = 56;
  canvas.width = 512;
  canvas.height = row * signs.length;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const geo = new THREE.BufferGeometry();
  const points: number[] = [], uv: number[] = [];
  signs.forEach(({ x, y, z, yaw, width }, i) => {
    const v0 = 1 - ((i + 1) * row - 1) / canvas.height;
    const v1 = 1 - (i * row + 1) / canvas.height;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      const w = (u - .5) * width;
      points.push(x + Math.cos(yaw) * w, y + (v - .5) * width * row / canvas.width, z - Math.sin(yaw) * w);
      uv.push(u, v ? v1 : v0);
    }
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geo, material);
  let language: ReturnType<typeof getLanguage> | undefined;
  const update = () => {
    if (getLanguage() === language) return;
    language = getLanguage();
    ctx.fillStyle = '#242f36';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 32px sans-serif';
    ctx.fillStyle = '#fff6e2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    signs.forEach(({ text }, i) => ctx.fillText(t(text), canvas.width / 2, (i + .5) * row, canvas.width - 30));
    texture.needsUpdate = true;
  };
  update();
  return { mesh, update, dispose: () => { texture.dispose(); material.dispose(); } };
}
