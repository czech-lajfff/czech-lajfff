// Běžný model opěrného systému katedrály: pilíře s jehlany a šikmé oblouky. Zblízka s členěnými fiálami
// (cathedralPiers.ts), od LOD1 trojboké pilíře a oblouky (520), v dálce jen šikmé klíny (60). Obálka zůstává stejná.
import * as THREE from 'three';
import type { TowerKit } from '../towerModels';
import { BUTTRESS_CENTER, PIERS } from './cathedralPiers';
import type { P2 } from './castlePlan';

const STONE = '#6f685d';

export function cathedralButtresses(k: TowerKit): void {
  const pos: number[] = [];
  type V = readonly [number, number, number];
  const quad = (a: V, b: V, c: V, d: V) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (const { wall, inner, outer, choir } of PIERS) {
    const len = Math.hypot(outer[0] - wall[0], outer[1] - wall[1]), d: P2 = [(outer[0] - wall[0]) / len, (outer[1] - wall[1]) / len];
    /** bod podél opěráku: r od zdi ven, s vpravo od směru ven */
    const P = (r: number, s: number, y: number): V => [wall[0] - BUTTRESS_CENTER[0] + d[0] * r - d[1] * s, y, wall[1] - BUTTRESS_CENTER[1] + d[1] * r + d[0] * s];
    /** hranol s jehlanem: v LOD1 trojboký, plochou ven, takže šířka i dosah od zdi zůstávají */
    const pier = (r: number, a: number, b: number, y0: number, y1: number, y2: number) => {
      const c: P2[] = k.lod ? [[-a, 0], [a, -b], [a, b]] : [[-a, b], [-a, -b], [a, -b], [a, b]], tip = P(r, 0, y2);
      c.forEach(([x, z], i) => {
        const [x1, z1] = c[(i + 1) % c.length];
        quad(P(r + x, z, y0), P(r + x, z, y1), P(r + x1, z1, y1), P(r + x1, z1, y0));
        if (k.lod) {
          pos.push(...P(r + x, z, y1), ...tip, ...P(r + x1, z1, y1));
          return;
        }
        // Předsazená římsa, ustupující dřík a druhá římsa u paty jehlanu.
        let left = P(r+x,z,y1), right = P(r+x1,z1,y1);
        for (const [rise,scale] of [[.22,1.22],[.47,1.22],[.78,.74],[2.25,.74],[2.45,.94],[2.7,.67]]) {
          const l = P(r+x*scale,z*scale,y1+rise), h = P(r+x1*scale,z1*scale,y1+rise);
          quad(left,l,h,right);
          left = l;
          right = h;
        }
        pos.push(...left, ...tip, ...right);
      });
    };
    const ri = Math.hypot(inner[0] - wall[0], inner[1] - wall[1]), t = choir ? 2 : 0;
    if (k.lod >= 2) {
      // klín od paty vnějšího pilíře ke špičce vnitřního
      const c = [P(ri, 0, -k.under), P(len + 0.8, -0.8, -k.under), P(len + 0.8, 0.8, -k.under)], tip = P(ri, 0, 42.5 + t);
      c.forEach((q, i) => pos.push(...q, ...tip, ...c[(i + 1) % 3]));
      continue;
    }
    pier(ri, 0.65, 0.7, 15, 34 + t, 42.5 + t);
    pier(len, 0.8, 0.8, -k.under, 29 + t, 36 + t);
    // šikmý hranol od pilíře vzhůru: horní, dolní a boční plochy, konce mizí v pilíři a ve zdi
    const arch = (r0: number, y0: number, r1: number, y1: number, h0: number, h1: number, w: number) => {
      const q = P;
      if (k.lod) { // trojboký: hřeben nahoře, dvě šikmé stěny
        quad(q(r0, w, y0 - h0), q(r1, w, y1 - h1), q(r1, 0, y1), q(r0, 0, y0));
        quad(q(r1, -w, y1 - h1), q(r0, -w, y0 - h0), q(r0, 0, y0), q(r1, 0, y1));
        return;
      }
      quad(q(r0, w, y0), q(r1, w, y1), q(r1, -w, y1), q(r0, -w, y0));
      quad(q(r0, -w, y0 - h0), q(r1, -w, y1 - h1), q(r1, w, y1 - h1), q(r0, w, y0 - h0));
      quad(q(r0, w, y0 - h0), q(r1, w, y1 - h1), q(r1, w, y1), q(r0, w, y0));
      quad(q(r1, -w, y1 - h1), q(r0, -w, y0 - h0), q(r0, -w, y0), q(r1, -w, y1));
    };
    arch(0, 40, ri, 36, 2, 3.4, 0.4); arch(ri, 31, len, 28, 1.4, 2.4, 0.4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  k.add(g, STONE);
  // kolize vnějších pilířů: čtverec kolem středu
  for (const { outer: [u, v] } of PIERS) { const x = u - BUTTRESS_CENTER[0], z = v - BUTTRESS_CENTER[1]; k.walls.push({ p: [x - 0.8, z - 0.8, x + 0.8, z - 0.8, x + 0.8, z + 0.8, x - 0.8, z + 0.8], top: 29 }); }
}
