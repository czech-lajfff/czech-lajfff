import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function box(width: number, height: number, depth: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, height, depth).translate(x, y, z);
  const c = new THREE.Color(color), values = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < values.length; i += 3) c.toArray(values, i);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  return geometry;
}

function merge(parts: THREE.BufferGeometry[], name: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const geometry = mergeGeometries(parts, false)!;
  parts.forEach(p => p.dispose());
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.9 });
  applyLampLight(material, 'object');
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  return mesh;
}

/** Neutrální hranatý termobatoh bez loga, na zádech hráče po převzetí jídla. */
export function courierBackpack(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  return merge([
    box(0.42, 0.44, 0.23, 0, 0, 0, '#52616c'),
    box(0.32, 0.18, 0.06, 0, -0.08, 0.139, '#687781'),
    box(0.34, 0.03, 0.012, 0, 0.015, 0.175, '#e1d09a'),
    box(0.3, 0.36, 0.035, 0, -0.015, -0.13, '#46535c'),
    box(0.04, 0.42, 0.026, -0.14, 0.005, 0.35, '#6d7a82'),
    box(0.04, 0.42, 0.026, 0.14, 0.005, 0.35, '#6d7a82'),
    box(0.04, 0.025, 0.44, -0.14, 0.22, 0.13, '#6d7a82'),
    box(0.04, 0.025, 0.44, 0.14, 0.22, 0.13, '#6d7a82'),
    box(0.34, 0.034, 0.025, 0, -0.19, -0.142, '#46535c'),
    box(0.31, 0.03, 0.012, 0, 0.015, -0.169, '#e1d09a'),
  ], 'courier-backpack');
}

/** Výška ucha nad středem zásilky (m); tudy prochází dlaň. */
export const BAG_HANDLE = 0.255;
/** Dno zásilky pod jejím středem (m). */
export const PARCEL_BOTTOM = 0.14;

export type ParcelKind = 'bag' | 'box';
type Point = readonly [number, number, number];

const PAPER = '#a8987f', INSIDE = '#544839', CORD = '#968569', CARDBOARD = '#9c8b73', TAPE = '#b8a98e', STRAP = '#3c4146';
/** zrnko papíru se opakuje po 16 cm */
const PAPER_TILE = 0.16;

/** Sbírá ploché díly bez indexu; normála každé plochy je její vlastní, hrany a záhyby zůstanou ostré. */
class Folded {
  private position: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private readonly tint = new THREE.Color();

  /** čtyřúhelník proti směru hodin při pohledu zvenku; `shade` ztlumí barvu záhybu */
  quad(a: Point, b: Point, c: Point, d: Point, color: string, shade = 1): this {
    this.tint.set(color).multiplyScalar(shade);
    // papír se mapuje podle převládající osy stěny
    const nx = Math.abs((b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1])), ny = Math.abs((b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2])),
      nz = Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]));
    for (const p of [a, b, c, a, c, d]) {
      this.position.push(...p);
      this.uv.push((nx > ny && nx > nz ? p[2] : p[0]) / PAPER_TILE, (ny > nx && ny > nz ? p[2] : p[1]) / PAPER_TILE);
      this.color.push(this.tint.r, this.tint.g, this.tint.b);
    }
    return this;
  }

  /** kvádr z osmi rohů */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): this {
    return this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color).quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color)
      .quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color).quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color)
      .quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color).quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.computeVertexNormals();
    return g;
  }
}

/**
 * Obrys tašky ve výšce `y` proti směru hodin shora: přední stěna, záhyb pravého boku, zadní stěna a záhyb levého boku.
 * `n` = dílků stěny, `fold` = hloubka skladu na boku, `wave` = zvlnění hrany papíru a prohnutí stěny.
 */
function outline(n: number, w: number, d: number, fold: number, y: number, wave: number): Point[] {
  const wall = (side: number): Point[] => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n * 2 - 1, ripple = Math.sin(t * 4.1 + side) * 0.7 + Math.sin(t * 7.3 - side * 2) * 0.3;
    return [side * t * w, y + ripple * wave, side * (d + Math.sin(t * 3.4 + side) * (1 - t * t) * wave)];
  });
  return [...wall(1), [w - fold, y - wave * 0.5, 0], ...wall(-1), [-w + fold, y - wave * 0.4, 0]];
}

/** Ucho do oblouku v rovině `x`, nahoře ploché na šířku pěsti; ve `fine` dva zkroucené prameny, jinak jeden provázek. */
function cord(from: number, z: number, y: number, radius: number, color: string, fine: boolean): THREE.BufferGeometry[] {
  const top = BAG_HANDLE;
  return tube(Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * i / 8, rise = Math.sin(a) ** 0.5;
    return new THREE.Vector3(-Math.cos(a) * from, y + (top - y) * rise, z * (1 - 0.85 * rise));
  }), radius, color, fine);
}

/** Totéž ucho volně položené na víku: stejně dlouhý popruh se rozloží do smyčky, která víko nepřesáhne. */
function lyingCord(from: number, y: number, radius: number, color: string): THREE.BufferGeometry[] {
  return tube(Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * i / 8, out = Math.sin(a) ** 0.6;
    return new THREE.Vector3(-Math.cos(a) * from * (1 + 1.1 * out), y + radius * Math.min(1, 2 * out), 0.085 * out);
  }), radius, color, false);
}

function tube(points: THREE.Vector3[], radius: number, color: string, fine: boolean): THREE.BufferGeometry[] {
  const path = new THREE.CatmullRomCurve3(points), segments = fine ? 40 : 10, frames = path.computeFrenetFrames(segments, false);
  const strands = fine ? [0, Math.PI] : [NaN];
  return strands.map(phase => {
    const line = fine ? new THREE.CatmullRomCurve3(Array.from({ length: segments + 1 }, (_, i) => {
      const a = phase + i / segments * Math.PI * 14, r = radius * 0.5;
      return path.getPointAt(i / segments).addScaledVector(frames.normals[i], Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r);
    })) : path;
    const indexed = new THREE.TubeGeometry(line, segments, fine ? radius * 0.62 : radius, fine ? 5 : 4), g = indexed.toNonIndexed();
    indexed.dispose();
    const c = new THREE.Color(color), values = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < values.length; i += 3) c.toArray(values, i);
    g.setAttribute('color', new THREE.BufferAttribute(values, 3));
    return g;
  });
}

/** Papírová taška: vyšší než širší, nahoře užší s přehnutým zvlněným okrajem, na bocích svislý sklad, dvě kroucená ucha podél osy x. */
function paperBag(fine: boolean): THREE.BufferGeometry[] {
  const rim = 0.175, cuff = 0.132, body = new Folded(), n = fine ? 8 : 4;
  const ring = (w: number, d: number, fold: number, y: number, wave = 0) => outline(n, w, d, fold, y, wave);
  const rings = [ring(0.128, 0.076, 0, -PARCEL_BOTTOM), ring(0.13, 0.078, 0.008, -PARCEL_BOTTOM + 0.012), ring(0.129, 0.074, 0.03, 0.02, 0.002), ring(0.122, 0.062, 0.046, cuff, 0.003)];
  const skirt = (low: Point[], high: Point[], color: string, inward = false) => low.forEach((a, i) => {
    const next = (i + 1) % low.length, k = i % (n + 2), side = k < n ? 1 : k === n ? 0.92 : 0.78; // sklad na boku: jedna půlka je ve stínu
    if (inward) body.quad(low[next], a, high[i], high[next], color, side); else body.quad(a, low[next], high[next], high[i], color, side);
  });
  rings.slice(1).forEach((high, i) => skirt(rings[i], high, PAPER));
  // přehnutý okraj je o tloušťku papíru venku a dole má hranu
  const fold = ring(0.1245, 0.0645, 0.045, cuff, 0.003), edge = ring(0.119, 0.0585, 0.048, rim, 0.0045), inner = ring(0.1165, 0.056, 0.049, rim, 0.0045), deep = ring(0.118, 0.058, 0.047, 0.08);
  skirt(rings[3], fold, PAPER);
  skirt(fold, edge, PAPER);
  skirt(edge, inner, PAPER);
  skirt(deep, inner, INSIDE, true);
  const corners = (r: Point[]) => [r[0], r[n], r[n + 1], r[n + 2], r[2 * n + 2], r[2 * n + 3]];
  const [bfl, bfr, br, bbr, bbl, bl] = corners(rings[0]), [ifl, ifr, ir, ibr, ibl, il] = corners(deep);
  body.quad(bl, br, bfr, bfl, PAPER, 0.8).quad(bbl, bbr, br, bl, PAPER, 0.8);
  body.quad(ifl, ifr, ir, il, INSIDE, 0.7).quad(il, ir, ibr, ibl, INSIDE, 0.7);
  return [body.geometry(), ...[1, -1].flatMap(side => cord(0.06, side * 0.052, rim - 0.03, 0.0045, CORD, fine))];
}

const BOX_HANDLE = { from: 0.075, top: 0.1, radius: 0.006 };

/** Krabice s větším nákupem: lepicí páska přes víko, prázdný štítek a dva pásky spojené držadlem. */
function cardboardBox(fine: boolean): THREE.BufferGeometry[] {
  const x = 0.17, z = 0.1, top = BOX_HANDLE.top, low = -PARCEL_BOTTOM, t = 0.0012, body = new Folded().box(-x, x, low, top, -z, z, CARDBOARD);
  // spára víka vede pod páskou, páska přesahuje na obě čela
  body.box(-x, x, top, top + t, -0.024, 0.024, TAPE);
  for (const s of [-1, 1]) body.box(s < 0 ? -x - t : x, s < 0 ? -x : x + t, top - 0.06, top + t, -0.024, 0.024, TAPE);
  for (const s of [-0.075, 0.075]) {
    body.box(s - 0.006, s + 0.006, low - t, top + 2 * t, z, z + t, STRAP).box(s - 0.006, s + 0.006, low - t, top + 2 * t, -z - t, -z, STRAP);
    body.box(s - 0.006, s + 0.006, top + t, top + 2 * t, -z - t, z + t, STRAP);
  }
  // štítek bez značky: jen řádky adresy a čárový kód; je na stěně −z, která je při nesení v pravé ruce venku
  body.box(-0.055, 0.055, -0.03, 0.045, -z - t, -z, '#eeeae0');
  if (fine) {
    for (const [i, w] of [0.05, 0.07, 0.04].entries()) body.box(0.047 - w, 0.047, 0.034 - i * 0.011, 0.038 - i * 0.011, -z - 1.5 * t, -z - t, '#6b6a66');
    for (let i = 0; i < 17; i++) body.box(-0.047 + i * 0.0055, -0.047 + i * 0.0055 + 0.0012 * (1 + i * 7 % 3), -0.024, -0.004, -z - 1.5 * t, -z - t, '#2d2c2a');
  }
  return [body.geometry(), ...cord(BOX_HANDLE.from, 0, top, BOX_HANDLE.radius, STRAP, false)];
}

let grain: THREE.DataTexture | undefined;
/** Jemná vlákna papíru (jen Ultra): světlost kolem 0,94, stejná textura dělá i drobný reliéf. */
function paperGrain(): THREE.DataTexture {
  if (grain) return grain;
  const n = 128, light = new Float32Array(n * n).fill(240), data = new Uint8Array(n * n * 4);
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < light.length; i++) light[i] += (rnd() - 0.5) * 10;
  for (let k = 0; k < 420; k++) {
    const x = rnd() * n, y = rnd() * n, a = rnd() * Math.PI, length = 4 + rnd() * 12, tone = (rnd() - 0.6) * 26;
    for (let s = 0; s < length; s++) light[(Math.floor(y + Math.sin(a) * s + n) % n) * n + Math.floor(x + Math.cos(a) * s + n) % n] += tone;
  }
  for (let i = 0; i < light.length; i++) data.fill(Math.max(170, Math.min(255, light[i])), i * 4, i * 4 + 3).fill(255, i * 4 + 3, i * 4 + 4);
  grain = new THREE.DataTexture(data, n, n);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.anisotropy = 4;
  grain.needsUpdate = true;
  return grain;
}

/** Zásilka, která visí z ruky za ucho podél osy x. `fine` (Ultra) přidá kroucená ucha, texturu papíru a potisk štítku. */
export function courierParcel(kind: ParcelKind = 'bag', fine = false): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const mesh = merge(kind === 'bag' ? paperBag(fine) : cardboardBox(fine), 'courier-parcel');
  if (fine) {
    mesh.material.map = mesh.material.bumpMap = paperGrain();
    mesh.material.bumpScale = 0.6;
  }
  if (kind === 'box') mesh.userData.handle = boxHandle(mesh.geometry);
  return mesh;
}

/** Ucho je posledním dílem sítě krabice: `up` je jeho tvar při nesení, `flat` položený na víku. */
interface BoxHandle { start: number; lie: number; up: Record<'position' | 'normal', ArrayLike<number>>; flat: Record<'position' | 'normal', ArrayLike<number>> }
function boxHandle(geometry: THREE.BufferGeometry): BoxHandle {
  const [lying] = lyingCord(BOX_HANDLE.from, BOX_HANDLE.top, BOX_HANDLE.radius, STRAP), { position, normal } = lying.attributes;
  const start = (geometry.attributes.position.count - position.count) * 3;
  lying.dispose();
  return { start, lie: 0, up: { position: geometry.attributes.position.array.slice(start), normal: geometry.attributes.normal.array.slice(start) },
    flat: { position: position.array, normal: normal.array } };
}

/** Položí ucho krabice na víko (`lie` 0–1); u tašky nic nedělá. Síť se přepíše jen při změně. */
export function layHandle(mesh: THREE.Mesh, lie: number): void {
  const h = mesh.userData.handle as BoxHandle | undefined;
  if (!h || h.lie === lie) return;
  h.lie = lie;
  for (const name of ['position', 'normal'] as const) {
    const attribute = mesh.geometry.attributes[name] as THREE.BufferAttribute, up = h.up[name], flat = h.flat[name];
    for (let i = 0; i < up.length; i++) attribute.array[h.start + i] = up[i] + (flat[i] - up[i]) * lie;
    attribute.needsUpdate = true;
  }
}
