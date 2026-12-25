import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';
import { hash01 } from '../core/util';

/** žebra, poloměr a výšky střechy deštníku nad dlaní (m) */
const RIBS = 8, RADIUS = 0.6, EDGE = 0.71, TOP = 1.01;
/** Deštník mimo Ultra: hladký kužel a hůl, 14 trojúhelníků. */
export function simpleUmbrellaGeometry(): THREE.BufferGeometry {
  return mergeParts([part(new THREE.ConeGeometry(RADIUS, 0.3, 8, 1, true), { color: '#ffffff', pos: [0, 0.86, 0] }), part(new THREE.CylinderGeometry(0.012, 0.012, 0.86, 3, 1, true), { color: '#5a5b5e', pos: [0, 0.37, 0] })]);
}
/** Otevřený deštník pro Ultra v souřadnicích úchopu: klenutá látka vypnutá mezi žebry, dráty zespodu, hůl a zahnutá rukojeť. Látka je bílá, barvu dá instance. */
export function umbrellaGeometry(): THREE.BufferGeometry {
  const seg = RIBS * 2, rows = [0.42, 0.76, 1], pos: number[] = [0, TOP, 0], idx: number[] = [];
  const height = (t: number) => TOP - (TOP - EDGE) * t * t * (0.35 + 0.65 * t);
  for (const t of rows) for (let k = 0; k < seg; k++) {
    // mezi žebry je látka prověšená a okraj vykrojený
    const a = (k / seg) * Math.PI * 2, between = k % 2, d = RADIUS * t * (between ? 1 - 0.07 * t : 1);
    pos.push(Math.sin(a) * d, height(t) - (between ? 0.012 * t : 0), Math.cos(a) * d);
  }
  for (let k = 0; k < seg; k++) {
    const n = (k + 1) % seg;
    idx.push(0, 1 + k, 1 + n);
    for (let r = 0; r + 1 < rows.length; r++) { const a = 1 + r * seg, b = a + seg; idx.push(a + k, b + k, b + n, a + k, b + n, a + n); }
  }
  const cloth = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setIndex(idx);
  cloth.computeVertexNormals();
  const wire = '#8d8f92', parts = [part(cloth, { color: '#ffffff' })];
  for (let k = 0; k < RIBS; k++) {
    // drát pod látkou od středu k okraji: body má ve stejných vzdálenostech jako látka, jinak by mezi nimi prostupoval nad ni, a končí kousek před okrajem
    const a = (k / RIBS) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), w = 0.004, at = (t: number, side: number) => [s * RADIUS * t + c * side * w, height(t) - 0.009, c * RADIUS * t - s * side * w];
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0.08, rows[0], rows[1], 0.985].flatMap((t) => [...at(t, -1), ...at(t, 1)]), 3)).setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6]);
    g.computeVertexNormals();
    parts.push(part(g, { color: wire }));
  }
  parts.push(part(new THREE.CylinderGeometry(0.006, 0.006, TOP + 0.09, 5, 1, true), { color: wire, pos: [0, (TOP + 0.05) / 2 - 0.01, 0] }));
  // rukojeť v dlani, dole zahnutá
  const hook = Array.from({ length: 5 }, (_, i) => { const a = (i / 4) * Math.PI; return new THREE.Vector3(0, -0.09 - Math.sin(a) * 0.028, 0.028 - Math.cos(a) * 0.028); });
  parts.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.05, 0), ...hook]), 6, 0.0105, 5), { color: '#3a2a1e' }));
  return mergeParts(parts);
}

/** za jak dlouho se složený deštník spustí do ruky nebo schová do tašky (s) */
const REST_S = 0.7;
/** na kolik se složený deštník zasune: celý by visel až pod zem */
const SHUT = 0.6;
/** Složený deštník cestou dolů: `tilt` = sklon hole kolem příčné osy (0 = vzhůru, π = dolů), `length` = zasunutí hole, `way` = podíl cesty z ruky nad hlavou. */
export function foldedPose(rest: number, bag: boolean): { tilt: number; length: number; way: number } {
  const t = Math.max(0, Math.min(1, rest)), way = t * t * (3 - 2 * t);
  return { tilt: 0.7 + (Math.PI - 0.95) * way, length: 1 + ((bag ? 0.35 : SHUT) - 1) * Math.min(1, t * 1.6), way };
}
/** deštník jednoho člověka v Ultra: jak je otevřený (0–1), jestli ho chce mít nahoře a za jak dlouho se k tomu odhodlá (s) */
export interface UmbrellaHand { open: number; up: boolean; wait: number;
  /** kam se střecha právě odklání od svého místa nad hlavou (m) a na kolik je u překážky přivřená */
  shift?: CanopyShift;
  /** složený po dešti zůstal u člověka a jak daleko je z místa nad hlavou do volné ruky nebo do tašky (0–1) */
  kept?: boolean; rest?: number;
  /** ve které ruce složený visí */
  side?: 'left' | 'right' }
/** Zabírá deštník pravou ruku? I ten, který se po dešti teprve sklání k noze nebo do tašky. */
export const holdsRight = (c: UmbrellaHand | undefined): boolean => !!c && (c.open > 0 || c.side === 'right' || (!!c.kept && c.side !== 'left' && (c.rest ?? 0) < 1));
/** Každý sáhne po deštníku jindy: po začátku deště do 5 s, po konci ho nechá ještě 2–12 s. Vrací, jak je otevřený; `snap` = hned (mimo Ultra, nový člověk, skok v čase). */
export function stepUmbrella(h: UmbrellaHand, up: boolean, dt: number, seed: number, snap: boolean): number {
  if (snap) { h.up = up; h.wait = 0; h.kept = false; h.rest = 0; h.side = undefined; return h.open = up ? 1 : 0; }
  if (h.up !== up) { h.up = up; const r = hash01(seed % 65521); h.wait = up ? 5 * r : 2 + 10 * r; }
  if (h.wait > 0) {
    h.wait -= dt;
    // déšť se během zvedání rozmyslel: složený se vrátí do ruky, nezůstane viset ve vzduchu
    if (h.kept && !h.open) h.rest = Math.min(1, (h.rest ?? 0) + dt / REST_S);
    return h.open;
  }
  // složený se nejdřív zvedne z ruky nebo z tašky, pak se teprve otevírá
  if (up && h.kept && h.rest) { h.rest = Math.max(0, h.rest - dt / REST_S); return h.open; }
  const was = h.open;
  h.open = up ? Math.min(1, was + dt / 0.8) : Math.max(0, was - dt / 1);
  if (h.open > 0) { h.kept = false; h.side = undefined; }
  else if (was > 0) { h.kept = true; h.rest = 0; }
  else if (h.kept) h.rest = Math.min(1, (h.rest ?? 0) + dt / REST_S);
  return h.open;
}
/** sklon při otevírání: otevírá se šikmo před tělem a nad hlavu se skloní, až když je střecha skoro celá, jinak by látka prošla obličejem */
export function openingTilt(tilt: number, open: number): number {
  const t = Math.max(0, Math.min(1, (open - 0.7) / 0.3));
  return 0.7 + (tilt - 0.7) * t * t * (3 - 2 * t);
}
/** kam se stříška nakloní (rad, složky x a z): proti větru, nejvýš tak, aby hlava zůstala krytá */
export function windLean(wind: { x: number; z: number }): [number, number] {
  const v = Math.hypot(wind.x, wind.z), a = v > 1.5 ? Math.min(0.2, (v - 1.5) * 0.025) / v : 0;
  return [-wind.x * a, -wind.z * a];
}
/** látka a dráty se skládají k holi podle `iOpen` každé instance; hůl a rukojeť stojí */
export function foldingUmbrellaMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.32, side: THREE.DoubleSide, vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = `attribute float iOpen;\n${s.vertexShader}`
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  float ribR = length(position.xz); bool ribs = position.y > 0.3 && ribR > 0.045 && iOpen < 0.999;
  if (ribs) objectNormal = normalize(mix(vec3(position.x / ribR, 0.15, position.z / ribR), objectNormal, iOpen));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  if (ribs) {
    float drop = ${(TOP).toFixed(3)} - position.y, far = length(vec2(ribR, drop)), turn = mix(color.r < 0.9 ? 0.045 : 0.07, atan(ribR, drop), iOpen); // dráty jsou i ve složeném uvnitř látky
    transformed = vec3(position.x / ribR * far * sin(turn), ${(TOP).toFixed(3)} - far * cos(turn), position.z / ribR * far * sin(turn));
  }`);
  };
  m.customProgramCacheKey = () => 'destnik-skladany';
  return m;
}
/** Kdo si vezme deštník: v Ultra necelá polovina, s dítětem častěji; zbytek má kapuci, spěchá nebo hledá střechu. Dvojice jde pod jedním, drží ho ten vlevo, aby byl druhý u ruky s deštníkem. */
export function partyUmbrellas(kinds: readonly string[], draw: () => number, ultra: boolean, able: (i: number) => boolean = () => true, big: (i: number) => boolean = () => false): boolean[] {
  const share = !ultra ? 0.8 : kinds.includes('child') ? 0.7 : 0.43;
  // větší dítě má v Ultra někdy vlastní malý deštník, menší jde pod deštníkem dospělého nebo s kapucí
  const own = kinds.map((kind, i) => (kind === 'child' ? ultra && big(i) && draw() < 0.5 : draw() < share) && able(i));
  if (ultra && kinds.length === 2 && kinds[1] !== 'child' && !own[0] && own[1] && able(0)) { own[0] = true; own[1] = false; }
  return own;
}
/** dva dospělí, kteří mají každý svůj deštník, jdou i tak většinou pod jedním */
export const sharesUmbrella = (seed: number): boolean => hash01((seed % 65521) + 7919) < 0.65;

/** rozestup dvou lidí pod jedním deštníkem (m); bez něj jdou 0,72 m od sebe */
export const UNDER_ONE = 0.54;

interface Sheltered { x: number; z: number; umbrella: boolean; kind: string; seed: number; shelters?: Sheltered; under?: Sheltered; play?: unknown; fall?: unknown; phone?: boolean }
/** Rozdělí skupinu pod deštníky: dítě k nejbližšímu dospělému s deštníkem, dvojici dospělých pod ten vedoucího. Kdo se vzdálí, má zase svůj. */
export function shareUmbrellas(members: readonly Sheltered[]): void {
  const before = members.map((m) => m.under);
  for (const m of members) m.shelters = m.under = undefined;
  const calm = (m: Sheltered) => !m.play && !m.fall && !m.phone;
  const pair = members.length === 2 && members.every((m) => m.kind !== 'child');
  // nejdřív nejbližší: rodič se dvěma dětmi kryje to vedle sebe
  const near: { m: Sheltered; o: Sheltered; d: number }[] = [];
  members.forEach((m, i) => {
    if (!calm(m) || (m.kind === 'child' ? m.umbrella : !(pair && i === 1))) return;
    for (const o of members) {
      if (o === m || o.kind === 'child' || !o.umbrella || !calm(o) || (pair && m.umbrella && !sharesUmbrella(o.seed))) continue;
      const d = Math.hypot(o.x - m.x, o.z - m.z);
      if (d < (before[i] === o ? 1.3 : 1.05)) near.push({ m, o, d });
    }
  });
  near.sort((a, b) => a.d - b.d);
  for (const { m, o } of near) if (!m.under && !o.shelters) { m.under = o; o.shelters = m; }
}

/** poloměr střechy a výška okraje nad dlaní (m, dospělý) */
export const CANOPY = { radius: RADIUS, edge: EDGE, top: TOP } as const;
const RIB = Math.hypot(RADIUS, TOP - EDGE), SPREAD = Math.atan(RADIUS / (TOP - EDGE)) - 0.07;
/** jak nejvíc smí být střecha otevřená, aby se vešla do poloměru `r` (m); pod půlku se nezavírá, mokla by hlava */
export const openWithin = (r: number): number => Math.max(0.5, Math.min(1, (Math.asin(Math.max(0, Math.min(1, r / RIB))) - 0.07) / SPREAD));

export interface CanopyShift { x: number; z: number; open: number; toX: number; toZ: number; toOpen: number; check: number;
  /** kolik z posunu je vyhýbání */ dodgeX?: number; dodgeZ?: number }
export interface CanopySpot { x: number; z: number; r: number }
/**
 * O kolik se má střecha se středem v `at` odklonit od sloupů (`posts`) a od cizích deštníků a hlav (`people`), a jak se má u sloupu přivřít.
 * Od deštníku uhne každý půlku. Počítá se z místa nad hlavou, ne z už odkloněné střechy, aby se nehoupala.
 */
export function dodgeCanopy(at: CanopySpot, posts: readonly CanopySpot[], people: readonly CanopySpot[]): { x: number; z: number; open: number } {
  let x = 0, z = 0, room = Infinity;
  const push = (o: CanopySpot, gap: number, part: number) => {
    const dx = at.x - o.x, dz = at.z - o.z, d = Math.hypot(dx, dz), need = at.r + o.r + gap - d;
    if (need <= 0 || d < 1e-3) return;
    x += (dx / d) * need * part; z += (dz / d) * need * part;
  };
  for (const o of people) push(o, 0.04, 0.5);
  for (const o of posts) push(o, 0.15, 1);
  const s = Math.hypot(x, z), most = MOST_DODGE;
  if (s > most) { x *= most / s; z *= most / s; }
  for (const o of posts) room = Math.min(room, Math.hypot(at.x + x - o.x, at.z + z - o.z) - o.r - 0.05);
  return { x, z, open: room < at.r ? openWithin((room * RADIUS) / at.r) : 1 };
}
const MOST_DODGE = 0.32;
/** Kam má přijít střed střechy pro dva: mezi oba, k dítěti blíž. Má-li držitel druhého po levici, jde hůl šikmo před obličejem. */
export function sharedSpot(p: { x: number; z: number }, heading: number, other: { x: number; z: number }, child: boolean): { x: number; z: number } {
  const dx = other.x - p.x, dz = other.z - p.z, w = child ? 0.56 : 0.5, fx = Math.sin(heading), fz = Math.cos(heading);
  const left = Math.max(0, Math.min(1, (dx * fz - dz * fx) / 0.5)) * 0.22;
  return { x: p.x + dx * w + fx * left, z: p.z + dz * w + fz * left };
}

/** konce žeber v souřadnicích úchopu: odtud z deštníku kape */
export const RIB_TIPS: readonly (readonly [number, number, number])[] = Array.from({ length: RIBS }, (_, k) => { const a = (k / RIBS) * Math.PI * 2; return [Math.sin(a) * RADIUS, EDGE, Math.cos(a) * RADIUS] as const; });
