// Vlastní vrstva kol nad tělesem Rapieru: pružení, otáčky kol, pneumatika s kombinovaným skluzem, ABS a protiprokluz.
// Zem dodává `GroundProbe`, takže kola mohou stát na výškách `Collision.groundAt` (i na mostě) bez ohledu na kolidery.
// Volá se jednou za pevný krok 1/60 s před `world.step()`. Za krok nic nealokuje kromě vektorů, které vrací Rapier.
import type { RBody } from '../PhysicsWorld';
import { ALPHA_PEAK, LAT, SLIP_PEAK, dragForce, driveForce, suspension, tyre, wheelSteer, type CarModel, type Grip } from './carModel';
import { SteerFilter, stabilityYaw, steerAngle, type DriverInput } from './carControl';

const G = 9.80665;
/** podkroků otáček kola */
const SUB = 8;
/** o kolik (díl výšky těžiště) působí boční síla výš než v dotyku: méně náklonu, samotné pneumatiky auto nepřevrátí */
const ROLL_ARM = 0.35;
/** rychlost, do které zpátečka zrychluje (m/s) */
const REVERSE_MAX = 8.5;

export interface GroundHit { dist: number; nx: number; ny: number; nz: number; grip: Grip }
/** Zem pod bodem ve směru −(ux, uy, uz) nejvýš `max` metrů; vyplní `out`, false = kolo ve vzduchu. */
export type GroundProbe = (x: number, y: number, z: number, ux: number, uy: number, uz: number, max: number, out: GroundHit) => boolean;

export interface Wheel {
  readonly x: number; readonly z: number; readonly front: boolean; readonly side: number;
  /** otáčky (rad/s), délka pružiny (m), svislé zatížení (N), úhel řízení (rad) */
  spin: number; length: number; load: number; steer: number;
  contact: boolean;
  /** podélný skluz a směrová úchylka (rad): zvuk, stopy a kouř */
  slip: number; angle: number;
  hit: GroundHit;
}

export class CarWheels {
  readonly wheels: Wheel[];
  readonly steering = new SteerFilter();
  /** ABS, protiprokluz a stabilizace */
  assists = true;
  /** podélná a boční rychlost (m/s, vlevo +), úhel smyku (rad), úhel volantu (rad) po posledním kroku */
  forward = 0; lateral = 0; slide = 0; steer = 0;
  private readonly susp;

  constructor(readonly model: CarModel, readonly body: RBody, private probe: GroundProbe) {
    this.susp = suspension(model);
    const zf = model.wheelbase * (1 - model.front), zr = -model.wheelbase * model.front;
    this.wheels = [[1, zf], [-1, zf], [1, zr], [-1, zr]].map(([side, z]) => ({
      x: side * model.track / 2, z, side, front: z > 0, spin: 0, length: this.susp.rest, load: 0, steer: 0, contact: false, slip: 0, angle: 0,
      hit: { dist: 0, nx: 0, ny: 1, nz: 0, grip: { peak: 1, slide: 0.8 } },
    }));
  }

  /** srovná otáčky kol s rychlostí vozu (nasednutí, přesun) */
  reset(speed = 0): void {
    this.steering.reset();
    for (const w of this.wheels) { w.spin = speed / this.model.wheelR; w.length = this.susp.rest; }
  }
  /** průměrné otáčky nápravy (rad/s), pro kresbu */
  axleSpin(front: boolean): number { const [a, b] = this.wheels.filter((w) => w.front === front); return (a.spin + b.spin) / 2; }
  get grounded(): number { return this.wheels.reduce((n, w) => n + +w.contact, 0); }
  /** výška středu kola nad těžištěm v souřadnicích vozu, pro kresbu */
  hubY(w: Wheel): number { return this.susp.attach - w.length; }

  step(input: DriverInput, dt: number): void {
    const { model: m, body, susp, wheels, probe } = this;
    const p = body.translation(), q = body.rotation(), lin = body.linvel(), ang = body.angvel();
    // osy vozu: a = vlevo, u = nahoru, f = vpřed
    const ax = 1 - 2 * (q.y * q.y + q.z * q.z), ay = 2 * (q.x * q.y + q.w * q.z), az = 2 * (q.x * q.z - q.w * q.y);
    const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
    const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const vf = lin.x * fx + lin.y * fy + lin.z * fz, vs = lin.x * ax + lin.y * ay + lin.z * az;
    const speed = Math.hypot(lin.x, lin.y, lin.z), yaw = ang.x * ux + ang.y * uy + ang.z * uz;

    let grounded = 0, peak = 0, slideMu = 0;
    for (const w of wheels) {
      const x = p.x + ax * w.x + ux * susp.attach + fx * w.z, y = p.y + ay * w.x + uy * susp.attach + fy * w.z, z = p.z + az * w.x + uz * susp.attach + fz * w.z;
      w.contact = uy > 0.2 && probe(x, y, z, ux, uy, uz, susp.max + m.wheelR, w.hit);
      w.length = w.contact ? Math.min(susp.max, w.hit.dist - m.wheelR) : susp.max;
      if (w.contact) { grounded++; peak += w.hit.grip.peak; slideMu += w.hit.grip.slide; }
    }
    const grip: Grip = grounded ? { peak: peak / grounded * m.grip, slide: slideMu / grounded * m.grip } : { peak: 0.8, slide: 0.6 };

    this.forward = vf; this.lateral = vs;
    this.slide = speed > 2 ? Math.atan2(vs, Math.abs(vf)) : 0;
    const command = this.steering.step(input.steer, input.device, vf, dt);
    this.steer = steerAngle(m, command, vf, vf > 0 ? this.slide : 0, grip);

    // pedál: proti směru jízdy brzdí, jinak žene; bez pedálu brzdí motor a stojící auto drží
    const pedal = Number.isFinite(input.pedal) ? Math.max(-1, Math.min(1, input.pedal)) : 0;
    const braking = pedal * vf < 0 && Math.abs(vf) > 0.4, reverse = pedal < 0 && !braking;
    let force = 0;
    if (!braking && pedal) force = reverse ? pedal * driveForce(m, 0) * 0.6 * Math.max(0, Math.min(1, (REVERSE_MAX + vf) / 1.5)) : pedal * driveForce(m, Math.max(0, vf));
    const hold = !pedal && Math.abs(vf) < 1.5, brake = braking ? Math.abs(pedal) : hold ? 0.25 : 0;
    const engine = pedal ? 0 : 0.4 * m.mass * Math.min(1, Math.abs(vf) / 3);

    if (speed > 0.05) { const k = -dragForce(m, speed) / speed * dt; body.applyImpulse({ x: lin.x * k, y: lin.y * k, z: lin.z * k }, true); }
    if (this.assists && grounded > 1) {
      const t = stabilityYaw(m, this.steer, vf, this.slide, yaw, grip, input.handbrake) * m.inertia[1] * dt;
      if (t) body.applyTorqueImpulse({ x: ux * t, y: uy * t, z: uz * t }, true);
    }
    if (!grounded) {
      // ve vzduchu zmírní klopení a náklon, ať auto po skoku dopadne na kola
      const k = -1.5 * dt, a = (ang.x * ax + ang.y * ay + ang.z * az) * m.inertia[0] * k, r = (ang.x * fx + ang.y * fy + ang.z * fz) * m.inertia[2] * k;
      body.applyTorqueImpulse({ x: ax * a + fx * r, y: ay * a + fy * r, z: az * a + fz * r }, true);
    }

    // zadní kola brzdí obě podle horší strany (jako skutečné ABS), ať auto na půl ledu neroztočí
    const rearPeak = m.grip * Math.min(wheels[2].contact ? wheels[2].hit.grip.peak : 9, wheels[3].contact ? wheels[3].hit.grip.peak : 9);
    const quarter = m.mass / 4, h = dt / SUB, R = m.wheelR;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], hit = w.hit;
      w.steer = w.front ? wheelSteer(m, this.steer, w.side) : 0;
      const driven = (w.front ? m.driveFront : 1 - m.driveFront) / 2;
      if (!w.contact) {
        w.load = 0; w.slip = 0; w.angle = 0;
        w.spin += force * driven * 2 * R / m.wheelI * dt * 0.02;
        continue;
      }
      const nx = hit.nx, ny = hit.ny, nz = hit.nz;
      // rameno od těžiště k dotyku
      const rx = ax * w.x + ux * (susp.attach - hit.dist) + fx * w.z, ry = ay * w.x + uy * (susp.attach - hit.dist) + fy * w.z, rz = az * w.x + uz * (susp.attach - hit.dist) + fz * w.z;
      const vx = lin.x + ang.y * rz - ang.z * ry, vy = lin.y + ang.z * rx - ang.x * rz, vz = lin.z + ang.x * ry - ang.y * rx;
      const other = wheels[i ^ 1];
      // rychlost od vozovky; tlumič brzdí roztažení víc než stlačení a doraz energii pohltí, ať auto po skoku neodskočí
      const away = (vx * nx + vy * ny + vz * nz) / Math.max(0.35, nx * ux + ny * uy + nz * uz);
      let F = quarter * (susp.rate * (susp.max - w.length) - susp.damp * (away > 0 ? 1.7 : 1) * away);
      F += m.antiRoll * (other.length - w.length) * 0.5;
      if (w.length < m.lenMin) F += quarter * susp.rate * 8 * (m.lenMin - w.length) * (away > 0 ? 0.15 : 1);
      F = Math.max(0, Math.min(F, quarter * G * 6));
      w.load = F;
      // směr kola v rovině vozovky a kolmo na něj (vlevo)
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      let dx = fx * cs + ax * sn, dy = fy * cs + ay * sn, dz = fz * cs + az * sn;
      const dn = dx * nx + dy * ny + dz * nz; dx -= dn * nx; dy -= dn * ny; dz -= dn * nz;
      const dLen = Math.hypot(dx, dy, dz);
      if (dLen < 1e-6) {
        w.slip = 0; w.angle = 0;
        const N = F * dt;
        body.applyImpulseAtPoint({ x: nx * N, y: ny * N, z: nz * N }, { x: p.x + rx, y: p.y + ry, z: p.z + rz }, true);
        continue;
      }
      const dl = 1 / dLen; dx *= dl; dy *= dl; dz *= dl;
      const sx = ny * dz - nz * dy, sy = nz * dx - nx * dz, sz = nx * dy - ny * dx;
      let vl = vx * dx + vy * dy + vz * dz, vt = vx * sx + vy * sy + vz * sz, Jl = 0, Jt = 0;
      const vl0 = vl, peak = hit.grip.peak * m.grip, slide = hit.grip.slide * m.grip, limit = 0.97 * (w.front ? peak : rearPeak) * F * R;
      let drive = force * driven * R;
      if (this.assists) drive = Math.max(-limit, Math.min(limit, drive));
      const share = (w.front ? m.brakeFront : 1 - m.brakeFront) / 2, tyreMass = m.mass * G * R;
      const abs = this.assists && Math.abs(vl) > 1.5 && !(input.handbrake && !w.front);
      let stop = brake * m.brakeG * tyreMass * share;
      if (abs) stop = Math.min(stop, limit);
      stop += engine * driven * R;
      if (!w.front && input.handbrake) stop = Math.max(stop, tyreMass * 0.3);
      const mLong = Math.min(quarter, 0.7 * this.effective(rx, ry, rz, dx, dy, dz, ax, ay, az, ux, uy, uz, fx, fy, fz));
      const mLat = Math.min(quarter * 0.8, 0.6 * this.effective(rx, ry, rz, sx, sy, sz, ax, ay, az, ux, uy, uz, fx, fy, fz));
      const mSpin = 1 / (1 / mLong + R * R / m.wheelI), mu = peak * F, ratio = slide / peak;
      for (let j = 0; j < SUB; j++) {
        const den = Math.max(1.2, Math.abs(vl)), sl = (w.spin * R - vl) / den / SLIP_PEAK, sa = -vt / den / ALPHA_PEAK, sg = Math.hypot(sl, sa);
        const dir = Math.sign(vl) || 1;
        // za vrcholem křivky regulace povolí, jinak se kolo utrhne
        const T = this.assists && sl * Math.sign(drive) > 1 ? drive * 0.5 : drive;
        const mag = sg > 1e-6 ? mu * tyre(sg, ratio) / sg : 0;
        // síla nesmí v podkroku obrátit skluz (jinak kmitá v malé rychlosti)
        const capL = Math.abs((w.spin * R - vl) / h + T * R / m.wheelI) * mSpin, capT = Math.abs(vt) * mLat / h;
        const Fl = Math.max(-capL, Math.min(capL, mag * sl)), Ft = Math.max(-capT, Math.min(capT, LAT * mag * sa));
        w.slip = sl * SLIP_PEAK; w.angle = Math.atan(-sa * ALPHA_PEAK);
        w.spin += (T - Fl * R) / m.wheelI * h;
        const db = (abs && sl * dir < -1 ? stop * 0.5 : stop) / m.wheelI * h;
        w.spin = Math.abs(w.spin) <= db ? 0 : w.spin - Math.sign(w.spin) * db;
        vl += Fl / mLong * h; vt += Ft / mLat * h; Jl += Fl * h; Jt += Ft * h;
      }
      // stojící zabrzděné kolo: impulz jen do zastavení, ve svahu i proti tíze
      if (Math.abs(vl0) < 0.3 && stop > engine * R && !force) Jl = Math.max(-mu * dt, Math.min(mu * dt, (G * dy * dt - 0.8 * vl0) * quarter));
      const N = F * dt, cx = p.x + rx, cy = p.y + ry, cz = p.z + rz, up = ROLL_ARM * m.cg;
      body.applyImpulseAtPoint({ x: nx * N + dx * Jl, y: ny * N + dy * Jl, z: nz * N + dz * Jl }, { x: cx, y: cy, z: cz }, true);
      body.applyImpulseAtPoint({ x: sx * Jt, y: sy * Jt, z: sz * Jt }, { x: cx + ux * up, y: cy + uy * up, z: cz + uz * up }, true);
    }
  }

  /** účinná hmotnost vozu v dotyku ve směru d (natáčení a náklon ji snižují) */
  private effective(rx: number, ry: number, rz: number, dx: number, dy: number, dz: number, ax: number, ay: number, az: number, ux: number, uy: number, uz: number, fx: number, fy: number, fz: number): number {
    const cx = ry * dz - rz * dy, cy = rz * dx - rx * dz, cz = rx * dy - ry * dx, I = this.model.inertia;
    return 1 / (1 / this.model.mass + (cx * ax + cy * ay + cz * az) ** 2 / I[0] + (cx * ux + cy * uy + cz * uz) ** 2 / I[1] + (cx * fx + cy * fy + cz * fz) ** 2 / I[2]);
  }
}
