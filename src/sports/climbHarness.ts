import * as THREE from 'three';
import type { Avatar } from '../player/Avatar';
import { BodyGear, BodySurface, dropGear, loopPoints } from '../player/bodyStraps';

const WEB = '#c17634', PAD = '#2c3034', LOOP = '#d8dcdc', TAU = Math.PI * 2;

/** Sedák na těle lezce: bederní pás, dvě nohavičky, spojka mezi nimi a jisticí oko vpředu, ke kterému je uvázané lano. */
export class ClimbHarness {
  private mesh: ReturnType<BodyGear['build']> | null = null;
  private figure: THREE.Object3D | null = null;
  private knot = 0;

  /** Po výměně postavy (načtení Ultra) se postaví znovu. */
  wear(avatar: Avatar): void {
    const figure = avatar.root.getObjectByName('avatar-ultra') ?? avatar.mesh;
    if (figure === this.figure) return;
    this.remove();
    const d = avatar.dims, h = d.height / 1.75, gear = new BodyGear(new BodySurface(avatar.root)), waist = d.beltY + 0.03 * h, core = new Set([0, 1, 2]);
    const belt = loopPoints(0, () => waist, 0, TAU, 16);
    gear.strap(belt, 0.075 * h, PAD, { closed: true, thick: 0.008 });
    gear.strap(belt, 0.04 * h, WEB, { closed: true, thick: 0.013 });
    for (const s of [1, -1]) {
      const thigh = new Set([s > 0 ? 8 : 11]), leg = loopPoints(s * d.hipX, (a) => d.hipY - (0.12 - 0.02 * Math.sin(a) * s) * h, 0, TAU, 12);
      gear.strap(leg, 0.058 * h, PAD, { parts: thigh, closed: true, thick: 0.006, taut: 2 });
      gear.strap(leg, 0.03 * h, WEB, { parts: thigh, closed: true, thick: 0.011, taut: 2 });
      // spojka nohavičky s okem vpředu
      gear.strap([{ from: [0, waist - 0.02 * h, 0], out: [0, 0, 1] }, { from: [s * d.hipX * 0.6, d.hipY - 0.04 * h, 0], out: [s * 0.15, 0, 1] }, { from: [s * d.hipX, d.hipY - 0.115 * h, 0], out: [-s * 0.2, 0, 1] }], 0.022 * h, WEB, { parts: new Set([0, 1, 8, 11]) });
    }
    const hold = gear.body.hit([0, waist, 0], [0, 0, 1], core), z = (hold?.t ?? 0.12 * h) + 0.03;
    const loop = new THREE.TorusGeometry(0.034 * h, 0.007 * h, 6, 14);
    loop.rotateY(Math.PI / 2);
    gear.solid(loop, WEB, [0, waist - 0.02 * h, z], hold);
    this.knot = gear.count;
    // osmičkový uzel lana
    const knot = new THREE.CapsuleGeometry(0.013, 0.05, 3, 8);
    gear.solid(knot, LOOP, [0, waist + 0.03 * h, z + 0.012], hold);
    this.mesh = gear.build();
    this.figure = figure;
    figure.add(this.mesh);
  }

  /** Místo uzlu ve světě; matice postavy musí být čerstvé. */
  tie(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.mesh) return null;
    this.mesh.getVertexPosition(this.knot, out);
    return this.mesh.localToWorld(out);
  }

  remove(): void {
    if (this.mesh) dropGear(this.mesh);
    this.mesh = this.figure = null;
  }
}
