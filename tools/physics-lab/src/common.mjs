// Společný základ adaptérů: evidence těles pro kresbu, otisk stavu a vlastní vrstva kol nad obecným enginem.
import { ALPHA_PEAK, LAT, SLIP_PEAK, SKELETON, V, ackermann, driveForce, suspension, tyre, wheelPos } from './spec.mjs';

/** Paměť WASM: zachytí instance vytvořené po zavolání, ať je knihovna vytvoří jakkoli. */
export function hookWasmMemory() {
  const memories = new Set();
  const take = (r) => { const e = (r.instance ?? r).exports; for (const k in e) if (e[k] instanceof WebAssembly.Memory) memories.add(e[k]); return r; };
  const inst = WebAssembly.instantiate, stream = WebAssembly.instantiateStreaming, Inst = WebAssembly.Instance;
  WebAssembly.instantiate = (...a) => inst.apply(WebAssembly, a).then(take);
  if (stream) WebAssembly.instantiateStreaming = (...a) => stream.apply(WebAssembly, a).then(take);
  WebAssembly.Instance = new Proxy(Inst, { construct: (T, a) => take(new T(...a)) });
  return () => [...memories].reduce((s, m) => s + m.buffer.byteLength, 0);
}

export class Lab {
  /** tělesa s popisem tvaru pro kresbu a otisk: { body, shape, half, offset, tag } */
  bodies = [];
  /** nehybné tvary: { shape, half, pos, quat, tag } */
  statics = [];
  vehicles = [];

  note(body, vis) { this.bodies.push({ body, ...vis }); return body; }

  /** FNV-1a nad 32bitovými polohami a natočením všech těles */
  hash() {
    let h = 0x811c9dc5;
    const f = new Float32Array(7), u = new Uint8Array(f.buffer);
    for (const { body } of this.bodies) {
      f.set(body.pos(), 0); f.set(body.quat(), 3);
      for (let i = 0; i < 28; i++) { h ^= u[i]; h = Math.imul(h, 0x01000193); }
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  /** přečte polohy všech bdících těles tak, jak by je hra předávala vykreslování */
  readAll() {
    let s = 0;
    for (const { body } of this.bodies) { if (body.asleep()) continue; s += body.pos()[1] + body.quat()[3]; }
    return s;
  }

  ragdoll(pos, yaw, vel, mu = 0.66) {
    const q = V.yaw(yaw), at = (p) => V.add(pos, V.rot(q, p));
    const parts = SKELETON.map((s) => {
      const d = V.add(s.to, s.from, -1), len = V.len(d), c = V.scale(V.add(s.from, s.to), 0.5);
      return this.dynamic({ shape: 'capsule', half: [len / 2, s.r], mass: s.mass, pos: at(c), quat: V.mul(q, V.fromY(d)), vel, mu, linDamp: 0.05, angDamp: 1.0, group: 'ragdoll', ccd: false }, 'postava');
    });
    const joints = SKELETON.map((s, i) => i && this.joint(parts[s.parent], parts[i], at(s.joint), V.rot(q, [1, 0, 0]), s.hinge));
    return { parts, joints };
  }
}

export const newInput = () => ({ throttle: 0, brake: 0, hand: 0, steer: 0, abs: true }); // abs = ABS i protiprokluz

/** Odpor vzduchu a valení jako síla proti pohybu, stejná pro všechny varianty (kromě Havoku). */
export function dragForce(s, v, m = s.mass) { return 0.6 * s.cdA * v * v + s.roll * m * 9.80665; }

/** Vyrovnávání jednostopého vozidla: moment kolem podélné osy k náklonu, který odpovídá skutečnému zatáčení. */
export function leanTorque(s, q, w, v) {
  const f = V.rot(q, [0, 0, 1]), r = V.rot(q, [1, 0, 0]);
  const lean = Math.asin(Math.max(-1, Math.min(1, -r[1])));             // kladný = doleva
  const want = Math.max(-0.75, Math.min(0.75, Math.atan(v * w[1] / 9.80665)));
  // kladný náklon je záporné otočení kolem osy z (vpřed)
  return V.scale(f, -(s.leanK * (want - lean) + s.leanD * V.dot(w, f)));
}

/**
 * Vlastní kola nad obecným enginem: paprsek nebo válec dolů, pružina s tlumičem a stabilizátorem, otáčky kola a pneumatika
 * s kombinovaným skluzem (stejná křivka jako u Joltu). Potřebuje jen dotaz dolů a impulz v bodě, na enginu nezávisí.
 */
export class OwnWheels {
  constructor(lab, body, spec, { cast = 'shape', sub = 8 } = {}) {
    this.lab = lab; this.body = body; this.s = spec; this.sub = sub; this.cast = cast;
    this.susp = suspension(spec);
    this.input = newInput();
    this.mu = null;
    this.wheels = wheelPos(spec).map(([x, z, front]) => ({ x, z, front, w: 0, len: this.susp.rest, contact: false, load: 0, slip: 0, angle: 0 }));
  }

  spin(v) { for (const w of this.wheels) w.w = v / this.s.wheelR; }

  step(dt) {
    const { s, body, susp, input, wheels } = this, p = body.pos(), q = body.quat(), up = V.rot(q, [0, 1, 0]);
    const lin = body.lin(), ang = body.ang(), axis = V.rot(q, [1, 0, 0]), fwd = V.rot(q, [0, 0, 1]);
    const vf = V.dot(lin, fwd), speed = V.len(lin), n = wheels.length, mq = s.mass / n;
    const steers = ackermann(s, input.steer);
    const k = mq * susp.w ** 2, c = 2 * s.suspDamp * mq * susp.w;
    const drive = input.throttle * driveForce(s, Math.max(0, vf)) / (s.track ? 2 : 1);
    if (speed > 0.05) body.push(V.scale(lin, -dragForce(s, speed) / speed * dt));
    if (!s.track) body.twist(V.scale(leanTorque(s, q, ang, speed), dt));
    for (const w of wheels) {
      w.top = V.add(p, V.rot(q, [w.x, susp.attach, w.z]));
      const hit = this.lab.down(w.top, up, axis, susp.max, s.wheelR, this.cast, body, s.wheelW);
      w.prev = w.len; w.contact = !!hit; w.hit = hit; w.len = hit ? hit.len : susp.max;
    }
    for (let i = 0; i < n; i++) {
      const w = wheels[i];
      if (!w.contact) { w.load = 0; w.w += (w.front && drive ? drive * s.wheelR / s.wheelI * dt * 0.02 : 0); continue; }
      const nrm = w.hit.normal, at = V.add(w.hit.point, [0, 0, 0]);
      const r = V.add(at, p, -1), vel = V.add(V.add(lin, V.cross(ang, r)), w.hit.vel ?? [0, 0, 0], -1);
      const other = s.track ? wheels[i ^ 1] : null;
      let F = k * (susp.max - w.len) - c * V.dot(vel, nrm) / Math.max(0.35, V.dot(nrm, up));
      if (other) F += s.antiRoll * ((other.contact ? other.len : susp.max) - w.len) * 0.5;
      if (w.len < s.lenMin) F += k * 8 * (s.lenMin - w.len);                    // doraz
      F = Math.max(0, Math.min(F, mq * 9.80665 * 6));
      w.load = F;
      const surf = this.mu(at[0], at[2]);
      const a = w.front ? steers[w.x > 0 ? 0 : 1] : 0;
      const head = V.add(V.scale(fwd, Math.cos(a)), axis, Math.sin(a));
      const f = V.norm(V.add(head, nrm, -V.dot(head, nrm))), side = V.cross(nrm, f);
      let vl = V.dot(vel, f), vs = V.dot(vel, side), Jx = 0, Jy = 0;
      const vl0 = vl;
      const h = dt / this.sub, grip = 0.97 * surf.peak * F * s.wheelR;
      // ABS a protiprokluz: moment těsně pod přilnavostí podle zatížení kola (stejné pravidlo jako u Joltu)
      const torqueD = (w.front ? (input.abs ? Math.min(drive * s.wheelR, grip) : drive * s.wheelR) : 0);
      const share = s.track ? (w.front ? s.brakeFront : 1 - s.brakeFront) / 2 : (w.front ? s.brakeFront : 1 - s.brakeFront);
      let brakeT = input.brake * s.brakeG * s.mass * 9.80665 * share * s.wheelR;
      if (!w.front) brakeT = Math.max(brakeT, input.hand * s.mass * 9.80665 * 0.6 * s.wheelR);
      if (input.abs && !input.hand && vl > 1.5) brakeT = Math.min(brakeT, grip);
      // účinná hmotnost v dotyku: díl hmotnosti, u kola a dodávky ji snižuje poddajnost v náklonu a natočení
      const soft = (d) => { const c = V.cross(r, d), b = [V.dot(c, axis), V.dot(c, up), V.dot(c, fwd)]; return 1 / (1 / s.mass + b[0] ** 2 / s.inertia[0] + b[1] ** 2 / s.inertia[1] + b[2] ** 2 / s.inertia[2]); };
      const mLong = Math.min(mq, soft(f) * 0.7), mLat = Math.min(mq * 0.8, soft(side) * 0.6);
      for (let j = 0; j < this.sub; j++) {
        const den = Math.max(1.2, Math.abs(vl)), sx = (w.w * s.wheelR - vl) / den / SLIP_PEAK, sy = -vs / den / ALPHA_PEAK;
        // za vrcholem křivky regulace povolí, jinak se kolo utrhne
        const Td = input.abs && sx > 1 ? torqueD * 0.5 : torqueD;
        const sg = Math.hypot(sx, sy), mag = surf.peak * F * tyre(sg, surf.slide / surf.peak);
        let fx = sg > 1e-6 ? mag * sx / sg : 0, fy = sg > 1e-6 ? LAT * mag * sy / sg : 0;
        // síla nesmí v podkroku obrátit skluz (jinak kmitá v malé rychlosti)
        const mx = 1 / (1 / mLong + s.wheelR ** 2 / s.wheelI), lim = Math.abs((w.w * s.wheelR - vl) / h + Td * s.wheelR / s.wheelI) * mx;
        fx = Math.max(-lim, Math.min(lim, fx));
        const ly = Math.abs(vs) * mLat / h; fy = Math.max(-ly, Math.min(ly, fy));
        w.slip = sx * SLIP_PEAK; w.angle = Math.atan(-sy * ALPHA_PEAK);
        w.w += (Td - fx * s.wheelR) / s.wheelI * h;
        const db = (input.abs && !input.hand && vl > 1.5 && sx < -1 ? brakeT * 0.5 : brakeT) / s.wheelI * h;
        w.w = Math.abs(w.w) <= db ? 0 : w.w - Math.sign(w.w) * db;
        vl += fx / mLong * h; vs += fy / mLat * h; Jx += fx * h; Jy += fy * h;
      }
      // stojící zabrzděné kolo: impulz jen do zastavení
      if (Math.abs(vl0) < 0.3 && brakeT > 0) Jx = Math.max(-Math.abs(vl0) * mq, Math.min(Math.abs(vl0) * mq, -vl0 * mq));
      const J = V.add(V.add(V.scale(nrm, F * dt), f, Jx), side, Jy);
      body.pushAt(J, at);
      if (w.hit.body?.dynamicBody) w.hit.body.pushAt(V.scale(J, -1), at);
      w.jx = Jx / dt; w.jy = Jy / dt;
    }
  }

  /** středy a natočení kol pro kresbu */
  poses() {
    const p = this.body.pos(), q = this.body.quat(), st = ackermann(this.s, this.input.steer);
    return this.wheels.map((w) => ({ pos: V.add(p, V.rot(q, [w.x, this.susp.attach - w.len, w.z])), quat: w.front ? V.mul(q, V.yaw(st[w.x > 0 ? 0 : 1])) : q }));
  }
}
