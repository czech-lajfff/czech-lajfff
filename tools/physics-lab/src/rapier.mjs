// Rapier 0.21.0. Auto buď vestavěný paprskový podvozek (car: 'vestaveny'), nebo vlastní vrstva kol (car: 'vlastni').
import { G, DT, LAT, V, ackermann, boxOffset, driveForce, suspension, wheelPos } from './spec.mjs';
import { Lab, OwnWheels, dragForce, leanTorque, newInput } from './common.mjs';

const v3 = (a) => ({ x: a[0], y: a[1], z: a[2] }), q4 = (a) => ({ x: a[0], y: a[1], z: a[2], w: a[3] });
const GROUPS = { ragdoll: 0x0002fffd, world: 0xffffffff };

class RBody {
  constructor(b) { this.b = b; this.dynamicBody = b.isDynamic(); }
  pos() { const t = this.b.translation(); return [t.x, t.y, t.z]; }
  quat() { const r = this.b.rotation(); return [r.x, r.y, r.z, r.w]; }
  lin() { const t = this.b.linvel(); return [t.x, t.y, t.z]; }
  ang() { const t = this.b.angvel(); return [t.x, t.y, t.z]; }
  setLin(v) { this.b.setLinvel(v3(v), true); }
  push(j) { this.b.applyImpulse(v3(j), true); }
  pushAt(j, p) { this.b.applyImpulseAtPoint(v3(j), v3(p), true); }
  twist(t) { this.b.applyTorqueImpulse(v3(t), true); }
  asleep() { return this.b.isSleeping(); }
}

/** Vestavěný DynamicRayCastVehicleController: kolo nemá otáčky ani skluz, přilnavost je jediná hodnota. */
class RayVehicle {
  constructor(lab, body, s) {
    this.lab = lab; this.body = body; this.s = s; this.input = newInput(); this.mu = null;
    this.susp = suspension(s);
    const c = this.c = lab.world.createVehicleController(body.b), w = this.susp.w, n = s.track ? 4 : 2;
    this.wp = wheelPos(s);
    this.wp.forEach(([x, z], i) => {
      c.addWheel({ x, y: this.susp.attach, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, this.susp.max, s.wheelR);
      c.setWheelSuspensionStiffness(i, w * w / n);
      c.setWheelSuspensionCompression(i, 2 * s.suspDamp * w / n);
      c.setWheelSuspensionRelaxation(i, 2 * s.suspDamp * w / n);
      c.setWheelMaxSuspensionTravel(i, this.susp.max - s.lenMin);
      c.setWheelMaxSuspensionForce(i, s.mass * 9.8 * 1.5);
      c.setWheelSideFrictionStiffness(i, LAT);
    });
  }
  spin() {}
  step(dt) {
    const { s, c, input, body } = this, q = body.quat(), lin = body.lin(), speed = V.len(lin), vf = V.dot(lin, V.rot(q, [0, 0, 1]));
    const st = ackermann(s, input.steer), F = input.throttle * driveForce(s, Math.max(0, vf)) / (s.track ? 2 : 1);
    if (speed > 0.05) body.push(V.scale(lin, -dragForce(s, speed) / speed * dt));
    if (!s.track) body.twist(V.scale(leanTorque(s, q, body.ang(), speed), dt));
    this.wp.forEach(([x, , front], i) => {
      const p = c.wheelContactPoint(i) ?? { x: body.pos()[0], z: body.pos()[2] }, m = this.mu(p.x, p.z);
      if (front) c.setWheelSteering(i, st[x > 0 ? 0 : 1]);
      c.setWheelEngineForce(i, front ? F : 0);
      const share = s.track ? (front ? s.brakeFront : 1 - s.brakeFront) / 2 : (front ? s.brakeFront : 1 - s.brakeFront);
      const brake = Math.max(input.brake * s.brakeG * s.mass * G * share, front ? 0 : input.hand * s.mass * G * 0.6);
      c.setWheelBrake(i, brake * dt);
      c.setWheelFrictionSlip(i, brake > 0 && (!input.abs || (!front && input.hand)) ? m.slide : m.peak);
    });
    c.updateVehicle(dt);
    this.wheels = this.wp.map((_, i) => ({ contact: c.wheelIsInContact(i), load: c.wheelSuspensionForce(i) ?? 0 }));
  }
  poses() {
    const p = this.body.pos(), q = this.body.quat();
    return this.wp.map(([x, z], i) => ({ pos: V.add(p, V.rot(q, [x, this.susp.attach - (this.c.wheelSuspensionLength(i) ?? this.susp.rest), z])), quat: V.mul(q, V.yaw(this.c.wheelSteering(i) ?? 0)) }));
  }
}

class RapierLab extends Lab {
  constructor(R, opt) {
    super();
    this.R = R; this.opt = opt;
    this.world = new R.World({ x: 0, y: -G, z: 0 });
    this.world.timestep = DT;
    if (opt.iterations) this.world.numSolverIterations = opt.iterations;
    this.fixed = this.world.createRigidBody(R.RigidBodyDesc.fixed());
    this.byCollider = new Map();
  }
  desc(d, mu, rest = 0, group = 'world') {
    const R = this.R;
    return d.setFriction(mu).setRestitution(rest).setCollisionGroups(GROUPS[group])
      .setFrictionCombineRule(R.CoefficientCombineRule.Multiply).setRestitutionCombineRule(R.CoefficientCombineRule.Max);
  }
  shape({ shape, half }) {
    const D = this.R.ColliderDesc;
    return shape === 'box' ? D.cuboid(...half) : shape === 'ball' ? D.ball(half[0]) : shape === 'cylinder' ? D.cylinder(half[0], half[1]) : D.capsule(half[0], half[1]);
  }
  staticShape(o, tag = 'svet') {
    this.statics.push({ shape: o.shape, half: o.half, pos: o.pos, quat: o.quat ?? [0, 0, 0, 1], tag });
    return this.world.createCollider(this.desc(this.shape(o), o.mu ?? 1).setTranslation(...o.pos).setRotation(q4(o.quat ?? [0, 0, 0, 1])), this.fixed);
  }
  /** heights: řádky po z (index iz·n + ix), střed v center */
  heightfield({ n, size, heights, center }) {
    const h = new Float32Array(n * n);
    for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) h[iz + ix * n] = heights[iz * n + ix];
    return this.world.createCollider(this.desc(this.R.ColliderDesc.heightfield(n - 1, n - 1, h, { x: size, y: 1, z: size }), 1).setTranslation(...center), this.fixed);
  }
  trimesh(verts, idx) { return this.world.createCollider(this.desc(this.R.ColliderDesc.trimesh(verts, idx), 1), this.fixed); }
  removeStatic(c) { this.world.removeCollider(c, false); }

  dynamic(o, tag = 'predmet') {
    const R = this.R;
    let d = R.RigidBodyDesc.dynamic().setTranslation(...o.pos).setRotation(q4(o.quat ?? [0, 0, 0, 1])).setLinvel(...(o.vel ?? [0, 0, 0]))
      .setAngvel(v3(o.ang ?? [0, 0, 0])).setLinearDamping(o.linDamp ?? 0).setAngularDamping(o.angDamp ?? 0.05).setCcdEnabled(!!o.ccd).setSoftCcdPrediction(o.ccd ? 0.5 : 0);
    const c = this.desc(this.shape(o), o.mu ?? 0.6, o.rest ?? 0, o.group);
    if (o.inertia) { d = d.setAdditionalMassProperties(o.mass, v3([0, 0, 0]), v3(o.inertia), q4([0, 0, 0, 1])); c.setDensity(0); } else c.setMass(o.mass);
    if (o.offset) c.setTranslation(...o.offset);
    const b = this.world.createRigidBody(d), col = this.world.createCollider(c, b), body = new RBody(b);
    this.byCollider.set(col.handle, body);
    return this.note(body, { shape: o.shape, half: o.half, offset: o.offset, tag });
  }
  joint(a, b, at, axis, hinge) {
    const R = this.R, la = (x) => v3(V.rot(inv(x.quat()), V.add(at, x.pos(), -1)));
    const loc = (x) => v3(V.rot(inv(x.quat()), axis));
    const j = this.world.createImpulseJoint(hinge ? R.JointData.revoluteWithAxes(la(a), la(b), loc(a), loc(b)) : R.JointData.spherical(la(a), la(b)), a.b, b.b, true);
    if (hinge) j.setLimits(...hinge);
    return j;
  }
  vehicle(s, { pos, yaw = 0, speed = 0, mu }, tag = 'auto') {
    const body = this.dynamic({ shape: 'box', half: s.half, offset: [0, boxOffset(s), 0], mass: s.mass, inertia: s.inertia, pos: [pos[0], pos[1] + s.cg, pos[2]], quat: V.yaw(yaw), vel: V.rot(V.yaw(yaw), [0, 0, speed]), mu: 0.35, rest: 0.1, ccd: true, angDamp: 0 }, tag);
    const v = this.opt.car === 'vestaveny' ? new RayVehicle(this, body, s) : new OwnWheels(this, body, s, { cast: this.opt.cast });
    v.mu = mu; v.spin(speed); v.tag = tag;
    this.vehicles.push(v);
    return v;
  }
  /** sonda kola: délka pružiny (střed kola pod uchycením), dotyk a normála */
  down(top, up, axis, max, r, cast, self, width = 0.2) {
    const { R, world } = this, dir = { x: -up[0], y: -up[1], z: -up[2] };
    if (cast === 'ray') {
      const ray = this.ray ??= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
      ray.origin = v3(top); ray.dir = dir;
      const h = world.castRayAndGetNormal(ray, max + r, true, undefined, undefined, undefined, self.b);
      if (!h) return null;
      const t = h.timeOfImpact, n = [h.normal.x, h.normal.y, h.normal.z];
      return this.hit(h.collider, t - r, n, V.add(top, up, -t));
    }
    const sh = this.wheelShapes ??= new Map();
    const key = r + '/' + width; let c = sh.get(key); if (!c) sh.set(key, c = new R.Cylinder(width / 2, r));
    const h = world.castShape(v3(top), q4(V.fromY(axis)), dir, c, 0, max, true, undefined, undefined, undefined, self.b);
    // tvarový dotaz na velké rovině občas dotyk mine, pak rozhodne paprsek
    if (!h) return this.down(top, up, axis, max, r, 'ray', self);
    return this.hit(h.collider, h.time_of_impact, [h.normal1.x, h.normal1.y, h.normal1.z], [h.witness1.x, h.witness1.y, h.witness1.z]);
  }
  hit(col, len, normal, point) {
    const body = this.byCollider.get(col.handle);
    let vel = null;
    if (body) vel = V.add(body.lin(), V.cross(body.ang(), V.add(point, body.pos(), -1)));
    return { len, normal, point, body, vel };
  }
  step() {
    for (const v of this.vehicles) v.step(DT);
    this.world.step();
  }
  save() { return this.world.takeSnapshot().length; }
  free() { this.world.free(); }
}
const inv = (q) => [-q[0], -q[1], -q[2], q[3]];

export async function initRapier(simd = false) {
  const m = simd ? await import('@dimforge/rapier3d-simd-compat') : await import('@dimforge/rapier3d-compat');
  const R = m.default?.World ? m.default : m;
  await R.init();
  return { R, create: (opt = {}) => new RapierLab(R, { car: 'vlastni', cast: 'shape', ...opt }) };
}
