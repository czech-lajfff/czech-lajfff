// Kartičky u obrazů v galerii Anežského kláštera: název, autor, doba vzniku a původ reprodukce v jazyce hry.
import * as THREE from 'three';
import { onLanguageChange, t, type TKey } from '../../i18n';
import type { Painting } from './conventPanels';
import { TOMB, TOMB_PLATE } from '../conventPlan';
import { NOTE, noteSpots } from './roomConvent';

export interface ConventLabels { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; dispose(): void }

const KEY: Partial<Record<Painting, string>> = { 'passion-left': 'passionLeft', 'passion-right': 'passionRight' };
/** klíče názvu a autora s dobou vzniku */
export const labelKeys = (id: Painting): [TKey, TKey] => { const k = `anezh.work.${KEY[id] ?? id}`; return [k as TKey, `${k}.by` as TKey]; };

/** text rozdělený do řádků, které se vejdou do šířky `width` */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) { const last = lines.length - 1, joined = last < 0 ? word : `${lines[last]} ${word}`; if (last >= 0 && measure(joined) <= width) lines[last] = joined; else lines.push(word); }
  return lines;
}

const COLS = 3, CW = 336, CH = 224;

/** všechny kartičky jsou jedna geometrie s jedním atlasem; po změně jazyka se překreslí jen atlas */
export function conventLabels(): ConventLabels {
  const spots = noteSpots(), rows = Math.ceil(spots.length / COLS), canvas = document.createElement('canvas');
  canvas.width = COLS * CW; canvas.height = rows * CH;
  const ctx = canvas.getContext('2d')!, map = new THREE.CanvasTexture(canvas), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  spots.forEach(({ m }, i) => {
    const n = new THREE.Vector3().setFromMatrixColumn(m, 2), base = i * 4, c = i % COLS, r = Math.floor(i / COLS);
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(...new THREE.Vector3((x - 0.5) * NOTE.w, (y - 0.5) * NOTE.h, 0.0015).applyMatrix4(m).toArray()); nor.push(n.x, n.y, n.z); uv.push((c + x) / COLS, 1 - (r + 1 - y) / rows); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const draw = () => {
    ctx.fillStyle = '#efe9db'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.textBaseline = 'alphabetic';
    spots.forEach(({ id }, i) => {
      const x = (i % COLS) * CW + 22, [title, by] = labelKeys(id), width = CW - 44;
      let y = Math.floor(i / COLS) * CH + 46;
      for (const [key, font, color, step] of [[title, '600 27px Signika, sans-serif', '#26211b', 31], [by, '400 21px Signika, sans-serif', '#3d362d', 26], ['anezh.work.source', '400 15px Signika, sans-serif', '#6d6456', 18]] as [TKey, string, string, number][]) {
        ctx.font = font; ctx.fillStyle = color;
        for (const line of wrapText(t(key), width, (s) => ctx.measureText(s).width)) { ctx.fillText(line, x, y, width); y += step; }
        y += 5;
      }
    });
    map.needsUpdate = true;
  };
  draw();
  onLanguageChange.push(draw);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 }));
  mesh.name = 'ultra-room:labels';
  return { mesh, dispose: () => { const i = onLanguageChange.indexOf(draw); if (i >= 0) onLanguageChange.splice(i, 1); map.dispose(); mesh.material.dispose(); } };
}

/** nápis na náhrobku Václava I. podle skutečného znění, latinsky v obou jazycích; čte se od závěru k lodi */
export function tombLabel(): ConventLabels {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, { half, wide } = TOMB_PLATE;
  canvas.width = 1024; canvas.height = 128;
  ctx.fillStyle = '#8a5a46'; ctx.fillRect(0, 0, 1024, 128); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '500 52px Signika, sans-serif';
  // rytina: světlá spodní hrana pod tmavým písmem
  for (const [color, d] of [['#b98a70', 2], ['#160b07', 0]] as const) { ctx.fillStyle = color; ctx.fillText('VENCESLAUS I. REX BOHEMORUM IV. 1205–1253', 512, 66 + d, 980); }
  const map = new THREE.CanvasTexture(canvas), g = new THREE.PlaneGeometry(half * 2, wide * 2);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  // vodorovně podél osy z, horní okraj písma k ambitu (+x)
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(TOMB.x, 0.0125, TOMB.z));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.2 }));
  mesh.name = 'ultra-room:tomb';
  return { mesh, dispose: () => { map.dispose(); mesh.material.dispose(); } };
}
