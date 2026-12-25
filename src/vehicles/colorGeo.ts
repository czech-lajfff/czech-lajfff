// Stavebnice low-poly modelů z primitiv s barvami vrcholů: výsledkem je jedna indexovaná geometrie
// (position, normal, color), kterou lze vložit do ColorBatch (vozy MHD) nebo vykreslit jedním meshem
// s materiálem `vertexColors` (vozidla hráče). Čistá logika bez DOM, testy v tests/unit/vehicleModels.test.ts.
import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';

/** bod obrysu v rovině xz (x napříč, z podél vozidla) */
export type XZ = readonly [number, number];

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpS = new THREE.Vector3(1, 1, 1);
const tmpP = new THREE.Vector3();

/** počet trojúhelníků geometrie (indexované i neindexované) */
export function triCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

/**
 * Skládá geometrii z dílů. Souřadnice modelu: x napříč (pravý bok vozidla je −x), y nahoru od vozovky nebo
 * temena kolejnice, z dopředu (čelo +z). Rotace dílů v pořadí XYZ (rx sklon, ry natočení, rz náklon).
 */
export class ColorGeo {
  private parts: THREE.BufferGeometry[] = [];

  /** libovolná geometrie (position, normal) v jedné barvě, volitelně s maticí */
  add(geo: THREE.BufferGeometry, color: string, matrix?: THREE.Matrix4): this {
    if (matrix) geo.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(geo);
    return this;
  }

  private place(x: number, y: number, z: number, rx: number, ry: number, rz: number): THREE.Matrix4 {
    tmpQ.setFromEuler(tmpE.set(rx, ry, rz));
    return tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS);
  }

  /** kvádr w × h × d se středem v (x, y, z), 12 trojúhelníků */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rx = 0, ry = 0, rz = 0, keepBehindGlass = false): this {
    const g = new THREE.BoxGeometry(w, h, d);
    g.userData.keepBehindGlass = keepBehindGlass;
    g.deleteAttribute('uv');
    return this.add(g, color, this.place(x, y, z, rx, ry, rz));
  }

  /** kvádr podle rozsahu (x0..x1, y0..y1, z0..z1) */
  span(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): this {
    return this.box(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, color);
  }

  /** tyč (kvádr průřezu t × t) mezi dvěma body */
  bar(a: readonly [number, number, number], b: readonly [number, number, number], t: number, color: string): this {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const g = new THREE.BoxGeometry(t, len, t);
    g.deleteAttribute('uv');
    tmpQ.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    tmpM.compose(va.add(vb).multiplyScalar(0.5), tmpQ, tmpS);
    return this.add(g, color, tmpM);
  }

  /** válec (osa podle `axis`), `seg` stěn; s víčky 4·seg − 4 trojúhelníků */
  cyl(r: number, len: number, seg: number, x: number, y: number, z: number, color: string, axis: 'x' | 'y' | 'z' = 'y', rTop = r, open = false): this {
    const g = new THREE.CylinderGeometry(rTop, r, len, seg, 1, open);
    g.deleteAttribute('uv');
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    else if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, color);
  }

  /**
   * Hranol mezi dvěma obrysy v rovině xz (dole ve výšce y0, nahoře y1, stejný počet bodů, konvexní, proti
   * směru hodinových ručiček při pohledu shora od +y). Stěny i víčka mají ostré hrany (vlastní normály).
   * n bodů = 2n + 2(n − 2) trojúhelníků. Slouží pro zkosená čela, šikmá okna a trupy.
   */
  loft(bottom: readonly XZ[], y0: number, top: readonly XZ[], y1: number, color: string, caps = true): this {
    // obrys musí jít proti směru hodinových ručiček při pohledu shora (záporný „shoelace“ v souřadnicích x, z)
    let area = 0;
    for (let i = 0; i < bottom.length; i++) { const [ax, az] = bottom[i], [bx, bz] = bottom[(i + 1) % bottom.length]; area += ax * bz - bx * az; }
    if (area > 0) { bottom = [...bottom].reverse(); top = [...top].reverse(); }
    const n = bottom.length;
    const pos: number[] = [];
    const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
    const B = bottom.map(([x, z]) => [x, y0, z]), T = top.map(([x, z]) => [x, y1, z]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(B[i], B[j], T[j]);
      tri(B[i], T[j], T[i]);
    }
    if (caps) for (let i = 1; i < n - 1; i++) { tri(T[0], T[i], T[i + 1]); tri(B[0], B[i + 1], B[i]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return this.add(g, color);
  }

  /** svislý hranol z obrysu (stejný obrys dole i nahoře) */
  prism(outline: readonly XZ[], y0: number, y1: number, color: string): this {
    return this.loft(outline, y0, outline, y1, color);
  }

  /** přidá díly jiné stavebnice (např. sdílené čelo) s posunem */
  merge(other: ColorGeo, matrix?: THREE.Matrix4): this {
    for (const p of other.parts) {
      const g = p.clone();
      if (matrix) g.applyMatrix4(matrix);
      this.parts.push(g);
    }
    return this;
  }

  /** počet trojúhelníků zatím přidaných dílů */
  get tris(): number { return this.parts.reduce((s, g) => s + triCount(g), 0); }

  /** sloučí díly do jedné indexované geometrie (position, normal, color) */
  build(): THREE.BufferGeometry {
    let nv = 0, ni = 0;
    for (const g of this.parts) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
    const keep = this.parts.some(g => g.userData.keepBehindGlass) ? new Float32Array(nv) : null;
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let ov = 0, oi = 0;
    for (const g of this.parts) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array as Float32Array, ov * 3);
      nor.set(g.attributes.normal.array as Float32Array, ov * 3);
      col.set(g.attributes.color.array as Float32Array, ov * 3);
      if (keep && g.userData.keepBehindGlass) keep.fill(1, ov, ov + n);
      if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[oi++] = a[i] + ov; }
      else for (let i = 0; i < n; i++) idx[oi++] = ov + i;
      ov += n;
      g.dispose();
    }
    this.parts = [];
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (keep) out.userData.keepBehindGlass = Array.from(keep);
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  }
}

/** materiál vozidel s barvami vrcholů (sdílený, jeden program) */
export const vehicleVcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 });
applyLampLight(vehicleVcMat, 'object');

/** mesh ze stavebnice se sdíleným materiálem a stínem */
export function vcMesh(geo: THREE.BufferGeometry, material: THREE.Material = vehicleVcMat): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  return m;
}

/** prstenec trupu: střed (y, z), šířka a výška elipsy */
export interface Ring { z: number; y: number; w: number; h: number }

/**
 * Trup z prstenců podél osy z (eliptický průřez se `sides` stěnami, hladké normály), volitelně s víčky.
 * k prstenců = 2·sides·(k − 1) + 2·sides trojúhelníků. Prstence seřazené podle z vzestupně.
 */
export function tubeGeometry(rings: readonly Ring[], sides: number, caps = true): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const at = (r: Ring, k: number): [number, number, number] => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    return [Math.cos(a) * r.w / 2, r.y + Math.sin(a) * r.h / 2, r.z];
  };
  rings.forEach((r) => { for (let k = 0; k < sides; k++) pos.push(...at(r, k)); });
  for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < sides; k++) {
    const a = r * sides + k, b = r * sides + ((k + 1) % sides), c = b + sides, d = a + sides;
    idx.push(a, b, c, a, c, d);
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  side.setIndex(idx);
  side.computeVertexNormals();
  if (!caps) return side;
  // víčka s vlastními vrcholy (ostrá hrana), přední ven +z, zadní −z
  const cp: number[] = [];
  const cap = (r: Ring, front: boolean) => {
    for (let k = 0; k < sides; k++) {
      const p = at(r, k), q = at(r, (k + 1) % sides), c = [0, r.y, r.z];
      if (front) cp.push(...c, ...p, ...q); else cp.push(...c, ...q, ...p);
    }
  };
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
  cg.computeVertexNormals();
  // sloučení stěn a víček do jedné indexované geometrie
  const n0 = pos.length / 3, n1 = cp.length / 3;
  const out = new THREE.BufferGeometry();
  const P = new Float32Array((n0 + n1) * 3), N = new Float32Array((n0 + n1) * 3);
  P.set(side.attributes.position.array as Float32Array, 0); P.set(cg.attributes.position.array as Float32Array, n0 * 3);
  N.set(side.attributes.normal.array as Float32Array, 0); N.set(cg.attributes.normal.array as Float32Array, n0 * 3);
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setIndex([...idx, ...Array.from({ length: n1 }, (_, i) => n0 + i)]);
  side.dispose(); cg.dispose();
  return out;
}
