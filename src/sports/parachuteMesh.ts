import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Avatar } from '../player/Avatar';
import type { AvatarDims } from '../player/avatarPose';
import { dropGear } from '../player/bodyStraps';
import { canopyToggle, riserPoints, type TogglePull } from '../player/canopyPose';
import { singleShadow } from '../render/nearShadow';
import { ultraMode } from '../render/ultraMode';
import { ultraPeople } from '../people/ultra/ultraFlag';
import { shadowDepth } from '../world/colorBatch';
import { canopyMaterial, canopyUniforms } from './canopyMaterial';
import { crease, gather, PACK_AT, sackRing, smooth, UNPACKED, type Packed } from './chutePacking';
import { sackPoint, skydiveGear, SkydiveOutfit, type WornSack } from './skydiveGear';
import { hookParts, legsUp, PILOT, PILOT_PALETTE, pilotAvatar, tandemFit, type TandemFit } from './tandemPilot';

function colored(pos: number[], col: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // látka ani šňůra to není (canopyMaterial.ts)
  geo.setAttribute('aCloth', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  geo.setAttribute('aLine', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 4), 4));
  geo.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
  return geo;
}

/** dílků na šňůru: na zemi se zvlní a volně visí z ramen */
const LINE_PARTS = 16;
/** šňůr na každé straně (popruhy se šňůrami, poutko, řidička k popruhu a k látce) a která z nich je poutko */
const SIDE_LINES = 11, TOGGLE_LINE = 8;

/** Komory se zakulacenou náběžnou hranou a švy, stažené konce. Popruhy a řidičky vedou z postroje postavy `d` v měřítku `scale`; `lines` = první vrchol každé šňůry. */
function wing(d: AvatarDims, scale: number): { geometry: THREE.BufferGeometry; lines: number[] } {
  const pos: number[] = [], col: number[] = [], cloth: number[] = [], along: number[] = [], index: number[] = [], lines: number[] = [];
  const palette = [0xffc448, 0xf49b2b, 0x126493, 0xe9f4f6].map(c => new THREE.Color(c));
  const n = 9, spans = 4, chords = 8;
  // Profil od odtokové hrany po horním potahu k náběžné a zpět po spodním: [podél tětivy −1 až 1, výška].
  const profile: [number, number][] = [];
  for (let k = -chords; k <= chords; k++) {
    const c = (k / chords) ** 2, y = 2.6 * Math.sqrt(c) * (1 - c);
    profile.push([1 - 2 * c, y * (k < 0 ? 0.27 : -0.09)]);
  }
  const at = (i: number, [z, y]: readonly [number, number]): [number, number, number] => {
    const u = i / n * 2 - 1;
    // komora je mezi žebry vydutá
    return [u * 3.8, 4.65 - u * u * 0.96 + y - 0.045 * (1 - Math.sin(Math.PI * (i % 1))) , z * (1.3 - u * u * 0.2) - u * u * 0.23];
  };
  const add = (p: readonly number[], c: THREE.Color, what: readonly number[], dir: readonly number[] = [0, 0, 0, 0]): number => {
    pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); cloth.push(what[0], what[1], what[2]); along.push(...dir);
    return pos.length / 3 - 1;
  };
  // každá komora má vlastní vrcholy: uvnitř je hladká, ve švu se láme
  for (let i = 0; i < n; i++) {
    const c = palette[i === 0 || i === n - 1 ? 2 : i === 1 || i === n - 2 ? 3 : i % 2], first = pos.length / 3;
    for (let a = 0; a <= spans; a++) {
      let far = 0;
      profile.forEach((q, j) => {
        if (j) far += Math.hypot((q[0] - profile[j - 1][0]) * 1.3, q[1] - profile[j - 1][1]);
        add(at(i + Math.min(a / spans, 0.999999), q), c, [i + a / spans, far, 1]);
      });
    }
    const w = profile.length;
    for (let a = 0; a < spans; a++) for (let j = 0; j + 1 < w; j++) {
      const p = first + a * w + j;
      index.push(p, p + w, p + w + 1, p, p + w + 1, p + 1);
    }
  }
  for (const i of [0, n]) {
    const first = pos.length / 3;
    for (let k = 0; k <= chords; k++) for (const j of [chords - k, chords + k]) add(at(i, profile[j]), palette[2], [i + 0.5, k * 0.15, 1]);
    for (let k = 0; k < chords; k++) { const p = first + k * 2; index.push(p, p + 1, p + 3, p, p + 3, p + 2); }
  }
  const cord = new THREE.Color(0xd2ccba), web = new THREE.Color(0x22272b), grip = new THREE.Color(0xf49b2b);
  const line = (from: readonly number[], to: readonly number[], w: number, c = cord): void => {
    lines.push(pos.length / 3);
    for (let k = 0; k <= LINE_PARTS; k++) {
      const p = from.map((v, i) => v + (to[i] - v) * k / LINE_PARTS), a = add(p, c, [0, 0, -1], [0, 1, 0, w]);
      add(p, c, [0, 0, -1], [0, 1, 0, -w]);
      if (k < LINE_PARTS) index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  };
  const under = (x: number, z: number): number[] => [x, 4.58 - (x / 3.8) ** 2 * 0.96, z], body = (p: readonly number[]): number[] => p.map((v) => v * scale);
  for (const side of [0, 1] as const) {
    const s = side ? -1 : 1;
    for (const front of [true, false]) {
      const [low, high] = riserPoints(d, side, front).map(body);
      line(low, high, 0.019 * scale, web);
      for (const x of [1.25, 2.45, 3.65]) line(high, under(s * x, front ? 0.8 : -0.75), 0.004);
    }
    // řidička: poutko v dlani a šňůra kolem zadního popruhu k odtokové hraně
    const hand = body(canopyToggle(d, side)), ring = body(riserPoints(d, side, false)[1]);
    line([hand[0], hand[1] - 0.05 * scale, hand[2]], [hand[0], hand[1] + 0.05 * scale, hand[2]], 0.014 * scale, grip);
    line([hand[0], hand[1] + 0.05 * scale, hand[2]], ring, 0.004, grip);
    line(ring, under(s * 2.9, -1.05), 0.004);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute('aCloth', new THREE.Float32BufferAttribute(cloth, 3));
  geometry.setAttribute('aLine', new THREE.Float32BufferAttribute(along, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, lines };
}

/** po kolika dílech brzdy a zvednutí nohou jsou pózy instruktora, mezi nimi se tělo prolne */
const ARM_STEPS = 6, LEG_STEPS = 4;
/** tělo instruktora při postupném stažení řidiček a při zvedání nohou (u nohou jen rozdíl proti svěšeným) */
interface PilotKeys { arms: Float32Array[]; legs: Float32Array[] }
/** Instruktor v pózách z Avatar i s obalem a postrojem; vrchlíku nepřidává samostatný draw call. */
function instructor(avatar: Avatar, open: boolean, fit: TandemFit): { geometry: THREE.BufferGeometry } & PilotKeys {
  const colors = PILOT_PALETTE.map((c) => new THREE.Color(c)), [bx, by, bz] = fit.at, mesh = avatar.mesh, attr = mesh.geometry.getAttribute('aPart'), ix = mesh.geometry.index;
  const gear = skydiveGear(avatar.root, avatar.dims, 'solo', open), c = gear.geometry.getAttribute('color'), order = gear.geometry.index!, n = ix?.count ?? attr.count, p = new THREE.Vector3();
  mesh.add(gear);
  const snap = (pull: number, lift: number): Float32Array => {
    avatar.setToggles([pull, pull]);
    avatar.animate(1, 0, open ? 'canopy' : 'freefall', undefined, legsUp(PILOT, lift));
    avatar.root.updateMatrixWorld(true);
    const out = new Float32Array((n + order.count) * 3);
    for (let k = 0; k < n + order.count; k++) {
      if (k < n) mesh.getVertexPosition(ix?.getX(k) ?? k, p); else gear.getVertexPosition(order.getX(k - n), p);
      out.set([p.x + bx, p.y + by, p.z + bz], k * 3);
    }
    return out;
  };
  const steps = (count: number, key: (w: number) => Float32Array) => (open ? Array.from({ length: count + 1 }, (_, i) => key(i / count)) : []);
  const pos = Array.from(snap(0, 0)), col: number[] = [];
  for (let k = 0; k < n; k++) { const q = colors[attr.getX(ix?.getX(k) ?? k)]; col.push(q.r, q.g, q.b); }
  for (let k = 0; k < order.count; k++) { const i = order.getX(k); col.push(c.getX(i), c.getY(i), c.getZ(i)); }
  const arms = steps(ARM_STEPS, (w) => snap(w, 0)), legs = steps(LEG_STEPS, (w) => snap(0, w).map((v, i) => v - pos[i]));
  dropGear(gear);
  const hooks = hookParts(fit.hooks);
  for (const [to, from] of [[pos, hooks.pos], [col, hooks.col]]) for (const v of from) to.push(v);
  return { geometry: colored(pos, col), arms, legs };
}
/** složka `j` pózy mezi klíči ve váze `at` (0 až počet − 1) */
const between = (keys: readonly Float32Array[], at: number, j: number): number => { const i = Math.min(keys.length - 2, Math.floor(at)), a = keys[i][j]; return a + (keys[i + 1][j] - a) * (at - i); };

/** plnění vrchlíku `t` s po otevření: nejdřív se natáhnou šňůry, pak se svazek látky rozevře do šířky (1 = plný) */
export const FILL_SECONDS = 1.6;
export const canopyFill = (t: number): { length: number; width: number } =>
  ({ length: 0.2 + 0.8 * smooth(t / 0.4), width: 0.05 + 0.95 * smooth((t - 0.25) / (FILL_SECONDS - 0.25)) });

/** geometrie s vrchlíkem; `rest` = plný tvar, nad výškou `top` se při plnění stahuje k ose postavy */
class Chute {
  private readonly rest: Float32Array;
  private readonly whole: THREE.Sphere;
  private fill = -1;
  private pull: TogglePull | null = null;
  private lift = 0;
  /** vrcholy šňůr */
  private readonly cord: Uint8Array;
  constructor(readonly geometry: THREE.BufferGeometry, private readonly lines: readonly number[], private readonly top: number, /** tandem: kde visí instruktor, první vrchol jeho těla a tělo při stažení řidiček (v Ultra je samostatná postava) */ private readonly pilot?: { at: TandemFit['at']; first: number } & PilotKeys) {
    this.rest = Float32Array.from(geometry.getAttribute('position').array);
    this.cord = new Uint8Array(this.rest.length / 3);
    for (const first of lines) this.cord.fill(1, first, first + 2 * (LINE_PARTS + 1));
    geometry.computeBoundingSphere();
    this.whole = geometry.boundingSphere!.clone();
  }

  /** Poutka řidiček v dlaních postavy `d` v měřítku `scale` a napnutá šňůra od nich k popruhům. */
  hold(d: AvatarDims, scale: number, pull: TogglePull, lift = 0): this {
    if (this.pull && Math.abs(lift - this.lift) < 1e-3 && Math.abs(pull[0] - this.pull[0]) + Math.abs(pull[1] - this.pull[1]) < 1e-3) return this;
    this.pull = [pull[0], pull[1]]; this.lift = lift;
    this.fill = -1;
    const place = (v: readonly number[]) => v.map((x, i) => x * scale + (this.pilot?.at[i] ?? 0));
    for (const side of [0, 1] as const) {
      const hand = place(canopyToggle(d, side, pull[side])), ring = place(riserPoints(d, side, false)[1]);
      const far = Math.hypot(ring[0] - hand[0], ring[1] - hand[1], ring[2] - hand[2]), end = (w: number) => hand.map((v, i) => v + (ring[i] - v) * w / far);
      const low = end(-0.05 * scale), high = end(0.05 * scale);
      [[low, high], [high, ring]].forEach(([from, to], n) => {
        const first = this.lines[side * SIDE_LINES + TOGGLE_LINE + n];
        for (let k = 0; k <= LINE_PARTS; k++) for (let e = 0; e < 2; e++) for (let i = 0; i < 3; i++) this.rest[(first + 2 * k + e) * 3 + i] = from[i] + (to[i] - from[i]) * k / LINE_PARTS;
      });
    }
    if (this.pilot?.arms.length) {
      const { first, arms, legs } = this.pilot, up = Math.min(1, Math.max(0, lift)) * LEG_STEPS;
      for (let k = 0; k < arms[0].length; k += 3) {
        const at = Math.min(1, pull[arms[0][k] > 0 ? 0 : 1]) * ARM_STEPS;
        for (let j = k; j < k + 3; j++) this.rest[first * 3 + j] = between(arms, at, j) + between(legs, up, j);
      }
    }
    return this;
  }

  shape(t: number): this {
    const fill = Math.min(FILL_SECONDS, t);
    if (fill === this.fill) return this;
    this.fill = fill;
    const { length, width } = canopyFill(fill), at = this.geometry.getAttribute('position') as THREE.BufferAttribute, { rest, top } = this;
    for (let i = 0; i < at.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2], above = Math.max(0, y - top);
      const w = 1 - (1 - width) * Math.min(1, above / 0.35); // šňůry se sevřou hned nad popruhy
      at.setXYZ(i, x * w, y - above * (1 - length), z * w);
    }
    this.moved();
    this.geometry.boundingSphere!.copy(this.whole);
    return this;
  }

  /** splasklý vrchlík `t` s po dosednutí, `loose` = šňůry spadlé z ramen 0–1; další seskok ho zase postaví přes `shape` */
  lay(t: number, ground: (x: number, z: number) => number, loose: number, packed: Packed = UNPACKED, /** o kolik má sedící skokan ramena níž */ seat = 0): this {
    this.fill = -1;
    const at = this.geometry.getAttribute('position') as THREE.BufferAttribute, { rest } = this;
    for (let i = 0; i < at.count; i++) {
      const high = rest[i * 3 + 1], [x, y, z] = laidPoint(rest[i * 3], high, rest[i * 3 + 2], t, ground, loose, packed, seat);
      // konce šňůr jsou přišité zespodu, ležící látkou nesmí prostoupit nahoru
      at.setXYZ(i, x, this.cord[i] && high > 3 ? Math.max(ground(x, z) + 0.02, y - 0.12 * smooth((high - 3) / 0.7) * smooth(t / LAID.fall)) : y, z);
    }
    this.moved();
    this.geometry.computeBoundingSphere();
    this.geometry.boundingSphere!.radius += 0.01; // těsná obálka: ve stínu blízko kamery stačí jedna stínová mapa
    return this;
  }

  /** normály látky a směry šňůr podle nových poloh */
  private moved(): void {
    const at = this.geometry.getAttribute('position') as THREE.BufferAttribute, along = this.geometry.getAttribute('aLine') as THREE.BufferAttribute, normal = this.geometry.getAttribute('normal');
    at.needsUpdate = along.needsUpdate = true;
    this.geometry.computeVertexNormals();
    // složený trojúhelník normálu nemá a z nulové by v shaderu vyšel neplatný stín
    for (let i = 0; i < at.count; i++) if (Math.abs(normal.getX(i)) + Math.abs(normal.getY(i)) + Math.abs(normal.getZ(i)) < 0.5) normal.setXYZ(i, 0, 1, 0);
    for (const first of this.lines) for (let k = 0; k <= LINE_PARTS; k++) {
      const a = first + 2 * Math.max(0, k - 1), b = first + 2 * Math.min(LINE_PARTS, k + 1);
      const x = at.getX(b) - at.getX(a), y = at.getY(b) - at.getY(a), z = at.getZ(b) - at.getZ(a), l = Math.hypot(x, y, z) || 1;
      for (let j = first + 2 * k; j < first + 2 * k + 2; j++) along.setXYZ(j, x / l, y / l, z / l);
    }
  }
}

/** jak dlouho si skokan po dosednutí sedá (s) */
export const SIT = 0.55;
/** po dosednutí (s): pád vrchlíku za skokana, odepnutí postroje a pád šňůr z ramen (`drop` = jak dlouho); ležící vrchlík zmizí mimo záběr od `away` m, v záběru až od `far` m */
export const LAID = { fall: 1.7, unclip: 3.5, drop: 0.4, away: 15, far: 60 } as const;

/**
 * Vrchlík a šňůry po dosednutí, `t` s od něj: látka ztratí tlak a lehne si za skokana (−z). Zůstane tam rozložená,
 * dokud ji skokan rukama neshrne (`packed`, chutePacking.ts).
 * Šňůry drží na ramenou a prověšené vedou k látce, dokud `loose` (0–1) nedojde k jedničce; pak leží na zemi.
 * `ground` = výška země vůči chodidlům v místě (x, z). Vrací polohu bodu, který měl v letu (x, y, z).
 */
export function laidPoint(x: number, y: number, z: number, t: number, ground: (x: number, z: number) => number, loose = 1, packed: Packed = UNPACKED, seat = 0): [number, number, number] {
  // vyšší místa mají dál k zemi: přepadnou dozadu a dosednou o něco později
  const w = smooth((t - 0.1 * y / 4.7) / (LAID.fall - 0.25));
  const high = Math.min(1, Math.max(0, (y - 2.2) / 1.4)), cloth = Math.min(1, Math.max(0, (y - 3.3) / 0.3));
  const held = (1 - loose) * (1 - Math.min(1, Math.max(0, (y - 1.5) / 2.4))) ** 3, slack = 0.07 * (1 - cloth) * (1 - held) * Math.sin(y * 6 + x * 5);
  const wave = 0.035 * (Math.sin(x * 8.3 + 2 * Math.sin(z * 3.7)) + 1);
  const [ax, az, fold] = gather(x * (1 - 0.18 * high) + slack, -0.35 - y * 0.72 + z * 0.75 * high, 0.07 + cloth * (crease(x, z) * 0.17 + wave - 0.02), cloth, packed);
  const px = ax + (x - ax) * held, pz = az + (z - az) * held, X = x + (px - x) * w, Z = z + (pz - z) * w;
  // sedící skokan si popruhy a poutka stáhne s sebou dolů
  const down = seat * (1 - loose) * smooth(t / SIT) * (1 - Math.min(1, Math.max(0, (y - 2.05) / 1.85))) ** 2;
  return [X, Math.max(ground(X, Z) + 0.02, y * (1 - w) + (ground(px, pz) + fold + (y - ground(px, pz) - fold) * held) * w - down), Z];
}

/** řezy vaku odspodu; na hranici barev jsou dva stejné, aby se barvy nerozpíjely */
const SACK_SIDES = 20, SACK_AT = [0, 0.04, 0.12, 0.4, 0.4, 0.5, 0.6, 0.7, 0.82, 0.9, 0.9, 0.95, 1], SACK_ROWS = SACK_AT.length - 1;
/** měkký vak kolem hromádky (stejný materiál jako vrchlík, žádný nový shader) */
class Sack {
  readonly geometry = new THREE.BufferGeometry();
  constructor() {
    const n = (SACK_SIDES + 1) * (SACK_ROWS + 1), col: number[] = [], index: number[] = [];
    const cloth = new THREE.Color(0x2b3136), panel = new THREE.Color(0x126493), cord = new THREE.Color(0xf49b2b);
    for (let j = 0; j <= SACK_ROWS; j++) for (let i = 0; i <= SACK_SIDES; i++) {
      const c = j > 9 ? cord : j < 4 ? cloth : panel;
      col.push(c.r, c.g, c.b);
      const a = j * (SACK_SIDES + 1) + i;
      if (j < SACK_ROWS && i < SACK_SIDES) index.push(a, a + 1, a + SACK_SIDES + 2, a, a + SACK_SIDES + 2, a + SACK_SIDES + 1);
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    this.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.geometry.setAttribute('aCloth', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    this.geometry.setAttribute('aLine', new THREE.Float32BufferAttribute(new Float32Array(n * 4), 4));
    this.geometry.setIndex(index);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.15, 0), 0.65); // i pro tvar na zádech
  }
  /** `worn` = vak se podílem `snug` stahuje do tvaru na zádech; souřadnice pak platí od hrudníku */
  shape(up: number, close: number, worn: WornSack | null = null, snug = 0, scale = 1): void {
    const at = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let j = 0, k = 0; j <= SACK_ROWS; j++) for (let i = 0; i <= SACK_SIDES; i++, k++) {
      const a = i / SACK_SIDES * Math.PI * 2, v = SACK_AT[j], [r, y] = sackRing(v, up, close), soft = 1 + 0.05 * Math.sin(a * 3 + v * 4) + 0.03 * Math.sin(a * 7 - v * 9);
      const p: [number, number, number] = [Math.cos(a) * r * soft, y + 0.018 * up * v * Math.sin(a * 5), Math.sin(a) * r * soft];
      if (worn) sackPoint(worn.rows, v, a).forEach((q, n) => { p[n] += ((q - worn.at.getComponent(n)) * scale - p[n]) * snug; });
      at.setXYZ(k, p[0], p[1], p[2]);
    }
    at.needsUpdate = true;
    this.geometry.computeVertexNormals();
    // dno se sbíhá do bodu a prostřední trojúhelníky normálu nemají
    const normal = this.geometry.getAttribute('normal');
    for (let i = 0; i <= SACK_SIDES; i++) normal.setXYZ(i, 0, -1, 0);
  }
}
const riserTop = (d: AvatarDims, scale: number): number => riserPoints(d, 0, true)[1][1] * scale;

interface Tandem { key: string; open: Chute; fall: THREE.BufferGeometry; fit: TandemFit }

/** Jeden mesh a jeden materiál podle kvality; stín vrhá i přijímá. Pózy se postaví až při prvním seskoku. */
export class ParachuteMesh {
  private mesh?: THREE.Mesh;
  private solo: { key: string; chute: Chute } | null = null;
  private pilot: { avatar: Avatar; outfit: SkydiveOutfit } | null = null;
  private tandem: Tandem | null = null;
  private laid: { chute: Chute; height: (x: number, z: number) => number; t: number; /** kdy šňůry spadly z ramen */ free: number; turn: number; seat: number } | null = null;
  private sack?: { mesh: THREE.Mesh; shape: Sack };
  private readonly materials: THREE.MeshStandardMaterial[] = [];

  /** `openFor` = doba od otevření (s) */
  update(scene: THREE.Scene, avatar: Avatar, open: boolean, tandem: boolean, openFor = FILL_SECONDS, pull: TogglePull = [0, 0], dt = 1, /** zvednuté nohy tandemu 0–1 */ lift = 0): void {
    if (!open && !tandem) { this.hide(); return; }
    const g = tandem ? this.pair(avatar, open, openFor, pull, lift) : this.own(avatar).hold(avatar.dims, avatar.scale, pull).shape(openFor).geometry;
    this.show(scene, g, avatar);
    if (tandem) this.showPilot(open, pull, dt, lift);
  }

  /** Vrchlík zůstane ležet, kde skokan dosedl; `ground` udává světovou výšku země. */
  land(scene: THREE.Scene, avatar: Avatar, ground: (x: number, z: number) => number, pull: TogglePull = [0, 0], /** dosedl v sedě: o kolik má ramena níž (m) */ seat = 0): void {
    const chute = this.own(avatar).hold(avatar.dims, avatar.scale, pull), { x, y, z } = avatar.root.position, turn = avatar.root.rotation.y, c = Math.cos(turn), s = Math.sin(turn);
    // výšky země v síti 5 × 5 po 1,75 m, mezi nimi lineárně
    const grid = Array.from({ length: 25 }, (_, i) => { const u = (i % 5 - 2) * 1.75, w = 1 - Math.floor(i / 5) * 1.75; return ground(x + u * c + w * s, z - u * s + w * c) - y; });
    const height = (u: number, w: number): number => {
      const a = Math.min(3.999, Math.max(0, u / 1.75 + 2)), b = Math.min(3.999, Math.max(0, (1 - w) / 1.75)), i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, at = j * 5 + i;
      return (grid[at] * (1 - p) + grid[at + 1] * p) * (1 - q) + (grid[at + 5] * (1 - p) + grid[at + 6] * p) * q;
    };
    this.dropPilot();
    this.show(scene, chute.shape(FILL_SECONDS).geometry, avatar);
    this.mesh!.rotation.set(0, turn, 0);
    this.laid = { chute, height, t: 0, free: Infinity, turn, seat };
  }

  /** místo ve světě, kde skokan u ležícího vrchlíku klekne, a kam se dívá; null = látka ještě padá */
  packSpot(): { x: number; z: number; yaw: number } | null {
    const l = this.laid;
    if (!l || l.t < LAID.fall + 0.1 || l.t < l.free + LAID.drop) return null;
    const { x, z } = this.mesh!.position;
    return { x: x + PACK_AT * Math.sin(l.turn), z: z + PACK_AT * Math.cos(l.turn), yaw: l.turn + Math.PI };
  }

  /** Shrnutá látka a vak. `at` = poloha vaku ve světě, null = ještě ho nevytáhl; `inside` = látka je celá uvnitř. */
  pack(packed: Packed, at: Readonly<{ x: number; y: number; z: number }> | null, yaw: number, inside: boolean, worn: WornSack | null = null, snug = 0): void {
    const l = this.laid, mesh = this.mesh;
    if (!l || !mesh) return;
    if (!inside) l.chute.lay(l.t, l.height, 1, packed);
    mesh.visible = !inside;
    if (at && !this.sack) {
      const shape = new Sack(), bag = new THREE.Mesh(shape.geometry);
      bag.name = 'parachute-sack';
      bag.castShadow = bag.receiveShadow = true;
      bag.customDepthMaterial = shadowDepth.mesh;
      singleShadow(bag);
      mesh.parent!.add(bag);
      this.sack = { mesh: bag, shape };
    }
    if (!this.sack) return;
    const bag = this.sack.mesh;
    bag.visible = at !== null;
    if (!at) return;
    bag.material = mesh.material;
    bag.position.set(at.x, at.y, at.z);
    bag.rotation.set(0, yaw, 0);
    let scale = 1;
    if (worn) {
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      worn.body.decompose(p, q, s); scale = s.x;
      bag.position.lerp(p.copy(worn.at).applyMatrix4(worn.body), snug); bag.quaternion.slerp(q, snug);
    }
    this.sack.shape.shape(packed.bag, packed.close, worn, snug, scale);
  }

  /** řidičky po dosednutí: poutka jdou s rukama, dokud šňůry nespadnou */
  toggles(avatar: Avatar, pull: TogglePull): void { if (this.laid && this.laid.free === Infinity) this.laid.chute.hold(avatar.dims, avatar.scale, pull); }

  /** další snímek na zemi, `from` = kde je skokan, `unseen` = bod není v záběru, `worn` = skokan má ještě postroj; false = odešel od vrchlíku a ten zmizel */
  settle(dt: number, from: Readonly<{ x: number; z: number }>, unseen: (x: number, y: number, z: number) => boolean, worn = false, /** kdo šňůry drží, když to není hráč */ holder = from): boolean {
    const l = this.laid;
    if (!l) return false;
    const before = l.t; l.t += dt;
    const at = this.mesh!.position;
    const far = Math.hypot(from.x - at.x, from.z - at.z), gone = l.t > LAID.fall ? far : 0;
    // když skokan popojde, šňůry za sebou netáhne
    if (l.free === Infinity && (!worn || Math.hypot(holder.x - at.x, holder.z - at.z) > 0.5)) l.free = before;
    if (gone > LAID.far || (gone > LAID.away && unseen(at.x, at.y, at.z))) { this.hide(); return false; }
    if (before < LAID.fall + 0.1 || before < l.free + LAID.drop && l.free <= l.t) l.chute.lay(l.t, l.height, smooth((l.t - l.free) / LAID.drop), UNPACKED, l.seat); // jinak se nehýbe
    canopyUniforms.uSlack.value = smooth(l.t / LAID.fall);
    canopyUniforms.uLift.value = 0.8 - 0.68 * canopyUniforms.uSlack.value;
    return true;
  }

  private show(scene: THREE.Scene, g: THREE.BufferGeometry, avatar: Avatar): void {
    this.laid = null;
    if (this.sack) this.sack.mesh.visible = false;
    if (!this.mesh) {
      this.mesh = new THREE.Mesh(g);
      this.mesh.name = 'parachute';
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.mesh.customDepthMaterial = shadowDepth.mesh;
      singleShadow(this.mesh);
      scene.add(this.mesh);
    }
    this.mesh.geometry = g;
    const ultra = ultraMode.active;
    this.mesh.material = this.materials[+ultra] ??= canopyMaterial(ultra);
    canopyUniforms.uSlack.value = 0; canopyUniforms.uLift.value = 0.8;
    this.mesh.position.copy(avatar.root.position);
    this.mesh.quaternion.copy(avatar.root.quaternion);
    this.mesh.visible = true;
  }

  /** vrchlík napojený na postroj hráče */
  private own(avatar: Avatar): Chute {
    const d = avatar.dims, key = `${d.shoulderY}:${d.height}:${avatar.scale}`;
    if (this.solo?.key !== key) {
      this.solo?.chute.geometry.dispose();
      const { geometry, lines } = wing(d, avatar.scale);
      this.solo = { key, chute: new Chute(geometry, lines, riserTop(d, avatar.scale)) };
    }
    return this.solo.chute;
  }

  /** V letadle: podrobná postava instruktora se začne stahovat, a jakmile je hotová, spočítá se závěs. Výskok pak nic nestaví. */
  prepare(passenger?: Avatar): void {
    this.pilot ??= { avatar: pilotAvatar(), outfit: new SkydiveOutfit() };
    if (passenger && (!ultraPeople() || (passenger.detailed && this.pilot.avatar.detailed))) this.fit(passenger);
  }

  /** Instruktor dosedl: postava přejde z padáku do scény na místo, kde visela, a dál patří volajícímu. */
  takePilot(scene: THREE.Scene, passenger: Avatar): { avatar: Avatar; outfit: SkydiveOutfit } {
    this.prepare();
    const pilot = this.pilot!, { position: p, rotation } = passenger.root, [x, y, z] = this.fit(passenger).fit.at, c = Math.cos(rotation.y), s = Math.sin(rotation.y);
    this.pilot = null;
    this.dropPilot();
    scene.add(pilot.avatar.root);
    pilot.avatar.root.position.set(p.x + x * c + z * s, p.y + y, p.z - x * s + z * c);
    pilot.avatar.root.rotation.set(0, rotation.y, 0);
    pilot.outfit.wear(pilot.avatar, 'solo', true, false);
    return pilot;
  }

  private dropPilot(): void {
    if (this.pilot) { this.pilot.outfit.remove(this.pilot.avatar); this.pilot.avatar.dispose(); this.pilot = null; }
    if (this.tandem) { this.tandem.open.geometry.dispose(); this.tandem.fall.dispose(); this.tandem = null; }
  }

  /** Vrchlík nese instruktora. Ten je v Ultra samostatná podrobná postava, jinak součást stejné sítě bez dalšího draw callu. */
  private pair(passenger: Avatar, open: boolean, openFor: number, pull: TogglePull, lift: number): THREE.BufferGeometry {
    this.prepare();
    const tandem = this.fit(passenger);
    return open ? tandem.open.hold(this.pilot!.avatar.dims, 1, pull, lift).shape(openFor).geometry : tandem.fall;
  }

  /** Geometrie tandemu podle těl obou lidí; staví se znovu jen po výměně postavy nebo kvality. */
  private fit(passenger: Avatar): Tandem {
    const { avatar } = this.pilot!, detailed = ultraPeople(), body = (a: Avatar) => a.root.getObjectByName('avatar-ultra')?.uuid ?? a.mesh.uuid;
    const key = `${detailed}:${body(passenger)}:${passenger.scale}:${body(avatar)}`;
    if (this.tandem?.key !== key) {
      if (this.tandem) { this.tandem.open.geometry.dispose(); this.tandem.fall.dispose(); }
      const fit = tandemFit(passenger, avatar), { dims } = avatar, { geometry: above, lines } = wing(dims, 1), hooks = hookParts(fit.hooks);
      above.translate(...fit.at);
      const under = detailed ? { geometry: colored(hooks.pos, hooks.col), arms: [], legs: [] } : instructor(avatar, true, fit);
      const fall = detailed ? under.geometry.clone() : instructor(avatar, false, fit).geometry;
      const all = mergeGeometries([above, under.geometry]);
      this.tandem = { key, fit, fall, open: new Chute(all, lines, riserTop(dims, 1) + fit.at[1], { at: fit.at, first: above.getAttribute('position').count, arms: under.arms, legs: under.legs }) };
      under.geometry.dispose(); above.dispose();
    }
    return this.tandem;
  }

  private showPilot(open: boolean, pull: TogglePull, dt: number, lift: number): void {
    const { avatar, outfit } = this.pilot!;
    if (!ultraPeople()) { avatar.root.removeFromParent(); return; }
    if (avatar.root.parent !== this.mesh) this.mesh!.add(avatar.root);
    avatar.root.position.set(...this.tandem!.fit.at);
    avatar.setToggles(pull);
    avatar.animate(dt, 0, open ? 'canopy' : 'freefall', undefined, legsUp(PILOT, lift));
    outfit.wear(avatar, 'solo', open, false);
  }

  hide(): void { this.laid = null; this.dropPilot(); if (this.mesh) this.mesh.visible = false; if (this.sack) this.sack.mesh.visible = false; }
}
