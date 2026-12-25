// Obecný historizující stejnokroj stráže u Hradu pro Ultra: vlastní návrh, záměrně nenapodobuje skutečné uniformy Hradní
// stráže (docs/POSTAVY-ULTRA.md). Trup je síť trička, rukávy z košile, od opasku dolů vlastní šos; stojáček, knoflíky
// a nárameníky se kladou na povrch změřený paprsky.
import * as THREE from 'three';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import { bodyCaches } from './ultraBuild';
import type { UltraBodyData, UltraPart } from './ultraAssets';
import { beltHeight, fitHead, guardCap, Sheet } from './ultraGear';
import type { CastleUniform } from './ultraGearLook';
import { CASTLE_COLORS, GUARD_BUTTONS } from './ultraMaterials';
import { ultraBone } from './ultraRig';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const smooth = THREE.MathUtils.smoothstep;
const PEWTER = '#b4b6b4';

/** výška vrstvy trojúhelníků pro vodorovné paprsky (m) */
const ROW = 0.01;
/** trojúhelníky oděvu odsazené po normále: paprsek vrátí nejvzdálenější zásah */
export class Surface {
  private readonly t: number[] = [];
  /** trojúhelníky podle výšky: vodorovný paprsek zkouší jen ty ve své vrstvě */
  private rows: Map<number, number[]> | null = null;
  add(part: UltraPart, puff: number): this {
    const p = part.geometry.getAttribute('position'), n = part.geometry.getAttribute('normal');
    for (let i = 0; i < part.index.length; i++) { const k = part.index[i]; this.t.push(p.getX(k) + n.getX(k) * puff, p.getY(k) + n.getY(k) * puff, p.getZ(k) + n.getZ(k) * puff); }
    this.rows = null;
    return this;
  }
  private row(y: number): number[] {
    const t = this.t;
    if (!this.rows) {
      this.rows = new Map();
      for (let i = 0; i < t.length; i += 9) {
        const low = Math.min(t[i + 1], t[i + 4], t[i + 7]), high = Math.max(t[i + 1], t[i + 4], t[i + 7]), pad = 1e-6 + (high - low) * 1e-3;
        for (let r = Math.floor((low - pad) / ROW); r <= Math.floor((high + pad) / ROW); r++) { const list = this.rows.get(r); if (list) list.push(i); else this.rows.set(r, [i]); }
      }
    }
    return this.rows.get(Math.floor(y / ROW)) ?? [];
  }
  /** vzdálenost od počátku; `max` omezí délku, `min` = co vrátit bez zásahu */
  far(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max = 9, none = -1): number {
    const t = this.t, row = dy === 0 ? this.row(oy) : null, n = row ? row.length : t.length / 9;
    let best = none;
    for (let j = 0; j < n; j++) {
      const i = row ? row[j] : j * 9;
      const ax = t[i], ay = t[i + 1], az = t[i + 2], ex = t[i + 3] - ax, ey = t[i + 4] - ay, ez = t[i + 5] - az, fx = t[i + 6] - ax, fy = t[i + 7] - ay, fz = t[i + 8] - az;
      const px = dy * fz - dz * fy, py = dz * fx - dx * fz, pz = dx * fy - dy * fx, det = ex * px + ey * py + ez * pz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
      if (u < -1e-4 || u > 1.0001) continue;
      const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < -1e-4 || u + v > 1.0001) continue;
      const d = (fx * qx + fy * qy + fz * qz) / det;
      if (d > best && d < max) best = d;
    }
    return best;
  }
}

export interface GuardParts {
  /** pevné kusy na kostech hry; `rifle` má dvě polohy */
  rigid: { bone: number; geometry: THREE.BufferGeometry; name: string }[];
  skirt: THREE.BufferGeometry;
  rifle: THREE.BufferGeometry;
  /** nasazení oděvu nad tělem (m) */
  puff: number;
  belt: number;
  /** dolní okraj šosu */
  hem: number;
}

const cache = new Map<string, GuardParts>();
bodyCaches.push(cache);
export function guardParts(id: string, body: UltraBodyData, dims: AvatarDims, uniform: CastleUniform): GuardParts {
  const key = `${id}:${uniform}`;
  let p = cache.get(key);
  if (!p) cache.set(key, p = build(body, dims, uniform));
  return p;
}

const PUFF: Record<CastleUniform, number> = { light: 0.004, dark: 0.004, coat: 0.011 };

function build(body: UltraBodyData, dims: AvatarDims, uniform: CastleUniform): GuardParts {
  const rest = body.bones, k = dims.height / 1.78, coat = uniform === 'coat', col = CASTLE_COLORS[uniform], puff = PUFF[uniform];
  const tee = body.parts.get('tee')!, shirt = body.parts.get('shirt')!, jeans = body.parts.get('jeans')!, skin = body.parts.get('skin')!;
  const torso = new Surface().add(tee, puff), flesh = new Surface().add(skin, 0), hips = new Surface().add(tee, puff).add(jeans, 0.006), arm = new Surface().add(shirt, puff + 0.002);
  const shoulder = rest[BONE.L_UPPER_ARM][1], belt = beltHeight(body, dims), chest = rest[BONE.CHEST], pelvis = rest[BONE.PELVIS];
  /** přední strana trupu, vyhlazená přes hrany sítě */
  const memo = new Map<number, number>();
  const front = (x: number, y: number) => {
    let s = 0;
    for (const [dx, dy, w] of [[0, 0, 2], [0.012, 0, 1], [-0.012, 0, 1], [0, 0.012, 1], [0, -0.012, 1]]) {
      const qx = Math.round((x + dx) * 500), qy = Math.round((y + dy) * 500), key = (qx + 500) * 2000 + qy;
      let z = memo.get(key);
      if (z === undefined) memo.set(key, z = torso.far(qx / 500, qy / 500, 0, 0, 0, 1, 0.4, 0.1));
      s += z * w;
    }
    return s / 6;
  };
  /** povrch ramen pod bodem krku */
  const throat = shoulder + 0.082 * k;
  const top = (x: number, z: number): number | null => { const d = Math.max(torso.far(x, 1, z, 0, 1, 0, throat - 1), flesh.far(x, 1, z, 0, 1, 0, throat - 1)); return d > 0.25 ? Math.min(throat - 0.03, d + 1) : null; };

  // krk: poloměr podle azimutu ve výšce horního okraje límce
  const NECK_Z = 0.022 * k, N = 48;
  const raw = Array.from({ length: N }, (_, i) => Math.min(0.074 * k, flesh.far(0, throat, NECK_Z, Math.sin(i / N * TAU), 0, Math.cos(i / N * TAU), 0.1, 0.06)));
  const neckR = (az: number) => { const f = ((az / TAU) % 1 + 1) % 1 * N, i = Math.floor(f); let s = 0; for (let j = -2; j <= 3; j++) s += raw[(i + j + N) % N]; return s / 6; };
  const ringAt = (az: number, out: number, y: number): [number, number, number] => [Math.sin(az) * (neckR(az) + out), y, NECK_Z + Math.cos(az) * (neckR(az) + out)];
  /** bod položený na ramena; za okrajem ramen látka přepadá dolů */
  const drape = (az: number, out: number, lift: number): [number, number, number] => {
    let o = out, y: number | null = null, p = ringAt(az, o, 0);
    for (; o > 0.004 && (y = top(p[0], p[2])) === null; o -= 0.004) p = ringAt(az, o - 0.004, 0);
    const over = Math.max(0, out - o);
    if (Math.cos(az) < 0) y = Math.max(y ?? 0, throat - 0.045 - o * 0.9); // na zádech drží tvar u krku
    p = ringAt(az, o + over * 0.35, (y ?? throat - 0.04) - over * 1.1 + lift);
    return p;
  };

  const up = new Sheet(), low = new Sheet();
  const stud = (s: Sheet, x: number, y: number, z: number, r = 0.0085) => s.metal(0.9).add(new THREE.SphereGeometry(r, 12, 8), PEWTER, new THREE.Matrix4().makeScale(1, 1, 0.55).setPosition(x, y, z)).metal(0);

  // zapnuto ke krku: hrdlo, navázání na trup s okrajem zajetým pod látku a stojáček s výložkou
  const lip = 0.011, rim = (az: number) => throat + 0.014 - 0.012 * Math.max(0, Math.cos(az));
  up.grid(64, 6, col.top, (u, v) => { const az = u * TAU; return ringAt(az, lip + 0.007 * v, THREE.MathUtils.lerp(rim(az), drape(az, 0.018, 0.001)[1], v)); });
  up.grid(64, 1, '#17191a', (u, v) => { const az = -u * TAU; return ringAt(az, lip * v, rim(az) - 0.004 * (1 - v)); });
  up.grid(56, 3, col.top, (u, v) => { const az = TAU * u, p = drape(az, 0.017 + 0.028 * v, 0.004 - 0.007 * v); if (v === 0) p[1] = Math.min(p[1], drape(az, 0.018, 0.001)[1]); return p; });
  const collar = (az: number, v: number, out: number): [number, number, number] => { const f = Math.max(0, Math.cos(az)); return ringAt(az, lip + 0.0035 + (0.005 + 0.007 * f) * v + out, throat + 0.018 - 0.012 * f - v * (0.06 + 0.013 * f)); };
  up.grid(72, 4, col.facing, (u, v) => collar((1.5 + 357 * u) * DEG, v, 0));
  up.grid(72, 1, col.top, (u, v) => collar((1.5 + 357 * u) * DEG, 0.07 * v, 0.0012));
  up.grid(1, 6, '#17191a', (u, v) => ringAt((u - 0.5) * 3 * DEG, lip + 0.004 + 0.012 * v, throat + 0.006 - v * 0.068));

  // nárameníky na horní straně ramen
  const sx = rest[BONE.L_UPPER_ARM][0];
  for (const s of [-1, 1]) {
    const at = (u: number, v: number): [number, number, number] => { const x = s * THREE.MathUtils.lerp(sx - 0.085 * k, sx + 0.012, u), z = (v - 0.5) * 0.052 * (s > 0 ? 1 : -1) + 0.002, y = Math.max(torso.far(x, 1.2, z, 0, 1, 0, 0.5, 0), arm.far(x, 1.2, z, 0, 1, 0, 0.5, 0)); return [x, (y || shoulder - 1.2) + 1.2 + 0.007, z]; };
    up.grid(12, 8, col.top, (u, v) => { const q = Math.min(1, Math.max(0, (v - 0.125) / 0.75)), e = Math.min(1, Math.max(0, (u - 1 / 12) / (10 / 12))), p = at(e, q); if (v < 0.01 || v > 0.99 || u < 0.01 || u > 0.99) p[1] -= 0.009; return p; });
    for (const v of [0, 1]) up.grid(10, 1, col.facing, (u, w) => { const p = at(u, Math.abs(v - 0.07 * w)); p[1] += 0.001; return p; });
    const b = at(0.12, 0.5); up.metal(0.9).add(new THREE.SphereGeometry(0.007, 10, 6), PEWTER, new THREE.Matrix4().makeScale(1, 0.6, 1).setPosition(b[0], b[1] + 0.002, b[2])).metal(0);
  }

  // dvě řady knoflíků, které se k pasu sbíhají (`GUARD_BUTTONS` je i v kresbě šosu)
  const rows = coat ? 4 : 6, first = shoulder - 0.045 * k, last = belt + 0.05;
  for (let i = 0; i < rows; i++) for (const s of [-1, 1]) {
    const t = i / (rows - 1), x = s * THREE.MathUtils.lerp(GUARD_BUTTONS.top, GUARD_BUTTONS.waist, t) * k, y = THREE.MathUtils.lerp(first, last, t);
    stud(up, x, y, front(x, y) + 0.003);
  }

  // šos od opasku: obvod podle boků, dolů se mírně rozšiřuje; váhy pánve přecházejí na stehna
  const hem = coat ? rest[BONE.L_SHIN][1] - 0.02 * k : pelvis[1] - 0.105 * k, flare = coat ? 0.05 : 0.016, COLS = 64, ROWS = coat ? 18 : 9;
  const zc = 0.012, radius: number[][] = [];
  for (let r = 0; r <= ROWS; r++) {
    const v = r / ROWS, y = THREE.MathUtils.lerp(belt + 0.012, hem, v);
    const line = Array.from({ length: COLS }, (_, c) => { const a = c / COLS * TAU; return (r < 2 ? torso : hips).far(0, Math.max(y, pelvis[1] - 0.09), zc, Math.sin(a), 0, Math.cos(a), 0.215, 0.1); });
    radius.push(line.map((_, c) => { let s = 0; for (let j = -3; j <= 3; j++) s += line[(c + j + COLS) % COLS]; return Math.max(s / 7, line[c]) + 0.007 + flare * v; }));
    if (r) for (let c = 0; c < COLS; c++) radius[r][c] = Math.max(radius[r][c], radius[r - 1][c]);
  }
  const skirt = new THREE.BufferGeometry();
  {
    const pos: number[] = [], uv: number[] = [], meta: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
    const L = BONE.L_THIGH, R = BONE.R_THIGH;
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
      const a = c / COLS * TAU, y = THREE.MathUtils.lerp(belt + 0.012, hem, r / ROWS), d = radius[r][c % COLS];
      // vzadu záhyb rozparku
      const vent = Math.exp(-(((a - Math.PI) / 0.1) ** 2)) * 0.012 * r / ROWS, x = Math.sin(a) * (d - vent), z = zc + Math.cos(a) * (d - vent);
      pos.push(x, y, z); uv.push(a / TAU * 1.05, y); meta.push(2, 0, 0, 0);
      const w = (coat ? 0.92 : 0.8) * smooth(pelvis[1] + 0.05 - y, 0, coat ? 0.2 : 0.15), left = smooth(x, -0.075, 0.075);
      si.push(BONE.PELVIS, L, R, 0); sw.push(1 - w, w * left, w * (1 - left), 0);
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const a = r * (COLS + 1) + c, b = a + COLS + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    skirt.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    skirt.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    skirt.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 4));
    skirt.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    skirt.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    skirt.setIndex(idx);
    skirt.computeVertexNormals();
    // šev vpředu: stejné normály na začátku i konci obvodu
    const n = skirt.getAttribute('normal');
    for (let r = 0; r <= ROWS; r++) { const a = r * (COLS + 1), b = a + COLS, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z); n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
    skirt.userData.shared = true;
  }
  // přezka opasku
  { const z = front(0, belt) + 0.0175; low.metal(0.9).add(new THREE.BoxGeometry(0.05, 0.044, 0.006), PEWTER, new THREE.Matrix4().setPosition(0, belt, z)); low.add(new THREE.BoxGeometry(0.032, 0.026, 0.004), '#7d807f', new THREE.Matrix4().setPosition(0, belt, z + 0.004)).metal(0); }

  const rigid: GuardParts['rigid'] = [
    { bone: BONE.CHEST, geometry: up.build(chest), name: 'tunic' },
    { bone: BONE.PELVIS, geometry: low.build(pelvis), name: 'belt' },
    { bone: BONE.HEAD, geometry: guardCap(fitHead(skin.geometry.getAttribute('position') as THREE.BufferAttribute, rest[ultraBone('L_EYE')], dims.chinY), col.cap, col.facing, rest[BONE.HEAD]), name: 'cap' },
  ];
  for (const r of rigid) r.geometry.userData.shared = true;
  const out = { rigid, skirt, rifle: rifle(), puff, belt, hem };
  out.rifle.userData.shared = true;
  return out;
}

/** přehlídková puška s bodákem: patka v počátku, hlaveň k +y, spoušť k +z (m) */
function rifle(): THREE.BufferGeometry {
  const s = new Sheet(), WOOD = '#4a2c1a', STEEL = '#6d7276';
  const profile = new THREE.Shape([[-0.052, 0], [0.042, 0.004], [0.022, 0.2], [0.02, 0.27], [0.03, 0.31], [0.028, 0.42], [0.022, 0.78], [-0.008, 0.78], [-0.012, 0.42], [-0.012, 0.32], [-0.02, 0.26], [-0.026, 0.23]].map(([z, y]) => new THREE.Vector2(z, y)));
  const stock = new THREE.ExtrudeGeometry(profile, { depth: 0.026, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 4 });
  s.add(stock, WOOD, new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)).setPosition(0.013, 0, 0));
  const rod = (r: number, len: number, y: number, z: number, c: string, sides = 12) => s.add(new THREE.CylinderGeometry(r, r, len, sides), c, new THREE.Matrix4().setPosition(0, y + len / 2, z));
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) => s.add(new THREE.BoxGeometry(w, h, d), c, new THREE.Matrix4().setPosition(x, y, z));
  s.metal(0.9);
  rod(0.0085, 0.6, 0.4, -0.014, STEEL); rod(0.0125, 0.03, 0.985, -0.014, STEEL);
  box(0.03, 0.2, 0.03, 0, 0.42, -0.012, STEEL); box(0.034, 0.012, 0.045, 0, 0.62, 0.004, STEEL); box(0.034, 0.012, 0.045, 0, 0.77, 0.002, STEEL);
  box(0.028, 0.075, 0.036, 0, 0.42, 0.044, '#565b5f'); box(0.03, 0.004, 0.09, 0, 0.001, -0.002, '#565b5f');
  s.add(new THREE.TorusGeometry(0.02, 0.003, 6, 16), STEEL, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0.345, 0.046));
  s.add(new THREE.ConeGeometry(0.0085, 0.23, 4), STEEL, new THREE.Matrix4().makeScale(0.45, 1, 1).setPosition(0, 1.12, 0.002)); box(0.012, 0.03, 0.03, 0, 1.0, -0.002, STEEL);
  s.metal(0);
  return s.build([0, 0, 0]);
}
