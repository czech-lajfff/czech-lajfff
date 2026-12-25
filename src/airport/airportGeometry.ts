// Geometrie letiště z AirportData (OSM): zpevněné plochy, dráhy se značením, budovy, světla, stojící letadla.
// Vše sloučené do pár meshů (draw cally), výšky z roviny areálu (AirportData.plane).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AirportData, RunwayRec } from '../data/regionTypes';

export type HeightFn = (x: number, z: number) => number;

export function planeHeight(a: AirportData): HeightFn {
  const p = a.plane;
  return (x, z) => p.y0 + p.gx * (x - p.x0) + p.gz * (z - p.z0);
}

/** sběrač trojúhelníků s barvou vrcholů */
class Tris {
  pos: number[] = [];
  col: number[] = [];
  push(c: THREE.Color, ...v: number[]): void {
    for (let i = 0; i < v.length; i += 3) { this.pos.push(v[i], v[i + 1], v[i + 2]); this.col.push(c.r, c.g, c.b); }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const v2 = (p: number[]) => { const out: THREE.Vector2[] = []; for (let i = 0; i < p.length; i += 2) out.push(new THREE.Vector2(p[i], p[i + 1])); return out; };

/** vyplní polygon (s dírami) ve výšce h(x, z) + dy */
function fillPoly(t: Tris, c: THREE.Color, ring: number[], holes: number[][] | undefined, h: HeightFn, dy: number): void {
  const contour = v2(ring), hs = (holes ?? []).map(v2);
  const pts = [...contour, ...hs.flat()];
  for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(contour, hs)) {
    const A = pts[a], B = pts[b], D = pts[d];
    // CCW shora (osa z na jih → otočit pořadí, aby normála mířila nahoru)
    const cross = (B.x - A.x) * (D.y - A.y) - (B.y - A.y) * (D.x - A.x);
    const [P, Q] = cross > 0 ? [D, B] : [B, D];
    t.push(c, A.x, h(A.x, A.y) + dy, A.y, P.x, h(P.x, P.y) + dy, P.y, Q.x, h(Q.x, Q.y) + dy, Q.y);
  }
}

/** pás podél polyline (šířka w) se zaoblenými spoji */
function ribbon(t: Tris, c: THREE.Color, p: number[], w: number, h: HeightFn, dy: number, joints = true): void {
  const r = w / 2;
  for (let i = 0; i < p.length - 2; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const nx = -(bz - az) / len * r, nz = (bx - ax) / len * r;
    const q = [ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz];
    const y = (k: number) => h(q[k], q[k + 1]) + dy;
    // pořadí tak, aby normála mířila nahoru
    t.push(c, q[0], y(0), q[1], q[2], y(2), q[3], q[4], y(4), q[5]);
    t.push(c, q[0], y(0), q[1], q[4], y(4), q[5], q[6], y(6), q[7]);
  }
  if (!joints) return;
  for (let i = 2; i < p.length - 2; i += 2) {
    const cx = p[i], cz = p[i + 1], cy = h(cx, cz) + dy;
    const N = 8;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
      t.push(c, cx, cy, cz, cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r, cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r);
    }
  }
}

/** zpevněné plochy: odbavovací plochy, pojezdové dráhy se žlutou osou (1 mesh) */
export function pavementMesh(a: AirportData, h: HeightFn): THREE.Mesh {
  const b = pavementBuilder(a, h);
  for (const s of b.steps) s();
  return b.mesh();
}

/** zpevněné plochy po krocích (stavba přes více snímků, viz airportParts): kroky, pak mesh() */
function pavementBuilder(a: AirportData, h: HeightFn): { steps: (() => void)[]; mesh: () => THREE.Mesh } {
  const t = new Tris();
  const apron = new THREE.Color('#8f8f8a'), taxi = new THREE.Color('#77776f'), yellow = new THREE.Color('#d8b02a');
  const steps = [
    () => { for (const ap of a.aprons) fillPoly(t, apron, ap.p, ap.holes, h, 0.06); },
    () => { for (const tw of a.taxiways) ribbon(t, taxi, tw.p, tw.w, h, 0.1); },
    () => { for (const tw of a.taxiways) ribbon(t, yellow, tw.p, 0.5, h, 0.13, false); },
  ];
  const mesh = () => {
    const m = new THREE.Mesh(t.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.receiveShadow = true;
    m.name = 'airport:pavement';
    return m;
  };
  return { steps, mesh };
}

/** předem postavené části geometrie letiště (Airport si chybějící postaví sám) */
export interface AirportParts {
  pavement?: THREE.Mesh;
  runway?: THREE.Mesh;
  buildings?: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial };
  cab?: THREE.Group | null;
  lights?: LightSet;
  airliner?: THREE.BufferGeometry;
}

/**
 * Stavba geometrie letiště po krocích (každý krok jednotky ms): AirportSystem volá jeden krok na snímek, aby
 * načtení okolí za letu nezaseklo hru (#39; naráz ~55 ms). Části se plní do `parts`.
 */
export function airportPartSteps(a: AirportData): { parts: AirportParts; steps: (() => void)[] } {
  const h = planeHeight(a), parts: AirportParts = {};
  const pav = pavementBuilder(a, h);
  return {
    parts,
    steps: [
      ...pav.steps,
      () => { parts.pavement = pav.mesh(); },
      () => { parts.runway = runwayMesh(a, h); },
      () => { parts.buildings = buildingsMesh(a, h); },
      () => { parts.cab = towerCab(a, h); parts.lights = lightPoints(a, h); },
      () => { parts.airliner = airlinerGeometry(); },
    ],
  };
}

/** atlas označení drah (dvojčíslí) pro shader značení */
function designatorAtlas(ids: string[]): THREE.CanvasTexture {
  const cell = 256;
  const cv = document.createElement('canvas');
  cv.width = cell * ids.length;
  cv.height = cell;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ids.forEach((id, i) => {
    g.save();
    g.translate(i * cell + cell / 2, cell / 2);
    g.scale(1, 1.9); // protažená čísla (čitelná z přiblížení)
    g.font = 'bold 120px sans-serif';
    g.fillText(id, 0, 4);
    g.restore();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Dráhy jako obdélníky s procedurálním značením ve shaderu (prahové pruhy, osa, zaměřovací body,
 * dotykové zóny, okrajové čáry, označení konce). Atribut aRw = (délka, šířka, index označení konce 0, konce 1).
 */
export function runwayMesh(a: AirportData, h: HeightFn): THREE.Mesh {
  const ids: string[] = [];
  for (const r of a.runways) for (const e of r.ends) ids.push(e.id);
  const pos: number[] = [], uv: number[] = [], rw: number[] = [], idx: number[] = [];
  a.runways.forEach((r: RunwayRec, ri: number) => {
    const [e0, e1] = r.ends;
    const L = Math.hypot(e1.x - e0.x, e1.z - e0.z);
    const dx = (e1.x - e0.x) / L, dz = (e1.z - e0.z) / L;
    // vpravo při pohledu ve směru přistání na konec 0: (−dz, dx)
    const rx = -dz, rz = dx;
    const W = r.w, ext = 12;
    const base = pos.length / 3;
    const N = Math.ceil((L + 2 * ext) / 200);
    for (let k = 0; k <= N; k++) {
      const v = -ext + ((L + 2 * ext) * k) / N;
      for (const u of [-W / 2 - 1, W / 2 + 1]) {
        const x = e0.x + dx * v + rx * u, z = e0.z + dz * v + rz * u;
        pos.push(x, h(x, z) + 0.15, z);
        uv.push(u, v);
        rw.push(L, W, ri * 2, ri * 2 + 1);
      }
    }
    for (let k = 0; k < N; k++) {
      const i = base + k * 2;
      // normála nahoru: (left0, left1, right0) podle orientace
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aRw', new THREE.Float32BufferAttribute(rw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  // normály nahoru bez ohledu na pořadí (plocha je téměř vodorovná)
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) { if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); }
  g.computeBoundingSphere();
  const atlas = designatorAtlas(ids);
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uAtlas = { value: atlas };
    sh.uniforms.uCount = { value: ids.length };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRw; varying vec4 vRw; varying vec2 vRu;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRw = aRw; vRu = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uAtlas; uniform float uCount; varying vec4 vRw; varying vec2 vRu;
float box(vec2 p, vec2 a, vec2 b){ return step(a.x, p.x) * step(p.x, b.x) * step(a.y, p.y) * step(p.y, b.y); }
float rh(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// značení jednoho konce: d = vzdálenost od prahu ve směru přistání, s = boční (vpravo +)
float endMarks(float d, float s, float W, float id, out float dark){
  float m = 0.0;
  float as = abs(s);
  // prahové pruhy (piano keys)
  float kw = W / 18.0;
  float k = floor((s + W / 2.0) / kw);
  m = max(m, box(vec2(d, as), vec2(6.0, 2.5), vec2(36.0, W / 2.0 - 2.0)) * step(0.5, mod(k, 2.0)));
  // označení (dvojčíslí) 45–75 m za prahem
  vec2 tuv = vec2((s + 10.0) / 20.0, (d - 45.0) / 32.0);
  if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) m = max(m, step(0.5, texture2D(uAtlas, vec2((id + tuv.x) / uCount, tuv.y)).r));
  // zaměřovací body 300–360 m
  m = max(m, box(vec2(d, as), vec2(300.0, 6.0), vec2(360.0, 15.0)));
  // dotykové zóny
  for (int i = 0; i < 4; i++) {
    float z = 150.0 + float(i) * 150.0;
    if (i == 1) continue;
    m = max(m, box(vec2(d, as), vec2(z, 6.0), vec2(z + 22.0, 8.0)) + box(vec2(d, as), vec2(z, 10.0), vec2(z + 22.0, 12.0)) * step(float(i), 2.5));
  }
  // stopy pneumatik v dotykové zóně
  dark = smoothstep(800.0, 250.0, d) * step(120.0, d) * smoothstep(10.0, 2.0, as) * (0.55 + 0.45 * rh(floor(vec2(d * 0.5, s * 2.0))));
  return clamp(m, 0.0, 1.0);
}`)
      .replace('#include <map_fragment>', `
float L = vRw.x, W = vRw.y;
float v = vRu.y, s = vRu.x;
float dk0, dk1;
float m = max(endMarks(v, s, W, vRw.z, dk0), endMarks(L - v, -s, W, vRw.w, dk1));
// osa (30 m čára, 20 m mezera) a okrajové čáry
m = max(m, step(abs(s), 0.45) * step(fract(v / 50.0), 0.6) * step(80.0, v) * step(v, L - 80.0));
m = max(m, step(W / 2.0 - 1.6, abs(s)) * step(abs(s), W / 2.0 - 0.7) * step(0.0, v) * step(v, L));
// mimo dráhu (rezerva geometrie) průhledné
if (abs(s) > W / 2.0 || v < -10.0 || v > L + 10.0) discard;
float n = rh(floor(vRu * vec2(0.6, 0.25)));
vec3 conc = vec3(0.56, 0.56, 0.54) * (0.92 + 0.08 * n);
conc = mix(conc, vec3(0.2), max(dk0, dk1) * 0.55);
diffuseColor.rgb = mix(conc, vec3(0.93), m);`);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'airport:runways';
  return mesh;
}

const BCOL: Record<string, string> = { terminal: '#a9b9c6', hangar: '#c7cacd', tower: '#d9dde0', building: '#bdb6aa' };

/** budovy letiště: jednoduché extruze (bez log), střechy ploché; 1 mesh s barvou vrcholů */
export function buildingsMesh(a: AirportData, h: HeightFn): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const t = new Tris();
  const roof = new THREE.Color('#8d9195');
  for (const b of a.buildings) {
    const base = Math.min(...Array.from({ length: b.p.length / 2 }, (_, i) => h(b.p[i * 2], b.p[i * 2 + 1]))) - 0.5;
    const top = base + 0.5 + b.h;
    const wall = new THREE.Color(BCOL[b.k] ?? BCOL.building);
    for (const ring of [b.p, ...(b.holes ?? [])]) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
        t.push(wall, ax, base, az, bx, base, bz, bx, top, bz);
        t.push(wall, ax, base, az, bx, top, bz, ax, top, az);
      }
    }
    fillPoly(t, roof, b.p, b.holes, () => top, 0);
  }
  const g = t.geometry();
  // stěny: oboustranné (orientace obrysů z OSM se liší)
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, emissive: '#ffd9a0', emissiveIntensity: 0 });
  // okenní pásy terminálů v noci: emisivita podle výšky (pásy po 4 m)
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWy; varying float vUp;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWy = (modelMatrix * vec4(transformed, 1.0)).y; vUp = abs(objectNormal.y);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWy; varying float vUp;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat band = step(0.45, fract(vWy / 4.0)) * step(fract(vWy / 4.0), 0.8) * step(vUp, 0.5);\ntotalEmissiveRadiance *= band;\ndiffuseColor.rgb *= 1.0 - 0.25 * band;');
  };
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'airport:buildings';
  return { mesh, material };
}

/** kabina řídicí věže na střeše věže z OSM */
export function towerCab(a: AirportData, h: HeightFn): THREE.Group | null {
  const tw = a.buildings.find((b) => b.k === 'tower');
  if (!tw) return null;
  let cx = 0, cz = 0;
  const n = tw.p.length / 2;
  for (let i = 0; i < n; i++) { cx += tw.p[i * 2]; cz += tw.p[i * 2 + 1]; }
  cx /= n; cz /= n;
  const y = h(cx, cz) + tw.h;
  const grp = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 6, 5, 12), new THREE.MeshStandardMaterial({ color: '#3d5a6e', roughness: 0.15, metalness: 0.6, emissive: '#7fb2d0', emissiveIntensity: 0 }));
  glass.position.set(cx, y + 2.5, cz);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 1.2, 12), new THREE.MeshStandardMaterial({ color: '#d9dde0' }));
  cap.position.set(cx, y + 5.6, cz);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 8, 6), new THREE.MeshStandardMaterial({ color: '#c0392b' }));
  mast.position.set(cx, y + 10, cz);
  grp.add(glass, cap, mast);
  grp.name = 'airport:tower';
  return grp;
}

// ---------- světla ----------
export interface LightSet { geometry: THREE.BufferGeometry; count: number }

/**
 * Světla letiště jako body (1 draw call): okraje a osa drah (bílá), prahy (zelená), přibližovací řady,
 * PAPI (4 světla vlevo 300 m za prahem: bílá nad, červená pod nastaveným úhlem) a osy pojezdových drah (zelená).
 * `aPapi` −1 = pojezdová dráha: v mlze zmizí dřív než dráha a přiblížení, viz lightMaterial.
 */
export function lightPoints(a: AirportData, h: HeightFn): LightSet {
  const pos: number[] = [], col: number[] = [], size: number[] = [], papi: number[] = [];
  const add = (x: number, z: number, c: [number, number, number], s: number, pa = 0, dy = 0.5) => {
    pos.push(x, h(x, z) + dy, z); col.push(...c); size.push(s * 1.8); papi.push(pa);
  };
  const WHITE: [number, number, number] = [1, 0.95, 0.85], GREEN: [number, number, number] = [0.3, 1, 0.45], YEL: [number, number, number] = [1, 0.8, 0.3];
  for (const r of a.runways) {
    const [e0, e1] = r.ends;
    const L = Math.hypot(e1.x - e0.x, e1.z - e0.z);
    const dx = (e1.x - e0.x) / L, dz = (e1.z - e0.z) / L, rx = -dz, rz = dx;
    const at = (v: number, u: number): [number, number] => [e0.x + dx * v + rx * u, e0.z + dz * v + rz * u];
    for (let v = 0; v <= L; v += 60) for (const u of [-r.w / 2 - 1.5, r.w / 2 + 1.5]) { const [x, z] = at(v, u); add(x, z, v > L - 600 || v < 600 ? YEL : WHITE, 3.2); }
    for (let v = 15; v < L; v += 30) { const [x, z] = at(v, 0); add(x, z, WHITE, 1.8, 0, 0.2); }
    for (const [vv, sgn] of [[0, -1], [L, 1]] as const) {
      for (let u = -r.w / 2; u <= r.w / 2; u += 3) { const [x, z] = at(vv + sgn * 2, u); add(x, z, GREEN, 3); }
      // přibližovací světla: osa 900 m před prahem, příčky po 150 m
      for (let d = 30; d <= 900; d += 30) {
        const [x, z] = at(vv + sgn * d, 0);
        add(x, z, WHITE, 4, 0, 1.5);
        if (d % 150 === 0) for (const u of [-12, -8, -4, 4, 8, 12]) { const [x2, z2] = at(vv + sgn * d, u); add(x2, z2, WHITE, 3.2, 0, 1.5); }
      }
      // PAPI: vlevo od dráhy při pohledu na přistání (konec 0 přistává ve směru +v → vlevo je −u)
      const thrV = sgn < 0 ? 300 : L - 300;
      const side = sgn < 0 ? -1 : 1;
      [3.5, 3.1667, 2.8333, 2.5].forEach((deg, k) => {
        const [x, z] = at(thrV, side * (r.w / 2 + 15 + k * 9));
        add(x, z, [1, 1, 1], 5, (deg * Math.PI) / 180, 1);
      });
    }
  }
  for (const tw of a.taxiways) {
    const p = tw.p;
    let carry = 0;
    for (let i = 0; i < p.length - 2; i += 2) {
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      for (let s = carry; s < len; s += 40) { const t = s / len; add(p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t, GREEN, 1.6, -1, 0.2); }
      carry = (carry - len) % 40;
      if (carry < 0) carry += 40;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('aPapi', new THREE.Float32BufferAttribute(papi, 1));
  g.computeBoundingSphere();
  return { geometry: g, count: size.length };
}

// ---------- stojící letadla ----------
/** generické úzkotrupé dopravní letadlo (bez nátěrů a znaků), nos ve směru +z, ~37 m */
export function airlinerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: string) => {
    const col = new THREE.Color(c);
    const n = g.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  const fus = new THREE.CylinderGeometry(2, 2, 30, 12); fus.rotateX(Math.PI / 2); fus.translate(0, 4, 0);
  parts.push(paint(fus, '#f4f4f2'));
  const nose = new THREE.SphereGeometry(2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); nose.scale(1, 1, 2.2); nose.rotateX(Math.PI / 2); nose.translate(0, 4, 15);
  parts.push(paint(nose, '#f4f4f2'));
  const tailc = new THREE.ConeGeometry(2, 7, 12); tailc.rotateX(-Math.PI / 2); tailc.translate(0, 4.6, -18.5);
  parts.push(paint(tailc, '#f4f4f2'));
  const win = new THREE.BoxGeometry(0.1, 0.5, 24);
  for (const s of [-1, 1]) { const w = win.clone(); w.translate(s * 1.98, 4.6, 0.5); parts.push(paint(w, '#2a3440')); }
  const cock = new THREE.BoxGeometry(2.6, 0.6, 0.8); cock.translate(0, 4.9, 16.6); parts.push(paint(cock, '#2a3440'));
  // šípové křídlo (trapéz) jako tenký hranol
  const wv = (s: number) => [0, 0, 3, s * 17, 0, -4, s * 17, 0, -6.2, 0, 0, -5];
  for (const s of [-1, 1]) {
    const q = wv(s);
    const shape = new THREE.Shape([new THREE.Vector2(q[0], q[2]), new THREE.Vector2(q[3], q[5]), new THREE.Vector2(q[6], q[8]), new THREE.Vector2(q[9], q[11])]);
    const eg = new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: false });
    eg.rotateX(Math.PI / 2); eg.translate(0, 3.2, 0);
    parts.push(paint(eg, '#d6d9dc'));
  }
  const stab = new THREE.BoxGeometry(12, 0.25, 3); stab.translate(0, 5.2, -19); parts.push(paint(stab, '#d6d9dc'));
  const fin = new THREE.BoxGeometry(0.35, 7, 4.5); fin.translate(0, 8.5, -19.5); parts.push(paint(fin, '#4f6d8a'));
  for (const s of [-1, 1]) {
    const eng = new THREE.CylinderGeometry(1, 1, 4, 10); eng.rotateX(Math.PI / 2); eng.translate(s * 5.8, 2.2, 3.5);
    parts.push(paint(eng, '#b9bec4'));
  }
  const gearG = new THREE.CylinderGeometry(0.55, 0.55, 0.5, 8); gearG.rotateZ(Math.PI / 2);
  for (const [x, z] of [[0, 12.5], [-2.8, -1], [2.8, -1]]) { const w = gearG.clone(); w.translate(x, 0.55, z); parts.push(paint(w, '#222')); }
  for (const [x, z] of [[0, 12.5], [-2.8, -1], [2.8, -1]]) { const st = new THREE.BoxGeometry(0.3, 2, 0.3); st.translate(x, 1.6, z); parts.push(paint(st, '#555')); }
  const merged = mergeGeometries(parts.map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color'].includes(k)) p.deleteAttribute(k); return p; }))!;
  merged.computeBoundingSphere();
  return merged;
}
