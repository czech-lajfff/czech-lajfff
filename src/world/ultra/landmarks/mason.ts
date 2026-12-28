// Kamenická stavebnice podrobných památek Ultra (docs/ULTRA-PAMATKY.md): zdi s otvory a ostěním, profilované římsy,
// kružby, fiály s kraby, zábradlí a střechy. Díly jedné památky se skládají do dvou geometrií se společným materiálem
// (stone.ts): `base` je hmota viditelná z dálky, `fine` drobná výzdoba, která se kreslí jen zblízka.
//
// Souřadnice jsou v rámci památky (TowerSite): x podél osy, y nahoru od paty, z kolmo. Souřadnice povrchu jsou v metrech:
// u vodorovně, v svisle nebo po spádnici, takže řady kvádrů navazují kolem nároží.
import type { Runs } from './runs';
import * as THREE from 'three';

/** vrstvy pole textur (stone.ts) */
export const LAYER = { stone: 0, stucco: 1, slate: 2, tile: 3, copper: 4, wood: 5 } as const;
/** kresba navíc: řádkové zdivo, velké kvádry, sklo v olovu, zlacení, bronz, žula, barva bez textury, žaluzie, kostky, bosovaná omítka, sgrafitové kvádry, cihla, tabulové sklo, krytina v kosočtvercích, pruty zábradlí, bosovaný kvádr, trávník, proud vody, průjezd do hloubky, mozaika z kamínků, míchané kvádry (mostecké věže), hladina nádrže ve dvoře (`yardWater`), klidnější a větší kvádry tělesa Karlova mostu */
export const KIND = { plain: 0, rubble: 1, ashlar: 2, glass: 3, gold: 4, bronze: 5, granite: 6, paint: 7, louvre: 8, setts: 9, banded: 10, sgraffito: 11, brick: 12, pane: 13, lozenge: 14, rail: 15, boss: 16, turf: 17, jet: 19, passage: 20, mosaic: 21, calm: 18, medley: 22, water: 23, courses: 24, inscription: 25 } as const;
/** drsnost skla, podle které shader pozná vitráž kostela (druh `glass`): zvenku ve dne tmavá a šedá */
export const STAINED_ROUGH = 0.2;
/** klenutý průjezd dopočítaný v shaderu: šířka a hloubka (m) */
export const PASSAGE = { width: 3.3, depth: 9 } as const;

/**
 * povrch: barva (sRGB), vrstva, kresba, drsnost a kovovost, zčernání 0–1, světlost koutu 0–1 a `shade` = díl světla lamp,
 * který na kámen nedopadne (mapa světel nezná výšku, zdivo pod mostovkou by jinak v noci svítilo); u `KIND.paint` platí i pro reflektory
 */
export interface Stone { color: string; layer?: number; kind?: number; rough?: number; metal?: number; soot?: number; ao?: number; shade?: number }
/** hladina ve čtvercovém dvoře: půl strany dvora a výška okapu nad vodou (m) pro odraz zdí; `aTex` = místo od středu dvora podél jeho stran */
export const yardWater = (color: string, half: number, eave: number): Stone => ({ color, layer: 1, kind: KIND.water, rough: 0.06, soot: half / 64, metal: eave / 32 });
export type P2 = [number, number];
/** bod průřezu: vyložení ven od líce a výška (římsa) nebo vyložení ven z obrysu a před líc (šambrána) */
export type Profile = P2[];

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Vector3();
const _nm = new THREE.Matrix3(), _col = new THREE.Color();

/** jedna geometrie: samostatné vrcholy trojúhelníků, úsporné typy (36 B na vrchol) */
class Buffer {
  pos = new Float32Array(3 * 4096); nor = new Int8Array(4 * 4096); col = new Uint8Array(4 * 4096); surf = new Uint8Array(4 * 4096); kind = new Uint8Array(4 * 4096); uv = new Float32Array(2 * 4096);
  n = 0;
  /** část se do zásilky nedostane: vrcholy se jen počítají, neukládají ani nesvařují */
  constructor(readonly mute = false) {
    if (mute) this.pos = this.uv = new Float32Array(0);
    if (mute) this.nor = new Int8Array(0);
    if (mute) this.col = this.surf = this.kind = new Uint8Array(0);
  }
  room(k: number): void {
    if (this.mute) return;
    let cap = this.pos.length / 3;
    if (this.n + k <= cap) return;
    while (cap < this.n + k) cap *= 2;
    const grow = <T extends Float32Array | Int8Array | Uint8Array>(a: T, s: number): T => { const b = new (a.constructor as new (n: number) => T)(cap * s); b.set(a); return b; };
    this.pos = grow(this.pos, 3); this.nor = grow(this.nor, 4); this.col = grow(this.col, 4); this.surf = grow(this.surf, 4); this.kind = grow(this.kind, 4); this.uv = grow(this.uv, 2);
  }
  /** svaří shodné vrcholy sousedních trojúhelníků (3–6× méně paměti) */
  pack(): PackedGeometry | null {
    const n = this.n;
    if (!n || this.mute) return null;
    const size = 2 ** Math.ceil(Math.log2(n * 1.5)), table = new Int32Array(size).fill(-1), index = new Uint32Array(n);
    const nor = new Int32Array(this.nor.buffer), col = new Int32Array(this.col.buffer), surf = new Int32Array(this.surf.buffer), kind = new Int32Array(this.kind.buffer);
    const pi = new Int32Array(this.pos.buffer), ui = new Int32Array(this.uv.buffer);
    let m = 0;
    for (let i = 0; i < n; i++) {
      let h = Math.imul(pi[i * 3], 73856093) ^ Math.imul(pi[i * 3 + 1], 19349663) ^ Math.imul(pi[i * 3 + 2], 83492791) ^ Math.imul(nor[i], 2654435761 | 0) ^ Math.imul(ui[i * 2], 40503) ^ Math.imul(ui[i * 2 + 1], 961748927) ^ surf[i];
      h = (h ^ (h >>> 15)) & (size - 1);
      for (;;) {
        const k = table[h];
        if (k < 0) {
          // nový vrchol se zapíše na místo m ≤ i
          table[h] = m; index[i] = m;
          for (let a = 0; a < 3; a++) pi[m * 3 + a] = pi[i * 3 + a];
          nor[m] = nor[i]; col[m] = col[i]; surf[m] = surf[i]; kind[m] = kind[i]; ui[m * 2] = ui[i * 2]; ui[m * 2 + 1] = ui[i * 2 + 1];
          m++;
          break;
        }
        if (pi[k * 3] === pi[i * 3] && pi[k * 3 + 1] === pi[i * 3 + 1] && pi[k * 3 + 2] === pi[i * 3 + 2] && nor[k] === nor[i] && surf[k] === surf[i] && col[k] === col[i] && kind[k] === kind[i] && ui[k * 2] === ui[i * 2] && ui[k * 2 + 1] === ui[i * 2 + 1]) { index[i] = k; break; }
        h = (h + 1) & (size - 1);
      }
    }
    return { position: this.pos.slice(0, m * 3), normal: this.nor.slice(0, m * 4), color: this.col.slice(0, m * 4), aSurf: this.surf.slice(0, m * 4), aKind: this.kind.slice(0, m * 4), aTex: this.uv.slice(0, m * 2), index: m < 65536 ? new Uint16Array(index) : index };
  }
}

/** hotová geometrie jako pole k předání z workeru */
export interface PackedGeometry { position: Float32Array; normal: Int8Array; color: Uint8Array; aSurf: Uint8Array; aKind: Uint8Array; aTex: Float32Array; index: Uint16Array | Uint32Array }
/** pohyblivý díl: klidová poloha v rámci památky a geometrie kolem jeho osy */
export interface PackedPart { name: string; matrix: number[]; geometry: PackedGeometry }
export interface PackedModel { runs?: { base: Runs | null; fine: Runs | null }; base: PackedGeometry | null; fine: PackedGeometry | null; far: PackedGeometry | null; parts: PackedPart[]; triangles: number; /** model má drobnou výzdobu, i když v této zásilce není */ detail?: boolean }

export function unpack(p: PackedGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(p.color, 4, true));
  g.setAttribute('aSurf', new THREE.BufferAttribute(p.aSurf, 4, true));
  g.setAttribute('aKind', new THREE.BufferAttribute(p.aKind, 4, true));
  g.setAttribute('aTex', new THREE.BufferAttribute(p.aTex, 2));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  return g;
}

const _mid = new THREE.Vector3();
const u8 = (v: number) => Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255);

export class Mason {
  private readonly buffers: Record<'base' | 'fine' | 'far', Buffer>;
  private out: Buffer;
  private noFlood = 0;
  /** Část společného modelu mimo dosah reflektorů. Čtvrtá složka aKind je volná. */
  withoutFlood(f: () => void): void {
    const prev = this.noFlood;
    this.noFlood = 255;
    try { f(); } finally { this.noFlood = prev; }
  }
  /** hrubší listy fiál a oblouků (20 místo 64 trojúhelníků) pro stavby se stovkami fiál viděné z odstupu */
  coarse = false;
  /** hloubka částí od země pod patou */
  /** `want`: stojící hmota bez drobné výzdoby (`mass`), nebo jen výzdoba (`fine`); bez něj celý model */
  constructor(readonly under = 3, readonly ground: (x: number, z: number) => number = () => 0, private readonly want?: 'mass' | 'fine') {
    this.buffers = { base: new Buffer(want === 'fine'), fine: new Buffer(want === 'mass'), far: new Buffer(want === 'fine') };
    this.out = this.buffers.base;
  }

  /** díly z `f` patří do drobné výzdoby */
  fine(f: () => void): void { if (this.out !== this.buffers.base) { f(); return; } this.out = this.buffers.fine; f(); this.out = this.buffers.base; }
  /** hrubá náhrada drobné výzdoby, která se kreslí jen tam, kde výzdoba už ne */
  far(f: () => void): void { const o = this.out; this.out = this.buffers.far; f(); this.out = o; }
  private readonly parts: { name: string; matrix: THREE.Matrix4; buffer: Buffer }[] = [];
  /** pohyblivý díl: `f` kreslí v souřadnicích dílu, `matrix` je jeho klidová poloha v rámci památky */
  part(name: string, matrix: THREE.Matrix4, f: () => void): void {
    const o = this.out, buffer = this.out = new Buffer(this.want === 'fine');
    this.parts.push({ name, matrix, buffer }); f(); this.out = o;
  }
  pack(): PackedModel {
    const triangles = this.triangles;
    return { triangles, detail: this.buffers.fine.n > 0, base: this.buffers.base.pack(), fine: this.buffers.fine.pack(), far: this.buffers.far.pack(), parts: this.parts.flatMap((p) => { const geometry = p.buffer.pack(); return geometry ? [{ name: p.name, matrix: p.matrix.toArray(), geometry }] : []; }) };
  }
  get triangles(): number { return (this.buffers.base.n + this.buffers.fine.n + this.parts.reduce((s, p) => s + p.buffer.n, 0)) / 3; }

  /** trojúhelník v souřadnicích památky; bez normál plochý, bez uv v metrech podle sklonu plochy */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, s: Stone, n?: [THREE.Vector3, THREE.Vector3, THREE.Vector3] | null, uv?: [P2, P2, P2] | null, ao?: P2 | [number, number, number]): void {
    const o = this.out;
    o.room(3);
    _n.subVectors(b, a).cross(_t.subVectors(c, a));
    const l = _n.length();
    if (l < 1e-9) return;
    if (o.mute) { o.n += 3; return; }
    _n.divideScalar(l);
    // u vodorovně podél plochy, v po spádnici
    if (Math.abs(_n.y) > 0.999) _t.set(1, 0, 0); else _t.set(_n.z, 0, -_n.x).normalize();
    _q.crossVectors(_n, _t);
    _col.set(s.color).convertLinearToSRGB();
    const cr = u8(_col.r), cg = u8(_col.g), cb = u8(_col.b), rough = u8(s.rough ?? 0.88), metal = u8(s.metal ?? 0);
    const flat = Math.round(_n.x * 127), flatY = Math.round(_n.y * 127), flatZ = Math.round(_n.z * 127);
    [a, b, c].forEach((p, i) => {
      const k = o.n++;
      o.pos[k * 3] = p.x; o.pos[k * 3 + 1] = p.y; o.pos[k * 3 + 2] = p.z;
      if (n) { const v = n[i]; o.nor[k * 4] = Math.round(v.x * 127); o.nor[k * 4 + 1] = Math.round(v.y * 127); o.nor[k * 4 + 2] = Math.round(v.z * 127); }
      else { o.nor[k * 4] = flat; o.nor[k * 4 + 1] = flatY; o.nor[k * 4 + 2] = flatZ; }
      o.col[k * 4] = cr; o.col[k * 4 + 1] = cg; o.col[k * 4 + 2] = cb; o.col[k * 4 + 3] = 255;
      o.surf[k * 4] = s.layer ?? 0; o.surf[k * 4 + 1] = metal; o.surf[k * 4 + 2] = rough; o.surf[k * 4 + 3] = u8((ao ? ao[i] ?? 1 : 1) * (s.ao ?? 1));
      o.kind[k * 4] = s.kind ?? 0; o.kind[k * 4 + 1] = u8(s.soot ?? 0); o.kind[k * 4 + 2] = u8(s.shade ?? 0); o.kind[k * 4 + 3] = this.noFlood;
      o.uv[k * 2] = uv ? uv[i][0] : p.dot(_t); o.uv[k * 2 + 1] = uv ? uv[i][1] : p.dot(_q);
    });
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, s: Stone, uv?: [P2, P2, P2, P2] | null, ao?: [number, number, number, number]): void {
    this.tri(a, b, c, s, null, uv && [uv[0], uv[1], uv[2]], ao && [ao[0], ao[1], ao[2]]);
    this.tri(a, c, d, s, null, uv && [uv[0], uv[2], uv[3]], ao && [ao[0], ao[2], ao[3]]);
  }

  /** hotová geometrie three.js; `smooth` převezme její normály, `ownUv` její uv v metrech */
  mesh(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, s: Stone, smooth = false, uvAt?: (i: number, p: THREE.Vector3) => P2, ao?: (p: THREE.Vector3) => number): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), idx = g.getIndex(), count = idx ? idx.count : p.count;
    if (m) _nm.getNormalMatrix(m);
    const flip = m ? m.determinant() < 0 : false;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], w = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.out.room(count);
    for (let i = 0; i < count; i += 3) {
      const uv: P2[] = [], sh: number[] = [];
      for (let k = 0; k < 3; k++) {
        const j = i + (flip && k ? 3 - k : k), e = idx ? idx.getX(j) : j;
        v[k].fromBufferAttribute(p, e);
        if (uvAt) uv.push(uvAt(e, v[k]));
        if (ao) sh.push(ao(v[k]));
        if (m) v[k].applyMatrix4(m);
        if (smooth) { w[k].fromBufferAttribute(n, e); if (m) w[k].applyMatrix3(_nm).normalize(); }
      }
      this.tri(v[0], v[1], v[2], s, smooth ? [w[0], w[1], w[2]] : null, uvAt ? [uv[0], uv[1], uv[2]] : null, ao ? [sh[0], sh[1], sh[2]] : undefined);
    }
  }

  /** hladké těleso s indexem: `uv` z místního bodu, `ao` podle vrcholu, povrch i podle místního těžiště trojúhelníku */
  solid(g: THREE.BufferGeometry, m: THREE.Matrix4, s: Stone | ((p: THREE.Vector3) => Stone), uv: (p: THREE.Vector3) => P2, ao: (i: number) => number): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), idx = g.getIndex()!, flip = m.determinant() < 0;
    _nm.getNormalMatrix(m);
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], w = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.out.room(idx.count);
    for (let i = 0; i < idx.count; i += 3) {
      const e = [idx.getX(i), idx.getX(i + (flip ? 2 : 1)), idx.getX(i + (flip ? 1 : 2))];
      const st = typeof s === 'function' ? s(_mid.set(0, 0, 0).add(v[0].fromBufferAttribute(p, e[0])).add(v[1].fromBufferAttribute(p, e[1])).add(v[2].fromBufferAttribute(p, e[2])).divideScalar(3)) : s;
      const t = e.map((k, j) => { v[j].fromBufferAttribute(p, k); const u = uv(v[j]); v[j].applyMatrix4(m); w[j].fromBufferAttribute(n, k).applyMatrix3(_nm).normalize(); return u; });
      this.tri(v[0], v[1], v[2], st, [w[0], w[1], w[2]], [t[0], t[1], t[2]], [ao(e[0]), ao(e[1]), ao(e[2])]);
    }
  }

  /** kvádr se středem podstavy (cx, cz) mezi y0 a y1 */
  box(cx: number, cz: number, w: number, d: number, y0: number, y1: number, s: Stone, yaw = 0): void {
    this.mesh(new THREE.BoxGeometry(w, y1 - y0, d), at(cx, (y0 + y1) / 2, cz, yaw), s);
  }

  /** stěna: obrys v rovině rámce `m` (x doprava, y nahoru, z ven) s otvory; ostění a výplně přidají `reveal` a další */
  wall(m: THREE.Matrix4, outline: P2[], holes: P2[][], s: Stone, z = 0): void {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    this.mesh(new THREE.ShapeGeometry(shape), z ? m.clone().multiply(at(0, 0, z)) : m, s);
  }

  /** ostění otvoru: od líce `z0` dozadu do `z1`, zúžené o `splay` */
  reveal(m: THREE.Matrix4, hole: P2[], z0: number, z1: number, s: Stone, splay = 0): void {
    const ring = ccw(hole), inner = splay ? offset(ring, -splay) : ring, n = ring.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, p = ring[i], q = ring[j], r = inner[j], t = inner[i];
      this.quad(
        new THREE.Vector3(p[0], p[1], z0).applyMatrix4(m), new THREE.Vector3(q[0], q[1], z0).applyMatrix4(m),
        new THREE.Vector3(r[0], r[1], z1).applyMatrix4(m), new THREE.Vector3(t[0], t[1], z1).applyMatrix4(m), s, null, [0.85, 0.85, 0.5, 0.5]);
    }
  }

  /** plocha vyplňující obrys v hloubce z (sklo, dveře, dno výklenku) */
  panel(m: THREE.Matrix4, outline: P2[], z: number, s: Stone): void { this.wall(m, outline, [], s, z); }

  /** deska s otvory tloušťky od z0 po z1 (kružba, prolamovaný parapet): líc i boky otvorů */
  plate(m: THREE.Matrix4, outline: P2[], holes: P2[][], z0: number, z1: number, s: Stone, back = false): void {
    this.wall(m, outline, holes, s, z1);
    for (const h of holes) this.reveal(m, h, z1, z0, s);
    if (back) this.wall(m.clone().multiply(at(0, 0, z0, Math.PI)), outline.map(([x, y]) => [-x, y] as P2).reverse(), holes.map((h) => h.map(([x, y]) => [-x, y] as P2)), s);
  }

  /**
   * Profil tažený podél lomené čáry v rovině; `map` převede (bod čáry, vyložení ven, druhá souřadnice profilu) do rámce památky.
   * Ven = vpravo od směru chůze, rohy jsou na pokos.
   */
  private sweep(path: P2[], closed: boolean, profile: Profile, s: Stone, map: (x: number, y: number, h: number) => THREE.Vector3): void {
    const n = path.length, k = profile.length;
    const dir = (i: number): P2 => { const a = path[(i + n) % n], b = path[(i + 1 + n) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const rows: THREE.Vector3[][] = [];
    const len: number[] = [0];
    for (let i = 0; i < n; i++) {
      const d0 = closed || i > 0 ? dir(i - 1) : dir(i), d1 = closed || i < n - 1 ? dir(i) : dir(i - 1);
      // vnější normály sousedních úseků a pokos
      const mx = d0[1] + d1[1], my = -d0[0] - d1[0], dot = 1 + d0[0] * d1[0] + d0[1] * d1[1], f = 1 / Math.max(0.35, dot);
      rows.push(profile.map(([o, h]) => map(path[i][0] + mx * f * o, path[i][1] + my * f * o, h)));
      if (i < n - 1 || closed) { const b = path[(i + 1) % n]; len.push(len[i] + Math.hypot(b[0] - path[i][0], b[1] - path[i][1])); }
    }
    const run = [0];
    for (let j = 1; j < k; j++) run.push(run[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < k - 1; j++) {
      const a = rows[i][j], b = rows[(i + 1) % n][j], c = rows[(i + 1) % n][j + 1], d = rows[i][j + 1];
      const ua: P2 = [len[i], run[j]], ub: P2 = [len[i + 1], run[j]], uc: P2 = [len[i + 1], run[j + 1]], ud: P2 = [len[i], run[j + 1]];
      this.quad(a, d, c, b, s, [ua, ud, uc, ub]);
    }
  }

  /** vodorovná římsa kolem půdorysu (x, z); profil [vyložení ven, výška] zdola nahoru */
  course(plan: P2[], profile: Profile, y: number, s: Stone, closed = true): void {
    // půdorys obíhá tak, aby „vpravo“ bylo ven
    const p = closed && area(plan) > 0 ? plan : closed ? [...plan].reverse() : plan;
    this.sweep(p, closed, profile, s, (x, z, h) => new THREE.Vector3(x, y + h, z));
  }

  /** šambrána nebo archivolta v rovině stěny: profil [vyložení ven z otvoru, před líc] */
  trim(m: THREE.Matrix4, path: P2[], profile: Profile, s: Stone, closed = false): void {
    this.sweep(path, closed, profile, s, (x, y, h) => new THREE.Vector3(x, y, h).applyMatrix4(m));
  }

  /** svislý hranol z půdorysu; `top` a `bottom` přidají podstavy */
  prism(plan: P2[], y0: number, y1: number, s: Stone, top = true, bottom = false): void {
    const p = area(plan) > 0 ? plan : [...plan].reverse(), n = p.length;
    for (let i = 0; i < n; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % n];
      this.quad(_v(ax, y0, az), _v(ax, y1, az), _v(bx, y1, bz), _v(bx, y0, bz), s);
    }
    if (top || bottom) {
      const g = new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z))));
      if (top) this.mesh(g, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, y1, 0), s);
      if (bottom) this.mesh(g, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, y0, 0).multiply(new THREE.Matrix4().makeScale(1, 1, -1)), s);
    }
  }

  /** těleso z prstenců [poloměr, výška] nad mnohoúhelníkem (jehlany helmic, báně); hrany stěn jako `octagon` */
  loft(cx: number, cz: number, rings: P2[], sides: number, s: Stone, rot = Math.PI / sides, smooth = false): void {
    if (smooth) {
      const g = new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, y)), sides, rot);
      const run = [0];
      for (let i = 1; i < rings.length; i++) run.push(run[i - 1] + Math.hypot(rings[i][0] - rings[i - 1][0], rings[i][1] - rings[i - 1][1]));
      const mean = Math.max(...rings.map((r) => r[0]));
      this.mesh(g, at(cx, 0, cz), s, true, (i) => [Math.floor(i / rings.length) / sides * Math.PI * 2 * mean, run[i % rings.length]]);
      return;
    }
    for (let i = 0; i < rings.length - 1; i++) {
      const [r0, y0] = rings[i], [r1, y1] = rings[i + 1];
      for (let k = 0; k < sides; k++) {
        const a0 = rot + (k / sides) * Math.PI * 2, a1 = rot + ((k + 1) / sides) * Math.PI * 2;
        const p = (r: number, y: number, a: number) => _v(cx + Math.sin(a) * r, y, cz + Math.cos(a) * r);
        const A = p(r0, y0, a0), B = p(r0, y0, a1), C = p(r1, y1, a1), D = p(r1, y1, a0);
        if (r1 < 1e-4) this.tri(A, B, D, s); else if (r0 < 1e-4) this.tri(A, C, D, s); else this.quad(A, B, C, D, s);
      }
    }
  }

  /** trubka mezi dvěma body */
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, s: Stone, sides = 8, rTop = r): void {
    const d = _t.subVectors(b, a), l = d.length();
    const m = new THREE.Matrix4().compose(_q.addVectors(a, b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), ONE);
    this.mesh(new THREE.CylinderGeometry(rTop, r, l, sides, 1, true), m, s, true, (i, p) => [Math.atan2(p.x, p.z) * r, p.y]);
  }

  ball(x: number, y: number, z: number, r: number, s: Stone, seg = 16, sy = 1): void {
    this.mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)), new THREE.Matrix4().makeScale(1, sy, 1).setPosition(x, y, z), s, true, (_, p) => [Math.atan2(p.x, p.z) * r, p.y]);
  }

  // ---- gotická výzdoba -----------------------------------------------------------------------------------------------

  /** krab: stočený list vyrůstající z hrany, `m` má +y podél hrany a +z ven */
  crocket(m: THREE.Matrix4, size: number, s: Stone): void {
    this.mesh(crocketGeo(this.coarse), m.clone().multiply(new THREE.Matrix4().makeScale(size, size, size)), s, true);
  }

  /** křížová kytka na vrcholu fiály: dva věnce listů a poupě */
  finial(x: number, y: number, z: number, size: number, s: Stone): void {
    this.box(x, z, size * 0.22, size * 0.22, y - size * 0.4, y + size * 1.2, s);
    for (const [h, k] of [[0.25, 1], [0.95, 0.6]] as const) for (let i = 0; i < 4; i++) this.crocket(at(x, y + size * h, z, i * Math.PI / 2).multiply(at(0, 0, size * 0.08)), size * k * 0.8, s);
    this.ball(x, y + size * 1.3, z, size * 0.18, s, this.coarse ? 5 : 8, 1.4);
  }

  /**
   * Fiála: dřík se zapuštěnými poli a štítky, jehlan s kraby a kytkou. `w` šířka dříku, `h` celá výška, `shaft` podíl dříku,
   * `yaw` natočení. Dřík a jehlan patří k hmotě, listy k drobné výzdobě.
   */
  pinnacle(x: number, z: number, y: number, w: number, h: number, s: Stone, shaft = 0.45, yaw = 0, crockets = 6): void {
    const ys = y + h * shaft, top = y + h, r = w / Math.SQRT2;
    this.box(x, z, w, w, y, ys, s, yaw);
    // jehlan
    this.loft(x, z, [[r * 0.94, ys], [0.03, top]], 4, s, Math.PI / 4 + yaw);
    this.fine(() => {
      this.course(square(x, z, w, yaw), [[0, 0], [w * 0.12, w * 0.08], [w * 0.12, w * 0.16], [0, w * 0.26]], ys - w * 0.3, s);
      for (let i = 0; i < 4; i++) {
        const m = at(x, 0, z, yaw + i * Math.PI / 2);
        // štítek nad dříkem s lomeným polem
        const f = m.clone().multiply(at(0, ys, w / 2));
        const g: P2[] = [[-w * 0.52, 0], [w * 0.52, 0], [0, w * 1.05]];
        this.plate(f, g, [gothicArch(w * 0.5, w * 0.22, 0.95, 3).map(([a, b]) => [a, b + w * 0.06] as P2)], this.coarse ? 0 : -w * 0.05, w * 0.1, s);
        this.trim(f, [[w * 0.55, -w * 0.04], [0, w * 1.12], [-w * 0.55, -w * 0.04]], [[0, 0.02], [0, w * 0.17], [w * 0.1, w * 0.17], [w * 0.1, 0.02]], s);
        // zapuštěné pole dříku
        const ph = ys - y - w * 0.75;
        if (ph > w * 0.6) this.trim(m.clone().multiply(at(0, y + w * 0.2, w / 2)), closedArch(w * 0.56, ph, this.coarse ? 2 : 3), [[0, 0], [0, w * 0.07], [w * 0.09, w * 0.07], [w * 0.13, 0]], s, true);
        // kraby po hranách jehlanu
        const c = yaw + i * Math.PI / 2 + Math.PI / 4, tilt = Math.atan2(r * 0.94, top - ys);
        for (let k = 0; k < crockets; k++) {
          const t = (k + 0.55) / (crockets + 0.4), rr = r * 0.94 * (1 - t);
          this.crocket(at(x + Math.sin(c) * rr, ys + (top - ys) * t, z + Math.cos(c) * rr, c).multiply(new THREE.Matrix4().makeRotationX(-tilt)), w * (0.42 - 0.2 * t), s);
        }
      }
      this.finial(x, top - w * 0.1, z, w * 0.55, s);
    });
  }

  /** prolamované zábradlí podél půdorysu: sokl, pole se čtyřlisty, madlo; `t` tloušťka, `cell` šířka pole */
  balustrade(plan: P2[], y: number, h: number, s: Stone, opt: { closed?: boolean; t?: number; cell?: number; lancets?: boolean; posts?: number } = {}): void {
    const t = opt.t ?? 0.16, closed = opt.closed ?? true, n = plan.length, cell = opt.cell ?? h * 0.95;
    const out = closed && area(plan) > 0 ? plan : closed ? [...plan].reverse() : plan;
    const rail: Profile = [[-t / 2 - 0.05, h - 0.13], [t / 2 + 0.06, h - 0.13], [t / 2 + 0.07, h - 0.04], [t / 2 + 0.02, h], [-t / 2 - 0.03, h], [-t / 2 - 0.05, h - 0.13]];
    this.course(out, rail, y, s, closed);
    this.course(out, [[-t / 2 - 0.03, 0], [-t / 2 - 0.03, 0.12], [t / 2 + 0.04, 0.12], [t / 2 + 0.04, 0]].reverse() as Profile, y, s, closed);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [ax, az] = out[i], [bx, bz] = out[(i + 1) % n], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.15) continue;
      // ven = vpravo od směru chůze po obvodu
      const yaw = Math.atan2((bz - az) / len, -(bx - ax) / len) ;
      const m = at((ax + bx) / 2, y + 0.12, (az + bz) / 2, yaw), ph = h - 0.25, k = Math.max(1, Math.round(len / cell)), cw = len / k;
      this.fine(() => {
        const holes: P2[][] = [];
        for (let j = 0; j < k; j++) {
          const cx = -len / 2 + (j + 0.5) * cw, r = Math.min(cw, ph) * 0.43;
          if (opt.lancets) for (const e of [-0.25, 0.25]) holes.push(gothicArch(cw * 0.36, ph * 0.52, 0.95, 4).map(([a, b]) => [cx + e * cw + a, b + ph * 0.06] as P2));
          else holes.push(foil(cx, ph / 2, r, 4, this.coarse ? 3 : 5));
        }
        this.plate(m, [[-len / 2, 0], [len / 2, 0], [len / 2, ph], [-len / 2, ph]], holes, -t / 2, t / 2, s, true);
      });
      if (opt.posts) this.box(ax, az, opt.posts, opt.posts, y, y + h + 0.12, s, yaw);
    }
  }
}

// ---- tvary ---------------------------------------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
const _v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** posun a natočení kolem svislé osy; rámec stěny s vnější normálou (nx, nz) má yaw = atan2(nx, nz) */
export const at = (x: number, y: number, z: number, yaw = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
export const rect = (cx: number, cz: number, w: number, d: number): P2[] => [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]];
export const square = (x: number, z: number, w: number, yaw = 0): P2[] => rect(0, 0, w, w).map(([a, b]) => [x + a * Math.cos(yaw) + b * Math.sin(yaw), z - a * Math.sin(yaw) + b * Math.cos(yaw)] as P2);
/** mnohoúhelník s opsaným poloměrem r, stěny kolmo na osy */
export const ngon = (x: number, z: number, r: number, n: number, rot = Math.PI / n): P2[] => Array.from({ length: n }, (_, i) => { const a = rot + (i / n) * Math.PI * 2; return [x + Math.sin(a) * r, z + Math.cos(a) * r] as P2; });
export function area(p: P2[]): number { let s = 0; for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - c * b; } return s / 2; }
export const ccw = (p: P2[]): P2[] => (area(p) > 0 ? p : [...p].reverse());
export const shift = (p: P2[], x: number, y: number): P2[] => p.map(([a, b]) => [a + x, b + y] as P2);
export const mirror = (p: P2[]): P2[] => p.map(([a, b]) => [-a, b] as P2).reverse();

/** rovnoběžný obrys ve vzdálenosti d ven (obíhá proti směru hodinových ručiček), rohy na pokos */
export function offset(p: P2[], d: number): P2[] {
  const q = ccw(p), n = q.length;
  return q.map((b, i) => {
    const a = q[(i + n - 1) % n], c = q[(i + 1) % n];
    const l0 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l1 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
    const d0: P2 = [(b[0] - a[0]) / l0, (b[1] - a[1]) / l0], d1: P2 = [(c[0] - b[0]) / l1, (c[1] - b[1]) / l1];
    const f = d / Math.max(0.35, 1 + d0[0] * d1[0] + d0[1] * d1[1]);
    return [b[0] + (d0[1] + d1[1]) * f, b[1] - (d0[0] + d1[0]) * f] as P2;
  });
}

/** lomený oblouk: obrys otvoru šířky w, patka oblouku ve výšce hs, `k` poloměr v násobku šířky (1 = rovnostranný) */
export function gothicArch(w: number, hs: number, k = 1, seg = 8): P2[] {
  const a = w / 2, R = w * k, c = R - a, top = Math.acos(c / R), p: P2[] = [[-a, 0], [a, 0]];
  for (let i = 0; i <= seg; i++) { const f = top * i / seg; p.push([-c + R * Math.cos(f), hs + R * Math.sin(f)]); }
  for (let i = seg - 1; i >= 0; i--) { const f = top * i / seg; p.push([c - R * Math.cos(f), hs + R * Math.sin(f)]); }
  return p;
}
export const gothicTop = (w: number, k = 1): number => { const R = w * k, c = R - w / 2; return Math.sqrt(R * R - c * c); };
const closedArch = (w: number, h: number, seg: number): P2[] => gothicArch(w, h - gothicTop(w, 0.95), 0.95, seg);
/** půlkruhový záklenek, `e` = výška oblouku v násobku poloměru (segment, elipsa) */
export function roundArch(w: number, hs: number, seg = 12, e = 1): P2[] {
  const p: P2[] = [[-w / 2, 0], [w / 2, 0]];
  for (let i = 0; i <= seg; i++) { const f = Math.PI * i / seg; p.push([w / 2 * Math.cos(f), hs + w / 2 * e * Math.sin(f)]); }
  return p;
}
export const ellipse = (cx: number, cy: number, rx: number, ry: number, n = 24): P2[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as P2; });
/** část obrysu otvoru bez prahu (pro archivoltu): od pravé paty přes vrchol k levé */
export const jambs = (p: P2[]): P2[] => [...p.slice(1), p[0]];
/** list o `n` lalocích vepsaný do kružnice r */
export function foil(cx: number, cy: number, r: number, n = 4, seg = 6, rot = Math.PI / 2): P2[] {
  const p: P2[] = [], d = r / (1 + Math.sin(Math.PI / n)) , q = d * Math.sin(Math.PI / n) * 1.03, spread = Math.PI / 2 + Math.PI / n - 0.12;
  for (let i = 0; i < n; i++) { const a = rot + (i / n) * Math.PI * 2; for (let j = 0; j <= seg; j++) { const b = a + (j / seg * 2 - 1) * spread; p.push([cx + d * Math.cos(a) + q * Math.cos(b), cy + d * Math.sin(a) + q * Math.sin(b)]); } }
  return p;
}

const crocketCache: (THREE.BufferGeometry | undefined)[] = [];
/** list krabu: stopka z hrany ven a stočená bobule nahoru, asi 60 trojúhelníků */
function crocketGeo(coarse: boolean): THREE.BufferGeometry {
  const kept = crocketCache[+coarse];
  if (kept) return kept;
  const g = new THREE.SphereGeometry(0.5, coarse ? 4 : 8, coarse ? 3 : 5), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = z + 0.5;
    // dopředu se list rozšiřuje, stáčí nahoru a uprostřed má žlábek
    const w = 0.45 + 0.75 * t, lobe = 1 + 0.25 * Math.cos(Math.atan2(x, y) * 3);
    p.setXYZ(i, x * w * 1.25 * lobe, y * w * 0.8 * lobe + t * t * 0.55 - 0.12 * (1 - Math.abs(x) * 2) * t, t * 0.95 - 0.12);
  }
  g.computeVertexNormals();
  return (crocketCache[+coarse] = g);
}
