// Doplňky z osobního stylu (wear.ts) u podrobných postav: kšiltovka, bambule, kapuce, batoh a tašky. Tvar se bere ze sítě
// těla a oděvu, takže sedí každé postavě. Geometrie je neutrální a sdílená pro tělo a svršek, barvu dává materiál;
// nanejvýš jeden díl na hlavě a jeden na trupu, tedy dva draw cally navíc (ušanka a kapuce s kožešinou tři). Vlastní tvary, žádné značky ani loga.
import * as THREE from 'three';
import { mulberry32 } from '../../core/util';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import { nearShadowOnly } from '../../render/nearShadow';
import type { Bag, HeadWear, Wear } from '../wear';
import { PART } from '../rig';
import type { UltraBodyData } from './ultraAssets';
import { aside, dome, fitHead, peak, Sheet, type HeadFit } from './ultraGear';
import { bandSteps, bandPlane, type BandKind } from './ultraBand';
import { bodyCaches } from './ultraBuild';
import { closedFront, collarMaterial, trimMaterial } from './ultraMaterials';
import { atOnce, paced } from './ultraPace';
import { standShift, ULTRA_BONES, ultraBone } from './ultraRig';
import { restJoints } from '../../player/avatarRig';

const DEG = Math.PI / 180, smooth = THREE.MathUtils.smoothstep;
const cache = new Map<string, THREE.BufferGeometry>();
bodyCaches.push(cache);
const shared = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
  let g = cache.get(key);
  if (!g) { g = make(); g.userData.shared = true; cache.set(key, g); }
  return g;
};

const CELL = 0.05, cellOf = (x: number, y: number, z: number): number => (Math.floor(x / CELL) + 64) * 65536 + (Math.floor(y / CELL) + 64) * 256 + Math.floor(z / CELL) + 64;
/**
 * Vzdálenost podél paprsku k síti oděvu; pod výškou `arms` se rukávy nepočítají. Trojúhelníky jsou v mřížce po 5 cm:
 * krátké paprsky popruhů (`near`) berou jen své okolí, dlouhé vyřadí podle vzdálenosti těžiště od přímky.
 */
function* surface(g: THREE.BufferGeometry, arms: number, poses: readonly (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[] = [g.getAttribute('position')]): Generator<void, Cast> {
  const meta = g.getAttribute('aMeta'), index = g.index!, tri: number[] = [], mid: number[] = [], reach: number[] = [], cells = new Map<number, number[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), o = new THREE.Vector3();
  const first = poses[0], moved = (p: typeof first, n: number) => Math.abs(p.getX(n) - first.getX(n)) + Math.abs(p.getY(n) - first.getY(n)) + Math.abs(p.getZ(n) - first.getZ(n)) > 0.0005;
  // další pózy přidají jen látku, která se v nich pohne
  for (const p of poses) for (let i = 0; i < index.count; i += 3) {
    if (i % 1500 === 1497) yield;
    const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (v.some((n) => meta.getX(n) === PART.SLEEVE && p.getY(n) < arms) || p !== first && !v.some((n) => moved(p, n))) continue;
    a.fromBufferAttribute(p, v[0]); b.fromBufferAttribute(p, v[1]); c.fromBufferAttribute(p, v[2]);
    o.copy(a).add(b).add(c).divideScalar(3);
    const n = mid.length / 3, key = cellOf(o.x, o.y, o.z), cell = cells.get(key);
    tri.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); mid.push(o.x, o.y, o.z);
    reach.push(Math.max(o.distanceToSquared(a), o.distanceToSquared(b), o.distanceToSquared(c)) + 1e-9);
    if (cell) cell.push(n); else cells.set(key, [n]);
  }
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  const test = (n: number, best: number): number => {
    const q = n * 9;
    a.set(tri[q], tri[q + 1], tri[q + 2]); b.set(tri[q + 3], tri[q + 4], tri[q + 5]); c.set(tri[q + 6], tri[q + 7], tri[q + 8]);
    return ray.intersectTriangle(a, b, c, false, hit) ? Math.min(best, hit.distanceTo(ray.origin)) : best;
  };
  // `near` přeskočí trojúhelníky dál od začátku paprsku
  return (from, dir, near = Infinity) => {
    ray.set(from, dir);
    let best = Infinity;
    if (near < Infinity) {
      const r = near + 0.03, r2 = r * r, lo = (v: number) => Math.floor((v - r) / CELL), hi = (v: number) => Math.floor((v + r) / CELL);
      for (let x = lo(from.x); x <= hi(from.x); x++) for (let y = lo(from.y); y <= hi(from.y); y++) for (let z = lo(from.z); z <= hi(from.z); z++) {
        const cell = cells.get((x + 64) * 65536 + (y + 64) * 256 + z + 64);
        if (cell) for (const n of cell) {
          const dx = mid[n * 3] - from.x, dy = mid[n * 3 + 1] - from.y, dz = mid[n * 3 + 2] - from.z, d2 = dx * dx + dy * dy + dz * dz, t = dx * dir.x + dy * dir.y + dz * dir.z;
          if (d2 < r2 && d2 - t * t <= reach[n]) best = test(n, best);
        }
      }
      return best;
    }
    for (let n = 0; n < reach.length; n++) {
      const dx = mid[n * 3] - from.x, dy = mid[n * 3 + 1] - from.y, dz = mid[n * 3 + 2] - from.z, t = dx * dir.x + dy * dir.y + dz * dir.z;
      if (dx * dx + dy * dy + dz * dz - t * t <= reach[n]) best = test(n, best);
    }
    return best;
  };
}

/** nejdál, kam při chůzi vyjede paže dopředu a dozadu a o kolik je od těla (rad) */
const SWING = [-0.36, 0.28] as const, ASIDE = 0.03;
/** Oděv, jak leží ve stoji, od hrudníku: vrcholy posunuté s kostmi, paže natočené o `swing`. V klidové póze dat jsou ramena jinde a popruh by na nich odstával nebo se zanořil. */
function standingCloth(g: THREE.BufferGeometry, body: UltraBodyData, dims: AvatarDims, swing = 0, /** od hrudníku (batoh), nebo v prostoru postavy (taška na boku) */ own = true): THREE.BufferAttribute {
  const p = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), shift = standShift(restJoints(dims), body.bones), chest = own ? shift[BONE.CHEST] : [0, 0, 0], out = new Float32Array(p.count * 3);
  const turn = ULTRA_BONES.map((n) => (/SHOULDER_HALF/.test(n) ? swing / 2 : /UPPER_ARM|ELBOW|FOREARM/.test(n) ? swing : 0));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let dx = -chest[0], dy = -chest[1], dz = -chest[2];
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(i, c), b = si.getComponent(i, c), a = turn[b] ?? 0, m = shift[b];
      if (!w) continue;
      dx += w * m[0]; dy += w * m[1]; dz += w * m[2];
      if (a) {
        // jako kost paže při chůzi: mírně od těla a dopředu nebo dozadu
        const side = /^L/.test(ULTRA_BONES[b]) ? 1 : -1, [px, py, pz] = body.bones[side > 0 ? BONE.L_UPPER_ARM : BONE.R_UPPER_ARM], e = side * ASIDE * a / swing, X = x - px, Y = y - py, Z = z - pz, u = X * Math.sin(e) + Y * Math.cos(e);
        dx += w * (X * Math.cos(e) - Y * Math.sin(e) - X); dy += w * (u * Math.cos(a) - Z * Math.sin(a) - Y); dz += w * (u * Math.sin(a) + Z * Math.cos(a) - Z);
      }
    }
    out[i * 3] = x + dx; out[i * 3 + 1] = y + dy; out[i * 3 + 2] = z + dz;
  }
  return new THREE.BufferAttribute(out, 3);
}

/** zaoblený kvádr: `e` menší = ostřejší hrany */
function pillow(s: Sheet, m: THREE.Matrix4, w: number, h: number, d: number, tone: string, e = 0.38, taper = 0): void {
  const p = new THREE.Vector3(), pow = (v: number) => Math.sign(v) * Math.abs(v) ** e;
  s.grid(28, 18, tone, (u, v) => {
    const a = u * Math.PI * 2, b = (0.5 - v) * Math.PI, c = pow(Math.cos(b)), y = pow(Math.sin(b));
    p.set(c * pow(Math.sin(a)) * w / 2 * (1 - taper * y), y * h / 2, c * pow(Math.cos(a)) * d / 2 * (1 - taper * y)).applyMatrix4(m);
    return [p.x, p.y, p.z];
  });
}

/** o kolik se hrana popruhu batohu ohýbá k látce (m): polstrovaný popruh má tloušťku a není pod ním vidět skrz */
const HEM = 0.007;
type Cast = (from: THREE.Vector3, dir: THREE.Vector3, near?: number) => number;
/** popruh: páska podél bodů, oba okraje i střed položené na oděv */
function* strap(s: Sheet, points: readonly THREE.Vector3[], width: number, tone: string, centre: number, cast: Cast, n = 44, /** batoh: krátký oblouk těsně přes rameno, konce zapuštěné v batohu a hrany ohnuté k látce; jinak popruh drží rovněji */ tight = false): Generator<void> {
  const curve = new THREE.CatmullRomCurve3(points as THREE.Vector3[], false, 'centripetal'), step = 44 / n, near = Math.round(2 / step), top = Math.max(...points.map((q) => q.y));
  const along = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3(), from = new THREE.Vector3(), run = new THREE.Vector3(), probe = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), gap = tight ? curve.getLength() / n : 0;
  const rows: { at: THREE.Vector3; out: THREE.Vector3; side: THREE.Vector3; h: number[] }[] = [];
  for (let j = 0; j <= n; j++) {
    if (j % 6 === 5) yield;
    // batoh: řady stejně daleko od sebe, jinak by jich na hřebeni ramene zbylo málo
    const at = tight ? curve.getPointAt(j / n) : curve.getPoint(j / n); if (tight) curve.getTangentAt(j / n, along); else curve.getTangent(j / n, along);
    out.set(at.x * 0.4, 0, at.z - centre).normalize().lerp(up, smooth(at.y, top - (tight ? 0.06 : 0.1), top - (tight ? 0 : 0.01))).normalize();
    side.crossVectors(along, out).normalize(); run.copy(along);
    // o kolik je povrch u okrajů a uprostřed nad křivkou; mezeru v rozepnuté bundě popruh přemostí
    const lift = [-0.5, 0, 0.5].map((u) => {
      from.copy(at).addScaledVector(side, u * width).addScaledVector(out, 0.1);
      // mezera drží popruh nad žebry úpletu a nad látkou, která se při pohybu trochu posune
      let reach = cast(from, along.copy(out).negate(), 0.17);
      // i mezi řadami: úzká klopa nebo šev by jinak popruhem prošly
      if (tight) for (const e of [-0.33, 0.33]) reach = Math.min(reach, cast(probe.copy(from).addScaledVector(run, e * gap), along, 0.17));
      const h = 0.1 - reach + (tight ? 0.006 : 0.011);
      return h > -0.065 && h < (at.y < top - 0.12 ? 0.05 : tight ? 0.042 : 0.034) ? h : NaN; // na prsou přejde i patku kapsy, u batohu i látku zdviženou paží
    });
    const seen = lift.filter((h) => !Number.isNaN(h)), high = seen.length ? Math.max(...seen) : 0;
    // konec popruhu jde od zad do batohu, látka ho zpátky nepřitáhne
    const free = tight && (j < 5 || j > n - 6);
    rows.push({ at, out: out.clone(), side: side.clone(), h: lift.map((h) => (Number.isNaN(h) ? free ? 0 : high : free ? Math.max(0, h) : h)) });
  }
  // vyhlazení: popruh je napnutý, přes prohlubně jde rovně
  const taut = [0, 1, 2].map((u) => rows.map((_, j) => Math.max(...Array.from({ length: near * 2 + 1 }, (_, i) => (rows[j + i - near]?.h[u] ?? -1) - Math.abs(i - near) * step * (tight ? 0.018 : 0.006)))));
  // každý okraj leží na látce sám, takže se popruh na šikmém rameni nakloní, místo aby na jedné straně odstával; střed nejde pod spojnici okrajů
  const level = (u: number, j: number): number => { const h = (taut[u][Math.max(0, j - 1)] + 2 * taut[u][j] + taut[u][Math.min(n, j + 1)]) / 4; return tight ? Math.max(h, rows[j].h[u] - 0.001) : h; };
  s.grid(tight ? 4 : 2, n, tone, (u, v) => {
    const j = Math.round(v * n), r = rows[j], c = tight ? Math.round(u * 4) - 1 : Math.round(u * 2), q = Math.max(0, Math.min(2, c)), h = q === 1 ? Math.max(level(1, j), (level(0, j) + level(2, j)) / 2) : level(2 - q, j);
    from.copy(r.at).addScaledVector(r.side, (0.5 - q / 2) * width).addScaledVector(r.out, h + (q === 1 ? 0.0012 : 0) - (c === q ? 0 : HEM));
    // síť je v klidové póze s pažemi od těla, ve stoji se ramena o kousek spustí; batoh leží rovnou na oděvu ve stoji
    return [from.x, from.y - (tight ? 0 : 0.01) * smooth(r.at.y, top - 0.075, top), from.z];
  });
}

/** Taška na daném těle a svršku po krocích: paprsky na síť oděvu trvají i desítky ms, viz `prepareBag`. `closed` = zapnutá bunda nebo kabát: popruh přes prsa leží na sevřeném předku. */
function* bagSteps(kind: Bag, body: UltraBodyData, torso: string, dims: AvatarDims, bottom?: string, closed = false): Generator<void, THREE.BufferGeometry> {
  const rest = body.bones, k = dims.height / 1.78, shoulder = rest[BONE.L_UPPER_ARM][1], worn = body.parts.get(torso)!.geometry, g = closed && kind === 'crossbody' ? closedFront(worn, shoulder, k) : worn, belt = rest[BONE.PELVIS][1] + 0.05 * k, s = new Sheet(), out = 0.008, hip = kind === 'crossbody' || kind === 'shoulder';
  const cast = yield* surface(g, shoulder - 0.09 * k, kind === 'backpack' || hip ? [0, ...SWING].map((a) => standingCloth(g, body, dims, a, !hip)) : undefined), z0 = rest[BONE.CHEST][2], wide = Math.abs(rest[BONE.L_UPPER_ARM][0]), o = new THREE.Vector3(), d = new THREE.Vector3();
  /** povrch ve výšce `y` a azimutu `az` kolem osy trupu */
  const on = (y: number, az: number, gap = out) => {
    d.set(-Math.sin(az * DEG), 0, -Math.cos(az * DEG)); o.set(0, y, z0).addScaledVector(d, -0.8);
    return o.addScaledVector(d, Math.min(cast(o, d), 0.72) - gap).clone();
  };
  // pod lemem trička a košile je na boku sukně nebo kalhoty; bez nich by se taška opřela až o osu těla
  const low = kind !== 'backpack' && bottom && body.parts.has(bottom) ? yield* surface(body.parts.get(bottom)!.geometry, -Infinity, hip ? [standingCloth(body.parts.get(bottom)!.geometry, body, dims, 0, false)] : undefined) : null;
  /** taška na boku: zadní stěna před nejširším místem oděvu za ní */
  const hang = (az: number, y: number, w: number, h: number, depth: number): THREE.Matrix4 => {
    const out = new THREE.Vector3(Math.sin(az * DEG), 0, Math.cos(az * DEG)), side = new THREE.Vector3(out.z, 0, -out.x), dir = out.clone().negate();
    let reach = 0.08;
    for (const u of [-0.4, 0, 0.4]) for (const v of [-0.45, 0, 0.45]) {
      o.set(0, y + v * h, z0).addScaledVector(out, 0.8).addScaledVector(side, u * w);
      const near = Math.min(cast(o, dir), low?.(o, dir) ?? Infinity);
      if (near < 0.75) reach = Math.max(reach, 0.8 - near);
    }
    // sukně se dolů rozšiřuje až v shaderu
    return new THREE.Matrix4().makeRotationY(az * DEG).setPosition(o.set(0, y, z0).addScaledVector(out, reach + depth / 2 + (bottom === 'skirt' ? 0.012 : 0.004)));
  };
  /** povrch v místě (x, y) vpředu nebo vzadu */
  const face = (x: number, y: number, front: 1 | -1) => { o.set(x, y, z0 + 0.8 * front); d.set(0, 0, -front); return o.addScaledVector(d, Math.min(cast(o, d), 0.72) - out).clone(); };
  /** nejvyšší místo ramene ve vzdálenosti `x` od osy */
  const crest = (x: number) => {
    let best = new THREE.Vector3(x, shoulder, z0), y = -Infinity;
    for (let dz = -0.08; dz <= 0.081; dz += 0.02) { o.set(x, shoulder + 0.4, z0 + dz); d.set(0, -1, 0); const h = o.y - cast(o, d); if (h > y && h > 0) { y = h; best = new THREE.Vector3(x, h + out, z0 + dz); } }
    return best;
  };
  if (kind === 'backpack') {
    const back = Math.min(...[0.1, 0.2, 0.3].map((d) => face(0, shoulder - d * k, -1).z)), y = shoulder - 0.2 * k, at = (dy: number, dz: number) => new THREE.Matrix4().makeRotationX(0.05).setPosition(0, y + dy * k, back + dz * k);
    pillow(s, at(0, -0.062), 0.285 * k, 0.43 * k, 0.15 * k, '#ffffff', 0.42, 0.06);
    pillow(s, at(-0.075, -0.14), 0.215 * k, 0.2 * k, 0.05 * k, '#d4d4d4', 0.36);
    // zipy a poutko
    pillow(s, at(0.028, -0.146), 0.19 * k, 0.007 * k, 0.05 * k, '#3a3a3a', 0.5);
    s.add(new THREE.TorusGeometry(0.026 * k, 0.005 * k, 6, 14, Math.PI), '#5a5a5a', new THREE.Matrix4().setPosition(0, y + 0.208 * k, back - 0.02 * k));
    /** bod uvnitř batohu, aspoň centimetr za jeho zadní stěnou */
    const into = (x: number, y: number) => new THREE.Vector3(x, y, Math.min(back, face(x, y, -1).z) - 0.03 * k);
    for (const m of [1, -1]) {
      const x = m * 0.66 * wide, low = shoulder - 0.27 * k; // pod paží šikmo dolů dozadu k batohu
      yield;
      yield* strap(s, [into(x * 0.72, low - 0.075 * k), face(x * 0.8, low - 0.07 * k, -1), on(low - 0.06 * k, m * 125), on(low - 0.045 * k, m * 100), on(low - 0.005 * k, m * 76), on(low + 0.05 * k, m * 54), ...[0.14, 0.1, 0.065, 0.035].map((dy) => face(x * (1 + 0.4 * dy), shoulder - dy * k, 1)), crest(x), ...[0.02, 0.05].map((dy) => face(x * (0.98 - dy / 2), shoulder - dy * k, -1)), into(x * 0.8, shoulder - 0.07 * k)], 0.036 * k, '#b8b8b8', z0, cast, 80, true);
    }
  } else if (kind === 'pelt') {
    // chlupatý kožich: řady visících chomáčů od ramen k pasu, přes ně řetěz kolem pasu a šikmo přes prsa
    const rnd = mulberry32(0x63657274), low = belt - 0.05 * k, high = shoulder - 0.05 * k, tones = ['#3a2a1f', '#4a3626', '#2c211a', '#58422e'];
    for (let row = 0; row < 11; row++) {
      yield;
      const y = low + (high - low) * row / 10, n = 38;
      for (let q = 0; q < n; q++) {
        const az = (q + (row % 2) / 2 + rnd() * 0.5) / n * 360, root = on(y + 0.03 * k, az, 0.012), tip = root.clone(), away = d.clone().negate(), side = new THREE.Vector3(-away.z, 0, away.x);
        const long = (0.075 + 0.045 * rnd()) * k, wide = (0.012 + 0.009 * rnd()) * k, sway = (rnd() - 0.5) * 0.03;
        tip.y -= long; tip.addScaledVector(away, 0.012 + 0.014 * rnd()).addScaledVector(side, sway);
        s.grid(2, 4, tones[Math.floor(rnd() * tones.length)], (u, v) => {
          const w = wide * (1 - v ** 1.6) * (u * 2 - 1), bow = 0.012 * Math.sin(v * Math.PI) + 0.006 * (1 - (u * 2 - 1) ** 2);
          return [root.x + (tip.x - root.x) * v + side.x * w + away.x * bow, root.y + (tip.y - root.y) * v, root.z + (tip.z - root.z) * v + side.z * w + away.z * bow];
        });
      }
    }
    const link = (at: THREE.Vector3, next: THREE.Vector3, turn: number) => {
      const m = new THREE.Matrix4().makeBasis(...(() => { const x = next.clone().sub(at).normalize(), y = new THREE.Vector3(0, 1, 0.3).cross(x).normalize(), z = x.clone().cross(y); return [x, y, z] as const; })());
      s.add(new THREE.TorusGeometry(0.0125 * k, 0.0036 * k, 6, 14).scale(1.45, 1, 1), '#9a9ca0', m.multiply(new THREE.Matrix4().makeRotationX(turn)).setPosition(at));
    };
    s.metal(1);
    const waist = Array.from({ length: 46 }, (_, i) => { const p = on(belt + 0.015 * k, i / 46 * 360, 0.036 * k); p.y -= 0.018 * k * Math.sin(i * 0.9) ** 2; return p; });
    waist.forEach((p, i) => link(p, waist[(i + 1) % waist.length], i % 2 ? 1.2 : 0.2));
    const sash = Array.from({ length: 20 }, (_, i) => on(belt + 0.02 * k + (shoulder - 0.1 * k - belt) * i / 19, 48 - 88 * i / 19, 0.036 * k));
    sash.slice(0, -1).forEach((p, i) => link(p, sash[i + 1], i % 2 ? 1.2 : 0.2));
    s.metal(0);
  } else if (kind === 'wings') {
    // andělská křídla: tři řady per z filcu na zádech, z obou stran
    const y = shoulder - 0.1 * k, z = Math.min(face(0, y, -1).z, face(0.08, y, -1).z) - 0.012;
    for (const m of [1, -1]) for (let row = 0; row < 3; row++) for (let q = 0; q < 7; q++) {
      const lean = (0.25 + q * 0.27) * m, long = (0.36 - row * 0.09) * (1 - 0.045 * q) * k, wide = 0.05 * k, root = new THREE.Vector3(m * (0.035 + 0.012 * q) * k, y + (0.02 + 0.014 * q) * k, z - (0.012 + row * 0.007 + q * 0.0012) * k);
      const dx = Math.sin(lean), dy = -Math.cos(lean), tone = ['#e2e2e2', '#f0f0f0', '#ffffff'][row];
      for (const flip of [1, -1]) s.grid(6, 10, tone, (u, v) => {
        const a = (u * 2 - 1) * flip, w = wide * Math.sqrt(Math.max(0, Math.sin(Math.PI * (0.12 + 0.88 * v)))), along = v * long;
        return [root.x + dx * along + dy * a * w * -1, root.y + dy * along + dx * a * w, root.z - 0.05 * v * k + 0.006 * a * a - 0.0015 * flip];
      });
    }
    yield;
    for (const m of [1, -1]) { const x = m * 0.66 * wide, low = shoulder - 0.2 * k; yield* strap(s, [face(x * 0.4, low, -1), on(low, m * 100), on(low + 0.05 * k, m * 60), face(x, shoulder - 0.08 * k, 1), crest(x), face(x * 0.7, shoulder - 0.08 * k, -1)], 0.014 * k, '#e8e8e8', z0, cast); }
  } else if (kind === 'crossbody') {
    const az = 52, W = 0.235 * k, H = 0.185 * k, D = 0.07 * k, m = hang(az, belt - 0.05 * k, W, H, D);
    pillow(s, m, W, H, D, '#ffffff', 0.3);
    pillow(s, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.036 * k, 0.028 * k)), W * 1.02, H * 0.62, 0.022 * k, '#dcdcdc', 0.3);
    yield;
    // popruh vychází z obou horních rohů tašky
    const corner = (side: 1 | -1) => new THREE.Vector3(side * W * 0.44, H * 0.4, 0).applyMatrix4(m);
    yield* strap(s, [corner(-1), on(belt + 0.13 * k, 24), on(shoulder - 0.2 * k, 4), face(-0.54 * wide, shoulder - 0.08 * k, 1), crest(-0.56 * wide), face(-0.55 * wide, shoulder - 0.035 * k, -1), face(-0.54 * wide, shoulder - 0.08 * k, -1), face(-0.32 * wide, shoulder - 0.14 * k, -1), on(shoulder - 0.2 * k, 182), on(belt + 0.15 * k, 138), on(belt + 0.08 * k, 112), corner(1)], 0.028 * k, '#c4c4c4', z0, cast, 66, true);
  } else {
    // taška přes levé rameno drží za bokem, aby ruka při chůzi prošla kolem
    const az = 142, W = 0.28 * k, H = 0.24 * k, m = hang(az, belt + 0.02 * k, W, H, 0.08 * k), x = 0.72 * wide, end = (side: 1 | -1) => new THREE.Vector3(side * W * 0.34, H * 0.44, 0).applyMatrix4(m);
    pillow(s, m, W, H, 0.08 * k, '#ffffff', 0.34, -0.1);
    pillow(s, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.107 * k, 0)), 0.245 * k, 0.018 * k, 0.062 * k, '#6a6a6a', 0.4);
    yield;
    yield* strap(s, [end(-1), face(x, shoulder - 0.17 * k, 1), face(x, shoulder - 0.07 * k, 1), crest(x), face(x, shoulder - 0.07 * k, -1), end(1)], 0.022 * k, '#c8c8c8', z0, cast, 44, true);
  }
  // batoh drží na zádech; taška na boku visí ve výšce pánve, takže se popruh ohýbá s trupem jako látka pod ním
  if (kind === 'backpack') return s.build(rest[BONE.CHEST]);
  const bag = yield* hipWeights(s.build([0, 0, 0]), g, hip ? standingCloth(g, body, dims, 0, false) : g.getAttribute('position'), belt + 0.05 * k, belt + 0.16 * k);
  return hip ? toRest(bag, standShift(restJoints(dims), rest)) : bag;
}

/** Taška složená na oděvu ve stoji zpět do klidové pózy dat: kosti s váhami ji pak ve stoji vrátí přesně na látku. */
function toRest(g: THREE.BufferGeometry, shift: readonly (readonly number[])[]): THREE.BufferGeometry {
  const p = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
  for (let i = 0; i < p.count; i++) for (let c = 0; c < 3; c++) {
    const m = shift[si.getComponent(i, c)], w = sw.getComponent(i, c);
    p.setXYZ(i, p.getX(i) - w * m[0], p.getY(i) - w * m[1], p.getZ(i) - w * m[2]);
  }
  return g;
}

/** kost pánve, bederní páteře a hrudníku pro váhy popruhu; stehna patří k pánvi, paže a hlava k hrudníku */
const TRUNK = ULTRA_BONES.map((n) => (n === 'SPINE' ? BONE.SPINE : /PELVIS|HIP|THIGH|KNEE|SHIN|FOOT|TOES/.test(n) ? BONE.PELVIS : BONE.CHEST));
/** Váhy kostí: pod `low` jde vše s pánví, nad `high` podle okolní látky `cloth` (Gaussův průměr do 6 cm). */
function* hipWeights(g: THREE.BufferGeometry, cloth: THREE.BufferGeometry, q: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, low: number, high: number): Generator<void, THREE.BufferGeometry> {
  const p = g.getAttribute('position'), meta = cloth.getAttribute('aMeta'), si = cloth.getAttribute('skinIndex'), sw = cloth.getAttribute('skinWeight');
  const index = new Uint8Array(p.count * 4), weight = new Float32Array(p.count * 4), w = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    if (i % 24 === 23) yield;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), own = smooth(y, low, high);
    w.fill(0);
    if (own > 0) for (let n = 0; n < q.count; n++) {
      const dy = q.getY(n) - y; if (dy > 0.06 || dy < -0.06 || meta.getX(n) === PART.SLEEVE) continue;
      const d2 = (q.getX(n) - x) ** 2 + dy * dy + (q.getZ(n) - z) ** 2; if (d2 > 0.0036) continue;
      const near = Math.exp(-d2 / 0.0008);
      for (let c = 0; c < 4; c++) w[TRUNK[si.getComponent(n, c)] ?? BONE.CHEST] += near * sw.getComponent(n, c);
    }
    const sum = w[0] + w[1] + w[2];
    // kde látka poblízku není, drží popruh hrudník
    for (let c = 0; c < 3; c++) { index[i * 4 + c] = c; weight[i * 4 + c] = own * (sum > 0 ? w[c] / sum : c === BONE.CHEST ? 1 : 0) + (c === BONE.PELVIS ? 1 - own : 0); }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  return g;
}

/** celá taška najednou (testy a ten, kdo si ji nepřipravil) */
export function bagGeometry(kind: Bag, body: UltraBodyData, torso: string, dims: AvatarDims, bottom?: string, closed = false): THREE.BufferGeometry {
  return atOnce(bagSteps(kind, body, torso, dims, bottom, closed));
}

const bagKey = (id: string, torso: string, kind: Bag, bottom?: string, closed = false): string => `${id}:${torso}:${kind}${kind !== 'backpack' && bottom ? `:${bottom}` : ''}${closed && kind === 'crossbody' ? ':closed' : ''}`;
const preparing = new Map<string, Promise<void>>();
/** Připraví tašku do společné mezipaměti po kouskách, aby první člověk s batohem nezdržel snímek. */
export function prepareBag(kind: Bag, id: string, body: UltraBodyData, torso: string, dims: AvatarDims, bottom?: string, order = 0, closed = false): Promise<void> {
  const key = bagKey(id, torso, kind, bottom, closed);
  let job = cache.has(key) ? Promise.resolve() : preparing.get(key);
  if (!job) {
    job = (async () => {
      const g = await paced(bagSteps(kind, body, torso, dims, bottom, closed), order, () => cache.has(key));
      if (g) shared(key, () => g);
    })().finally(() => preparing.delete(key));
    preparing.set(key, job);
  }
  return job;
}

/** pokrývky hlavy s vlastní geometrií; hladká čepice, klobouk a slamák jsou díly postavy */
type HeadPiece = Exclude<HeadWear, 'beanie' | 'hat' | 'straw' | BandKind>;
const PIECES: ReadonlySet<HeadWear> = new Set<HeadWear>(['cap', 'pom', 'hood', 'slouch', 'parka', 'beret', 'flatcap', 'trapper', 'mitre', 'halo', 'horns', 'witch']);

/** zploštělá koule kolem středu, nakloněná dozadu o `back` a do strany o `side` (rad) */
function cushion(s: Sheet, at: readonly [number, number, number], r: readonly [number, number, number], back: number, side: number, tone: string, bump: (a: number, b: number) => number = () => 1): void {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-back, 0, side)).setPosition(...at), p = new THREE.Vector3();
  s.grid(48, 18, tone, (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI, k = bump(a, b); p.set(Math.sin(b) * Math.sin(a) * r[0] * k, Math.cos(b) * r[1], Math.sin(b) * Math.cos(a) * r[2] * k).applyMatrix4(m); return [p.x, p.y, p.z]; });
}

const hoodFit = (f: HeadFit) => ({ y0: f.eye + 0.03, rx: f.ears + 0.03, rz: f.rz + 0.042 });
const hoodEdge = (az: number): number => (55 + 35 * smooth(aside(az), 12 * DEG, 60 * DEG)) * DEG;
const hoodWide = (v: number): number => 1 - 0.09 * Math.sin(v * Math.PI) ** 2 + 0.2 * v ** 3;
/** klapka ušanky: u uší sahá k čelisti, vzadu jen na zátylek */
function flapAt(f: HeadFit, u: number, v: number, out: number): THREE.Vector3 {
  const q = (u * 2 - 1) * 122 * DEG, a = Math.PI + q, drop = 0.05 + (f.eye - f.chin - 0.012) * (1 - smooth(Math.abs(aside(a) / DEG - 84), 14, 40));
  return new THREE.Vector3((f.ears + 0.014 + out) * Math.sin(a), f.eye + 0.066 - (drop + 0.016) * v, f.z + (f.rz + 0.022 + out) * Math.cos(a));
}

/** kožešina ušanky a lem kapuce: chomáče různé délky podél křivky; vlastní barva, proto samostatná síť */
function furGeometry(kind: 'trapper' | 'parka', f: HeadFit, offset: readonly number[], neck: number): THREE.BufferGeometry {
  const s = new Sheet(), r = mulberry32(kind === 'parka' ? 71 : 72);
  const roll = (points: THREE.Vector3[], radius: number, closed = false) => {
    const long = 120, round = 16, tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed, 'centripetal'), long, radius, round, closed), p = tube.getAttribute('position'), n = tube.getAttribute('normal');
    const tuft = Array.from({ length: (long + 1) * (round + 1) }, () => (r() - 0.35) * radius * 0.42);
    // první a poslední bod obvodu je totéž místo
    for (let i = 0; i < p.count; i++) { const k = tuft[i % (round + 1) === round ? i - round : i]; p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k); }
    s.add(tube, '#ffffff');
  };
  if (kind === 'trapper') {
    // vyhrnutá klapka nad čelem a okraje klapek přes uši
    for (const y of [0.066, 0.084, 0.101]) roll(Array.from({ length: 13 }, (_, i) => { const a = (i - 6) * 11 * DEG; return new THREE.Vector3((f.ears + 0.012) * Math.sin(a), f.eye + y, f.z + (f.rz + 0.02 - (y - 0.066) * 0.1) * Math.cos(a)); }), 0.0125);
    roll(Array.from({ length: 41 }, (_, i) => flapAt(f, i / 40, 1, 0)), 0.0085);
  } else {
    // po bocích otvoru dolů, nad čelem podle okraje kopule
    const { y0, rx, rz } = hoodFit(f), points: THREE.Vector3[] = [];
    const side = (sign: number, v: number) => { const q = (122 + 14 * v) * DEG, wide = hoodWide(v); return new THREE.Vector3(sign * rx * Math.sin(q) * wide, y0 + (neck - 0.05 - y0) * v, f.z - rz * Math.cos(q) * wide); };
    for (const v of [0.8, 0.6, 0.4, 0.2]) points.push(side(-1, v));
    for (let az = -50; az <= 50; az += 10) { const th = hoodEdge(az * DEG); points.push(new THREE.Vector3(rx * Math.sin(th) * Math.sin(az * DEG), y0 + (f.top + 0.036 - y0) * Math.cos(th), f.z + (rz - 0.002) * Math.sin(th) * Math.cos(az * DEG))); }
    for (const v of [0.2, 0.4, 0.6, 0.8]) points.push(side(1, v));
    roll(points, 0.019);
  }
  return s.build(offset);
}
const FURS = [0xb8a487, 0x8a7257, 0x6e6a64, 0xcfc4ae, 0x4a3c30];

function headGeometry(kind: HeadPiece, f: HeadFit, offset: readonly number[], neck: number): THREE.BufferGeometry {
  const s = new Sheet();
  if (kind === 'cap') {
    dome(s, f, f.rx + 0.012, 0.017, 0.004, (az) => (72 + 14 * smooth(aside(az), 40 * DEG, 100 * DEG)) * DEG, '#ffffff');
    peak(s, f, f.eye + 0.064, 0.008, 0.078, 0.016, 60 * DEG, '#d8d8d8');
    s.add(new THREE.SphereGeometry(0.007, 10, 6), '#e8e8e8', new THREE.Matrix4().makeScale(1, 0.6, 1).setPosition(0, f.top + 0.022, f.z));
  } else if (kind === 'pom') {
    // chundelatá bambule: koule s nerovným povrchem
    const r = 0.034, y = f.top + 0.04;
    s.grid(28, 18, '#ffffff', (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI, q = r * (1 + 0.055 * Math.sin(a * 9 + v * 31) * Math.sin(b) + 0.045 * Math.sin(a * 14 - v * 47) * Math.sin(b)); return [Math.sin(b) * Math.sin(a) * q, y + Math.cos(b) * q * 0.92, f.z - 0.012 + Math.sin(b) * Math.cos(a) * q]; });
  } else if (kind === 'slouch') {
    // volná pletená čepice: žebrovaný lem, nad ním volný úplet spadlý dozadu
    dome(s, f, f.rx + 0.01, 0.013, 0.006, (az) => (76 + 16 * smooth(aside(az), 40 * DEG, 110 * DEG)) * DEG, '#ffffff', (az, th) => {
      const back = 0.5 - 0.5 * Math.cos(aside(az)), loose = 1 - smooth(th, 48 * DEG, 66 * DEG), ripple = Math.cos(az * 26) * smooth(th, 12 * DEG, 40 * DEG);
      return 1 + loose * (1.1 + 4.6 * back * smooth(th, 0, 30 * DEG) + 0.35 * Math.sin(az * 4 + 1)) + (1 - loose) * 0.45 + 0.17 * ripple;
    });
  } else if (kind === 'beret') {
    // měkký vlněný baret stažený na stranu, lem sedí těsně nad čelem a za ušima
    dome(s, f, f.rx + 0.009, 0.008, 0.004, (az) => (72 + 12 * smooth(aside(az), 30 * DEG, 120 * DEG)) * DEG, '#dcdcdc');
    cushion(s, [0.014, f.top - 0.03, f.z - 0.022], [f.rx + 0.038, 0.037, f.rz + 0.026], 0.34, -0.32, '#ffffff', (a) => 1 + 0.018 * Math.sin(a * 3 + 0.7) + 0.012 * Math.sin(a * 7));
    s.add(new THREE.CylinderGeometry(0.002, 0.0026, 0.012, 8), '#d0d0d0', new THREE.Matrix4().makeTranslation(0.022, f.top + 0.007, f.z - 0.026));
  } else if (kind === 'flatcap') {
    // bekovka: látka vpředu přetažená přes krátký tuhý kšilt
    dome(s, f, f.rx + 0.013, 0.006, 0.005, (az) => (74 + 14 * smooth(aside(az), 40 * DEG, 110 * DEG)) * DEG, '#ffffff', (az, th) => {
      const front = 1 - smooth(aside(az), 25 * DEG, 95 * DEG), low = smooth(th, 15 * DEG, 50 * DEG);
      return 1 + (4.4 * front + 1.6 * Math.sin(aside(az)) ** 2) * low * (1 - 0.45 * smooth(th, 58 * DEG, 74 * DEG));
    });
    peak(s, f, f.eye + 0.058, 0.014, 0.05, 0.014, 58 * DEG, '#e6e6e6');
  } else if (kind === 'trapper') {
    // ušanka: látkové dýnko a klapky přes uši; kožešinu kreslí furGeometry
    dome(s, f, f.ears + 0.006, 0.014, 0.006, (az) => (82 + 8 * smooth(aside(az), 40 * DEG, 100 * DEG)) * DEG, '#ffffff', (az, th) => 1 + 0.5 * Math.abs(Math.sin(az * 2)) * smooth(th, 10 * DEG, 50 * DEG));
    for (const flip of [false, true]) s.grid(64, 10, flip ? '#8a8a8a' : '#ffffff', (u, v) => { const p = flapAt(f, flip ? 1 - u : u, v, flip ? -0.004 : 0.006 * Math.sin(v * Math.PI)); return [p.x, p.y, p.z]; });
  } else if (kind === 'mitre') {
    // mitra ze dvou štítů se zlatým lemem a křížem a vousy z vaty, které sahají na prsa
    const y0 = f.eye + 0.052, high = 0.235;
    const shield = (u: number, v: number, out: number): readonly [number, number, number] => {
      const a = u * Math.PI * 2, c = Math.abs(Math.cos(a)), peak = high * (0.42 + 0.58 * c ** 1.4), flare = 1 + 0.12 * Math.sin(v * Math.PI * 0.8), close = 1 - 0.75 * Math.max(0, v - 0.55) / 0.45;
      return [(f.rx + 0.022 + out) * Math.sin(a) * flare * (1 - 0.35 * v * v), y0 + peak * v, f.z + (f.rz + 0.022 + out) * Math.cos(a) * flare * (0.25 + 0.75 * close)];
    };
    s.grid(64, 16, '#f6f1e4', (u, v) => shield(1 - u, v, 0)).grid(64, 16, '#b8a888', (u, v) => shield(u, v, -0.003));
    s.grid(64, 3, '#c79a3c', (u, v) => shield(1 - u, v * 0.13, 0.002 + 0.002 * Math.sin(v * Math.PI)));
    for (const back of [0, 0.5]) {
      s.grid(4, 14, '#c79a3c', (u, v) => shield(back + (0.5 - u) * 0.045, 0.13 + v * 0.83, 0.0025));
      s.grid(14, 4, '#c79a3c', (u, v) => shield(back + (0.5 - u) * 0.17, 0.44 + v * 0.1, 0.003));
    }
    for (const flip of [false, true]) s.grid(40, 22, '#f4f2ee', (u, v) => {
      const q = ((flip ? 1 - u : u) * 2 - 1), side = Math.abs(q), a = q * 82 * DEG, from = f.eye - 0.052 + 0.045 * smooth(side, 0.35, 1), to = f.chin - 0.13 * (1 - side ** 2.2) - 0.004;
      const curl = 0.004 * Math.sin(v * 26 + q * 9) + 0.003 * Math.sin(q * 34 + v * 7), puff = (flip ? 0.002 : 0.016 * Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.88)) + curl);
      const front = f.eyeZ + 0.026 + puff + 0.012 * v;
      return [(f.rx + 0.006 + puff) * Math.sin(a) * (1 - 0.35 * v * v), from + (to - from) * v, f.z + (front - f.z) * Math.cos(a)];
    });
    // knír
    for (const m of [1, -1]) s.add(new THREE.SphereGeometry(0.014, 14, 10), '#f8f6f2', new THREE.Matrix4().makeRotationZ(-m * 0.35).scale(new THREE.Vector3(2, 0.75, 0.8)).setPosition(m * 0.02, f.eye - 0.06, f.eyeZ + 0.032));
  } else if (kind === 'halo') {
    // svatozář na drátku zapíchnutém do vlasů
    s.add(new THREE.TorusGeometry(0.088, 0.0055, 10, 48), '#e2b84e', new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.14).setPosition(0, f.top + 0.065, f.z));
    s.add(new THREE.CylinderGeometry(0.0016, 0.0016, 0.075, 6), '#cfcfca', new THREE.Matrix4().makeRotationX(0.1).setPosition(0, f.top + 0.03, f.z - 0.084));
  } else if (kind === 'horns') {
    // chlupatá čepice s rohy
    dome(s, f, f.rx + 0.013, 0.016, 0.008, (az) => (74 + 20 * smooth(aside(az), 40 * DEG, 110 * DEG)) * DEG, '#2a201b', (az, th) => 1 + 0.7 * Math.abs(Math.sin(az * 23 + th * 9) * Math.sin(th * 31 + az * 5)));
    for (const m of [1, -1]) {
      const base = new THREE.Vector3(m * 0.052, f.top - 0.006, f.z + 0.045), curve = new THREE.CatmullRomCurve3([base, base.clone().add(new THREE.Vector3(m * 0.028, 0.045, 0.012)), base.clone().add(new THREE.Vector3(m * 0.04, 0.09, 0.004)), base.clone().add(new THREE.Vector3(m * 0.03, 0.13, -0.014))]);
      const at = new THREE.Vector3(), along = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
      s.grid(14, 26, '#c9b792', (u, v) => {
        curve.getPoint(v, at); curve.getTangent(v, along); side.set(0, 0, 1).cross(along).normalize(); up.crossVectors(along, side);
        const a = -u * Math.PI * 2, r = 0.019 * (1 - v) ** 0.75 * (1 + 0.06 * Math.sin(v * 60));
        at.addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
        return [at.x, at.y, at.z];
      });
    }
  } else if (kind === 'witch') {
    // špičatý plstěný klobouk s širokou krempou a stuhou, špička se láme dozadu
    const y = f.eye + 0.064, tall = 0.3, cone = (u: number, v: number, out: number): readonly [number, number, number] => {
      const a = u * Math.PI * 2, r = (1 - v) ** 0.85, fold = 0.006 * Math.sin(v * 21 + a) * v;
      return [(f.rx + 0.022 + out) * Math.sin(a) * r + fold, y + tall * v - 0.05 * smooth(v, 0.7, 1), f.z + (f.rz + 0.022 + out) * Math.cos(a) * r - 0.02 - 0.1 * v * v + 0.02 * (1 - v)];
    };
    s.grid(48, 22, '#3a3742', (u, v) => cone(1 - u, v, 0)).grid(48, 2, '#6a4a80', (u, v) => cone(1 - u, 0.02 + v * 0.1, 0.002));
    for (const flip of [false, true]) s.grid(64, 8, flip ? '#2a2830' : '#3a3742', (u, v) => {
      const a = (flip ? 1 - u : u) * Math.PI * 2, out = v * 0.115;
      return [(f.rx + 0.018 + out) * Math.sin(a), y + 0.004 - 0.018 * v * v + 0.01 * v * Math.sin(a * 3 + 1) + (flip ? -0.002 : 0.002), f.z + (f.rz + 0.018 + out) * Math.cos(a)];
    });
  } else {
    // Kapuce: horní půlka je kopule s obloukem nad čelem, spodní padá kolem tváří k ramenům. Látka je
    // volnější než hlava a řasí se; hrany otvoru na sebe navazují.
    const { y0, rx, rz } = hoodFit(f), slack = (az: number, th: number) => 1 + smooth(th, 8 * DEG, 45 * DEG) * (1 - smooth(th, 62 * DEG, 90 * DEG)) * (0.45 * Math.sin(aside(az) * 5 + th * 4) + 0.9 * (0.5 - 0.5 * Math.cos(aside(az))));
    dome(s, f, rx - 0.012, 0.03, 0.012, hoodEdge, '#ffffff', slack);
    for (const flip of [false, true]) s.grid(56, 16, flip ? '#9a9a9a' : '#ffffff', (u, v) => {
      const q = ((flip ? 1 - u : u) * 2 - 1) * (122 + 14 * v) * DEG, az = Math.PI + q, edge = Math.abs(q) / (136 * DEG);
      const fold = 0.011 * Math.sin(Math.abs(q) * 6 + v * 4) * smooth(v, 0.05, 0.6), r = (flip ? -0.012 * (1 - v) : 0) + fold, wide = hoodWide(v);
      return [(rx + r) * Math.sin(az) * wide, y0 + (neck - 0.015 - 0.035 * edge ** 3 - y0) * v, f.z + (rz + r) * Math.cos(az) * wide];
    });
  }
  return s.build(offset);
}

/** hotová taška ze společné mezipaměti */
export const bagOf = (kind: Bag, id: string, body: UltraBodyData, torso: string, dims: AvatarDims, bottom?: string, closed = false): THREE.BufferGeometry => shared(bagKey(id, torso, kind, bottom, closed), () => bagGeometry(kind, body, torso, dims, bottom, closed));
export const isBand = (head: HeadWear | null | undefined): head is BandKind => head === 'headband' || head === 'sweatband';
/** pokrývka hlavy a její kožešinový lem ze společné mezipaměti; čelenka se řídí i účesem `hair` */
export const headWearOf = (head: HeadWear, id: string, body: UltraBodyData, dims: AvatarDims, hair?: string): HeadShapes | null => atOnce(headWearSteps(head, id, body, dims, hair));
const headFit = (body: UltraBodyData, dims: AvatarDims): HeadFit => fitHead(body.parts.get('skin')!.geometry.getAttribute('position') as THREE.BufferAttribute, body.bones[ultraBone('L_EYE')], dims.chinY);
/** kde vlasy leží přimáčknuté pod čelenkou */
export const bandOf = (head: BandKind, body: UltraBodyData, dims: AvatarDims): THREE.Vector4 => bandPlane(head, headFit(body, dims));
interface HeadShapes { piece: THREE.BufferGeometry; fur: THREE.BufferGeometry | null }
export function* headWearSteps(head: HeadWear, id: string, body: UltraBodyData, dims: AvatarDims, hair?: string): Generator<void, HeadShapes | null> {
  if (isBand(head)) {
    const key = `${id}:${head}:${hair ?? ''}`;
    if (!cache.has(key)) { const g = yield* bandSteps(head, headFit(body, dims), body.parts.get('skin')!, hair ? body.parts.get(`hair-${hair}`) : undefined, body.bones[BONE.HEAD], hair === 'ponytail' || hair === 'bun'); shared(key, () => g); }
    return { piece: cache.get(key)!, fur: null };
  }
  if (!PIECES.has(head)) return null;
  const rest = body.bones, fit = () => headFit(body, dims), neck = rest[BONE.L_UPPER_ARM][1] + 0.035 * dims.height / 1.78;
  const piece = shared(`${id}:${head}`, () => headGeometry(head as HeadPiece, fit(), rest[BONE.HEAD], neck));
  yield;
  return { piece, fur: head === 'parka' || head === 'trapper' ? shared(`${id}:${head}:fur`, () => furGeometry(head, fit(), rest[BONE.HEAD], neck)) : null };
}

/** díly stylu, které postava nese navíc: pár (kost, síť); materiál uvolní ten, kdo je nasadil */
export function wearMeshes(wear: Wear, id: string, body: UltraBodyData, dims: AvatarDims, torso: string | undefined, colors: { top: THREE.Color; bag: boolean; /** zapnutá bunda nebo kabát */ closed?: boolean }, bottom?: string, hair?: string): { bone: number; mesh: THREE.Mesh }[] {
  const list: { bone: number; mesh: THREE.Mesh }[] = [];
  const put = (bone: number, name: string, g: THREE.BufferGeometry, color: THREE.ColorRepresentation, roughness: number, material = trimMaterial(roughness)) => {
    material.color.set(color);
    const mesh = g.getAttribute('skinWeight') ? new THREE.SkinnedMesh(g, material) : new THREE.Mesh(g, material);
    mesh.name = `ultra-wear-${name}`; mesh.castShadow = mesh.receiveShadow = true;
    nearShadowOnly(mesh);
    list.push({ bone, mesh });
  };
  const head = wear.head, shape = head && headWearOf(head, id, body, dims, hair);
  if (isBand(head) && shape) put(BONE.HEAD, head, shape.piece, wear.headColor, 0.92, collarMaterial(wear.headColor, head === 'sweatband'));
  else if (head && shape) {
    const hood = head === 'hood' || head === 'parka';
    put(BONE.HEAD, head, shape.piece, hood ? colors.top : wear.costume ? 0xffffff : wear.headColor, hood ? 0.78 : 0.88);
    if (shape.fur) put(BONE.HEAD, 'fur', shape.fur, FURS[(wear.headColor ^ wear.bagColor) % FURS.length], 1);
  }
  const bag = wear.bag;
  if (bag && colors.bag && torso) put(BONE.CHEST, bag, bagOf(bag, id, body, torso, dims, bottom, colors.closed), wear.bagColor, bag === 'backpack' ? 0.8 : 0.55);
  return list;
}
