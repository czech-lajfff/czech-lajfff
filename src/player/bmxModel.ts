import * as T from 'three';
import { ColorGeo, vehicleVcMat } from '../vehicles/colorGeo';
import { BMX_BASE, BMX_CRANK, BMX_CRANK_R, BMX_GRIP, BMX_HEAD, BMX_HEAD_TILT, BMX_PEDAL_TOP, BMX_PEDAL_X, BMX_SEAT, BMX_WHEEL_R } from './bmxRig';

type P3 = readonly [number, number, number];

export interface BmxModel {
  readonly root: T.Group;
  /** rám se zadním kolem a klikami; `rotation.y` ho otočí kolem osy řízení (tailwhip) */
  readonly frame: T.Group;
  /** řídítka, vidlice a přední kolo; `rotation.y` = natočení řízení i barspin */
  readonly steer: T.Group;
  /** `rotation.x` = úhel klik */
  readonly crank: T.Group;
  /** levý a pravý pedál, volně se otáčejí na klice */
  readonly pedals: readonly [T.Group, T.Group];
  /** zadní a přední kolo; `rotation.x` = odvalení */
  readonly wheels: readonly [T.Group, T.Group];
}

const FRAME = '#31545a', DARK = '#222426', METAL = '#a9afb0', RUBBER = '#17191a';
const TYRE = 0.027;

/** kulatá trubka mezi dvěma body */
function tube(g: ColorGeo, a: P3, b: P3, r: number, color: string, seg = 8): void {
  const va = new T.Vector3(...a), dir = new T.Vector3(...b).sub(va), geo = new T.CylinderGeometry(r, r, dir.length(), seg, 1);
  geo.deleteAttribute('uv');
  g.add(geo, color, new T.Matrix4().compose(va.addScaledVector(dir, 0.5), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.clone().normalize()), new T.Vector3(1, 1, 1)));
}

function ring(g: ColorGeo, radius: number, r: number, sides: number, seg: number, color: string): void {
  const t = new T.TorusGeometry(radius, r, sides, seg);
  t.deleteAttribute('uv');
  g.add(t.rotateY(Math.PI / 2), color);
}

function wheelGeometry(): T.BufferGeometry {
  const g = new ColorGeo();
  ring(g, BMX_WHEEL_R - TYRE, TYRE, 8, 28, RUBBER);
  ring(g, BMX_WHEEL_R - 2 * TYRE, 0.011, 5, 28, DARK);
  for (let i = 0; i < 18; i++) { // výplet střídavě z obou přírub náboje, tečně k němu
    const a = i / 18 * Math.PI * 2, b = a + (i % 4 < 2 ? 0.9 : -0.9), rim = BMX_WHEEL_R - 2 * TYRE;
    g.bar([i % 2 ? 0.025 : -0.025, Math.cos(b) * 0.022, Math.sin(b) * 0.022], [0, Math.cos(a) * rim, Math.sin(a) * rim], 0.0032, METAL);
  }
  g.cyl(0.02, 0.09, 10, 0, 0, 0, '#34383a', 'x');
  g.cyl(0.028, 0.008, 10, 0.027, 0, 0, '#34383a', 'x').cyl(0.028, 0.008, 10, -0.027, 0, 0, '#34383a', 'x');
  return g.build();
}

const mesh = (g: T.BufferGeometry): T.Mesh => {
  const m = new T.Mesh(g, vehicleVcMat);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const group = (name: string, ...children: T.Object3D[]): T.Group => {
  const g = new T.Group();
  g.name = name;
  if (children.length) g.add(...children);
  return g;
};
const pegs = (g: ColorGeo, y: number, z: number): void => {
  for (const s of [-1, 1]) g.cyl(0.019, 0.105, 10, s * 0.112, y, z, DARK, 'x');
};

/** Bezejmenné freestyle BMX s 20″ koly podle rozměrů v `bmxRig.ts`: nízký rám, vysoká řídítka a stupačky na osách. */
export function createBmxModel(): BmxModel {
  const wheelGeo = wheelGeometry(), rear = group('bmx-wheel-rear', mesh(wheelGeo)), front = group('bmx-wheel-front', mesh(wheelGeo));
  const [cy, cz] = BMX_CRANK, [sy, sz] = BMX_SEAT, [hy, hz] = BMX_HEAD, ct = Math.cos(BMX_HEAD_TILT), st = Math.sin(BMX_HEAD_TILT);
  /** bod na ose řízení, `d` metrů pod jejím horním koncem */
  const head = (d: number): P3 => [0, hy - d * ct, hz + d * st];

  const f = new ColorGeo(), bb: P3 = [0, cy, cz], cluster: P3 = [0, 0.545, 0.265];
  tube(f, head(0), head(0.115), 0.023, FRAME, 10);
  tube(f, bb, head(0.085), 0.019, FRAME);
  tube(f, cluster, head(0.03), 0.016, FRAME);
  tube(f, bb, [0, 0.575, 0.255], 0.0155, FRAME);
  f.cyl(0.024, 0.075, 10, 0, cy, cz, FRAME, 'x');
  for (const s of [-1, 1]) {
    const axle: P3 = [s * 0.055, BMX_WHEEL_R, 0];
    tube(f, axle, [s * 0.036, BMX_WHEEL_R + 0.028, 0.28], 0.0095, FRAME, 6);
    tube(f, [s * 0.036, BMX_WHEEL_R + 0.028, 0.28], [s * 0.02, cy, cz], 0.0095, FRAME, 6);
    tube(f, axle, [s * 0.036, 0.475, 0.2], 0.0085, FRAME, 6);
    tube(f, [s * 0.036, 0.475, 0.2], [s * 0.006, 0.54, 0.262], 0.0085, FRAME, 6);
    f.box(0.008, 0.04, 0.05, s * 0.055, BMX_WHEEL_R, 0.006, DARK);
  }
  pegs(f, BMX_WHEEL_R, 0);
  // krátká sedlovka a úzké sedlo se zvednutou špičkou
  tube(f, [0, 0.56, 0.26], [0, sy - 0.03, sz + 0.03], 0.0125, DARK);
  f.loft([[-0.018, 0.17], [0.018, 0.17], [0.045, 0], [0.07, -0.08], [0.045, -0.115], [-0.045, -0.115], [-0.07, -0.08], [-0.045, 0]].map(([x, z]) => [x, z + sz] as const), sy - 0.035,
    [[-0.012, 0.165], [0.012, 0.165], [0.036, 0], [0.062, -0.08], [0.038, -0.11], [-0.038, -0.11], [-0.062, -0.08], [-0.036, 0]].map(([x, z]) => [x, z + sz] as const), sy, DARK);
  // řetěz a zadní pastorek na pravé straně
  f.cyl(0.02, 0.008, 9, -0.042, BMX_WHEEL_R, 0, METAL, 'x');
  for (const e of [-1, 1]) f.bar([-0.042, BMX_WHEEL_R + e * 0.02, 0], [-0.042, cy + e * 0.05, cz], 0.007, '#3b3f41');

  const c = new ColorGeo();
  c.cyl(0.0095, 0.15, 8, 0, 0, 0, METAL, 'x').cyl(0.052, 0.006, 20, -0.042, 0, 0, DARK, 'x');
  for (const s of [-1, 1]) {
    c.bar([s * 0.066, 0, -s * 0.012], [s * 0.074, 0, s * (BMX_CRANK_R + 0.01)], 0.02, DARK);
    c.cyl(0.0065, 0.1, 6, s * 0.115, 0, s * BMX_CRANK_R, METAL, 'x');
  }
  const pedalGeo = new ColorGeo().box(0.095, BMX_PEDAL_TOP * 2, 0.098, 0, 0, 0, '#2b2d2f').build();
  const pedals = [1, -1].map((s) => {
    const p = group(s > 0 ? 'bmx-pedal-left' : 'bmx-pedal-right', mesh(pedalGeo));
    p.position.set(s * BMX_PEDAL_X, 0, s * BMX_CRANK_R);
    return p;
  }) as [T.Group, T.Group];
  const crank = group('bmx-crank', mesh(c.build()), ...pedals);
  crank.position.set(0, cy, cz);

  rear.position.set(0, BMX_WHEEL_R, 0);
  // vnitřní skupina vrací soustavu kola, vnější se otáčí kolem osy řízení
  const body = group('bmx-frame-body', mesh(f.build()), crank, rear), frame = group('bmx-frame', body);
  frame.position.set(0, hy, hz); frame.rotation.x = -BMX_HEAD_TILT;
  body.rotation.x = BMX_HEAD_TILT;
  body.position.set(0, -hy, -hz).applyEuler(body.rotation);

  // soustava řízení: y podél osy nahoru, počátek na horním konci hlavové trubky
  const dy = BMX_WHEEL_R - hy, dz = BMX_BASE - hz, ay = dy * ct - dz * st, az = dy * st + dz * ct;
  const b = new ColorGeo(), crown = ay + 0.292;
  tube(b, [0, crown, 0], [0, 0.012, 0], 0.0145, DARK);
  b.box(0.125, 0.026, 0.036, 0, crown, 0, DARK);
  for (const s of [-1, 1]) {
    tube(b, [s * 0.055, crown, 0], [s * 0.055, ay, az], 0.013, DARK);
    // dvoudílná řídítka: svislé části, příčka a gripy mírně dozadu
    tube(b, [0, 0.05, 0.05], [s * 0.06, 0.05, 0.05], 0.0111, METAL);
    tube(b, [s * 0.06, 0.05, 0.05], [s * 0.19, BMX_GRIP[1] - 0.012, 0.048], 0.0111, METAL);
    tube(b, [s * 0.19, BMX_GRIP[1] - 0.012, 0.048], [s * 0.37, BMX_GRIP[1] + 0.008, 0.018], 0.0111, METAL);
    tube(b, [s * 0.232, BMX_GRIP[1] - 0.007, 0.041], [s * 0.372, BMX_GRIP[1] + 0.008, 0.018], 0.0155, RUBBER);
  }
  tube(b, [-0.152, 0.22, 0.049], [0.152, 0.22, 0.049], 0.008, METAL, 6);
  b.box(0.05, 0.05, 0.075, 0, 0.037, 0.026, DARK);
  pegs(b, ay, az);
  front.position.set(0, ay, az);
  const steer = group('bmx-bars', mesh(b.build()), front);
  steer.position.set(0, hy, hz); steer.rotation.x = -BMX_HEAD_TILT;

  return { root: group('bmx-bike', frame, steer), frame, steer, crank, pedals, wheels: [rear, front] };
}
