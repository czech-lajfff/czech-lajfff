// Číslice startovního čísla: jedna společná textura 0–9, každý běžec má v uniformech jen své číslo. Bez značky pořadatele.
import * as THREE from 'three';
import { BIB_HALF, bibDigits } from '../bib';

export interface BibCut { number: number; /** výška ramene (m) */ shoulder: number; k: number }

const CELL = [64, 128] as const, PLACES = 5;
let digits: THREE.Texture | null = null;
function digitTexture(): THREE.Texture {
  if (digits) return digits;
  if (typeof document === 'undefined') return digits = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const el = document.createElement('canvas');
  el.width = CELL[0] * 10; el.height = CELL[1];
  const c = el.getContext('2d')!;
  c.fillStyle = '#fff'; c.fillRect(0, 0, el.width, el.height);
  c.fillStyle = '#000'; c.font = `bold ${CELL[1] * 1.1}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  // okraj buňky zůstane bílý, aby se v mipmapách sousední číslice neslily
  for (let i = 0; i < 10; i++) c.fillText(String(i), (i + 0.5) * CELL[0], CELL[1] * 0.9, CELL[0] * 0.8);
  digits = new THREE.CanvasTexture(el);
  digits.anisotropy = 4;
  digits.userData.shared = true;
  return digits;
}

export function bibUniforms(b: BibCut): Record<string, THREE.IUniform> {
  const list = bibDigits(b.number);
  return {
    uBibTex: { value: digitTexture() },
    uBibAt: { value: new THREE.Vector4(b.shoulder - 0.25 * b.k, BIB_HALF[0], BIB_HALF[1], list.length) },
    uBibNo: { value: Array.from({ length: PLACES }, (_, i) => list[i] ?? 0) },
  };
}

export const BIB_PARS = `\nuniform sampler2D uBibTex;\nuniform vec4 uBibAt;\nuniform float uBibNo[${PLACES}];`;
/** `across`: vodorovná souřadnice látky; u zapnuté bundy až po stažení předních dílů k zipu */
export const bibColor = (across: string): string => `{
    vec2 bq = vec2(${across}, vRest.y - uBibAt.x) / uBibAt.yz, bw = max(fwidth(bq), vec2(1e-4)), bd = 1.0 - abs(bq);
    float sheet = smoothstep(0.0, bw.x, bd.x) * smoothstep(0.0, bw.y, bd.y) * step(0.0, vRest.z) * step(vSleeve, 0.5);
    // číslice 3,6 × 9 cm vedle sebe uprostřed; derivace mimo větvení, jinak by na hranách buněk probleskly mipmapy
    vec2 cell = vec2(bq.x / 0.36 + 0.5 * uBibAt.w, bq.y / 1.15 + 0.5), gx = dFdx(cell) * vec2(0.1, 1.0), gy = dFdy(cell) * vec2(0.1, 1.0);
    float ink = 0.0;
    if (cell.x > 0.0 && cell.x < uBibAt.w && cell.y > 0.0 && cell.y < 1.0) {
      int at = int(cell.x);
      ink = 1.0 - textureGrad(uBibTex, vec2((uBibNo[at] + fract(cell.x)) * 0.1, cell.y), gx, gy).r;
    }
    base = mix(base, mix(vec3(0.84), vec3(0.015), ink), sheet);
    dl = mix(dl, 1.0, 0.85 * sheet);
  }`;
