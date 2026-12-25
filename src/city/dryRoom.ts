// Suchý prostor uvnitř uzavřeného vozu: vločky a kapky se počítají v krychli kolem kamery a o karoserii nevědí. Když je
// kamera uvnitř, jejich shadery vynechají částice ležící v kvádrech vozu; za okny padají dál. Pohled zvenku, kolo
// i otevřený člun mají nula kvádrů, tam se nemění nic. Čistá logika bez DOM.
import * as THREE from 'three';

/** nejvíc kvádrů najednou: pětičlánková tramvaj má pět, auto tři, lanovka čtyři */
export const CABIN_MAX = 6;

/** vrací true uvnitř vozu; `p` je poloha ve světě */
export const CABIN_GLSL = /* glsl */ `
uniform mat4 uCabin[${CABIN_MAX}]; uniform int uCabinN;
bool inCabin(vec3 p) {
  for (int i = 0; i < ${CABIN_MAX}; i++) {
    if (i >= uCabinN) return false;
    if (all(lessThan(abs((uCabin[i] * vec4(p, 1.0)).xyz), vec3(1.0)))) return true;
  }
  return false;
}`;

/**
 * Převod z prostoru vozu do krychle −1…1. `lean` = o kolik se kvádr posune po délce na metr výšky nad `leanY`
 * (skloněné čelní sklo).
 */
export function dryBox(half: number, y0: number, y1: number, z0: number, z1: number, lean = 0, leanY = 0): THREE.Matrix4 {
  const hy = (y1 - y0) / 2, hz = (z1 - z0) / 2, m = (z0 + z1) / 2;
  return new THREE.Matrix4().set(
    1 / half, 0, 0, 0,
    0, 1 / hy, 0, -(y0 + y1) / 2 / hy,
    0, -lean / hz, 1 / hz, (lean * leanY - m) / hz,
    0, 0, 0, 1);
}

/** Kabina pod skloněným čelním sklem: prostor po jeho horní hranu, pod linií oken a klín pod sklem; `lower` a `upper` jsou jeho hrany (z, y). */
export function dryCab(half: number, sill: number, roof: number, rear: number, [z0, y0]: readonly [number, number, ...number[]], [z1, y1]: readonly [number, number, ...number[]]): readonly THREE.Matrix4[] {
  return [dryBox(half, sill, roof, rear, z1), dryBox(half, sill, y0, rear, z0), dryBox(half, y0, y1, z1, z0, (z1 - z0) / (y1 - y0), y0)];
}

export class DryRoom {
  /** vozy, ve kterých může být kamera: každý zdroj zavolá `begin`, `add` pro své kvádry a `end` */
  readonly sources: ((room: DryRoom) => void)[] = [];
  readonly uniforms = {
    uCabin: { value: Array.from({ length: CABIN_MAX }, () => new THREE.Matrix4()) },
    uCabinN: { value: 0 },
  };
  private readonly eye = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly inv = new THREE.Matrix4();
  private from = 0;
  private hit = false;

  update(eye: THREE.Vector3): void {
    this.eye.copy(eye);
    this.uniforms.uCabinN.value = 0;
    for (const source of this.sources) if (!this.uniforms.uCabinN.value) source(this);
  }

  clear(): void { this.uniforms.uCabinN.value = 0; }

  begin(): void { this.from = this.uniforms.uCabinN.value; this.hit = false; }

  add(world: THREE.Matrix4, box: THREE.Matrix4): void {
    const n = this.uniforms.uCabinN;
    if (n.value >= CABIN_MAX) return;
    const m = this.uniforms.uCabin.value[n.value++].multiplyMatrices(box, this.inv.copy(world).invert());
    const { x, y, z } = this.p.copy(this.eye).applyMatrix4(m);
    this.hit ||= Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(z) < 1;
  }

  /** kvádry platí jen tehdy, když je kamera v některém z nich */
  end(): boolean {
    if (!this.hit) this.uniforms.uCabinN.value = this.from;
    return this.hit;
  }
}
