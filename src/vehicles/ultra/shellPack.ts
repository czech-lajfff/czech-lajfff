// Karoserie s koly v jedné geometrii pro dávku vozidel Ultra, jako holá pole pro přenos z workeru.
import * as THREE from 'three';
import { BODY_SPECS, OPEN_TENDER, type CarBody } from '../carSpecs';
import { wheelSpots } from '../carGeometry';
import { carShell, DETAIL } from './carShell';
import { coach, type CoachLevel } from './coach';
import { BOAT_KEY, HELM, THROTTLE } from './boatHelm';
import { COACHES } from './coachTypes';
import { lightPlane } from './lightPlane';
import { motorboat } from './motorboat';
import { PLANE_KEY, POWER_LEVER, YOKE, type PlaneKey } from './planeCabin';
import { wheelTilt } from './interior';
import { MAT, Parts } from './parts';
import { TRUCK_TILT } from './steeringRim';
import { truckCab } from './truckCab';
import { WORK_CABS, type WorkCab } from './workCabs';
import { geometryBounds } from '../../core/batchCulling';
import { weldIndex, weldStream, type Weld } from '../../render/weldVertices';
import type { BatchPart } from '../../core/gradualBatch';

export type ShellLevel = keyof typeof DETAIL;
/** `aWheel` = střed kola (m / WHEEL_SCALE, celá čísla), čtvrtá složka: 0 karoserie, 1 zadní kolo, 2 řízené kolo, volant (`HUB_CODE` + polovina sklonu věnce, tedy 2,5–3,5), 4 křídlo dveří (posun místo středu) */
export const WHEEL_SCALE = 8, HUB_CODE = 2.6;
export interface PackedMesh {
  position: Float32Array; /** po dvou: osmistěnný zápis (`octNormal`), shader ho rozbalí */ normal: Int16Array; uv: Float32Array; /** po čtyřech: materiál, svítilna, okno, kód řádku v `wheels` (po `unpackMesh` řádek sdílené `wheelTable`) */ aInfo: Uint8Array;
  /** místní tabulka různých čtveřic kol po 4 Int16; řádek 0 je karoserie (samé nuly), nejvýš 255 dalších řádků */ wheels: Int16Array;
  index: Uint32Array;
}
/** `solid` / `glass` = z modelu jen neprůhledné díly, nebo jen skla; druhá část je prázdná */
export type ShellPart = 'solid' | 'glass';
export interface PackedShell { only?: ShellPart; body: string; level: ShellLevel; solid: PackedMesh; glass: PackedMesh; /** těžiště přístrojů a displeje, jen podrobný model */ screen?: [number, number, number] }
/** modely spojené do polí jedné dávky; pořadí modelů drží `models` */
export interface PackedBatch { mesh: PackedMesh; parts: BatchPart[] }
export interface PackedFleet { models: Pick<PackedShell, 'body' | 'level' | 'screen' | 'only'>[]; solid: PackedBatch; glass: PackedBatch }

/** odkud v noci svítí displeje na desku */
function screenCentre(m: PackedMesh): [number, number, number] | undefined {
  const c: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (let i = 0; i * 4 < m.aInfo.length; i++) if ((m.aInfo[i * 4] & 127) === MAT.GAUGE || (m.aInfo[i * 4] & 127) === MAT.SCREEN) { for (let k = 0; k < 3; k++) c[k] += m.position[i * 3 + k]; n++; }
  return n ? [c[0] / n, c[1] / n, c[2] / n] : undefined;
}

const Q = 32767;
/** jednotková normála do dvou Int16: promítne se na osmistěn a spodní polovina se přeloží do rohů čtverce */
export function octNormal(x: number, y: number, z: number, out: Int16Array, o: number): void {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = y / l;
  if (z < 0) { const a = u; u = (1 - Math.abs(v)) * (a < 0 ? -1 : 1); v = (1 - Math.abs(a)) * (v < 0 ? -1 : 1); }
  out[o * 2] = Math.round(u * Q); out[o * 2 + 1] = Math.round(v * Q);
}
/** opak `octNormal`; totéž dělá `carOct` v shaderu dávky (carMaterials.ts) */
export function octDecode(n: Int16Array, o: number): [number, number, number] {
  let x = n[o * 2] / Q, y = n[o * 2 + 1] / Q;
  const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
  x += x >= 0 ? -t : t; y += y >= 0 ? -t : t;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
interface Placed { geo: THREE.BufferGeometry; at?: readonly [number, number, number]; flip?: boolean; steer?: boolean; /** volant kolem středu `hub` */ hub?: readonly [number, number, number]; /** sklon věnce, jede v poslední složce (`HUB_CODE`) */ tilt?: number }

const MAX_WHEEL_ROWS = 255;
/** Číselník různých čtveřic kol v jedné dávce nebo modelu; řádek 0 jsou vždy samé nuly. */
class WheelPalette {
  private rows = new Map<string, number>();
  private values = [0, 0, 0, 0];
  add(a: number, b: number, c: number, d: number): number {
    if (!(a || b || c || d)) return 0;
    const key = `${a},${b},${c},${d}`;
    let row = this.rows.get(key);
    if (row === undefined) {
      row = this.rows.size + 1;
      if (row > MAX_WHEEL_ROWS) throw new Error('vozidla Ultra: tabulka kol je plná');
      this.rows.set(key, row);
      this.values.push(a, b, c, d);
    }
    return row;
  }
  pack(): Int16Array { return new Int16Array(this.values); }
}

/** hodnota jedné složky `aWheel` vrcholu před rozbalením do sdílené `wheelTable` */
export const wheelValue = (m: Pick<PackedMesh, 'aInfo' | 'wheels'>, vertex: number, c: number): number =>
  m.wheels[m.aInfo[vertex * 4 + 3] * 4 + c];

function join(parts: readonly Placed[]): PackedMesh {
  let nv = 0, ni = 0;
  for (const { geo } of parts) { nv += geo.getAttribute('position').count; ni += geo.index!.count; }
  const palette = new WheelPalette();
  const out: PackedMesh = {
    position: new Float32Array(nv * 3), normal: new Int16Array(nv * 2), uv: new Float32Array(nv * 2),
    aInfo: new Uint8Array(nv * 4), wheels: new Int16Array(0), index: new Uint32Array(ni),
  };
  let v = 0, k = 0;
  for (const { geo, at = [0, 0, 0], flip = false, steer, hub, tilt = 0 } of parts) {
    const p = geo.getAttribute('position').array, n = geo.getAttribute('normal').array, count = p.length / 3, s = flip ? -1 : 1;
    out.uv.set(geo.getAttribute('uv').array, v * 2);
    out.aInfo.set(geo.getAttribute('aInfo').array, v * 4);
    const hubRow = hub
      ? palette.add(
        Math.round(hub[0] / WHEEL_SCALE * Q), Math.round(hub[1] / WHEEL_SCALE * Q),
        Math.round(hub[2] / WHEEL_SCALE * Q), Math.round((HUB_CODE + tilt / 2) / WHEEL_SCALE * Q),
      )
      : steer !== undefined
        ? palette.add(
          Math.round(at[0] / WHEEL_SCALE * Q), Math.round(at[1] / WHEEL_SCALE * Q),
          Math.round(at[2] / WHEEL_SCALE * Q), Math.round((steer ? 2 : 1) / WHEEL_SCALE * Q),
        )
        : 0;
    for (let i = 0; i < count; i++) {
      const o = v + i;
      // kolo na druhé straně je otočené o 180° kolem svislé osy
      out.position[o * 3] = p[i * 3] * s + at[0]; out.position[o * 3 + 1] = p[i * 3 + 1] + at[1]; out.position[o * 3 + 2] = p[i * 3 + 2] * s + at[2];
      octNormal(n[i * 3] * s, n[i * 3 + 1], n[i * 3 + 2] * s, out.normal, o);
      out.aInfo[o * 4 + 3] = hubRow;
    }
    const slide = geo.getAttribute('aSlide')?.array;
    if (slide) for (let i = 0; i < count; i++) {
      if (slide[i * 3] || slide[i * 3 + 2]) {
        out.aInfo[(v + i) * 4 + 3] = palette.add(
          Math.round(slide[i * 3] / WHEEL_SCALE * Q), Math.round(slide[i * 3 + 1] / WHEEL_SCALE * Q),
          Math.round(slide[i * 3 + 2] / WHEEL_SCALE * Q), Math.round(4 / WHEEL_SCALE * Q),
        );
      }
    }
    const idx = geo.index!.array;
    for (let i = 0; i < idx.length; i++) out.index[k + i] = idx[i] + v;
    v += count; k += idx.length;
  }
  out.wheels = palette.pack();
  return out;
}

/** model, ze kterého zůstane jen část `only` */
export function keepPart(shell: PackedShell, only?: ShellPart): PackedShell {
  return only ? { ...shell, only, [only === 'solid' ? 'glass' : 'solid']: join([]) } : shell;
}

export function packShell(key: CarBody | typeof OPEN_TENDER, level: ShellLevel): PackedShell {
  const open = key === OPEN_TENDER, body = open ? 'fire' : key, spec = BODY_SPECS[body], m = carShell(spec, DETAIL[level], open);
  const wheels = wheelSpots(spec).map(([x, z]): Placed => ({ geo: m.wheel, at: [x, spec.wheelRadius, z], flip: x < 0, steer: z > 0 }));
  const packed: PackedShell = { body: key, level, solid: join([{ geo: m.body }, ...wheels, ...(m.steering ? [{ geo: m.steering, hub: spec.cockpit.wheel, tilt: wheelTilt(body) }] : [])]), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.wheel, m.steering]) g?.dispose();
  if (level === 'near') packed.screen = screenCentre(packed.solid);
  return packed;
}

/** kabina pracovního vozu z místa řidiče; kola a nástavbu dál kreslí jeho vlastní model */
export function packCab(key: WorkCab): PackedShell {
  const { build, spec, lift, len, top, axleY } = WORK_CABS[key], P = new Parts();
  truckCab(P, build, DETAIL.near, { len, top, axleY, slim: 0.04 });
  const up: Pick<Placed, 'at'> = { at: [0, lift, 0] }, body = P.solid.build(), panes = P.glass.build(), wheel = P.steer.solid.build();
  const packed: PackedShell = { body: key, level: 'near', solid: join([{ geo: body, ...up }, { geo: wheel, ...up, hub: spec.cockpit.wheel, tilt: TRUCK_TILT }]), glass: join([{ geo: panes, ...up }]) };
  for (const g of [body, panes, wheel]) g.dispose();
  packed.screen = screenCentre(packed.solid);
  return packed;
}

/** motorový člun: volant se otáčí s kormidlem, plynová páka jako neřízené kolo (`rearRoll` v UltraCarSource.add) */
export function packBoat(level: ShellLevel): PackedShell {
  const m = motorboat(level), parts: Placed[] = [{ geo: m.body }];
  if (m.steering) parts.push({ geo: m.steering, hub: HELM.hub, tilt: HELM.tilt });
  if (m.lever) parts.push({ geo: m.lever, at: THROTTLE.at, steer: false });
  const packed: PackedShell = { body: BOAT_KEY, level, solid: join(parts), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.steering, m.lever]) g?.dispose();
  if (level === 'near') packed.screen = screenCentre(packed.solid);
  return packed;
}

/** letadlo: řízení se otáčí s křidélky, plynová páka jako u člunu; vrtuli kreslí běžný model */
export function packPlane(key: PlaneKey, level: ShellLevel): PackedShell {
  const m = lightPlane(level, key === PLANE_KEY), parts: Placed[] = [{ geo: m.body }];
  if (m.steering) parts.push({ geo: m.steering, hub: YOKE.hub, tilt: YOKE.tilt });
  if (m.lever) parts.push({ geo: m.lever, at: POWER_LEVER.at, steer: false });
  const packed: PackedShell = { body: key, level, solid: join(parts), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.steering, m.lever]) g?.dispose();
  if (level === 'near') packed.screen = screenCentre(packed.solid);
  return packed;
}

/** článek vozu MHD (coachTypes.ts) */
export function packCoach(key: string, level: CoachLevel): PackedShell {
  const c = COACHES[key], m = coach(c, level), at: Placed[] = [];
  for (const [z, steer] of c.axles ?? []) for (const s of [-1, 1]) at.push({ geo: m.wheel!, at: [s * (c.w / 2 - 0.17), 0.48, z], flip: s < 0, steer });
  const packed: PackedShell = { body: key, level, solid: join([{ geo: m.body }, ...at, ...(m.lever ? [{ geo: m.lever.geo, at: m.lever.at, steer: false }] : [])]), glass: join([{ geo: m.glass }]) };
  for (const g of [m.body, m.glass, m.wheel, m.lever?.geo]) g?.dispose();
  return packed;
}

/**
 * Jako `findWeld`, ale hledá jen mezi nedávnými vrcholy (4096 míst) a rovnou nad čtyřmi poli karoserie. Je asi
 * čtyřikrát rychlejší, na čemž ve workeru závisí, kdy se poprvé ukážou auta, a díky tomu, že shody leží blízko sebe,
 * najde přes 99 % toho, co úplné hledání. Co sloučí, je shodné na bit.
 */
function findRecent(m: PackedMesh): Weld | null {
  const n = m.position.length / 3;
  // každé pole má vlastní zarovnaný buffer, porovnává se po 32bitových slovech (−0 a 0 se neslučují)
  const words = (a: Float32Array | Int16Array | Uint8Array) => new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);
  const p = words(m.position), nr = words(m.normal), uv = words(m.uv), info = words(m.aInfo);
  const table = new Int32Array(4096), remap = new Uint32Array(n), first = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], normal = nr[i];
    const h = Math.imul(x ^ Math.imul(y, 0x9e3779b1) ^ Math.imul(z, 0x85ebca6b) ^ normal, 0x27d4eb2f) >>> 20;
    const j = table[h] - 1;
    if (j >= 0 && p[j * 3] === x && p[j * 3 + 1] === y && p[j * 3 + 2] === z && nr[j] === normal && uv[j * 2] === uv[i * 2] && uv[j * 2 + 1] === uv[i * 2 + 1] && info[j] === info[i]) remap[i] = remap[j];
    else { table[h] = i + 1; first[count] = i; remap[i] = count++; }
  }
  return count === n ? null : { count, first, remap };
}

/**
 * Shodné vrcholy karoserie (ploché díly je z generátorů mají každý pro sebe, skoro polovina flotily): −28 B na vrchol.
 * S `consume` po úspěšném sloučení hned odpojí původní pole (jen vlastní buffery z `join`; `wheels` zůstává).
 */
export function weld(m: PackedMesh, consume = false): PackedMesh {
  const w = findRecent(m);
  if (!w) return m;
  const out: PackedMesh = {
    position: weldStream(m.position, 3, w), normal: weldStream(m.normal, 2, w), uv: weldStream(m.uv, 2, w), aInfo: weldStream(m.aInfo, 4, w),
    wheels: m.wheels, index: weldIndex(m.index, w),
  };
  if (consume) release([m.position, m.normal, m.uv, m.aInfo, m.index]);
  return out;
}

/** hned vrátí paměť polí, která už nikdo nepotřebuje (jen ve workeru) */
function release(arrays: readonly ArrayBufferView[]): void {
  if (typeof structuredClone === 'function') structuredClone(null, { transfer: arrays.map((a) => a.buffer as ArrayBuffer) });
}

function joinBatch(meshes: readonly PackedMesh[], consume: boolean): PackedBatch {
  let nv = 0, ni = 0;
  for (const m of meshes) { nv += m.position.length / 3; ni += m.index.length; }
  // Ve workeru má každý model pro každý atribut vlastní buffer z join(). Po přenosu bez
  // příjemce nezůstanou data připojená k modelům až do vytvoření obou celých dávek.
  const drop = (name: keyof PackedMesh) => {
    if (consume) release(meshes.map((m) => m[name]));
  };
  const index = new Uint32Array(ni), parts: BatchPart[] = [];
  let v = 0, k = 0;
  for (const m of meshes) {
    const vertexCount = m.position.length / 3, indexCount = m.index.length, { box, sphere } = geometryBounds(m.position, m.index, 0, indexCount);
    for (let i = 0; i < indexCount; i++) index[k + i] = m.index[i] + v;
    parts.push({ vertexStart: v, vertexCount, indexStart: k, indexCount, box: [...box.min.toArray(), ...box.max.toArray()], sphere: [...sphere.center.toArray(), sphere.radius] });
    v += vertexCount; k += indexCount;
  }
  drop('index');
  const joinAttribute = <T extends Float32Array | Int16Array | Uint8Array>(name: Exclude<keyof PackedMesh, 'index' | 'aInfo' | 'wheels'>, out: T): T => {
    let offset = 0;
    for (const m of meshes) {
      out.set(m[name], offset);
      offset += m[name].length;
    }
    drop(name);
    return out;
  };
  const palette = new WheelPalette();
  const rowMaps = meshes.map((m) => {
    const count = m.wheels.length / 4, map = new Uint8Array(count);
    for (let r = 1; r < count; r++) {
      map[r] = palette.add(m.wheels[r * 4], m.wheels[r * 4 + 1], m.wheels[r * 4 + 2], m.wheels[r * 4 + 3]);
    }
    return map;
  });
  drop('wheels');
  const aInfo = new Uint8Array(nv * 4);
  let infoOffset = 0;
  for (let mi = 0; mi < meshes.length; mi++) {
    const src = meshes[mi].aInfo, map = rowMaps[mi];
    aInfo.set(src, infoOffset);
    for (let i = 0; i < src.length; i += 4) aInfo[infoOffset + i + 3] = map[src[i + 3]];
    infoOffset += src.length;
  }
  drop('aInfo');
  const mesh: PackedMesh = {
    position: joinAttribute('position', new Float32Array(nv * 3)),
    normal: joinAttribute('normal', new Int16Array(nv * 2)),
    uv: joinAttribute('uv', new Float32Array(nv * 2)),
    aInfo,
    wheels: palette.pack(),
    index,
  };
  return { mesh, parts };
}

/** Spojí karoserie a skla. Jen worker předává výhradně vlastní, nesdílené modely k odpojení. */
export function packFleet(shells: readonly PackedShell[], consume = false): PackedFleet {
  return {
    models: shells.map(({ body, level, screen, only }) => ({ body, level, screen, only })),
    solid: joinBatch(shells.map((s) => weld(s.solid, consume)), consume),
    glass: joinBatch(shells.map((s) => weld(s.glass, consume)), consume),
  };
}

/** body a materiály jednoho modelu ze sloučené dávky */
export function partOf({ mesh, parts }: PackedBatch, i: number): Pick<PackedMesh, 'position' | 'aInfo'> {
  const from = parts[i].vertexStart, to = from + parts[i].vertexCount;
  return { position: mesh.position.subarray(from * 3, to * 3), aInfo: mesh.aInfo.subarray(from * 4, to * 4) };
}

/**
 * Hodnoty `aWheel` (střed kola nebo posuv dveří a kód dílu) všech modelů: liší se jich jen desítky, vrchol proto na kartě
 * nese jen číslo řádku ve volném čtvrtém bajtu `aInfo` (8 B na vrchol méně). Řádek 0 je karoserie, samé nuly.
 */
export const wheelTable = new THREE.DataTexture(new Float32Array(256 * 4), 256, 1, THREE.RGBAFormat, THREE.FloatType);
wheelTable.needsUpdate = true;
const wheelRows = new Map<string, number>();

/**
 * Přepíše v `aInfo[3]` místní kódy z `wheels` na řádky sdílené `wheelTable`.
 * Po úspěchu nahradí `m.wheels` tabulkou seřazenou podle řádků `wheelTable` (opakované `unpackMesh` je pak neměnné).
 * Při překročení meze 255 nic nezmění (ani globální tabulku, ani `m`).
 */
function indexWheels(m: PackedMesh): void {
  const { wheels, aInfo } = m;
  const data = wheelTable.image.data as Float32Array;
  const count = wheels.length / 4;
  const pending: { row: number; key: string; o: number }[] = [];
  const unseen = new Set<string>();
  for (let r = 1; r < count; r++) {
    const o = r * 4;
    if (!(wheels[o] || wheels[o + 1] || wheels[o + 2] || wheels[o + 3])) continue;
    const key = `${wheels[o]},${wheels[o + 1]},${wheels[o + 2]},${wheels[o + 3]}`;
    pending.push({ row: r, key, o });
    if (!wheelRows.has(key)) unseen.add(key);
  }
  if (wheelRows.size + unseen.size > MAX_WHEEL_ROWS) throw new Error('vozidla Ultra: tabulka kol je plná');
  const rowMap = new Uint8Array(count);
  let maxRow = 0;
  for (const { row, key, o } of pending) {
    let found = wheelRows.get(key);
    if (found === undefined) {
      found = wheelRows.size + 1;
      wheelRows.set(key, found);
      // stejný převod jako u normalizovaného atributu Int16
      for (let c = 0; c < 4; c++) data[found * 4 + c] = Math.max(wheels[o + c] / Q, -1);
      wheelTable.needsUpdate = true;
    }
    rowMap[row] = found;
    if (found > maxRow) maxRow = found;
  }
  const aligned = new Int16Array((maxRow + 1) * 4);
  for (const { row, o } of pending) {
    const target = rowMap[row] * 4;
    for (let c = 0; c < 4; c++) aligned[target + c] = wheels[o + c];
  }
  for (let i = 0; i < aInfo.length; i += 4) aInfo[i + 3] = rowMap[aInfo[i + 3]];
  m.wheels = aligned;
}

export function unpackMesh(m: PackedMesh): THREE.BufferGeometry {
  indexWheels(m);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 2, true));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('aInfo', new THREE.BufferAttribute(m.aInfo, 4));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
}
