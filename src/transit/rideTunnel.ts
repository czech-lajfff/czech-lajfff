// Tubus kolem vozu, ve kterém hráč projíždí silničním tunelem bez vlastního modelu (Blanka, podjezd u Proseku; #1408).
// Vůz jede hluboko pod terénem a rovný tubus se veze s ním; světla a zdivo se opakují po 9 m, takže posunem o staničení ubíhají.
import type { Mesh } from 'three';
import { tunnelMesh } from '../roads/tunnelMesh';

/** o tolik je vozovka tubusu pod povrchem (m) */
export const RIDE_DEPTH = 24;
const PERIOD = 9, HALF = 5, LANE = 2.4, BACK = 63, AHEAD = 252;

export class RideTunnel {
  private mesh: Mesh | null = null;
  constructor(private readonly add: (mesh: Mesh) => void) {}

  get shown(): boolean { return !!this.mesh?.visible; }

  /** `x`, `y`, `z`, `heading` = střed vozu na vozovce, `s` = staničení na trase */
  show(x: number, y: number, z: number, heading: number, s: number): void {
    if (!this.mesh) {
      const axis = Array.from({ length: (BACK + AHEAD) / PERIOD + 1 }, (_, i) => ({ x: 0, y: 0, z: i * PERIOD - BACK }));
      this.mesh = tunnelMesh({ id: -2, halfWidth: HALF, axis }, undefined, { value: 0 }, { openEnds: true });
      this.mesh.name = 'ride-tunnel';
      this.mesh.castShadow = this.mesh.receiveShadow = false;
      this.add(this.mesh);
    }
    const back = s % PERIOD, fx = Math.sin(heading), fz = Math.cos(heading);
    // vůz drží pravý pruh: osa tubusu je vlevo od něj (vpravo od směru jízdy je -cos, +sin)
    this.mesh.position.set(x + LANE * fz - back * fx, y, z - LANE * fx - back * fz);
    this.mesh.rotation.y = heading;
    this.mesh.visible = true;
  }

  hide(): void { if (this.mesh) this.mesh.visible = false; }
}
