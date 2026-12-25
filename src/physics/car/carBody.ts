// Těleso auta v Rapieru a dotyk karoserie se zemí. Kolider karoserie naráží do stěn, předmětů a jiných aut, výškové pole
// města ale vynechává: to je po 3 m a na hraně nábřeží ční až o výšku schodu do vozovky. Zem pro karoserii proto dodává
// stejný `GroundProbe` jako pro kola a počítá se jen v rozích, které jsou opravdu pod ní.
import { CAR_GROUPS, type RBody, type RWorld, type Rapier } from '../PhysicsWorld';
import type { GroundHit, GroundProbe } from './CarWheels';
import { GRAVITY_MPS2 as G } from '../../vehicles/roadPhysics';
import type { CarModel } from './carModel';

/** odkud nad rohem se hledá zem (m): o tolik smí být roh nejvýš pod povrchem */
const LIFT = 1;
/** nejvyšší rychlost vytlačení rohu ze země (m/s) a její nárůst na metr hloubky */
const PUSH = 1.5, PUSH_RATE = 6;
/** schod vyšší než tohle nad spodkem karoserie je stěna, nepřejede se (m) */
const STEP = 0.35;
const FRICTION = 0.5;

/** Těleso s počátkem v těžišti; `y` = výška těžiště. */
export function createCarBody(R: Rapier, world: RWorld, m: CarModel, x: number, y: number, z: number): RBody {
  const [ix, iy, iz] = m.inertia, [hx, hy, hz] = m.half;
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCanSleep(false).setSoftCcdPrediction(0.5)
    .setAdditionalMassProperties(m.mass, { x: 0, y: 0, z: 0 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 }));
  world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, m.clearance + hy - m.cg, -m.cgZ)
    .setDensity(0).setFriction(0.4).setCollisionGroups(CAR_GROUPS), body);
  return body;
}

/** Dotyk osmi rohů karoserie se zemí: škrtnutí spodkem, převrácení na bok a střechu, čelo proti schodu. */
export class HullContact {
  /** rohů na zemi a nejprudší náraz (m/s) v posledním kroku: zvuk a poškození */
  touching = 0; impact = 0;
  private readonly corners: { x: number; y: number; z: number }[] = [];
  private readonly hit: GroundHit = { dist: 0, nx: 0, ny: 1, nz: 0, grip: { peak: 1, slide: 0.8 } };

  constructor(private model: CarModel, private body: RBody, private probe: GroundProbe) {
    const [hx, hy, hz] = model.half, low = model.clearance - model.cg;
    for (const y of [low, low + 2 * hy]) for (const x of [hx, -hx]) for (const z of [hz, -hz]) this.corners.push({ x, y, z: z - model.cgZ });
  }

  /** volá se po `CarWheels.step` a před `world.step()` */
  step(dt: number): void {
    const { body, hit } = this, p = body.translation(), q = body.rotation();
    this.touching = 0; this.impact = 0;
    const deep = this.corners.map((c) => {
      const v = rotate(q, c.x, c.y, c.z), found = this.probe(p.x + v.x, p.y + v.y + LIFT, p.z + v.z, 0, 1, 0, LIFT, hit);
      return { v, pen: found ? LIFT - hit.dist : 0, top: p.y + v.y + LIFT - hit.dist, nx: hit.nx, ny: hit.ny, nz: hit.nz };
    }).filter((c) => c.pen > 0);
    this.touching = deep.length;
    if (!deep.length) return;
    // země pod středem vozu: roh hluboko pod výrazně vyšší zemí je čelo ve schodu, ne dopad
    const under = this.probe(p.x, p.y + LIFT, p.z, 0, 1, 0, LIFT + 3, hit) ? p.y + LIFT - hit.dist : -Infinity;
    // dva průchody postupných impulzů: rohy se o váhu podělí
    for (let pass = 0; pass < 2; pass++) for (const c of deep) {
      const { v } = c, lin = body.linvel(), ang = body.angvel(), at = { x: p.x + v.x, y: p.y + v.y, z: p.z + v.z };
      let vx = lin.x + ang.y * v.z - ang.z * v.y, vy = lin.y + ang.z * v.x - ang.x * v.z, vz = lin.z + ang.x * v.y - ang.y * v.x;
      if (c.pen > STEP && c.top - under > STEP) {
        // zastaví jen pohyb dovnitř (ve výšce těžiště, ať auto neklopí), vycouvat jde vždy
        const l = Math.hypot(v.x, v.z) || 1, ox = v.x / l, oz = v.z / l, into = vx * ox + vz * oz;
        if (into > 0) {
          const r = { x: v.x, y: 0, z: v.z };
          this.impact = Math.max(this.impact, into);
          const J = into * this.effective(q, r, ox, 0, oz);
          body.applyImpulseAtPoint({ x: -ox * J, y: 0, z: -oz * J }, { x: at.x, y: p.y, z: at.z }, true);
        }
        continue;
      }
      const vn = vx * c.nx + vy * c.ny + vz * c.nz;
      this.impact = Math.max(this.impact, -vn);
      const J = (Math.min(PUSH, Math.max(0, c.pen - 0.01) * PUSH_RATE) + G * dt - vn) * this.effective(q, v, c.nx, c.ny, c.nz);
      if (J <= 0) continue;
      vx -= vn * c.nx; vy -= vn * c.ny; vz -= vn * c.nz;
      const vt = Math.hypot(vx, vy, vz), F = vt > 1e-4 ? Math.min(FRICTION * J, vt * this.effective(q, v, vx / vt, vy / vt, vz / vt)) / vt : 0;
      body.applyImpulseAtPoint({ x: c.nx * J - vx * F, y: c.ny * J - vy * F, z: c.nz * J - vz * F }, at, true);
    }
  }

  /** účinná hmotnost v bodě r od těžiště ve směru d */
  private effective(q: Quat, r: Vec, dx: number, dy: number, dz: number): number {
    const c = rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, r.y * dz - r.z * dy, r.z * dx - r.x * dz, r.x * dy - r.y * dx), I = this.model.inertia;
    return 1 / (1 / this.model.mass + c.x ** 2 / I[0] + c.y ** 2 / I[1] + c.z ** 2 / I[2]);
  }
}

interface Vec { x: number; y: number; z: number }
interface Quat extends Vec { w: number }
function rotate(q: Quat, x: number, y: number, z: number): Vec {
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return { x: x + q.w * tx + q.y * tz - q.z * ty, y: y + q.w * ty + q.z * tx - q.x * tz, z: z + q.w * tz + q.x * ty - q.y * tx };
}
