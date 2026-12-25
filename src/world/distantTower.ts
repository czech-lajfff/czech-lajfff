// Neprůhledné pláště vzdálených věží: bez podlahy pod terénem, stropu pod střechou a podhledu.
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { TowerKit } from './towerModels';

export function distantTower(k: TowerKit, ring: number[][], eave: number, peak: [number, number, number], wall: string, roof: string) {
  const base = -k.under;
  const shaft: number[] = [], cap: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    // Vrcholy po směru hodinových ručiček při pohledu shora (v rovině x,z).
    const [x, z] = ring[i], [u, v] = ring[(i + 1) % ring.length];
    shaft.push(x, base, z, x, eave, z, u, base, v, u, base, v, x, eave, z, u, eave, v);
    cap.push(x, eave, z, ...peak, u, eave, v);
  }
  for (const [pos, color] of [[shaft, wall], [cap, roof]] as const) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    k.add(geo, color);
  }
}
