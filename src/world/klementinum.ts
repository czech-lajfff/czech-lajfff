import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { TOWERS } from './landmarkRules';
import { quads, skirt } from './nationalTheatre';
import { frame, outset, type XZ } from './nationalTheatrePlan';
import { GATE, TOWER, chamfer, rect4 } from './klementinumPlan';

const site = TOWERS.find(s => s.key === 'klementinum')!;
const stone = '#ddc096', trim = '#eedcba', glass = '#504941', copper = '#7f9a86', iron = '#504944', wood = '#6b3f2f', gold = '#d1a94c';

/** Jen uliční líc a střecha křídla: podklad, dvory i kolize zůstávají z relace 3366616.
 * Konce vnější hrany jsou vrcholy jejího obrysu v ENU. Kladné místní z míří do ulice. */
function frontage(k: TowerKit, ax: number, az: number, bx: number, bz: number, depth: number, bays: number, dormers = false): void {
  const len = Math.hypot(bx - ax, bz - az), a = Math.atan2(bz - az, bx - ax);
  const x = (ax + bx) / 2 - site.c[0], z = (az + bz) / 2 - site.c[1];
  const u = x * Math.cos(site.a) + z * Math.sin(site.a), v = -x * Math.sin(site.a) + z * Math.cos(site.a);
  const first = k.group.children.length;
  k.box(0, -0.22, len, 0.8, -2, 15.6, stone);
  k.hipRoof(0, -depth / 2, len, depth + 0.6, len - depth, 15.6, 21, '#a15840');
  k.box(0, 0, len, 0.8, 15.2, 15.7, trim);
  // Liché osy západního křídla vrcholí zděnými vikýři s trojúhelným tympanonem.
  if (dormers && k.lod < 2) for (let i = 0; i < bays; i += 2) {
    const px = len * ((i + 0.5) / bays - 0.5);
    k.box(px, -1.35, 3.3, 2.8, 15.6, 17.9, stone);
    k.hipRoof(px, -1.35, 3.8, 3.2, 3.2, 17.9, 19.2, trim, true);
    if (k.lod === 0) k.box(px, 0.11, 1.1, 0.14, 15.95, 17.45, glass);
  }
  if (k.lod === 0) {
    k.box(0, 0, len, 0.6, 4.8, 5.1, trim);
    // Všechny rámy a skla průčelí jsou dvě sítě lícových čtyřúhelníků, nikoli kvádry.
    for (const frame of [true, false]) {
      const vertices: number[] = [];
      for (let i = 0; i < bays; i++) {
        const px = len * ((i + 0.5) / bays - 0.5);
        for (const y of [1.4, 6.4, 11.3]) {
          const hw = frame ? 0.85 : 0.63, z = frame ? 0.24 : 0.26;
          const lo = y + (frame ? 0 : 0.18), hi = y + (frame ? 2.45 : 2.25);
          const pane = (l: number, b: number, r: number, t: number) =>
            vertices.push(l,b,z, r,b,z, r,t,z, l,b,z, r,t,z, l,t,z);
          if (frame) pane(px - hw, lo, px + hw, hi);
          else {
            const bar = lo + (hi - lo) * 0.62;
            for (const [l, r] of [[px - hw, px - 0.03], [px + 0.03, px + hw]])
              for (const [b, t] of [[lo, bar - 0.035], [bar + 0.035, hi]]) pane(l, b, r, t);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      g.computeVertexNormals();
      k.add(g, frame ? trim : '#818483');
    }
    if (dormers) for (let i = 1; i < bays; i++) {
      const px = len * (i / bays - 0.5);
      k.box(px, 0.1, 0.56, 0.45, 0.55, 15.3, trim);
      k.box(px, 0.12, 0.85, 0.55, 14.6, 15.1, trim);
    }
  }
  if (k.lod === 1) {
    // Bez rámů a příček: jedna tabule za okno ve stejné barvě, aby průčelí při výměně nezesvětlalo.
    const vertices: number[] = [];
    for (let i = 0; i < bays; i++) {
      const l = len * ((i + 0.5) / bays - 0.5) - 0.65, r = l + 1.3;
      for (const y of [1.4, 6.4, 11.3]) vertices.push(l,y+0.15,0.26, r,y+0.15,0.26, r,y+2.3,0.26, l,y+0.15,0.26, r,y+2.3,0.26, l,y+2.3,0.26);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    g.computeVertexNormals();
    k.add(g, '#818483');
  }
  const base = k.ground(u, v);
  // Worker kotví horní hranu celé koleje k nejvyššímu vrcholu obrysu (jihozápadní roh).
  // Bez dorovnání by nad římsou v Karlově vyčníval ještě pruh původní fasády.
  const dx = -480.9 - site.c[0], dz = 138.9 - site.c[1];
  const high = k.ground(dx * Math.cos(site.a) + dz * Math.sin(site.a), -dx * Math.sin(site.a) + dz * Math.cos(site.a));
  const vertical = 1 + Math.max(0, high - base) / 15.6;
  for (const o of k.group.children.slice(first)) {
    o.rotation.y = site.a - a;
    o.scale.y = vertical;
    o.position.set(u, base, v);
  }
}

/** vstupní rizalit s portálem, deskou a štítem vedle Salvátora (rozměry GATE) */
function gatehouse(k: TowerKit): void {
  const { a: [ax, az], b: [bx, bz], axis: c, order, eaves: top, gable: G } = GATE, near = !k.lod, len = Math.hypot(bx - ax, bz - az), a = Math.atan2(bz - az, bx - ax);
  const at = (x: number, z: number): XZ => { const dx = x - site.c[0], dz = z - site.c[1]; return [dx * Math.cos(site.a) + dz * Math.sin(site.a), -dx * Math.sin(site.a) + dz * Math.cos(site.a)]; };
  const [u, v] = at(ax, az), base = k.ground(u, v), first = k.group.children.length, h = G.half;
  const pane = (x: number, y0: number, y1: number, w: number, z: number, colour: string): void => { k.add(new THREE.PlaneGeometry(w, y1 - y0).translate(x, (y0 + y1) / 2, z), colour); };
  const flat3 = (g: THREE.Shape, z: number, colour: string): void => { k.add(new THREE.ShapeGeometry(g, near ? 7 : 4).translate(0, 0, z), colour); };
  k.box(len / 2, -0.1, len, 0.8, -2, top, stone); k.box(len / 2, 0.15, len + 0.1, 0.9, top - 0.5, top + 0.05, trim);
  quads(k, [[-0.1, top + 0.04, 0.6, len, top + 0.04, 0.6, len, 19, -G.back, -0.1, 19, -G.back]], '#a15840');
  // štít se sedlovou střechou kolmo k ulici
  const s = new THREE.Shape([[c - h, top], [c + h, top], [c + h, G.wall], [c, G.apex], [c - h, G.wall]].map(([x, y]) => new THREE.Vector2(x, y))); k.add(new THREE.ExtrudeGeometry(s, { depth: G.back, bevelEnabled: false }).translate(0, 0, 0.2 - G.back), stone);
  quads(k, [[c, G.apex + 0.15, 0.45, c + h + 0.4, G.wall + 0.1, 0.45, c + h + 0.4, G.wall + 0.1, -G.back, c, G.apex + 0.15, -G.back], [c - h - 0.4, G.wall + 0.1, 0.45, c, G.apex + 0.15, 0.45, c, G.apex + 0.15, -G.back, c - h - 0.4, G.wall + 0.1, -G.back]], '#a15840');
  // portál a deska
  const arch = (r: number, y: number): THREE.Shape => { const q = new THREE.Shape(); q.moveTo(c - r, 0); q.lineTo(c + r, 0); q.lineTo(c + r, y); q.absarc(c, y, r, 0, Math.PI, false); return q; };
  k.box(c, 0.4, 4.5, 0.5, -1, 5.1, '#756a5a'); { const q = new THREE.Shape(); q.moveTo(c - 2.3, 5.1); q.lineTo(c + 2.3, 5.1); q.quadraticCurveTo(c, 7.4, c - 2.3, 5.1); flat3(q, 0.68, '#756a5a'); } flat3(arch(1.15, 2.8), 0.68, wood);
  pane(c, 7.6, 10, 2.5, 0.36, '#6b2a27'); pane(c, 11.75, 13.6, 2.4, 0.34, glass); pane(c, top + 0.75, top + 1.85, 2.4, 0.24, glass);
  for (const x of order) k.box(x, 0.3, 1.1, near ? 0.5 : 0.3, -2, top - 0.5, trim);
  if (near) { k.box(c, 0.3, 2 * h + 0.3, 0.4, G.wall - 0.35, G.wall, trim); k.box(c, 0.4, 4, 0.3, 10.1, 10.4, trim); for (const [x, y] of [[c, G.apex + 0.45], [c - h, G.wall + 0.6], [c + h, G.wall + 0.6]]) k.add(new THREE.IcosahedronGeometry(0.3, 0).translate(x, y, 0.1), '#857c6b'); }
  const high = k.ground(...at(-480.9, 138.9));
  for (const o of k.group.children.slice(first)) { o.rotation.y = site.a - a; o.scale.y = 1 + Math.max(0, high - base) / 15.6; o.position.set(u, base, v); }
}

/** kruhová nebo obloukovitá výplň v rovině stěny */
const disc = (r: number, n: number): THREE.BufferGeometry => new THREE.CircleGeometry(r, n);
const at3 = (p: XZ, y: number): number[] => [p[0], y, p[1]];

/** Báň z týchž trojúhelníků jako `skirt`, jen s normálou plynulou po výšce: hrany osmiúhelníku zůstanou, vodorovné stupně zmizí. */
function shell(k: TowerKit, rings: [XZ[], number][], colour: string): void {
  const pos: number[] = [], nor: number[] = [], sides = rings[0][0].length;
  for (let s = 0; s < sides; s++) {
    const e = (s + 1) % sides, f = frame(rings[0][0][s], rings[0][0][e]);
    // profil strany: vzdálenost její roviny od osy a výška
    const line = rings.map(([p, y]): XZ => [p[s][0] * f.v - p[s][1] * f.u, y]);
    const strip = line.slice(1).map(([d, y], i): XZ => { const l = Math.hypot(d - line[i][0], y - line[i][1]) || 1; return [(y - line[i][1]) / l, (line[i][0] - d) / l]; });
    const normal = (i: number): number[] => { const a = strip[Math.max(0, i - 1)], b = strip[Math.min(strip.length - 1, i)], x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1; return [f.v * x / l, y / l, -f.u * x / l]; };
    for (let i = 1; i < rings.length; i++) {
      const at = (r: number, j: number): void => { pos.push(rings[r][0][j][0], rings[r][1], rings[r][0][j][1]); nor.push(...normal(r)); };
      at(i - 1, s); at(i, s); at(i, e); at(i - 1, s); at(i, e); at(i - 1, e);
    }
  }
  k.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)), colour);
}

/** Astronomická věž podle modelu IPR: ochoz 35,8 m a šíp nad Atlantem asi 55 m (pata sochy 49,0 m podle IPR, socha 2,4 m a sféra podle fotografií). Starší údaj 52 a 68 m neodpovídá modelu ani 172 schodům. */
export function klementinum(k: TowerKit): void {
  const T = TOWER, near = !k.lod, far = k.lod > 1, body = rect4(T.x - T.hw, T.x + T.hw, T.z - T.hd, T.z + T.hd), [rw, rd, rc] = T.room, room = chamfer(T.x, T.z, rw, rd, rc), low = -k.under;
  k.wall(body.flat(), T.gallery); k.wall(room.flat(), T.eaves);
  skirt(k, body, low, body, T.cornice, stone);
  const walk = chamfer(T.x, T.z, rw + T.walk, rd + T.walk, rc + 0.5), foot = chamfer(T.x, T.z, rw + 0.3, rd + 0.3, rc + 0.1);
  // ochoz na konzolách, pozorovatelna a zvonovitá báň
  if (!far) skirt(k, foot, T.cornice, foot, T.pediment, stone); skirt(k, foot, far ? T.cornice : T.pediment, walk, far ? T.gallery : T.gallery - 0.2, trim);
  quads(k, [body.flatMap(p => at3(p, T.cornice)).reverse().flatMap((_, i, a) => i % 3 ? [] : [a[i + 2], a[i + 1], a[i]])], trim);
  if (!far) skirt(k, walk, T.gallery - 0.2, walk, T.gallery, trim);
  k.add(new THREE.ShapeGeometry(new THREE.Shape(walk.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, T.gallery, 0), trim);
  skirt(k, room, T.gallery, room, T.eaves, stone);
  const ring = (f: number): XZ[] => chamfer(T.x, T.z, rw * f, rd * f, rc * f), dome = far ? [T.dome[0], T.dome[4], T.dome[8]] : near ? T.dome : [T.dome[0], T.dome[2], T.dome[4], T.dome[6], T.dome[8]];
  if (!far) skirt(k, room, T.eaves - 0.5, ring(1.13), T.eaves, trim);
  if (near) shell(k, dome.map(([f, y]) => [ring(f), y]), copper); else for (let i = 1; i < dome.length; i++) skirt(k, ring(dome[i - 1][0]), dome[i - 1][1], ring(dome[i][0]), dome[i][1], copper);
  // okna a dveře pozorovatelny, okna těla
  const panel = (g: THREE.BufferGeometry, p: XZ[], i: number, y: number, out: number, colour: string, s = 0): void => { const f = frame(p[i], p[(i + 1) % p.length]), m = k.add(g, colour), q = p[(i + 1) % p.length]; m.rotation.y = f.yaw; m.position.set((p[i][0] + q[0]) / 2 + out * f.v + s * f.u, y, (p[i][1] + q[1]) / 2 - out * f.u + s * f.v); };
  for (let i = 0; i < 4; i++) {
    if (far) continue;
    panel(new THREE.PlaneGeometry(1.5, 3), room, i * 2, T.gallery + 1.6, 0.06, wood);
    panel(disc(0.85, near ? 14 : 6), body, i, 29.6, 0.08, glass); panel(new THREE.PlaneGeometry(1.2, 2.2), body, i, 25, 0.08, glass); if (near) { panel(disc(1.15, 14), body, i, 29.6, 0.04, trim); panel(new THREE.PlaneGeometry(1.7, 2.8), body, i, 25.05, 0.04, trim); panel(new THREE.PlaneGeometry(1.1, 1.8), body, i, 19.5, 0.08, glass); }
    // segmentový štít nad hlavní římsou
    const hw = (i % 2 ? T.hd : T.hw) + 0.35, n = near ? 8 : 4, line = Array.from({ length: n + 1 }, (_, j): XZ => { const t = 1 - j / n * 2; return [hw * t, (T.pediment - T.cornice) * (1 - t * t)]; }), arc = new THREE.Shape(line.map(([x, y]) => new THREE.Vector2(x, y)));
    const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.Float32BufferAttribute(line.slice(1).flatMap(([x, y], j) => { const [X, Y] = line[j]; return [X, Y, 0, X, Y, -0.55, x, y, -0.55, X, Y, 0, x, y, -0.55, x, y, 0]; }), 3)); top.computeVertexNormals(); panel(top, body, i, T.cornice, 0.4, trim);
    panel(new THREE.ShapeGeometry(arc), body, i, T.cornice, 0.4, trim); if (near) panel(new THREE.ShapeGeometry(arc).scale(0.8, 0.68, 1), body, i, T.cornice + 0.25, 0.46, stone);
    if (near) { panel(disc(0.45, 8), room, i * 2 + 1, 41, 0.06, glass); panel(new THREE.PlaneGeometry(0.7, 1.9), room, i * 2 + 1, 37.2, 0.06, wood); for (const e of [-1, 1]) panel(new THREE.PlaneGeometry(0.75, T.cornice - T.belt), body, i, (T.cornice + T.belt) / 2, 0.1, trim, e * ((i % 2 ? T.hd : T.hw) - 0.55)); for (const e of [-1, 1]) panel(new THREE.PlaneGeometry(0.42, 5.6), room, i * 2, 39.2, 0.08, trim, e * 1.5); }
  }
  if (!far) {
    for (const [y, d, h] of near ? [[T.belt - 0.3, 0.25, 0.35], [15.5, 0.2, 0.35], [T.cornice - 0.5, 0.45, 0.5]] : [[T.cornice - 0.5, 0.45, 0.5]]) { const q = outset(body, d); skirt(k, body, y, q, y + h, trim); quads(k, q.map((a, i) => { const j = (i + 1) % 4; return [...at3(a, y + h), ...at3(body[i], y + h + 0.1), ...at3(body[j], y + h + 0.1), ...at3(q[j], y + h)]; }), trim); }
    // zábradlí ochozu
    const rail = outset(walk, -0.08); for (const e of near ? [0, 1] : [0]) { const p = e ? [...rail].reverse() : rail; if (near) { skirt(k, p, T.rail - 0.12, p, T.rail, iron); skirt(k, p, T.gallery + 0.1, p, T.gallery + 0.35, iron); } else skirt(k, p, T.gallery, p, T.rail, iron); }
    if (near) for (let i = 0; i < 8; i++) { const a = rail[i], b = rail[(i + 1) % 8], n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.6); for (let j = 0; j < n; j++) k.add(new THREE.CylinderGeometry(0.05, 0.09, T.rail - T.gallery - 0.4, 3, 1, true).translate(a[0] + (b[0] - a[0]) * j / n, (T.rail + T.gallery + 0.2) / 2, a[1] + (b[1] - a[1]) * j / n), iron); }
  }
  // Atlas s armilární sférou a zlaceným šípem
  const [sy, sr] = T.sphere, add = (g: THREE.BufferGeometry, y: number, colour: string): THREE.Mesh => k.add(g.translate(T.x, y, T.z), colour);
  add(new THREE.CylinderGeometry(0.2, 0.42, sy - sr - T.atlas + 0.3, far ? 3 : 5, 1, true), (sy - sr + T.atlas + 0.3) / 2, iron);
  if (near) { for (const a of [0, 1, 2]) add(new THREE.TorusGeometry(sr, 0.05, 3, 14).rotateX(a === 2 ? Math.PI / 2 : 0).rotateY(a * Math.PI / 2 + 0.4), sy, iron); add(new THREE.IcosahedronGeometry(0.18, 0), sy, gold); }
  else add(far ? new THREE.TetrahedronGeometry(sr) : new THREE.OctahedronGeometry(sr), sy, iron);
  add(new THREE.ConeGeometry(0.05, T.tip - sy - sr + 0.4, 3, 1, true), (T.tip + sy + sr - 0.4) / 2, near ? gold : iron); if (near) add(new THREE.BoxGeometry(1.3, 0.14, 0.05).rotateY(0.6), T.tip - 0.7, gold);
  if (far) return; // křídla zůstávají z OSM
  // Křižovnická a východní úsek Karlovy, nikoli portikus či loď sv. Salvátora.
  frontage(k, -445.6,52.2, -479.3,130.3, 13, 19, true);
  gatehouse(k);
  frontage(k, -352.1,150.3, -321,152.2, 12, 7);
}
