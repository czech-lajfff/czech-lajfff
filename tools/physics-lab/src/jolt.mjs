// Jolt 1.1.2 (jolt-physics, jednovláknové WASM). Auto a kolo používají vestavěný VehicleConstraint, u kola MotorcycleController.
import { G, DT, V, ALPHA_PEAK, LAT, SLIP_PEAK, ackermann, boxOffset, suspension, tyre, wheelPos } from './spec.mjs';
import { Lab, dragForce, newInput } from './common.mjs';

const STATIC = 0, MOVING = 1;

class JBody {
  constructor(lab, body) { this.lab = lab; this.b = body; this.id = body.GetID(); this.dynamicBody = true; }
  pos() { const t = this.b.GetPosition(); return [t.GetX(), t.GetY(), t.GetZ()]; }
  quat() { const r = this.b.GetRotation(); return [r.GetX(), r.GetY(), r.GetZ(), r.GetW()]; }
  lin() { const t = this.b.GetLinearVelocity(); return [t.GetX(), t.GetY(), t.GetZ()]; }
  ang() { const t = this.b.GetAngularVelocity(); return [t.GetX(), t.GetY(), t.GetZ()]; }
  setLin(v) { this.lab.bi.SetLinearVelocity(this.id, this.lab.v(v)); }
  push(j) { this.b.AddImpulse(this.lab.v(j)); }
  asleep() { return !this.b.IsActive(); }
}

/** Vestavěný podvozek Joltu: motor, převody, diferenciál, otáčky a skluz kol řeší engine, křivku pneumatiky dodáváme zpětným voláním. */
class JVehicle {
  constructor(lab, body, s) {
    const J = lab.J;
    Object.assign(this, { lab, body, s, input: newInput(), mu: null, susp: suspension(s), wp: wheelPos(s), surf: [] });
    const cs = new J.VehicleConstraintSettings(), n = this.wp.length;
    cs.mMaxPitchRollAngle = Math.PI;
    cs.mWheels.clear();
    this.ws = this.wp.map(([x, z, front]) => {
      const w = new J.WheelSettingsWV();
      w.mPosition = lab.v([x, this.susp.attach, z]);
      w.mSuspensionMinLength = s.lenMin; w.mSuspensionMaxLength = this.susp.max;
      w.mSuspensionSpring.mFrequency = s.suspHz; w.mSuspensionSpring.mDamping = s.suspDamp;
      w.mRadius = s.wheelR; w.mWidth = s.wheelW; w.mInertia = s.wheelI; w.mAngularDamping = 0;
      w.mMaxSteerAngle = front ? s.maxSteer : 0;
      const share = s.track ? (front ? s.brakeFront : 1 - s.brakeFront) / 2 : (front ? s.brakeFront : 1 - s.brakeFront);
      w.share = share;
      w.mMaxBrakeTorque = s.brakeG * s.mass * G * share * s.wheelR;
      w.mMaxHandBrakeTorque = front ? 0 : s.mass * G * 0.6 * s.wheelR;
      cs.mWheels.push_back(w);
      return w;
    });
    this.maxBrake = this.ws.map((w) => w.mMaxBrakeTorque);
    if (s.antiRoll) for (const [l, r] of [[0, 1], [2, 3]]) {
      const b = new J.VehicleAntiRollBar(); b.mLeftWheel = l; b.mRightWheel = r; b.mStiffness = s.antiRoll / 35; /* v Joltu účinkuje mnohem tužeji, poměr je vyladěný na stejný náklon v kruhu */ cs.mAntiRollBars.push_back(b);
    }
    const c = s.track ? new J.WheeledVehicleControllerSettings() : new J.MotorcycleControllerSettings();
    const e = c.mEngine, t = c.mTransmission;
    t.mGearRatios.clear(); t.mReverseGearRatios.clear(); t.mReverseGearRatios.push_back(-3);
    if (s.gears) {
      e.mMaxTorque = s.torque; e.mMinRPM = 1000; e.mMaxRPM = s.rpm[1] + 300; e.mInertia = 0.2;
      e.mNormalizedTorque.Clear();
      for (let r = 1000; r <= s.rpm[1] + 300; r += 350) e.mNormalizedTorque.AddPoint(r / (s.rpm[1] + 300), Math.min(1, s.power / (r * 2 * Math.PI / 60) / s.torque) * s.eff);
      for (const g of s.gears) t.mGearRatios.push_back(g);
      t.mShiftUpRPM = s.rpm[1] - 100; t.mShiftDownRPM = 2300; t.mSwitchTime = 0.05; t.mClutchReleaseTime = 0.05; t.mSwitchLatency = 0.1; t.mClutchStrength = 30;
    } else {
      e.mMaxTorque = 12; e.mMinRPM = 60; e.mMaxRPM = 700; e.mInertia = 0.02; t.mGearRatios.push_back(1);
      t.mClutchStrength = 2; c.mMaxLeanAngle = Math.PI / 4;
      c.mLeanSpringConstant = s.leanK; c.mLeanSpringDamping = s.leanD; // stejně jako leanTorque() u Rapieru
    }
    const d = new J.VehicleDifferentialSettings();
    d.mLeftWheel = 0; d.mRightWheel = s.track ? 1 : -1; d.mDifferentialRatio = s.final ?? 1;
    if (!s.track) d.mLeftRightSplit = 0;
    if (!s.track) { d.mLeftWheel = 1; }
    c.mDifferentials.push_back(d);
    cs.mController = c;
    const vc = this.vc = new J.VehicleConstraint(body.b, cs);
    this.tester = lab.opt.cast === 'ray' ? new J.VehicleCollisionTesterRay(MOVING)
      : s.track ? new J.VehicleCollisionTesterCastCylinder(MOVING, 0.05) : new J.VehicleCollisionTesterCastSphere(MOVING, s.wheelW / 2);
    vc.SetVehicleCollisionTester(this.tester);
    lab.sys.AddConstraint(vc);
    lab.sys.AddStepListener(this.listener = new J.VehicleConstraintStepListener(vc));
    this.ctl = J.castObject(vc.GetController(), s.track ? J.WheeledVehicleController : J.MotorcycleController);
    this.w = this.wp.map((_, i) => J.castObject(vc.GetWheel(i), J.WheelWV));
    // přilnavost podle povrchu pod kolem; křivku a kombinovaný skluz řeší druhé volání
    const cb = this.cb = new J.VehicleConstraintCallbacksJS();
    cb.GetCombinedFriction = (i) => this.surf[i]?.peak ?? 1;
    cb.OnPreStepCallback = cb.OnPostCollideCallback = cb.OnPostStepCallback = () => {};
    cb.SetVehicleConstraint(vc);
    const tc = this.tc = new J.WheeledVehicleControllerCallbacksJS();
    tc.OnTireMaxImpulseCallback = (i, out, N, _fl, _fs, slip, ang) => {
      const o = J.wrapPointer(out, J.TireMaxImpulseCallbackResult), m = this.surf[i] ?? { peak: 1, slide: 1 }, max = m.peak * N;
      if (this.v < 1.2) { o.mLongitudinalImpulse = o.mLateralImpulse = max; return; }
      const sx = slip / SLIP_PEAK, sy = Math.tan(Math.min(1.4, ang)) / ALPHA_PEAK, sg = Math.hypot(sx, sy);
      if (sg <= 1) {
        // Jolt řeší podélnou sílu jako vazbu do daného maxima: pod vrcholem jí patří zbytek adhezní elipsy po boční síle
        const Fy = max * tyre(sy, 1);
        o.mLateralImpulse = Fy * LAT; o.mLongitudinalImpulse = Math.sqrt(Math.max(0, max * max - Fy * Fy));
      } else {
        const F = max * tyre(sg, m.slide / m.peak);
        o.mLongitudinalImpulse = F * sx / sg; o.mLateralImpulse = LAT * F * sy / sg;
      }
    };
    tc.SetWheeledVehicleController(this.ctl);
    void n;
  }
  spin(v) {
    const { s, w, ctl } = this;
    w.forEach((x) => x.SetAngularVelocity(v / s.wheelR));
    if (!s.gears || !v) return;
    // bez toho začíná na jedničku a rozjeté auto prudce brzdí motorem
    const rpm = (g) => v / s.wheelR * g * s.final * 60 / (2 * Math.PI);
    let i = 0; while (i < s.gears.length - 1 && rpm(s.gears[i]) > 4000) i++;
    ctl.GetTransmission().Set(i + 1, 1); ctl.GetEngine().SetCurrentRPM(rpm(s.gears[i]));
  }
  step(dt) {
    const { s, input, body } = this, lin = body.lin(), speed = this.v = V.len(lin);
    if (speed > 0.05) body.push(V.scale(lin, -dragForce(s, speed) / speed * dt));
    const st = ackermann(s, input.steer), dir = Math.sign(input.steer);
    this.w.forEach((w, i) => {
      const [x, , front] = this.wp[i];
      if (w.HasContact()) { const p = w.GetContactPosition(); this.surf[i] = this.mu(p.GetX(), p.GetZ()); }
      if (front) this.ws[i].mMaxSteerAngle = Math.abs(st[x > 0 ? 0 : 1]);
      // ABS engine nemá: moment držíme těsně pod přilnavostí podle zatížení kola z minulého kroku, jinak kolo rovnou zablokuje
      this.ws[i].mMaxBrakeTorque = input.abs && speed > 1.5 && this.surf[i] ? Math.min(this.maxBrake[i], 0.97 * this.surf[i].peak * w.GetSuspensionLambda() / dt * s.wheelR) : this.maxBrake[i];
    });
    this.lab.bi.ActivateBody(body.id);
    // protiprokluz: plyn jen do momentu, který přední kola přenesou
    const grip = this.w.slice(0, 2).reduce((a, w, i) => a + (this.surf[i] ? 0.97 * this.surf[i].peak * w.GetSuspensionLambda() / dt : 0), 0);
    const eng = this.ctl.GetEngine(), pull = s.gears ? eng.GetTorque(1) * this.ctl.GetTransmission().GetCurrentRatio() * s.final / s.wheelR : 0;
    const gas = input.abs && pull > grip && speed > 0.5 ? Math.min(input.throttle, grip / pull) : input.throttle;
    this.ctl.SetDriverInput(gas, -dir, input.brake, input.hand);
    this.wheels = this.w.map((w) => ({ contact: w.HasContact(), load: w.GetSuspensionLambda() / dt }));
  }
  poses() {
    const p = this.body.pos(), q = this.body.quat();
    return this.wp.map(([x, z], i) => ({ pos: V.add(p, V.rot(q, [x, this.susp.attach - this.w[i].GetSuspensionLength(), z])), quat: V.mul(q, V.yaw(this.w[i].GetSteerAngle())) }));
  }
}

class JoltLab extends Lab {
  constructor(J, opt) {
    super();
    this.J = J; this.opt = opt;
    const set = new J.JoltSettings(), pair = new J.ObjectLayerPairFilterTable(2), bpS = new J.BroadPhaseLayer(0), bpM = new J.BroadPhaseLayer(1);
    pair.EnableCollision(STATIC, MOVING); pair.EnableCollision(MOVING, MOVING);
    const bp = new J.BroadPhaseLayerInterfaceTable(2, 2);
    bp.MapObjectToBroadPhaseLayer(STATIC, bpS); bp.MapObjectToBroadPhaseLayer(MOVING, bpM);
    set.mObjectLayerPairFilter = pair; set.mBroadPhaseLayerInterface = bp;
    set.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, pair, 2);
    set.mMaxBodies = 4096; set.mMaxBodyPairs = 8192; set.mMaxContactConstraints = 4096;
    this.jolt = new J.JoltInterface(set);
    J.destroy(set); J.destroy(bpS); J.destroy(bpM);
    this.sys = this.jolt.GetPhysicsSystem(); this.bi = this.sys.GetBodyInterface();
    this.t1 = new J.Vec3(0, 0, 0); this.sys.SetGravity(this.v([0, -G, 0]));
    if (opt.steps) this.steps = opt.steps;
    // auta mají spojitou detekci už od malé rychlosti (protějšek měkkého CCD u Rapieru), jinak na okamžik proniknou 16 cm
    const ps = this.sys.GetPhysicsSettings(); ps.mLinearCastThreshold = 0.05; this.sys.SetPhysicsSettings(ps);
  }
  /** dočasný vektor; engine si hodnotu při volání zkopíruje */
  v(a) { this.t1.Set(a[0], a[1], a[2]); return this.t1; }
  rv(a) { return new this.J.RVec3(a[0], a[1], a[2]); }
  shape({ shape, half }) {
    const J = this.J;
    if (shape === 'box') return new J.BoxShape(this.v(half), Math.min(0.05, Math.min(...half) * 0.5));
    if (shape === 'ball') return new J.SphereShape(half[0]);
    if (shape === 'cylinder') return new J.CylinderShape(half[0], half[1], Math.min(0.05, half[0], half[1]) * 0.5);
    return new J.CapsuleShape(half[0], half[1]);
  }
  addStatic(shape, pos, quat = [0, 0, 0, 1], mu = 1) {
    const J = this.J, p = this.rv(pos), q = new J.Quat(...quat), c = new J.BodyCreationSettings(shape, p, q, J.EMotionType_Static, STATIC);
    c.mFriction = mu * mu; c.mEnhancedInternalEdgeRemoval = true;
    const b = this.bi.CreateBody(c); J.destroy(c); J.destroy(p); J.destroy(q);
    this.bi.AddBody(b.GetID(), J.EActivation_DontActivate);
    return b;
  }
  staticShape(o, tag = 'svet') {
    this.statics.push({ shape: o.shape, half: o.half, pos: o.pos, quat: o.quat ?? [0, 0, 0, 1], tag });
    return this.addStatic(this.shape(o), o.pos, o.quat, o.mu ?? 1);
  }
  heightfield({ n, size, heights, center }) {
    // výškové pole Joltu je čtvercové a počet vzorků zaokrouhluje na násobek bloku; přesný rozměr drží trimesh stejné mřížky,
    // pro násobek bloku použijeme přímo HeightFieldShape
    const J = this.J, st = new J.HeightFieldShapeSettings(), step = size / (n - 1);
    st.mOffset = this.v([-size / 2, 0, -size / 2]); st.mScale = this.v([step, 1, step]); st.mSampleCount = n; st.mBlockSize = 2; st.mBitsPerSample = 8;
    st.mHeightSamples.resize(n * n);
    new Float32Array(J.HEAPF32.buffer, J.getPointer(st.mHeightSamples.data()), n * n).set(heights);
    const r = st.Create();
    if (r.HasError()) throw new Error('Jolt heightfield: ' + r.GetError().c_str());
    const b = this.addStatic(r.Get(), center); J.destroy(st);
    return b;
  }
  trimesh(verts, idx) {
    const J = this.J, vl = new J.VertexList(), tl = new J.IndexedTriangleList(), mat = new J.PhysicsMaterialList();
    vl.reserve(verts.length / 3); tl.reserve(idx.length / 3);
    // rozhraní nemá přímý přístup k poli vrcholů, plní se po jednom
    const f = new J.Float3(0, 0, 0), t = new J.IndexedTriangle(0, 0, 0, 0);
    for (let i = 0; i < verts.length; i += 3) { f.x = verts[i]; f.y = verts[i + 1]; f.z = verts[i + 2]; vl.push_back(f); }
    for (let i = 0; i < idx.length; i += 3) { t.set_mIdx(0, idx[i]); t.set_mIdx(1, idx[i + 1]); t.set_mIdx(2, idx[i + 2]); tl.push_back(t); }
    J.destroy(f); J.destroy(t);
    const st = new J.MeshShapeSettings(vl, tl, mat), r = st.Create();
    if (r.HasError()) throw new Error('Jolt mesh: ' + r.GetError().c_str());
    const b = this.addStatic(r.Get(), [0, 0, 0]);
    J.destroy(st); J.destroy(vl); J.destroy(tl); J.destroy(mat);
    return b;
  }
  removeStatic(b) { const id = b.GetID(); this.bi.RemoveBody(id); this.bi.DestroyBody(id); }

  dynamic(o, tag = 'predmet') {
    const J = this.J;
    const id = new J.Quat(0, 0, 0, 1);
    let sh;
    if (o.offset) {
      // vnořené tvary berou v rozhraní pro JS nastavení, ne hotový tvar (záměna skončí pádem uvnitř WASM)
      const box = new J.BoxShapeSettings(this.v(o.half), 0.05), moved = new J.RotatedTranslatedShapeSettings(this.v(o.offset), id, box);
      const r = new J.OffsetCenterOfMassShapeSettings(this.v(V.scale(o.offset, -1)), moved).Create();
      if (r.HasError()) throw new Error('Jolt tvar: ' + r.GetError().c_str());
      sh = r.Get();
    } else sh = this.shape(o);
    const p = this.rv(o.pos), q = new J.Quat(...(o.quat ?? [0, 0, 0, 1])), c = new J.BodyCreationSettings(sh, p, q, J.EMotionType_Dynamic, MOVING);
    c.mLinearVelocity = this.v(o.vel ?? [0, 0, 0]); c.mAngularVelocity = this.v(o.ang ?? [0, 0, 0]);
    // součinitele se násobí jako v Rapieru (Jolt má odmocninu součinu)
    c.mFriction = (o.mu ?? 0.6) ** 2; c.mRestitution = o.rest ?? 0; c.mLinearDamping = o.linDamp ?? 0; c.mAngularDamping = o.angDamp ?? 0.05;
    c.mMotionQuality = o.ccd ? J.EMotionQuality_LinearCast : J.EMotionQuality_Discrete;
    if (o.inertia) {
      c.mOverrideMassProperties = J.EOverrideMassProperties_MassAndInertiaProvided;
      c.mMassPropertiesOverride.mMass = o.mass;
      const m = c.mMassPropertiesOverride.mInertia, d = [[o.inertia[0], 0, 0, 0], [0, o.inertia[1], 0, 0], [0, 0, o.inertia[2], 0], [0, 0, 0, 1]];
      d.forEach((col, i) => { const v4 = new J.Vec4(...col); m.SetColumn4(i, v4); J.destroy(v4); });
    } else { c.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; c.mMassPropertiesOverride.mMass = o.mass; }
    if (o.group === 'ragdoll') { c.mCollisionGroup.SetGroupFilter(this.selfFilter ??= new J.GroupFilterTable(1)); c.mCollisionGroup.SetGroupID(1); c.mCollisionGroup.SetSubGroupID(0); }
    const b = this.bi.CreateBody(c); J.destroy(c); J.destroy(p); J.destroy(q); J.destroy(id);
    this.bi.AddBody(b.GetID(), J.EActivation_Activate);
    return this.note(new JBody(this, b), { shape: o.shape, half: o.half, offset: o.offset, tag });
  }
  joint(a, b, at, axis, hinge) {
    const J = this.J, p = this.rv(at), ax = new J.Vec3(...axis);
    let c;
    if (hinge) {
      c = new J.HingeConstraintSettings();
      const n = new J.Vec3(0, 1, 0);
      c.mPoint1 = c.mPoint2 = p; c.mHingeAxis1 = c.mHingeAxis2 = ax; c.mNormalAxis1 = c.mNormalAxis2 = n; c.mLimitsMin = hinge[0]; c.mLimitsMax = hinge[1];
      J.destroy(n);
    } else {
      // rameno: kužel, který kloub Rapieru v rozhraní pro JS neumí omezit
      c = new J.SwingTwistConstraintSettings();
      const d = new J.Vec3(0, -1, 0);
      c.mPosition1 = c.mPosition2 = p; c.mTwistAxis1 = c.mTwistAxis2 = d; c.mPlaneAxis1 = c.mPlaneAxis2 = ax;
      c.mNormalHalfConeAngle = 2.2; c.mPlaneHalfConeAngle = 2.2; c.mTwistMinAngle = -1; c.mTwistMaxAngle = 1;
      J.destroy(d);
    }
    const j = c.Create(a.b, b.b); this.sys.AddConstraint(j); J.destroy(c); J.destroy(p); J.destroy(ax);
    return j;
  }
  vehicle(s, { pos, yaw = 0, speed = 0, mu }, tag = 'auto') {
    const body = this.dynamic({ shape: 'box', half: s.half, offset: [0, boxOffset(s), 0], mass: s.mass, inertia: s.inertia, pos: [pos[0], pos[1] + s.cg, pos[2]], quat: V.yaw(yaw), vel: V.rot(V.yaw(yaw), [0, 0, speed]), mu: 0.35, rest: 0.1, ccd: true, angDamp: 0 }, tag);
    const v = new JVehicle(this, body, s);
    v.mu = mu; v.spin(speed); v.tag = tag;
    this.vehicles.push(v);
    return v;
  }
  step() {
    for (const v of this.vehicles) v.step(DT);
    this.jolt.Step(DT, this.steps ?? 1);
  }
  heap() { return this.jolt.sGetTotalMemory() - this.jolt.sGetFreeMemory(); }
  free() { this.J.destroy(this.jolt); }
}

export async function initJolt() {
  const init = (await import('jolt-physics')).default, J = await init();
  return { J, create: (opt = {}) => new JoltLab(J, opt) };
}
