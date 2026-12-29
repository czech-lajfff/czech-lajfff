// Vlastní modely památek Josefova. Půdorysy a střechy jsou v josefovPlan.ts, vazby na OSM v landmarkRules.ts;
// podrobnosti jsou zjednodušené a nenapodobují nápisy ani expozice muzea.
import * as THREE from 'three';
import { maiselFence } from './maiselFence';
import type { TowerKit } from './towerModels';
import { edges, facets, KLAUS, MAISEL, MAISEL_GABLE, MAISEL_PORCH, HEBREW_CLOCK, PINKAS, TOWN_AXES, TOWN_CLOCK, TOWN_DORMERS, TOWN_HALL, TOWN_PIERS, TOWN_TOWERS, type Edge, type Mass, type P3 } from './josefovPlan';
import { HEBREW_CLOCK_NUMERALS, HEBREW_STROKES, jewishClockNumeralPositions } from './jewishTownHallClock';

const stone = '#c9bea8';
const paleStone = '#d7cdb9';
const darkStone = '#928574';
const window = '#71807b';
const slate = '#514f4b';
const trim = '#b7a88f';

function gothicWindow(k: TowerKit, x: number, z: number, nx: number, nz: number, y: number, w: number, h: number): void {
  const frame = k.window(x, z, nx, nz, y - 0.12, w + 0.34, h + 0.3, trim);
  const glazing = k.window(x + nx * 0.025, z + nz * 0.025, nx, nz, y, w, h, window);
  for (const mesh of [frame, glazing]) {
    if (!mesh) continue;
    mesh.userData.josefovWindow = true;
    mesh.userData.josefovFace = `${nx},${nz}`;
  }
}

/** Segmental/round-headed Baroque or late-Gothic opening with a pale surround and inset glass. */
function archedWindow(k: TowerKit, x: number, z: number, nx: number, nz: number,
  y: number, w: number, h: number, glass = window, frame = trim, rim = 0.34): void {
  const angle = Math.atan2(nx, nz);
  const shape = (width: number, height: number) => {
    const r = width / 2, spring = height - r;
    const s = new THREE.Shape();
    s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, spring); s.absarc(0, spring, r, 0, Math.PI, false); s.closePath();
    return s;
  };
  const panel = (width: number, height: number, depth: number, color: string, offset: number) => {
    const geo = new THREE.ShapeGeometry(shape(width, height)).translate(0, 0, depth)
      .rotateY(angle).translate(x + nx * offset, y, z + nz * offset);
    const mesh = k.add(geo, color);
    mesh.userData.josefovWindow = true;
    mesh.userData.josefovFace = `${nx},${nz}`;
    return mesh;
  };
  panel(w + rim, h + 0.82 * rim, 0.08, frame, 0.04);
  panel(w, h, 0.11, glass, 0.14);
  // Crossbars divide the colored pane but do not turn it into a dark, empty opening.
  const angleY = Math.atan2(nx, nz);
  const bar = (width: number, height: number, localX: number, localY: number) => {
    const geo = new THREE.BoxGeometry(width, height, 0.045)
      .translate(localX, localY, 0.19).rotateY(angleY).translate(x, y, z);
    const mesh = k.add(geo, '#b7b09e');
    mesh.userData.josefovWindow = true;
    mesh.userData.josefovFace = `${nx},${nz}`;
  };
  bar(0.055, h - w / 2, 0, (h - w / 2) / 2);
  bar(w, 0.055, 0, h - w / 2);
}

/** Small raised wall panel. Its inset glass and pale frame keep openings legible without reading as black holes. */
function rectangularWindow(k: TowerKit, x: number, z: number, nx: number, nz: number,
  y: number, w: number, h: number, glass = window, frameColor = trim): void {
  const angle = Math.atan2(nx, nz);
  const panel = (width: number, height: number, depth: number, color: string, offset: number, baseY = y) => {
    const geo = new THREE.BoxGeometry(width, height, depth).translate(0, height / 2, 0)
      .rotateY(angle).translate(x + nx * offset, baseY, z + nz * offset);
    const mesh = k.add(geo, color);
    mesh.userData.josefovWindow = true;
    mesh.userData.josefovFace = `${nx},${nz}`;
    return mesh;
  };
  panel(w + 0.28, h + 0.28, 0.16, frameColor, 0.04);
  panel(w, h, 0.07, glass, 0.15);
  // A quiet crossbar gives the glass the same window treatment as nearby historic façades.
  panel(w + 0.04, 0.10, 0.08, frameColor, 0.20, y + h * 0.56 - 0.05);
}

/** Rococo window hood with a shallow curved pediment above the shared pale frame and glass. */
function rococoWindow(k: TowerKit, x: number, z: number, nx: number, nz: number,
  y: number, w: number, h: number, glass = '#74817d', frameColor = '#f2e8de'): void {
  rectangularWindow(k, x, z, nx, nz, y, w, h, glass, frameColor);
  const hood = new THREE.Shape();
  hood.moveTo(-w * 0.72, 0); hood.lineTo(w * 0.72, 0); hood.lineTo(w * 0.61, 0.16);
  hood.quadraticCurveTo(0, 0.43, -w * 0.61, 0.16); hood.closePath();
  const geo = new THREE.ShapeGeometry(hood).translate(0, y + h + 0.15, 0.23)
    .rotateY(Math.atan2(nx, nz)).translate(x, 0, z);
  const mesh = k.add(geo, frameColor);
  mesh.userData.josefovWindow = true;
  mesh.userData.josefovFace = `${nx},${nz}`;
}

/** římské číslice jako tahy v mřížce: šířky znaků I, V, X proti výšce 1 */
const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const ROMAN_STROKES: Record<string, { w: number; lines: readonly (readonly [number, number, number, number])[] }> = {
  I: { w: 0.3, lines: [[0, -0.5, 0, 0.5]] }, V: { w: 0.62, lines: [[-0.24, 0.5, 0, -0.5], [0, -0.5, 0.24, 0.5]] }, X: { w: 0.62, lines: [[-0.24, 0.5, 0.24, -0.5], [-0.24, -0.5, 0.24, 0.5]] },
};
const DIAL = '#23262b', GILT = '#c7a24a';

/** `suffix` odlišuje ručičky stejných ciferníků na dalších stranách věže (Landmarks.ts je otáčí společně) */
function clockFace(k: TowerKit, x: number, y: number, z: number, radius: number, hebrew: boolean, facingY = 0, suffix = ''): void {
  const place = (geo: THREE.BufferGeometry, px = 0, py = 0, pz = 0) => geo.translate(px, py, pz).rotateY(facingY).translate(x, y, z);
  // Procedural dials: no photograph, texture or copied museum lettering.
  k.add(place(new THREE.CircleGeometry(radius, k.lod === 0 ? 24 : 10), 0, 0, 0.13), DIAL);
  if (k.lod === 2) return;
  if (k.lod === 0) k.add(place(new THREE.RingGeometry(radius * 0.93, radius * 0.97, 24, 1), 0, 0, 0.15), GILT);
  const spots = jewishClockNumeralPositions(radius, hebrew);
  // tah číslice je plochý proužek, z chodníku pod věží není tloušťka vidět
  const stroke = (i: number, ax: number, ay: number, bx: number, by: number, w: number) => {
    const dx = bx - ax, dy = by - ay;
    const mesh = k.add(place(new THREE.PlaneGeometry(w, Math.hypot(dx, dy)).rotateZ(Math.atan2(dy, dx) - Math.PI / 2), spots[i][0] + (ax + bx) / 2, spots[i][1] + (ay + by) / 2, 0.17), GILT);
    Object.assign(mesh.userData, { clockNumeral: i, clockAnchor: spots[i], clockFace: hebrew ? 'hebrew' : 'roman', clockCenter: [x, y, z], clockFacingY: facingY });
  };
  for (let i = 0; i < 12; i++) {
    if (k.lod === 1) { if (i % 3 === 0) stroke(i, 0, -0.13, 0, 0.13, 0.08); continue; }
    if (hebrew) {
      // Small generated strokes represent Hebrew numeral letters without a texture or copied lettering.
      const letters = HEBREW_CLOCK_NUMERALS[i];
      for (const [n, letter] of letters.entries()) for (const [ax, ay, bx, by] of HEBREW_STROKES[letter]) {
        const o = ((letters.length - 1) / 2 - n) * 0.2; // hebrejsky se čte zprava
        stroke(i, ax + o, ay, bx + o, by, 0.045);
      }
    } else {
      // římské číslice stojí patou ke středu ciferníku
      const a = i * Math.PI / 6, c = Math.cos(a), q = Math.sin(a), size = radius * 0.3, signs = [...ROMAN[i]].map((ch) => ROMAN_STROKES[ch]);
      let at = -signs.reduce((sum, ch) => sum + ch.w, 0) / 2;
      for (const { w, lines } of signs) {
        for (const [ax, ay, bx, by] of lines) {
          const p = (u: number, v: number): [number, number] => { const lx = (at + w / 2 + u) * size * 0.8, ly = v * size; return [lx * c + ly * q, -lx * q + ly * c]; };
          stroke(i, ...p(ax, ay), ...p(bx, by), radius * 0.035);
        }
        at += w;
      }
    }
  }
  // Both dials show the game time. The ordinary dial turns clockwise; the Hebrew dial turns counter-clockwise.
  const face = hebrew ? 'hebrew' : 'roman';
  for (const [name, width, length] of [
    [`${face}HourHand${suffix}`, 0.085, radius * 0.48],
    [`${face}MinuteHand${suffix}`, 0.06, radius * 0.75],
  ] as const) {
    const pivot = new THREE.Group();
    pivot.userData.part = name;
    pivot.position.set(x, y, z);
    pivot.rotation.y = facingY;
    const hand = k.add(new THREE.BoxGeometry(width, length, 0.04).translate(0, length * 0.43, 0.22), GILT);
    k.group.remove(hand);
    pivot.add(hand);
    k.group.add(pivot);
  }
}

/** obrys s přesahem střechy */
const grown = (p: readonly number[], t: number): number[] => {
  const n = p.length / 2; let area = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; }
  const s = Math.sign(area) * t, dir = (i: number) => { const a = (i + n) % n, b = (a + 1) % n, x = p[2 * b] - p[2 * a], z = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(x, z); return [x / l, z / l]; };
  return Array.from({ length: n }, (_, i) => {
    const [ax, az] = dir(i - 1), [bx, bz] = dir(i), k = s / Math.max(0.35, 1 + ax * bx + az * bz);
    return [p[2 * i] + (az + bz) * k, p[2 * i + 1] - (ax + bx) * k];
  }).flat();
};

/** hmota: stěny až ke krytině (včetně štítů) a plochy střechy jako dva díly */
export function mass(k: TowerKit, m: Mass, wall: string, roof: string, over = 0.22): Edge[] {
  const es = edges(m), eave = Math.min(...es.flatMap((e) => e.top.map(([, y]) => y))), pos: number[] = [], top: number[] = [];
  const face = (out: number[], a: P3, b: P3, c: P3, nx: number, ny: number, nz: number) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const d = (u[1] * v[2] - u[2] * v[1]) * nx + (u[2] * v[0] - u[0] * v[2]) * ny + (u[0] * v[1] - u[1] * v[0]) * nz;
    out.push(...a, ...(d < 0 ? c : b), ...(d < 0 ? b : c));
  };
  for (const { a, b, n, len, top: line } of es) {
    const P = (t: number, y: number): P3 => [a[0] + (b[0] - a[0]) * t / len, y, a[1] + (b[1] - a[1]) * t / len];
    // pata a okraj krytiny jako vějíř z levého dolního rohu
    const ring = [P(0, -k.under), P(len, -k.under), ...[...line].reverse().map(([t, y]) => P(t, y))];
    for (let i = 1; i + 1 < ring.length; i++) face(pos, ring[0], ring[i], ring[i + 1], n[0], 0, n[1]);
  }
  for (const f of facets(m, k.lod === 0 ? grown(m.p, over) : m.p)) {
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(f.map(([x, , z]) => new THREE.Vector2(x, z)), [])) face(top, f[a], f[b], f[c], 0, 1, 0);
  }
  for (const [list, color] of [[pos, wall], [top, roof]] as const) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3)); g.computeVertexNormals(); k.add(g, color);
  }
  k.wall([...m.p], eave); k.roofEaves.push({ p: [...m.p], y: eave });
  return es;
}

type Fit = (k: TowerKit, x: number, z: number, nx: number, nz: number, y: number, w: number, h: number) => void;
/** okna na hraně obrysu; `us` vzdálenosti od jejího začátku */
function openings(k: TowerKit, e: Edge, us: readonly number[], y: number, w: number, h: number, fit: Fit = archedWindow): void {
  for (const u of us) fit(k, e.a[0] + (e.b[0] - e.a[0]) * u / e.len, e.a[1] + (e.b[1] - e.a[1]) * u / e.len, e.n[0], e.n[1], y, w, h);
}
/** rovnoměrné osy s odstupem od nároží */
const axes = (e: Edge, n: number, inset = 0): number[] => Array.from({ length: n }, (_, i) => inset + (e.len - 2 * inset) * (i + 0.5) / n);
/** římsa, pilíř nebo sokl na stěně: úsek u0–u1, výšky y0–y1, vyložení t */
function strip(k: TowerKit, e: Edge, u0: number, u1: number, y0: number, y1: number, t: number, color: string): THREE.Mesh {
  const u = (u0 + u1) / 2, x = e.a[0] + (e.b[0] - e.a[0]) * u / e.len + e.n[0] * t / 2, z = e.a[1] + (e.b[1] - e.a[1]) * u / e.len + e.n[1] * t / 2;
  return k.add(new THREE.BoxGeometry(u1 - u0, y1 - y0, t).rotateY(Math.atan2(e.n[0], e.n[1])).translate(x, (y0 + y1) / 2, z), color);
}
/** římsa pod vodorovným okapem */
function cornice(k: TowerKit, e: Edge, color: string, h = 0.38, t = 0.2): void {
  if (e.top.length === 2 && Math.abs(e.top[0][1] - e.top[1][1]) < 0.35) { const y = Math.min(e.top[0][1], e.top[1][1]); strip(k, e, 0, e.len, y - h, y - 0.02, t, color); }
}
const tag = (mesh: THREE.Mesh, e: Edge): void => { mesh.userData.josefovFace = `${e.n[0]},${e.n[1]}`; };

/** Pinkasova synagoga (1535): sdružená renesanční okna, dřevěné vikýře, štít k Široké se stupňovitým opěrákem a gotický výklenek lodi. */
export function pinkasSynagogue(k: TowerKit): void {
  const wall = '#e2cfbc', tiles = '#c4623f', stoneFrame = '#8d8475', glass = '#3f4446', wood = '#74432f';
  const nave = mass(k, PINKAS.nave, wall, tiles), wing = mass(k, PINKAS.wing, wall, tiles), west = wing[4], court = wing[2], hall = nave[3];
  /** stupňovitý opěrák štítu: čím níž, tím víc vystupuje do ulice */
  const steps = k.lod === 2 ? 1 : k.lod ? 2 : 7;
  for (let i = 0; i < steps; i++) { const y1 = 11.9 - i * 6.4 / steps, m = strip(k, wing[3], 6.1, 6.95, i + 1 < steps ? y1 - 6.4 / steps : -k.under, y1, k.lod === 2 ? 2.1 : 0.5 + 2.1 * Math.max(i, k.lod * 0.4) / (steps - 1), '#a59a86'); if (!k.lod) { m.userData.josefovButtress = true; tag(m, wing[3]); } }
  if (k.lod === 2) return;
  /** dvojice obloukových oken ve společném kamenném rámu s římsou */
  const pair = (e: Edge, u: number, y: number, w: number, h: number) => {
    if (k.lod) { strip(k, e, u - w / 2, u + w / 2, y, y + h, 0.06, glass); return; }
    strip(k, e, u - w / 2, u + w / 2, y - 0.18, y + h, 0.1, stoneFrame); strip(k, e, u - w / 2 - 0.12, u + w / 2 + 0.12, y + h - 0.16, y + h, 0.24, stoneFrame);
    const pane = w / 2 - 0.38; openings(k, e, [u - w / 4 + 0.03, u + w / 4 - 0.03], y, pane, h - 0.42, (kit, x, z, nx, nz, yy, ww, hh) => archedWindow(kit, x, z, nx, nz, yy, ww, hh, glass, '#7f7667', 0.2));
  };
  pair(west, 2.8, 8.1, 3.5, 3.1); pair(west, 7.2, 8.3, 2.9, 2.8); pair(west, 10.7, 8.4, 2.5, 2.6); pair(court, 5.1, 8.2, 3, 3); for (const u of [2.2, 5.3, 8.3]) pair(hall, u, 8.3, 2.5, 2.8);
  // vikýře: rám s oknem a valbová stříška
  const dormer = (e: Edge, u: number, w: number, color: string, y = 12.9) => {
    const h = 1.65, back = 1.9, x = e.a[0] + (e.b[0] - e.a[0]) * u / e.len, z = e.a[1] + (e.b[1] - e.a[1]) * u / e.len, turn = Math.atan2(e.n[0], e.n[1]), d = 0.45;
    k.add(new THREE.BoxGeometry(w, h, back).translate(0, y + h / 2, -d - back / 2).rotateY(turn).translate(x, 0, z), color);
    k.add(flatten(new THREE.CylinderGeometry(0.2, 1, 0.62, 4, 1).rotateY(Math.PI / 4).scale((w + 0.9) / Math.SQRT2, 1, (back + 0.9) / Math.SQRT2)).translate(0, y + h + 0.3, -d - back / 2).rotateY(turn).translate(x, 0, z), tiles);
    if (!k.lod) for (const o of w > 2 ? [-0.75, 0.75] : [0]) k.add(new THREE.PlaneGeometry(w > 2 ? 0.75 : w - 0.6, 1.05).translate(o, y + 0.9, -d + 0.03).rotateY(turn).translate(x, 0, z), glass);
  };
  for (const u of [2.3, 5.5, 8.7]) dormer(west, u, 1.6, wood);
  dormer(court, 5.2, 3, wall); dormer(court, 2.2, 1.4, wood);
  k.box(-6.4, 7.6, 0.9, 0.9, 16, 18.9, '#c5b8a2');
  // západní štít lodi: vysoký gotický výklenek s oknem a malé okno ve štítu
  const niche = 17.1; strip(k, west, niche - 1.2, niche + 1.2, 6.2, 10.6, 0.05, '#cbb8a4');
  openings(k, west, [niche], 10.4, 2.4, 1.3, (kit, x, z, nx, nz, yy, ww, hh) => archedWindow(kit, x, z, nx, nz, yy, ww, hh, '#cbb8a4', '#cbb8a4', 0));
  openings(k, west, [niche], 6.6, 1.05, 4.1, gothicWindow);
  if (k.lod) return;
  for (const e of [...nave, ...wing]) cornice(k, e, '#cdbba6', 0.2, 0.12);
  openings(k, west, [niche], 13.6, 0.5, 1.4, (kit, x, z, nx, nz, yy, ww, hh) => archedWindow(kit, x, z, nx, nz, yy, ww, hh, glass, wall, 0.1));
  // suterén: zamřížovaná okna, dva oblouky pod nárožním oknem a šesticípá hvězda nad nimi
  for (const u of [7.2, 10.7]) strip(k, west, u - 0.85, u + 0.85, 5.7, 6.7, 0.1, stoneFrame), strip(k, west, u - 0.7, u + 0.7, 5.8, 6.6, 0.13, '#2f3233');
  for (const [u, w] of [[1.7, 1.9], [4, 1.5]]) openings(k, west, [u], 4.2, w, 2.6, (kit, x, z, nx, nz, yy, ww, hh) => archedWindow(kit, x, z, nx, nz, yy, ww, hh, '#2f2c2a', '#cbb8a4', 0.1));
  for (const t of [Math.PI / 2, -Math.PI / 2]) k.add(new THREE.RingGeometry(0.42, 0.54, 3, 1, t).rotateY(Math.atan2(west.n[0], west.n[1])).translate(west.a[0] - 0.14, 7.45, west.a[1] - 2.8), '#e8dfd2');
  // dvorní strana u nároží a strana ke hřbitovu
  openings(k, court, [0.9, 2.5], 8.3, 0.85, 2.6, (kit, x, z, nx, nz, yy, ww, hh) => archedWindow(kit, x, z, nx, nz, yy, ww, hh, glass, stoneFrame));
  openings(k, nave[0], axes(nave[0], 5, 0.6), 6.4, 1.18, 4.4, gothicWindow); for (const u of [0.5, 4.45, 8.3, 12.15, 16, 19.9]) { const m = strip(k, nave[0], u - 0.3, u + 0.3, 3.5, 11, 0.6, wall); m.userData.josefovButtress = true; tag(m, nave[0]); }
  openings(k, nave[2], [3.2, 8.6], 6.2, 1.2, 5.2); openings(k, nave[2], [5.9], 13.4, 0.9, 1.6);
}
/** ploché stínování sdílených hran */
function flatten(g: THREE.BufferGeometry): THREE.BufferGeometry { const f = g.toNonIndexed(); f.computeVertexNormals(); return f; }

/** Maiselova synagoga: novogotické západní průčelí (1893–1905) podle fotografií, boční schodišťová křídla a osmiboká předsíň. */
export function maiselSynagogue(k: TowerKit): void {
  const wall = '#e9e2d2', quoin = '#a79d8d', tiles = '#c0623d', glass = '#4a5256', shield = '#c98a6c', G = MAISEL_GABLE;
  const nave = mass(k, MAISEL.nave, wall, tiles), east = mass(k, MAISEL.east, wall, tiles), north = mass(k, MAISEL.north, wall, tiles), south = mass(k, MAISEL.south, wall, tiles);
  mass(k, MAISEL.front, wall, tiles, 0); mass(k, MAISEL.link, wall, tiles, 0);
  const { x, z, r, eaves, top } = MAISEL_PORCH;
  k.prism(x, z, r, 8, -k.under, eaves, k.lod ? wall : quoin); k.spire(x, z, r + (k.lod ? 0 : 0.2), 8, eaves, top, tiles);
  k.wall(Array.from({ length: 8 }, (_, i) => { const a = Math.PI * (i / 4 + 1 / 8); return [x + r * Math.cos(a), z + r * Math.sin(a)]; }).flat(), eaves);
  k.roofEaves.push({ p: k.walls[k.walls.length - 1].p, y: eaves });
  maiselFence(k);
  /** deska rovnoběžná s průčelím: obrys [z od osy, y], líc `px`, tloušťka dovnitř */
  const plate = (c: number, px: number, depth: number, pts: readonly (readonly [number, number])[], color: string, holes: THREE.Path[] = []) => {
    const s = new THREE.Shape(); pts.forEach(([u, y], i) => (i ? s.lineTo(u, y) : s.moveTo(u, y))); s.closePath(); s.holes.push(...holes);
    return k.add(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 5 }).rotateY(-Math.PI / 2).translate(px + depth, 0, c), color);
  };
  const mirror = (half: readonly (readonly [number, number])[]) => [...half, ...[...half].reverse().map(([u, y]) => [-u, y] as const)];
  /** hranolový pilíř s jehlancovou fiálou */
  const pinnacle = (px: number, pz: number, w: number, y0: number, y1: number, tip: number) => {
    k.box(px, pz, w, w, y0, y1, quoin);
    k.add(new THREE.ConeGeometry(w * 0.62, tip - y1, 4, 1, true).rotateY(Math.PI / 4).translate(px, (y1 + tip) / 2, pz), quoin);
    if (!k.lod) k.add(new THREE.OctahedronGeometry(0.17).translate(px, tip, pz), quoin);
  };
  // štít: šikmé okraje nad bočními poli, stupňovitý střed s nástavcem, čtvrtkruhové průlomy mezi pilíři a středem
  const [[s0, y0], [s1, y1], [s2, y2], [s3, y3]] = G.steps, p = G.piers;
  const arch = (e: number) => { const h = new THREE.Path(), a = s1 + 0.08, b = p.z - p.w / 2 + 0.02; h.moveTo(e * a, 23.55); h.lineTo(e * b, 22.95); h.lineTo(e * b, 24.75); h.quadraticCurveTo(e * a, 24.75, e * a, 23.95); h.closePath(); return h; };
  const outline = k.lod === 2 ? mirror([[G.half, 15], [G.half, G.outer], [s1, G.inner + 1], [s1, y1], [0.01, y3]])
    : mirror([[G.half, 10.5], [G.half, G.outer], [p.z, G.inner + 0.3], [s0, y0], [s1, y0], [s1, y1], [s2, y1], [s2, y2], [s3, y2], [s3, y3 - 0.55], [0.01, y3]]);
  plate(G.z, G.x, 0.55, outline, wall, k.lod ? [] : [arch(1), arch(-1)]);
  if (k.lod === 2) return;
  for (const e of [-1, 1]) {
    pinnacle(G.x + 0.1, G.z + e * p.z, p.w, k.lod ? 20 : 11, p.top, p.tip);
    pinnacle(G.x + 0.2, G.z + e * (G.half + 0.05), 0.5, 16, G.corner.top, G.corner.tip);
  }
  // čelní štíty křídel s fiálami na nárožích a na vrcholu
  const wings = [[-13.86, -8.95, 2.5], [-14.28, 5.45, 2.1]] as const;
  for (const [px, c, h] of wings) {
    plate(c, px, 0.45, mirror([[h, 15.6], [h, 16.7], [0.35, 19], [0.35, 19.3]]), wall);
    for (const e of [-1, 1]) pinnacle(px + 0.15, c + e * (h - 0.1), 0.46, k.lod ? 15.6 : 14.6, 17.5, 19.5);
    pinnacle(px + 0.2, c, 0.42, 18.4, 19.4, 21.2);
  }
  const west: Edge = { a: [G.x, G.z - G.half], b: [G.x, G.z + G.half], n: [-1, 0], len: 2 * G.half, top: [] }, mid = G.half, W = G.window;
  const pane = (e: Edge, u: number, out: number, y: number, w: number, h: number, color: string) => k.window(e.a[0] + (e.b[0] - e.a[0]) * u / e.len + e.n[0] * out, e.a[1] + (e.b[1] - e.a[1]) * u / e.len + e.n[1] * out, e.n[0], e.n[1], y, w, h, color);
  /** okno s kamenným ostěním */
  const stoneWindow: Fit = (kit, wx, wz, nx, nz, y, w, h) => {
    for (const [o, ww, y0, hh, color] of [[0, w + 0.5, y - 0.2, h + 0.45, quoin], [0.03, w, y, h, glass]] as const) {
      const m = kit.window(wx + nx * o, wz + nz * o, nx, nz, y0, ww, hh, color); if (m) { m.userData.josefovWindow = true; m.userData.josefovFace = `${nx},${nz}`; }
    }
  };
  // velké kružbové okno: ostění, sklo, pruty a šesticípá hvězda
  pane(west, mid, 0, W.sill, W.w + 0.9, W.top - W.sill - 1.6, quoin); pane(west, mid, 0.03, W.sill, W.w, W.top - W.sill - 1.7, glass);
  if (k.lod) {
    openings(k, nave[0], axes(nave[0], 3), 7, 1.8, 7, stoneWindow); openings(k, nave[4], axes(nave[4], 3), 7, 1.8, 7, stoneWindow);
    if (k.lod === 1) {
      // Pruty velkého okna a okna křídel a předsíně: bez nich průčelí při výměně ztmaví velkou plochu a otvory zmizí.
      for (const o of [-1.05, 0, 1.05]) strip(k, west, mid + o - 0.09, mid + o + 0.09, W.sill, 17.4, 0.24, quoin);
      strip(k, west, mid - W.w / 2, mid + W.w / 2, 17.25, 17.45, 0.24, quoin);
      for (const e of [north[3], south[3]]) openings(k, e, [e.len / 2], 6.8, 1.75, 3.7, stoneWindow);
      openings(k, nave[2], axes(nave[2], 3, 1.5), 6.4, 1.5, 6.4, stoneWindow);
      for (const i of [0, 1]) openings(k, east[i], axes(east[i], 2), 7, 1.3, 4, stoneWindow);
      for (const a of [Math.PI, Math.PI * 0.75, Math.PI * 1.25]) {
        const d = r * Math.cos(Math.PI / 8);
        k.window(x + Math.cos(a) * (d + 0.02), z + Math.sin(a) * (d + 0.02), Math.cos(a), Math.sin(a), 4.6, 1.45, 4.6, glass);
      }
    }
    return;
  }
  const ring = (gz: number, y: number, r0: number, r1: number, n: number, turn = 0) => k.add(new THREE.RingGeometry(r0, r1, n, 1, turn).rotateY(-Math.PI / 2).translate(G.x - 0.24, y, gz), quoin);
  for (const o of [-1.05, 0, 1.05]) strip(k, west, mid + o - 0.07, mid + o + 0.07, W.sill, 17.4, 0.24, quoin);
  strip(k, west, mid - W.w / 2, mid + W.w / 2, 17.3, 17.42, 0.24, quoin);
  ring(G.z, 19.1, 0.86, 0.98, 14); for (const t of [Math.PI / 2, -Math.PI / 2]) ring(G.z, 19.1, 0.38, 0.47, 3, t); for (const e of [-1, 1]) ring(G.z + e * 1.12, 17.98, 0.42, 0.52, 10);
  // desky Desatera v okně štítu a terakotové štítky bočních polí
  const T = G.tablet; pane(west, mid, 0, T.y - 0.15, T.w + 0.4, T.top - T.y - 0.45, quoin); pane(west, mid, 0.03, T.y, T.w, T.top - T.y - 0.6, '#e2d9c6');
  for (const e of [-0.33, 0.33]) pane(west, mid + e, 0.09, T.y, 0.58, 1.25, '#7b4c40');
  const crest = (e: Edge, u: number, y: number, t = 0.24) => strip(k, e, u - 0.22, u + 0.22, y - 0.55, y, t, shield);
  for (const [o, y] of [[-4.3, 20], [4.3, 20], [-0.5, 26.75], [0.5, 26.75]]) crest(west, mid + o, y);
  // tašková krytí stupňů a kamenné krytí šikmých okrajů
  for (const e of [-1, 1]) {
    for (const [a, b, y] of [[s1, p.z - p.w / 2, y0], [s2, s1, y1], [s3, s2, y2]]) k.add(new THREE.BoxGeometry(0.75, 0.14, b - a + 0.1).translate(G.x + 0.27, y + 0.07, G.z + e * (a + b) / 2), tiles);
    const dz = G.half - p.z, dy = G.inner - G.outer; k.add(new THREE.BoxGeometry(0.7, 0.2, Math.hypot(dz, dy)).rotateX(e * Math.atan2(dy, dz)).translate(G.x + 0.27, (G.outer + G.inner) / 2 + 0.2, G.z + e * (G.half + p.z) / 2), quoin);
  }
  // křídla: nárožní armování, kordonová římsa, pás se čtyřlisty, sdružená štěrbinová okna a lomené okno v přízemí
  for (const [i, e] of [north[3], south[3]].entries()) {
    const c = e.len / 2, h = wings[i][2];
    for (const u of [0.28, e.len - 0.28]) strip(k, e, u - 0.28, u + 0.28, 4, 14.7, 0.1, quoin);
    strip(k, e, 0, e.len, 13, 13.25, 0.2, quoin); strip(k, e, 0, e.len, 15.6, 16.2, 0.4, quoin);
    for (let j = 0; j < 7; j++) strip(k, e, c + (j - 3) * (h * 0.27) - 0.17, c + (j - 3) * (h * 0.27) + 0.17, 15.73, 16.07, 0.44, wall);
    strip(k, e, c - 1.25, c + 1.25, 13.25, 14.55, 0.08, quoin); for (let j = 0; j < 4; j++) strip(k, e, c - 1.05 + j * 0.58, c - 0.69 + j * 0.58, 13.4, 14.35, 0.11, glass);
    strip(k, e, c - 0.18, c + 0.18, 16.2, 18.6, 0.44, quoin); for (const o of [-0.85, 0.85]) crest(e, c + o, 17.35, 0.44);
    openings(k, e, [c], 6.8, 1.75, 3.7, stoneWindow); strip(k, e, c - 0.1, c + 0.1, 6.8, 9.6, 0.26, '#d3a58c');
    const g = [wings[i][0], wings[i][1]]; for (const s of [-1, 1]) { const dz = h - 0.35, dy = 2.3; k.add(new THREE.BoxGeometry(0.6, 0.18, Math.hypot(dz, dy)).rotateX(s * Math.atan2(dy, dz)).translate(g[0] + 0.22, 17.95, g[1] + s * (h + 0.35) / 2), quoin); }
  }
  for (const e of [...nave, ...east]) cornice(k, e, quoin);
  for (const e of [nave[0], nave[4]]) for (const [i, u] of axes(e, 5).entries()) { openings(k, e, [u], 6.4, 1.5, 2.6, stoneWindow); openings(k, e, [u], 10.4, 1.5, 3.8, stoneWindow); if (i) strip(k, e, u - e.len / 10 - 0.25, u - e.len / 10 + 0.25, 3.5, 13.6, 0.5, quoin).userData.josefovButtress = true; }
  openings(k, nave[2], axes(nave[2], 3, 1.5), 6.4, 1.5, 6.4, stoneWindow);
  for (const i of [0, 1]) openings(k, east[i], axes(east[i], 2), 7, 1.3, 4, stoneWindow);
  // předsíň: vlys se slepými oblouky, lomené otvory do ulice, vstup s prosklenými vraty, opěráky s jehlanci
  k.prism(x, z, r + 0.08, 8, 9.75, 9.95, quoin); k.prism(x, z, r + 0.16, 8, eaves - 0.2, eaves, quoin);
  const d = r * Math.cos(Math.PI / 8);
  for (const [i, a] of [Math.PI, Math.PI * 0.75, Math.PI * 1.25, Math.PI / 2, -Math.PI / 2].entries()) {
    const nx = Math.cos(a), nz = Math.sin(a), side: Edge = { a: [x + nx * d - nz * 1.13, z + nz * d + nx * 1.13], b: [x + nx * d + nz * 1.13, z + nz * d - nx * 1.13], n: [nx, nz], len: 2.26, top: [] };
    strip(k, side, 0.2, 2.06, 9.95, eaves - 0.2, 0.06, wall); for (let j = 0; j < 5; j++) pane(side, 0.38 + j * 0.375, 0.07, 9.95, 0.24, 0.66, quoin);
    if (i > 2) continue;
    pane(side, 1.13, 0.02, 4.6, 1.75, 4.8, wall); pane(side, 1.13, 0.05, 4.6, 1.45, 4.6, glass);
    if (!i) strip(k, side, 0.4, 1.86, 4.6, 7.7, 0.26, '#8a5230');
  }
  for (const a of [5, 7, 9, 11]) { const px = x + (r + 0.12) * Math.cos(a * Math.PI / 8), pz = z + (r + 0.12) * Math.sin(a * Math.PI / 8); if (px > -12.9) continue; k.box(px, pz, 0.5, 0.5, -k.under, 8.6, quoin); k.spire(px, pz, 0.38, 4, 8.6, 9.6, quoin); }
  k.add(new THREE.SphereGeometry(0.2, 8, 6).translate(x, top + 0.35, z), GILT, 0.6);
  for (const s of [0, Math.PI]) k.add(new THREE.RingGeometry(0.3, 0.4, 3, 1, Math.PI / 2 + s).rotateY(-Math.PI / 2).translate(x, top + 1.05, z), GILT, 0.6);
}

/** Klausová synagoga: bílá raně barokní síň s deskami Desatera nad východním štítem, západní křídlo a předsíň k ulici. */
export function klausSynagogue(k: TowerKit): void {
  const wall = '#ebe6da', edge = '#d6cebf', tiles = '#ab5b40', glass = '#4b5254', door = '#7d452b';
  const hall = mass(k, KLAUS.hall, wall, tiles), west = mass(k, KLAUS.west, wall, tiles), porch = mass(k, KLAUS.porch, wall, tiles);
  // z dálky jediný díl zvýšeného středu východního štítu, jinak by úrovně měnily siluetu
  if (k.lod) {
    const g = hall[3], s = new THREE.Shape([[-1.9, 17], [1.9, 17], [1.9, 21.2], [0, 22.6], [-1.9, 21.2]].map(([u, y]) => new THREE.Vector2(u, y)));
    k.add(new THREE.ExtrudeGeometry(s, { depth: 0.55, bevelEnabled: false }).translate(0, 0, -0.35).rotateY(Math.atan2(g.n[0], g.n[1])).translate((g.a[0] + g.b[0]) / 2, 0, (g.a[1] + g.b[1]) / 2), wall);
    strip(k, g, g.len / 2 - 0.5, g.len / 2 + 0.5, 22.1, 23.44, 0.1, '#c9b57e');
  }
  if (k.lod === 2) return;
  const round = (e: Edge, us: readonly number[], y: number, w: number, h: number) => openings(k, e, us, y, w, h, (kit, x, z, nx, nz, yy, ww, hh) => archedWindow(kit, x, z, nx, nz, yy, ww, hh, glass, edge));
  const south = hall[2], gable = hall[3], north = porch[1], c = gable.len / 2, along = (u: number) => north.len - u;
  if (k.lod === 1) { for (const y of [7.2, 12.7]) openings(k, south, axes(south, 4, 0.8), y, 1.5, 2.2, gothicWindow); openings(k, north, [1.8, 6.2, 10.7, 15.2, 19.9].map(along), 8.7, 1.1, 1.6, gothicWindow); return; }
  for (const e of [...hall, ...west, ...porch]) cornice(k, e, edge);
  // jižní strana ke hřbitovu: dvě řady oken ve čtyřech osách
  round(south, axes(south, 4, 0.8), 7.2, 1.5, 3.5); round(south, axes(south, 4, 0.8), 12.7, 1.5, 2.4);
  for (const u of [0.2, south.len - 0.2]) { const p = strip(k, south, u - 0.2, u + 0.2, 4, 16.9, 0.14, edge); p.userData.josefovPilaster = true; tag(p, south); }
  // severní stěna síně nad předsíní: vlys s terči pod okapem
  strip(k, hall[0], 0, hall[0].len, 15.6, 15.75, 0.12, edge); for (const u of axes(hall[0], 14)) strip(k, hall[0], u - 0.2, u + 0.2, 16.05, 16.55, 0.12, edge);
  // východní štít: pultová stříška, zvýšené střední pole se dvěma slepými okny, štítek a desky Desatera
  strip(k, gable, 0, gable.len, 17.2, 17.38, 0.55, tiles);
  strip(k, gable, c - 2.1, c + 2.1, 17.95, 18.15, 0.34, edge); strip(k, gable, c - 1.9, c + 1.9, 18.15, 21, 0.2, wall); strip(k, gable, c - 2.15, c + 2.15, 21, 21.25, 0.4, edge);
  round(gable, [c - 0.75, c + 0.75], 18.3, 0.85, 1.7);
  const at = (u: number, out: number): [number, number] => [gable.a[0] + (gable.b[0] - gable.a[0]) * u / gable.len + gable.n[0] * out, gable.a[1] + (gable.b[1] - gable.a[1]) * u / gable.len + gable.n[1] * out], turn = Math.atan2(gable.n[0], gable.n[1]);
  const shape = new THREE.Shape(); shape.moveTo(-2, 0); shape.lineTo(2, 0); shape.lineTo(0, 1.35); shape.closePath();
  const [gx, gz] = at(c, -0.35); k.add(new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false }).rotateY(turn).translate(gx, 21.25, gz), wall);
  for (const o of [-0.26, 0.26]) { const [px, pz] = at(c + o, -0.05), m = k.window(px, pz, gable.n[0], gable.n[1], 22.45, 0.48, 0.75, '#c9b57e'); if (m) m.userData.josefovWindow = true; }
  for (const u of [0.3, gable.len - 0.3]) { const [px, pz] = at(u, -0.3); k.box(px, pz, 0.7, 0.7, 17.3, 18.9, wall); k.box(px, pz, 0.9, 0.9, 18.9, 19.05, edge); k.add(new THREE.SphereGeometry(0.3, 8, 5).translate(px, 19.25, pz), wall); }
  round(gable, [c - 2.6, c + 2.6], 7.4, 1.5, 4.1);
  const [ox, oz] = at(c, 0.05); k.add(new THREE.CircleGeometry(0.8, 14).scale(1.2, 1, 1).rotateY(turn).translate(ox, 14.2, oz), edge); k.add(new THREE.CircleGeometry(0.62, 14).scale(1.2, 1, 1).rotateY(turn).translate(ox + gable.n[0] * 0.04, 14.2, oz + gable.n[1] * 0.04), glass);
  strip(k, gable, c - 0.45, c + 0.45, 11.6, 12.7, 0.08, edge);
  // západní křídlo: tři vysoká okna ke Břehové, široké okno ke hřbitovu
  round(west[3], [3.4, 5.9, 8.4], 10.3, 0.95, 3.2); round(west[3], [12.2], 9.6, 0.9, 2.2); openings(k, west[3], [12.2], 6.3, 0.8, 1.2, rectangularWindow); openings(k, west[3], [12.2], 14.8, 0.8, 1.2, rectangularWindow); round(west[2], [2.5], 10.6, 1.9, 3.8);
  // předsíň k ulici U Starého hřbitova: nahoře 1 + 2 + 2 + 2 + 1 okno, dole dvoje dveře, dvě okna a vstup
  for (const u of [1.8, 19.9]) round(north, [along(u)], 8.7, 0.78, 1.95);
  for (const u of [6.2, 10.7, 15.2]) round(north, [along(u - 0.52), along(u + 0.52)], 8.7, 0.72, 1.95);
  for (const u of [1.8, 6.3, 19.7]) { strip(k, north, along(u) - 0.95, along(u) + 0.95, 4, 7.45, 0.1, '#8d8371'); strip(k, north, along(u) - 0.8, along(u) + 0.8, 4, 7.3, 0.16, door); strip(k, north, along(u) - 0.02, along(u) + 0.02, 4, 7.3, 0.19, '#4d2b1c'); }
  for (const u of [11.2, 15.7]) { strip(k, north, along(u) - 0.85, along(u) + 0.85, 5.4, 7.35, 0.1, '#8d8371'); for (const o of [-0.36, 0.36]) strip(k, north, along(u) + o - 0.3, along(u) + o + 0.3, 5.55, 7.2, 0.14, glass); }
  round(porch[2], [2.6], 8.5, 1.15, 2.4);
}

/** Židovská radnice (Maiselova 18, 1763): tři podlaží s pilastry, mansarda s vikýři, hebrejské hodiny ve štítu nad Červenou
 * a hodinová věž s pavlačí; vedle Vysoká synagoga a sousední novobarokní dům obce. Podlaží a osy podle fotografií. */
export function jewishTownHall(k: TowerKit): void {
  const blue = '#c1cacc', cream = '#e6ded0', tiles = '#a2563c', ochre = '#c3ae8c', salmon = '#d9b2a1', metal = '#4d4a49', T = TOWN_HALL;
  const main = mass(k, T.main, salmon, tiles), wing = mass(k, T.wing, blue, tiles), temple = mass(k, T.temple, ochre, tiles), hall = mass(k, T.hall, ochre, tiles);
  if (k.lod < 2) mass(k, T.link, blue, '#75706a', 0); else k.wall([...T.link.p], 18.8);
  const { drum, deck, brim, body, lantern, tip, ball, star } = TOWN_CLOCK, [clock, roof] = TOWN_TOWERS;
  /** čtyřboký komolý jehlan natočený s věží: poloviční šířky dole a nahoře */
  const taper = (t: { x: number; z: number; a: number }, s0: number, y0: number, s1: number, y1: number, color: string) =>
    k.add(new THREE.CylinderGeometry(s1 * Math.SQRT2, s0 * Math.SQRT2, y1 - y0, 4, 1).toNonIndexed().rotateY(Math.PI / 4 - t.a).translate(t.x, (y0 + y1) / 2, t.z), color).geometry.computeVertexNormals();
  // hodinová věž: zděný tubus, pavlač, dřevěné patro, prohnutá stříška, těleso s ciferníky, lucerna a hrot
  taper(clock, clock.w / 2, 15.5, clock.w / 2, drum, cream);
  taper(clock, 1.5, drum, 1.5, brim, '#4a4039');
  taper(clock, 2.3, brim, k.lod ? 1.1 : 1.45, k.lod ? body : brim + 0.45, metal);
  if (k.lod < 2) { taper(clock, k.lod ? 1.1 : 1.45, k.lod ? body : brim + 0.45, k.lod ? 0.75 : 1.02, k.lod ? lantern : body, metal); }
  // hrot až po hvězdu drží výšku siluety ve všech úrovních
  if (k.lod) taper(clock, k.lod === 1 ? 0.7 : 1.05, k.lod === 1 ? lantern : body, 0.05, star + 0.4, metal);
  if (!k.lod) {
    taper(clock, 2.3, brim - 0.16, 2.3, brim, metal);
    taper(clock, 1.02, body, 0.72, lantern - 0.5, metal); taper(clock, 0.85, lantern - 0.5, 0.85, lantern - 0.38, metal);
    taper(clock, 0.6, lantern - 0.38, 0.6, lantern + 0.95, '#5a514b'); taper(clock, 0.95, lantern + 0.95, 0.95, lantern + 1.07, metal);
    taper(clock, 0.85, lantern + 1.07, 0.22, tip, metal); taper(clock, 0.1, tip, 0.05, star, metal);
    // pavlač s mříží: podlaha, madlo a sloupky až ke stříšce
    taper(clock, 2.2, drum, 2.2, deck, cream);
    const c = Math.cos(clock.a), q = Math.sin(clock.a), at = (a: number, b: number): [number, number] => [clock.x + a * c - b * q, clock.z + a * q + b * c];
    for (let i = 0; i < 4; i++) {
      const r = i * Math.PI / 2 - clock.a, [px, pz] = at(2.12 * Math.sin(i * Math.PI / 2), 2.12 * Math.cos(i * Math.PI / 2));
      for (const y of [deck + 0.12, deck + 0.55, deck + 0.98]) k.add(new THREE.BoxGeometry(4.24, 0.05, 0.05).rotateY(r).translate(px, y, pz), metal);
      for (let j = 0; j < 9; j++) { const u = -2.12 + j * 0.53, [bx, bz] = at(2.12 * Math.sin(i * Math.PI / 2) + u * Math.cos(i * Math.PI / 2), 2.12 * Math.cos(i * Math.PI / 2) - u * Math.sin(i * Math.PI / 2)); k.add(new THREE.BoxGeometry(0.045, j ? 0.9 : brim - deck, 0.045).rotateY(r).translate(bx, deck + (j ? 0.5 : (brim - deck) / 2), bz), metal); }
    }
  }
  if (k.lod < 2) {
    k.add(new THREE.SphereGeometry(0.36, k.lod ? 5 : 10, k.lod ? 3 : 7).translate(clock.x, ball, clock.z), GILT, 0.6);
    // šesticípá hvězda: dva obrysové trojúhelníky
    for (const s of k.lod ? [] : [0, Math.PI]) k.add(new THREE.RingGeometry(0.34, 0.46, 3, 1, Math.PI / 2 + s).translate(0, 0, s ? 0.01 : 0).rotateY(Math.PI / 4).translate(clock.x, star, clock.z), GILT, 0.6);
  }
  // sousední dům: strmá tašková věžička s hrotem
  taper(roof, roof.w / 2, 18, roof.w / 2, 22.2, salmon); taper(roof, roof.w / 2 + 0.15, 22.2, roof.w / 2 - 1.1, roof.eaves + 0.6, tiles); taper(roof, roof.w / 2 - 1.1, roof.eaves + 0.6, 0.12, roof.top, tiles);

  // štít s hebrejským ciferníkem nad Červenou
  const e = wing[0], facing = Math.atan2(e.n[0], e.n[1]), on = (g: Edge, u: number, out = 0): [number, number] => [g.a[0] + (g.b[0] - g.a[0]) * u / g.len + g.n[0] * out, g.a[1] + (g.b[1] - g.a[1]) * u / g.len + g.n[1] * out];
  /** štítek v ose stěny: obrys od `y` nahoru, hloubka do střechy */
  const gable = (g: Edge, u: number, y: number, half: readonly (readonly [number, number])[], depth: number, color: string) => {
    const s = new THREE.Shape(); half.forEach(([a, h], i) => (i ? s.lineTo(a, h) : s.moveTo(a, h))); [...half].reverse().forEach(([a, h]) => { if (a > 0) s.lineTo(-a, h); }); s.closePath();
    const [px, pz] = on(g, u); k.add(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, y, -depth + 0.06).rotateY(Math.atan2(g.n[0], g.n[1])).translate(px, 0, pz), color);
  };
  const arc = (w: number, y: number, h: number): [number, number][] => [[w + 0.2, y], [w + 0.2, y + 0.16], [w * 0.55, y + 0.16 + h * 0.72], [0, y + 0.16 + h]];
  if (k.lod < 2) gable(e, HEBREW_CLOCK.u, 15.9, k.lod ? [[2.5, 0], [1.55, 0.9], [1.55, 2.9], [0, 3.6]] : [[2.6, 0], [2.6, 0.35], [2.15, 0.5], [1.75, 0.95], [1.6, 1.5], [1.6, 2.65], ...arc(1.6, 2.65, 0.65)], 3.2, cream);
  if (k.lod === 2) return;
  const [hx, hz] = on(e, HEBREW_CLOCK.u, -0.04);
  clockFace(k, hx, HEBREW_CLOCK.y, hz, HEBREW_CLOCK.r, true, facing);
  for (let i = 0; i < 4; i++) { const f = Math.PI - clock.a + i * Math.PI / 2, d = 1.2; if (i === 0 || !k.lod) clockFace(k, clock.x + Math.sin(f) * d, brim + 1.25, clock.z + Math.cos(f) * d, 0.78, false, f, i ? String(i + 1) : ''); }

  // vikýře nad Maiselovou: krajní s oknem, střední dvojitý s vyšším štítem a hvězdou
  const m = wing[4], glass = '#74817d', from = (d: number) => m.len - d;
  for (const d of TOWN_DORMERS) {
    const wide = d === TOWN_DORMERS[1], w = wide ? 2.35 : 0.95;
    gable(m, from(d), 15.9, k.lod ? [[w, 0], [w, 2.3], [0, 3]] : [[w, 0], [w, 2.05], ...arc(w, 2.05, wide ? 0.35 : 0.6)], 2.9, cream);
    if (wide && !k.lod) gable(m, from(d), 18.2, [[1.25, 0], [1.25, 1.2], ...arc(1.25, 1.2, 0.5)], 2.2, cream);
    if (!k.lod) for (const o of wide ? [-1.05, 1.05] : [0]) openings(k, m, [from(d) + o], 16.45, 0.72, 1.25, (kit, x, z, nx, nz, y, ww, h) => rectangularWindow(kit, x, z, nx, nz, y, ww, h, glass, cream));
  }

  const plain: Fit = (kit, x, z, nx, nz, y, w, h) => rectangularWindow(kit, x, z, nx, nz, y, w, h, glass, cream);
  if (k.lod) { openings(k, m, [from(4.4), from(11.1), from(17.4)], 8.7, 4, 6, plain); openings(k, main[3], axes(main[3], 3), 5, 1.6, 12, plain); return; }
  const hooded: Fit = (kit, x, z, nx, nz, y, w, h) => rococoWindow(kit, x, z, nx, nz, y, w, h, glass, cream), grille: Fit = (kit, x, z, nx, nz, y, w, h) => rectangularWindow(kit, x, z, nx, nz, y, w, h, '#4b4f4d', cream);
  const round: Fit = (kit, x, z, nx, nz, y, w, h) => archedWindow(kit, x, z, nx, nz, y, w, h, glass, cream);
  for (const [g, us, piers] of [[m, TOWN_AXES.map(from), TOWN_PIERS.map(from)], [e, [2.75, 5.5], [0.5, 1.45, 7.4]]] as const) {
    openings(k, g, us, 4.9, 1.05, 2, grille);
    us.forEach((u, i) => openings(k, g, [u], 8.75, 1.1, 1.95, g === m && (i === 3 || i === 4) ? round : hooded));
    openings(k, g, us, 12.75, 1.05, 1.75, plain);
    // parapetní pás nad přízemím, podokenní výplně, pilastry s hlavicemi a korunní římsa
    strip(k, g, 0, g.len, 7.75, 7.95, 0.24, cream); strip(k, g, 0, g.len, 8.35, 8.5, 0.18, cream); strip(k, g, 0, g.len, 15.25, 15.6, 0.22, cream); strip(k, g, 0, g.len, 15.6, 15.95, 0.42, cream);
    for (const u of us) strip(k, g, u - 0.62, u + 0.62, 12.1, 12.5, 0.1, cream);
    for (const u of piers) {
      const p = strip(k, g, u - 0.36, u + 0.36, 8.5, 15.25, 0.14, cream); p.userData.josefovPilaster = true; tag(p, g);
      strip(k, g, u - 0.45, u + 0.45, 13.75, 14.35, 0.26, cream); strip(k, g, u - 0.42, u + 0.42, 3, 7.75, 0.12, cream);
    }
  }
  for (const g of [...main, ...temple, ...hall]) cornice(k, g, g === temple[0] ? '#b39d7c' : cream);
  for (const [g, n, ys] of [[main[3], 6, [4.9, 8.7, 12.4, 16.4]], [main[2], 5, [5, 8.7, 12.4, 16.2]]] as const) {
    for (const y of ys) openings(k, g, axes(g, n, 0.5), y, 1.15, 2.1, y === ys[0] || y === ys[3] ? plain : round);
    for (const y of ys.slice(1)) strip(k, g, 0, g.len, y - 0.75, y - 0.55, 0.16, cream);
    for (let i = 0; i <= n; i++) { const c = Math.min(g.len - 0.2, Math.max(0.2, 0.5 + (g.len - 1) * i / n)), p = strip(k, g, c - 0.15, c + 0.15, 3, g === main[2] ? 18.6 : g.top[0][1] - 0.4, 0.2, cream); p.userData.josefovPilaster = true; tag(p, g); }
  }
  openings(k, main[1], axes(main[1], 5, 0.5), 8.7, 1.1, 2, plain); openings(k, main[1], axes(main[1], 5, 0.5), 12.4, 1.1, 2, plain);
  // Vysoká synagoga: tři hluboké výklenky s půlkruhovým záklenkem, okno sedí v jejich dně
  const deep: Fit = (kit, x, z, nx, nz, y, w, h) => archedWindow(kit, x, z, nx, nz, y, w, h, '#6b746f', '#a8936f', 1.05);
  openings(k, temple[0], [2.5, 5.75, 9], 7.9, 1.15, 4.3, deep);
  openings(k, temple[1], [2.6, 5.4, 8.2], 9.6, 1.2, 4); openings(k, hall[1], [2, 4.4], 9.6, 1, 3);
}
