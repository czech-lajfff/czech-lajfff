import * as T from 'three';
import { goosePass } from './gooseCalendar';

// Zespodu stačí dva trojúhelníky na husu. Obě nestejně dlouhá ramena jsou jediná geometrie.
export class MigratingGeese {
  readonly mesh: T.Mesh;
  private clock = { value: 0 };
  constructor() {
    const positions: number[] = [], flap: number[] = [];
    for (let i = 0; i < 13; i++) {
      const row = i < 7 ? i : i - 6, side = i < 7 ? 1 : -1;
      const x = side * row * (side > 0 ? 2.8 : 2.3), z = -row * (side > 0 ? 3.2 : 2.7);
      for (const wing of [-1, 1]) {
        positions.push(x, 0, z + .55, x + wing, .16, z - .28, x, 0, z - .44);
        flap.push(0, i, 1, i, 0, i);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('flap', new T.Float32BufferAttribute(flap, 2));
    const mat = new T.MeshBasicMaterial({ color: 0x464248, side: T.DoubleSide });
    mat.onBeforeCompile = shader => {
      shader.uniforms.uWingTime = this.clock;
      shader.vertexShader = 'uniform float uWingTime; attribute vec2 flap;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += flap.x * .38 * sin(uWingTime * 8.0 + flap.y * 1.7);');
    };
    this.mesh = new T.Mesh(geo, mat);
    this.mesh.name = 'Tah hus'; this.mesh.visible = false;
  }
  update(date: Date, seconds: number, inside: boolean, rain: number, snow: number) {
    const month = date.getMonth();
    const d = goosePass(month, date.getDate(), seconds);
    this.mesh.visible = !inside && d !== null && rain < .65 && snow < .65;
    if (!this.mesh.visible || d === null) return;
    this.clock.value = seconds % 3600;
    // Podzim na jih, předjaří na severovýchod. Trasa je ve světě pevná, nesleduje hráče.
    const heading = month < 3 ? 3 * Math.PI / 4 : 0;
    this.mesh.rotation.y = heading;
    this.mesh.position.set(d * Math.sin(heading), 185, d * Math.cos(heading));
  }
}
