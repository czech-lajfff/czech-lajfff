// Havok 1.3.14 jen pro volné předměty: rozhraní pro JavaScript nemá vozidla ani postavu a jádro je uzavřené.
import { G, DT } from './spec.mjs';
import { Lab } from './common.mjs';

class HBody {
  constructor(H, id) { this.H = H; this.id = id; this.dynamicBody = true; }
  pos() { return this.H.HP_Body_GetPosition(this.id)[1]; }
  quat() { return this.H.HP_Body_GetOrientation(this.id)[1]; }
  lin() { return this.H.HP_Body_GetLinearVelocity(this.id)[1]; }
  ang() { return this.H.HP_Body_GetAngularVelocity(this.id)[1]; }
  asleep() { return this.H.HP_Body_GetActivationState(this.id)[1] !== this.H.ActivationState.ACTIVE; }
}
const ID = [0, 0, 0, 1];

class HavokLab extends Lab {
  constructor(H) {
    super();
    this.H = H; this.world = H.HP_World_Create()[1];
    H.HP_World_SetGravity(this.world, [0, -G, 0]); H.HP_World_SetIdealStepTime(this.world, DT);
  }
  shape({ shape, half }) {
    const H = this.H, h = half;
    return (shape === 'box' ? H.HP_Shape_CreateBox([0, 0, 0], ID, h.map((x) => x * 2))
      : shape === 'ball' ? H.HP_Shape_CreateSphere([0, 0, 0], h[0])
        : shape === 'cylinder' ? H.HP_Shape_CreateCylinder([0, -h[0], 0], [0, h[0], 0], h[1])
          : H.HP_Shape_CreateCapsule([0, -h[0], 0], [0, h[0], 0], h[1]))[1];
  }
  body(sh, type, pos, quat, mu, rest) {
    const H = this.H, C = H.MaterialCombine, b = H.HP_Body_Create()[1];
    H.HP_Shape_SetMaterial(sh, [mu, mu, rest, C.MULTIPLY, C.MAXIMUM]);
    H.HP_Body_SetShape(b, sh); H.HP_Body_SetMotionType(b, type);
    H.HP_Body_SetQTransform(b, [pos, quat]);
    return b;
  }
  staticShape(o, tag = 'svet') {
    this.statics.push({ shape: o.shape, half: o.half, pos: o.pos, quat: o.quat ?? ID, tag });
    const b = this.body(this.shape(o), this.H.MotionType.STATIC, o.pos, o.quat ?? ID, o.mu ?? 1, 0);
    this.H.HP_World_AddBody(this.world, b, false);
    return b;
  }
  dynamic(o, tag = 'predmet') {
    const H = this.H, sh = this.shape(o), b = this.body(sh, H.MotionType.DYNAMIC, o.pos, o.quat ?? ID, o.mu ?? 0.6, o.rest ?? 0);
    const m = H.HP_Shape_BuildMassProperties(sh)[1], k = o.mass / m[1];
    H.HP_Body_SetMassProperties(b, [m[0], o.mass, m[2].map((x) => x * k), m[3]]);
    H.HP_Body_SetLinearVelocity(b, o.vel ?? [0, 0, 0]);
    H.HP_Body_SetAngularDamping(b, o.angDamp ?? 0.05); H.HP_Body_SetLinearDamping(b, o.linDamp ?? 0);
    H.HP_World_AddBody(this.world, b, false);
    return this.note(new HBody(H, b), { shape: o.shape, half: o.half, tag });
  }
  step() { this.H.HP_World_Step(this.world, DT); }
  free() { this.H.HP_World_Release(this.world); }
}

export async function initHavok(opt) {
  if (!opt && typeof window === 'undefined') {
    const fs = 'node:fs', url = 'node:url'; // proměnné, ať je balíčkovač pro prohlížeč nehledá
    const { readFileSync } = await import(fs), { fileURLToPath } = await import(url);
    opt = { wasmBinary: readFileSync(fileURLToPath(import.meta.resolve('@babylonjs/havok')).replace(/[^/]+$/, 'HavokPhysics.wasm')) };
  }
  const H = await (await import('@babylonjs/havok')).default(opt);
  return { H, create: () => new HavokLab(H) };
}
