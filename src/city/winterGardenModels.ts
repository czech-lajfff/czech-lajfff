import { coloredBox, mergeColored, orientedBox } from '../transit/models';
import type { MergeMesh } from './StreetFurniture';
import type { WinterGardenLayout } from './winterGardenCalendar';

type Parts = Parameters<typeof mergeColored>[0];
const WOOD = '#4c3629', WIRE = '#334136', PINK = '#f794bb', GOLD = '#ffe39d';

export const WINTER_TENT_FOOT = [2.05, 1.65, 2.15] as const;
export const WINTER_KIOSK_FOOT = [1.65, 1.03, 2.58] as const;

/** Stylizovaný prověšený řetěz bez nových světelných zdrojů, ve stejné dávce jako stavba. */
function stringLights(g: Parts, half: number, y: number, z: number, color: string): void {
  const n = 8;
  const height = (u: number) => y - 0.23 * (1 - u * u);
  for (let i = 0; i < n; i++) {
    const a = i * 2 / n - 1, b = a + 2 / n;
    const dx = (b - a) * half, dy = height(b) - height(a);
    coloredBox(g, Math.hypot(dx, dy), 0.026, 0.024, (a + b) * half / 2, (height(a) + height(b)) / 2, z, WIRE);
    const box = g[g.length - 1], x = (a + b) * half / 2, cy = (height(a) + height(b)) / 2;
    box.translate(-x, -cy, 0).rotateZ(Math.atan2(dy, dx)).translate(x, cy, 0);
    coloredBox(g, 0.082, 0.105, 0.08, x, height((a + b) / 2) - 0.046, z, i % 2 ? color : GOLD);
  }
}

/** Tři plné strany stanu; vpředu zůstává široký průchod. */
export function winterGardenModel(layout: WinterGardenLayout): MergeMesh {
  const g: Parts = [];
  if (layout === 'kiosk') {
    const [x, z] = WINTER_KIOSK_FOOT;
    coloredBox(g, 3.3, 1.04, 2.06, 0, 0.49, 0, WOOD);
    coloredBox(g, 3.65, 0.16, 2.57, 0, 2.50, 0, '#34453b');
    coloredBox(g, 3.3, 1.46, 0.09, 0, 1.70, -z, WOOD);
    for (const a of [-x + 0.07, x - 0.07]) {
      coloredBox(g, 0.14, 1.46, 2.06, a, 1.70, 0, WOOD);
    }
    coloredBox(g, 3.36, 0.10, 0.44, 0, 1.04, z, '#b48b57');
    for (let i = -7; i <= 7; i++) coloredBox(g, 0.06, 0.95, 0.035, i * 0.22, 0.49, z, '#795c45');
    coloredBox(g, 3.44, 0.19, 0.11, 0, 2.33, 1.20, '#402f28');
    stringLights(g, 1.57, 2.28, 1.28, '#fff3d4');
    // Malý věnec na čele pultu, bez nové kolize.
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      const bx = 0.25 * Math.cos(a), by = 0.64 + 0.25 * Math.sin(a);
      coloredBox(g, 0.17, 0.10, 0.08, bx, by, z + 0.04, i % 2 ? '#2e5636' : '#244b30');
      g[g.length - 1].translate(-bx, -by, 0).rotateZ(a + Math.PI / 2).translate(bx, by, 0);
    }
    coloredBox(g, 0.19, 0.09, 0.09, 0, 0.85, z + 0.08, '#b33f35');
  } else if (layout === 'tent') {
    const [x, z] = WINTER_TENT_FOOT;
    const side = Math.hypot(z + 0.12, 0.58);
    for (const sign of [-1, 1]) {
      orientedBox(g, 0, 2.45, sign * (z + 0.12) / 2, 0, 2 * x + 0.24, 0.065, side, '#f2d4d8', sign * Math.atan2(0.58, z + 0.12));
      coloredBox(g, 0.09, 2.16, 2 * z, sign * x, 1.06, 0, '#d390a6');
      coloredBox(g, 0.12, 2.22, 0.12, sign * x, 1.08, z, '#8a555f');
    }
    coloredBox(g, 2 * x, 2.16, 0.09, 0, 1.06, -z, '#bc728f');
    coloredBox(g, 2 * x, 0.22, 0.12, 0, 2.10, z, '#bd698a');
    stringLights(g, x - 0.1, 2.08, z + 0.08, PINK);
  } else {
    // Venkovní výzdoba, bez tvrzení, že je zde v tomto termínu vytápěný stan.
    for (const x of [-1.6, 1.6]) coloredBox(g, 0.10, 2.38, 0.10, x, 1.16, 0, '#805269');
    stringLights(g, 1.6, 2.30, 0, PINK);
  }
  const geo = mergeColored(g);
  const pos = geo.attributes.position.array as Float32Array, nrm = geo.attributes.normal.array as Float32Array, col = geo.attributes.color.array as Float32Array;
  geo.dispose();
  return { pos, nrm, col, verts: pos.length / 3 };
}
