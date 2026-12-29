// Obecní dům v nízké až vysoké úrovni. Půdorys, střechy a osy jsou v municipalPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { LIT_GLOBE, LIT_HALL, LIT_SHOP } from './nightGlass';
import { quads, skirt } from './nationalTheatre';
import { frame, outset, type XZ } from './nationalTheatrePlan';
import { BAY, DOME, GATE, PLAIN_ROWS, PLAN, PORTAL, SIDES, STREET_ROWS, streetPlan, TOWER, Y, gate, roofs, type Side, type Skin } from './municipalPlan';

const plaster = '#dec68e', rustic = '#d2b983', trim = '#e6d7b0', stucco = '#b7a37c', glass = '#434c50', wood = '#54302b', iron = '#4d7a6c', gold = '#c49a45', granite = '#8f8d88', bronze = '#4f4a42', verdigris = '#6f9f8b', rib = '#8fae8f', pane = '#3c4446';
const SKIN: Record<Skin, string> = { lead: '#7d8385', glass: '#5d666a', tile: '#7ba893', wall: plaster, trim, dark: bronze };
type Put = (m: THREE.Mesh, x: number, y: number, out: number) => THREE.Mesh;

/** otevřený hranol nebo jehlan bez podstav */
const cone = (k: TowerKit, x: number, z: number, y0: number, y1: number, r: number, top: number, n: number, colour: string): THREE.Mesh =>
  k.add(new THREE.CylinderGeometry(top, r, y1 - y0, n, 1, true).rotateY(Math.PI / n).translate(x, (y0 + y1) / 2, z), colour);
/** obdélník nebo okno s obloukem od paty v počátku */
function arch(w: number, h: number, rise: number, segments: number): THREE.BufferGeometry {
  if (!rise) return new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const s = new THREE.Shape().moveTo(-w / 2, 0).lineTo(w / 2, 0).lineTo(w / 2, h - rise);
  s.absellipse(0, h - rise, w / 2, rise, 0, Math.PI, false, 0);
  return new THREE.ShapeGeometry(s, segments);
}
/** mezikruží v rovině stěny kolem počátku mezi úhly 0 a π */
const halfRing = (k: TowerKit, r0: number, r1: number, z: number, n: number, colour: string): THREE.Mesh => k.add(new THREE.RingGeometry(r0, r1, n, 1, 0, Math.PI).translate(0, 0, z), colour);
const wallPut = (s: Side): Put => { const { u, v, yaw } = frame(s.a, s.b); return (m, t, y, out) => { m.rotation.y = yaw; m.position.set(s.a[0] + t * u + out * v, y, s.a[1] + t * v - out * u); return m; }; };

/** křídlo do ulice: výkladce, balkon na konzolách, obloukové sály, kartuše a římsa */
function gala(k: TowerKit, s: Side): void {
  const put = wallPut(s), n = s.bays.length, near = !k.lod, wide = s.kind === 'pavilion' && s.len > 10 ? 4.2 : BAY.w, step = n > 1 ? s.bays[1] - s.bays[0] : s.len;
  const flat = (t: number, y0: number, y1: number, w: number, out: number, colour: string): void => { put(k.add(new THREE.PlaneGeometry(w, y1 - y0), colour), t, (y0 + y1) / 2, out); };
  for (const [i, t] of s.bays.entries()) {
    flat(t, 0.5, Y.shop, BAY.shop, 0.06, LIT_SHOP);
    const h = Y.arch - Y.window;
    if (near) put(k.add(arch(wide + 0.55, h + 0.28, (wide + 0.55) / 2, 4), trim), t, Y.window, 0.05);
    put(k.add(arch(wide, h, wide / 2, near ? 5 : 2), i % 2 ? glass : LIT_HALL), t, Y.window, 0.1);
    if (!near) continue;
    for (const e of [-1, 1]) { flat(t + e * 0.62, Y.window, Y.arch - 0.3, 0.12, 0.13, wood); flat(t + e * 0.55, 0.5, Y.shop, 0.1, 0.1, bronze); }
    flat(t, 12.1, 12.6, wide, 0.14, wood); flat(t, 5.3, 5.5, BAY.shop, 0.1, bronze);
    flat(t, 16.75, 17.45, 1.7, 0.12, stucco);
    // kruhové medailony mezi okny
    if (n > 1) put(k.add(new THREE.CircleGeometry(0.62, 8), stucco), t + step / 2 - (t === s.bays[n - 1] ? step : 0), 16.6, 0.1);
    if (n > 1) for (const e of [-1, 1]) { const m = k.add(new THREE.BoxGeometry(0.34, 1.3, 1), rustic); put(m, t + step / 2 + e * 0.42 - (t === s.bays[n - 1] ? step : 0), 8.6, 0.5); }
  }
  // balkon s kovaným zábradlím přes celé křídlo
  const w = n > 1 ? step * n - 0.4 : wide + 1.6, c = s.len / 2, f = frame(s.a, s.b), P = (t: number, o: number): XZ => [s.a[0] + t * f.u + o * f.v, s.a[1] + t * f.v - o * f.u];
  balconyDeck(k, s, w);
  // článkovaná atika: pásky nad pilíři mezi poli zelených tašek
  if (near && s.kind === 'gala') for (let i = 0; i <= n; i++) {
    const t = s.bays[0] + (i - 0.5) * step, D = [[0.7, Y.parapet - 0.5], [0.72, 21.6], [0.85, 22.4], [1.35, 23.15], [2.15, 23.62]];
    quads(k, D.slice(1).map(([d, y], j) => { const [d0, y0] = D[j], a = P(t - 0.3, 0.05 - d0), e = P(t + 0.3, 0.05 - d0), q = P(t + 0.3, 0.05 - d), r = P(t - 0.3, 0.05 - d); return [...at3(a, y0), ...at3(r, y), ...at3(q, y), ...at3(e, y0)]; }), trim);
    put(k.add(new THREE.CircleGeometry(0.3, 6), gold), t, Y.parapet + 0.1, -0.28); if (i < n) for (const e of [0.25, 0.75]) flat(t + e * step, 20.2, 20.7, 0.9, -0.3, stucco);
  }
  if (s.kind === 'pavilion') { // horní okno a obloukový vikýř věžovitého nároží
    flat(c, 19.3, 22.6, wide * 0.8, 0.08, glass); if (near) for (const e of [-1, 1]) flat(c + e * wide * 0.52, 19, 22.9, 0.5, 0.12, trim);
    put(k.add(arch(wide + 0.9, 3, (wide + 0.9) / 2, near ? 6 : 3), trim), c, Y.pavilion, 0.1); put(k.add(arch(wide * 0.7, 1.7, wide * 0.35, near ? 5 : 2), glass), c, Y.pavilion + 0.1, 0.16);
    if (near) { const m = k.add(new THREE.BoxGeometry(2, 1.5, 0.9), trim); put(m, c, Y.pavilion + 3.2, -0.3); for (const e of [-1, 1]) figure(k, P(c + e * (wide / 2 + 1), 0.3), Y.cornice, 2.1); }
  }
}
function balconyDeck(k: TowerKit, s: Side, w: number): void {
  const b = balcony(s, w), near = !k.lod;
  skirt(k, b, Y.balcony - 0.35, b, Y.balcony, iron); lid(k, b, Y.balcony, iron); if (near) lid(k, b, Y.balcony - 0.35, stucco, true);
  if (near) {
    const rail = (y0: number, y1: number, colour: string): void => { for (const back of [0, 1]) quads(k, [0, 1, 2].map((i) => { const [p, q] = back ? [b[(i + 2) % 4], b[(i + 1) % 4]] : [b[(i + 1) % 4], b[(i + 2) % 4]]; return [...at3(q, y0), ...at3(p, y0), ...at3(p, y1), ...at3(q, y1)]; }).slice(0, 3), colour); };
    rail(Y.rail - 0.1, Y.rail, iron); rail(Y.balcony + 0.3, Y.balcony + 0.75, s.kind === 'street' ? pane : gold);
  }
}

function street(k: TowerKit, s: Side): void {
  const put = wallPut(s), plan = streetPlan(s);
  const panel = (t: number, y: number, w: number, h: number, d: number, color: string) =>
    put(k.add(new THREE.PlaneGeometry(w, h), color), t, y + h / 2, d);
  for (const [i, t] of s.bays.entries()) {
    for (const [row, [y, h]] of STREET_ROWS.entries()) {
      const w = row ? plan.width : plan.shop;
      if (!k.lod) panel(t, y - 0.14, w + 0.28, h + 0.28, 0.04, row ? trim : wood);
      panel(t, y, w, h, 0.08, !row ? LIT_SHOP : (i + row) % 4 ? glass : LIT_HALL);
      if (!k.lod) {
        panel(t, y, 0.09, h, 0.11, wood);
        panel(t, y + h * 0.77, w, 0.1, 0.12, wood);
      }
    }
    if (!k.lod && i) {
      const x = (t + s.bays[i - 1]) / 2;
      panel(x, 8.6, 0.32, 12.2, 0.07, trim);
      put(k.add(new THREE.CircleGeometry(0.33, 8), stucco), x, 17.55, 0.12);
    }
  }
  for (const y of [8.4, 17.45]) panel(s.len / 2, y, s.len, 0.22, 0.09, trim);
  for (const t of plan.gables) {
    put(k.add(arch(4.4, 4.2, 2.2, 6), trim), t, Y.court, 0.08);
    panel(t, 21.8, 1.8, 2.1, 0.14, glass);
    panel(t, 21.8, 0.12, 2.1, 0.18, wood);
  }
  if (plan.balconyWidth) {
    balconyDeck(k, s, plan.balconyWidth);
    for (const t of plan.supports) {
      put(k.add(new THREE.BoxGeometry(2 * plan.foot.halfWidth, 1.4, 0.55), rustic), t, Y.balcony - 1.05, 0.275);
      put(k.add(new THREE.BoxGeometry(0.46, 0.45, 1.28), trim), t, Y.balcony - 0.575, 0.64);
    }
  }
}

/** půdorys balkonu šířky w uprostřed strany */
function balcony(s: Side, w: number): XZ[] {
  const c = s.len / 2, f = frame(s.a, s.b), P = (t: number, o: number): XZ => [s.a[0] + t * f.u + o * f.v, s.a[1] + t * f.v - o * f.u];
  return [P(c - w / 2, 0), P(c + w / 2, 0), P(c + w / 2, BAY.balcony), P(c - w / 2, BAY.balcony)];
}
const at3 = (p: XZ, y: number): number[] => [p[0], y, p[1]];
const lid = (k: TowerKit, p: XZ[], y: number, colour: string, down = false): THREE.Mesh => k.add(new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, down ? z : -z)))).rotateX(down ? Math.PI / 2 : -Math.PI / 2).translate(0, y, 0), colour);
function figure(k: TowerKit, [x, z]: XZ, y: number, h: number): void { cone(k, x, z, y, y + h * 0.8, h * 0.22, h * 0.13, 5, bronze); cone(k, x, z, y + h * 0.78, y + h, h * 0.09, h * 0.05, 4, bronze); }

/** hladké boční a zadní strany: pět řad obdélných oken */
function plain(k: TowerKit, s: Side): void {
  const put = wallPut(s), list = k.lod ? s.bays.filter((_, i) => i % 2 === 0) : s.bays, wide = k.lod ? 2.6 : 1.45;
  for (const t of list) for (const [y, h] of PLAIN_ROWS) { if (!k.lod) put(k.add(new THREE.PlaneGeometry(wide + 0.4, h + 0.4), trim), t, y + h / 2, 0.04); put(k.add(new THREE.PlaneGeometry(wide, h), glass), t, y + h / 2, 0.08); }
}

/** vstup: pylony, prohnutá stěna, oblouk s mozaikou, balkon s dvěma žulovými sloupy */
function portal(k: TowerKit): void {
  const g = new THREE.Group(), start = k.group.children.length, near = !k.lod, { pylon, pylonW, recess, outer, inner } = PORTAL, low = -k.under, n = k.lod > 1 ? 6 : near ? 18 : 10;
  const block = (x: number, w: number, y0: number, y1: number, z0: number, z1: number, colour: string): THREE.Mesh => k.box(x, (z0 + z1) / 2, w, z1 - z0, y0, y1, colour);
  const flat = (x: number, y0: number, y1: number, w: number, z: number, colour: string): THREE.Mesh => k.add(new THREE.PlaneGeometry(w, y1 - y0).translate(x, (y0 + y1) / 2, z), colour);
  block(0, 2 * pylon, low, Y.portal + 0.6, -3, -recess, plaster);
  for (const e of [-1, 1]) { block(e * pylon, pylonW, low, Y.portal, -3, 0.35, plaster); block(e * pylon, pylonW + 0.7, Y.portal - 0.9, Y.portal, -3.2, 0.9, trim); }
  // oblouk: čelo, podhled a záda válce ke kopuli
  const arc = (r: number, y: number, z0: number, z1: number, colour: string, inward: boolean): void => { quads(k, Array.from({ length: n }, (_, i) => { const p = (a: number, z: number): number[] => [r * Math.cos(a), y + r * Math.sin(a), z], a = i / n * Math.PI, b = (i + 1) / n * Math.PI; return inward ? [...p(a, z0), ...p(b, z0), ...p(b, z1), ...p(a, z1)] : [...p(a, z1), ...p(b, z1), ...p(b, z0), ...p(a, z0)]; }), colour); };
  halfRing(k, inner, outer, 0.35, n, trim).position.y = Y.portal; arc(inner, Y.portal, -recess, 0.35, trim, true); arc(outer, Y.portal, -1.6, 0.35, trim, false); arc(outer - 0.5, Y.portal, -7.5, -1.6, SKIN.lead, false);
  if (near) halfRing(k, inner + 0.55, outer - 0.5, 0.4, n, gold).position.y = Y.portal;
  // mozaika: zlaté nebe, krajina, postavy
  k.add(new THREE.CircleGeometry(inner, n, 0, Math.PI).translate(0, Y.portal, -recess + 0.03), '#a99a78');
  if (near) for (const [i, [pts, colour]] of MOSAIC.entries()) k.add(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, Y.lunette, -recess + 0.06 + i * 0.03), colour);
  if (k.lod < 2) block(0, 4.9, 17, Y.lunette + 0.35, -recess, -recess + 0.35, trim);
  // znak na vrcholu oblouku a skupiny soch po stranách
  if (k.lod > 1) block(0, 2.2, 24.6, Y.crest, -0.9, 0.6, trim); else { block(0, 2.2, 24.4, 26.2, -0.9, 0.7, trim); block(0, 1.4, 26.2, Y.crest, -0.8, 0.5, trim); flat(0, 23.7, 25.4, 1.1, 0.75, gold); }
  for (const e of [-1, 1]) if (k.lod) cone(k, e * 6.7, -0.2, Y.portal, 24.2, 0.9, 0.2, 4, bronze); else for (const [x, z, h] of [[6.2, 0.1, 4.6], [7, -0.6, 3.2], [6.8, 0.5, 2.4]]) figure(k, [e * x, z], Y.portal, h);
  // sloupy, balkon a zábradlí
  const { balconyW: w, balconyD: d, column } = PORTAL, m = near ? 14 : k.lod > 1 ? 4 : 8, oval = (o: number): XZ[] => Array.from({ length: m + 1 }, (_, i): XZ => [(w + o) * Math.cos(i / m * Math.PI), (d + o) * Math.sin(i / m * Math.PI) - 0.2]);
  const edge = oval(0), band = (p: XZ[], y0: number, y1: number, colour: string, both = false): void => { quads(k, p.slice(1).map((q, i) => [...at3(p[i], y1), ...at3(q, y1), ...at3(q, y0), ...at3(p[i], y0)]), colour); if (both) quads(k, p.slice(1).map((q, i) => [...at3(p[i], y0), ...at3(q, y0), ...at3(q, y1), ...at3(p[i], y1)]), colour); };
  band(edge, Y.balcony - 1.1, Y.balcony, iron); lid(k, edge, Y.balcony, iron); if (k.lod < 2) lid(k, edge, Y.balcony - 1.1, bronze, true);
  if (near) { band(edge, Y.rail - 0.1, Y.rail, iron, true); band(edge, Y.balcony + 0.35, Y.balcony + 0.7, gold, true); for (let i = 0; i <= m; i += 2) cone(k, edge[i][0], edge[i][1], Y.balcony, Y.rail, 0.05, 0.05, 3, iron); }
  for (const e of [-1, 1]) { const x = e * column[0], z = column[1]; cone(k, x, z, low, Y.balcony - 0.6, 0.5, 0.44, near ? 10 : 6 - k.lod, granite); if (k.lod > 1) { cone(k, x, z + 0.3, Y.balcony, 13.9, 0.5, 0.5, 3, bronze); continue; } cone(k, x, z + 0.2, Y.balcony - 0.6, 12.4, 0.62, 0.4, near ? 7 : 4, bronze); const b = k.add(new THREE.IcosahedronGeometry(0.72, near ? 1 : 0), near ? LIT_GLOBE : bronze); b.position.set(x, 13.1, z + 0.2); }
  if (k.lod < 2) {
    // vstup se skleněnou markýzou a okna nad ním
    for (const x of [-3, 0, 3]) {
      if (!near) { flat(x, 0.1, 6.4, 2.5, -recess + 0.05, LIT_SHOP); continue; }
      // Stejné dělení jako v Ultra: plný spodek, dvě křídla a dvě řady nadsvětlíků.
      flat(x, 0.1, 6.4, 2.5, -recess + 0.05, wood);
      for (const e of [-1, 1]) {
        for (const [bottom, top] of [[0.8, 2.7], [2.86, 5], [5.16, 6.28]]) {
          flat(x + e * 0.575, bottom, top, 1.01, -recess + 0.08, LIT_SHOP);
        }
      }
    }
    k.add(arch(2.7, 5.2, 1.35, near ? 6 : 3).translate(0, Y.window, -recess + 0.06), LIT_HALL); for (const e of [-1, 1]) flat(e * 3, Y.window, 12.9, 1.5, -recess + 0.06, LIT_HALL);
    if (near) { for (const e of [-1, 1]) { k.add(new THREE.CircleGeometry(0.75, 10).translate(e * 3, 14.3, -recess + 0.06), stucco); k.add(new THREE.CircleGeometry(0.8, 8).translate(e * pylon, 17, 0.4), stucco); } screen(k); for (let i = -3; i <= 3; i++) if (i) flat(i * 1.05, 16.1, 16.9, 0.5, -recess + 0.06, i % 2 ? '#4a628a' : gold); }
  }
  g.add(...k.group.children.slice(start)); g.position.set(GATE.x, 0, GATE.z); g.rotation.y = GATE.yaw; k.group.add(g);
}
/** zástěna markýzy mezi žulovými sloupy v rovině z = 4,3: sklo v tmavě zeleném železném rámu napojeném na sloupy i balkon */
function screen(k: TowerKit): void {
  const z = PORTAL.column[1], bY = Y.balcony - 1.1; // z = 4,3, spodek balkonu y = 8,45
  const right: XZ[] = [[0, 6.25], [0.95, 6.0], [1.65, 5.35], [1.92, 4.35], [4.15, 4.35], [4.15, 6.65], [2.45, 7.65], [0, 7.65]];
  for (const [back, dz] of [[0, 0.02], [1, -0.02]] as const) for (const e of [-1, 1])
    k.add(new THREE.ShapeGeometry(new THREE.Shape(right.map(([x, y]) => new THREE.Vector2(e * x, y)))).rotateY(back * Math.PI).translate(0, 0, z + dz), '#86a096');
  // vodorovné rámy a napojení na oba žulové sloupy (x = ±4,3)
  k.box(0, z, 8.5, 0.16, bY - 0.1, bY + 0.08, iron);
  k.box(0, z, 8.4, 0.14, 6.22, 6.44, iron);
  for (const e of [-1, 1]) {
    k.box(e * 3.08, z, 2.38, 0.14, 4.28, 4.44, iron);
    k.box(e * 3.85, z, 0.56, 0.14, 4.28, bY + 0.06, iron);
    // hlavní svislé pilíře po stranách oblouku nahoru k balkonu a pod zástěnou zúžené visící konzoly (vchod zůstává volný)
    k.add(new THREE.CylinderGeometry(0.2, 0.04, 0.65, 6).translate(e * 2.05, 4.025, z), iron);
    k.box(e * 2.05, z, 0.42, 0.18, 4.3, bY + 0.06, iron);
    for (const [y0, y1, col] of [[4.65, 5.95, '#6e8c84'], [6.6, 7.45, '#6e8c84']] as const)
      for (const dz of [-0.1, 0.1]) k.add(new THREE.PlaneGeometry(0.24, y1 - y0).rotateY(dz < 0 ? Math.PI : 0).translate(e * 2.05, (y0 + y1) / 2, z + dz), col);
    for (const dz of [-0.1, 0.1]) {
      k.add(new THREE.CircleGeometry(0.14, 8).rotateY(dz < 0 ? Math.PI : 0).translate(e * 2.05, 7.82, z + dz), stucco);
      k.add(new THREE.PlaneGeometry(0.26, 0.12).rotateY(dz < 0 ? Math.PI : 0).translate(e * 2.05, 6.33, z + dz), gold);
    }
    // šikmá vzpěra od sloupu k hornímu nosníku balkonu
    k.add(new THREE.BoxGeometry(0.12, 2.25, 0.12).rotateZ(e * 0.45).translate(e * 3.35, 7.45, z), iron);
  }
  // železný lem oblouku nad vchodem (zepředu i zezadu)
  for (const [back, dz] of [[0, 0.04], [1, -0.04]] as const)
    k.add(new THREE.RingGeometry(1.86, 2.04, 12, 1, 0, Math.PI).rotateY(back * Math.PI).translate(0, 4.35, z + dz), iron);
  k.add(new THREE.CircleGeometry(0.22, 8).translate(0, 6.33, z + 0.09), bronze);
}
/** barevná skica mozaiky: krajina, jezdec, trůnící postava, strom a skupiny po stranách (m od středu a od paty) */
const MOSAIC: [XZ[], string][] = [
  [[[-4.25, -0.4], [4.25, -0.4], [4.1, 0.9], [2, 1.2], [0, 1.4], [-2.2, 1.1], [-4.1, 1.5]], '#5b6b48'], [[[-1.8, 1], [1, 1.1], [0.9, 1.7], [0.2, 1.5], [-0.4, 1.9], [-0.7, 1.5], [-1.7, 1.5]], '#7e7d8c'],
  [[[1.1, 2.7], [2.5, 1.9], [3.8, 1.4], [3.4, 3], [2.4, 3.9], [1.2, 3.5]], '#4c6b45'], [[[-3.7, 0.7], [-2, 0.8], [-1.8, 1.8], [-2.5, 2], [-3.5, 1.7]], '#8f9aa6'], [[[-3.1, 1.6], [-2.6, 1.6], [-2.6, 2.7], [-3, 2.7]], '#3f3b4e'],
  [[[-0.1, -0.1], [1.3, -0.1], [1, 1.5], [0.7, 2.1], [0.3, 2.1], [0, 1.4]], '#8c3a30'], [[[1.3, 0.2], [1.8, 0.2], [1.8, 1.9], [1.5, 2.1], [1.3, 1.8]], '#d3a784'], [[[-2.7, -0.2], [-0.9, -0.2], [-1.1, 0.7], [-1.9, 1.2], [-2.4, 0.8]], '#b98363'], [[[2.2, -0.1], [3.7, -0.1], [3.4, 0.9], [2.7, 1.3], [2.3, 0.9]], '#7b5c56'],
];

/** kopule: buben s dvěma řadami okének, žebra, zasklená pole a stupňovitá lucerna */
function dome(k: TowerKit): void {
  const { x, z, ribs, drum, rings, cap } = DOME, n = k.lod > 1 ? 8 : ribs * (k.lod ? 1 : 2);
  const loft = (list: [number, number][], sides: number, colour: string): void => { for (let i = 1; i < list.length; i++) cone(k, x, z, list[i - 1][1], list[i][1], list[i - 1][0], list[i][0], sides, colour); };
  cone(k, x, z, Y.drum, Y.dome - 0.4, drum, drum, n, verdigris); cone(k, x, z, Y.dome - 0.4, Y.dome, drum, rings[0][0], n, verdigris);
  const main = k.lod > 1 ? [rings[0], rings[2], rings[4], cap[1]] : k.lod ? [rings[0], rings[2], rings[3], rings[4], rings[5]] : rings; loft(main, n, verdigris);
  loft(k.lod > 1 ? [cap[1], [0.1, 38], cap[7]] : k.lod ? [cap[0], cap[1], cap[3], cap[5], cap[7]] : cap, k.lod > 1 ? 4 : 8, verdigris);
  if (k.lod > 1) return;
  const P = (a: number, [r, y]: [number, number], o: number): number[] => [x + (r + o) * Math.sin(a), y, z + (r + o) * Math.cos(a)];
  for (let i = 0; i < ribs; i++) {
    const a = GATE.yaw + i / ribs * Math.PI * 2, da = Math.PI / ribs, w = 0.1, list = k.lod ? [rings[1], rings[3]] : rings.slice(1, 5);
    // zasklené pole mezi žebry
    quads(k, list.slice(1).map((r, j) => { const s = j + 1 < list.length - 1 || k.lod ? 0.6 : 0.5; return [...P(a + da - da * 0.62, list[j], 0.09), ...P(a + da + da * 0.62, list[j], 0.09), ...P(a + da + da * s, r, 0.09), ...P(a + da - da * s, r, 0.09)]; }), pane);
    if (k.lod) continue;
    quads(k, rings.slice(1).map((r, j) => [...P(a - w, rings[j], 0.2), ...P(a + w, rings[j], 0.2), ...P(a + w, r, 0.2), ...P(a - w, r, 0.2)]), rib);
    for (const [y0, y1] of [[24.2, 25.6], [26.3, 27.7]]) quads(k, [[...P(a + da * 0.35, [drum, y0], 0.08), ...P(a + da * 1.65, [drum, y0], 0.08), ...P(a + da * 1.65, [drum, y1], 0.08), ...P(a + da * 0.35, [drum, y1], 0.08)]], pane);
    const q = P(a, [3.55, 33.6], 0.1); cone(k, q[0], q[2], 33.4, 34.5, 0.32, 0.22, 4, verdigris);
  }
}

/** kolize, stejné ve všech úrovních: obvod, kulaté nároží, dva sloupy a pylony; pod balkonem se projde ke dveřím */
function solids(k: TowerKit): void {
  const ring = PLAN.flatMap((p, i) => (i === 5 || i === 6 ? gate(i === 5 ? PORTAL.pylon - 0.9 : -PORTAL.pylon + 0.9, -PORTAL.recess) : p));
  k.wall(ring, Y.cornice);
  k.wall(Array.from({ length: 10 }, (_, i) => [TOWER.x + TOWER.r * Math.cos(i * Math.PI / 5), TOWER.z + TOWER.r * Math.sin(i * Math.PI / 5)]).flat(), Y.plain);
  for (const e of [-1, 1]) {
    k.wall([gate(e * PORTAL.pylon - 0.9, -1.5), gate(e * PORTAL.pylon + 0.9, -1.5), gate(e * PORTAL.pylon + 0.9, 0.35), gate(e * PORTAL.pylon - 0.9, 0.35)].flat(), Y.portal);
    k.wall(Array.from({ length: 8 }, (_, i) => gate(e * PORTAL.column[0] + 0.5 * Math.cos(i * Math.PI / 4), PORTAL.column[1] + 0.5 * Math.sin(i * Math.PI / 4))).flat(), Y.balcony - 0.6);
  }
}

export function municipalHouse(k: TowerKit): void {
  solids(k);
  const low = -k.under, bySkin = new Map<Skin, { quad: number[][]; tri: number[][] }>();
  const side = (list: Side[], d: number, y0: number, y1: number, colour: string): void => { quads(k, list.map((s) => { const f = frame(s.a, s.b), P = (t: number, y: number): number[] => [s.a[0] + t * f.u + d * f.v, y, s.a[1] + t * f.v - d * f.u]; return [...P(s.len + d, y0), ...P(-d, y0), ...P(-d, y1), ...P(s.len + d, y1)]; }), colour); };
  const rich = SIDES.filter((s) => s.kind === 'gala' || s.kind === 'pavilion' || s.kind === 'return'), rear = SIDES.filter((s) => s.kind === 'plain');
  const streets = SIDES.filter(s => s.kind === 'street');
  side(streets, 0, low, Y.court, plaster);
  side(rich, 0, low, Y.cornice, plaster); side(rear, 0, low, Y.court, plaster); side([{ ...SIDES[0], a: PLAN[11], b: PLAN[0], len: 9.83 }], 0, low, Y.court, plaster);
  for (const s of SIDES) if (s.kind === 'pavilion') side([s], 0, Y.cornice, Y.pavilion, plaster);
  // hlavní římsa: podhled, líc a horní plocha
  const cornice = (list: Side[], y0: number, y1: number, d: number): void => { for (const s of list) { const p = outset([s.a, s.b, [s.b[0] - (s.b[1] - s.a[1]) * 0.1, s.b[1] + (s.b[0] - s.a[0]) * 0.1], [s.a[0] - (s.b[1] - s.a[1]) * 0.1, s.a[1] + (s.b[0] - s.a[0]) * 0.1]], d); quads(k, [[...at3(s.b, y0), ...at3(s.a, y0), ...at3(p[0], y1), ...at3(p[1], y1)], [...at3(p[1], y1), ...at3(p[0], y1), ...at3(back(s, 0), y1 + 0.05), ...at3(back(s, s.len), y1 + 0.05)]], trim); } };
  const back = (s: Side, t: number): XZ => { const f = frame(s.a, s.b); return [s.a[0] + t * f.u - 0.45 * f.v, s.a[1] + t * f.v + 0.45 * f.u]; };
  cornice(streets, Y.court - 0.55, Y.court, 0.6);
  cornice(rich, Y.frieze, Y.cornice, 0.75); cornice(rear, Y.plain - 0.5, Y.plain, 0.5);
  if (k.lod < 2) { cornice(SIDES.filter((s) => s.kind === 'pavilion'), Y.pavilion - 0.6, Y.pavilion, 0.6); }
  // střechy ze společného předpisu, po površích
  for (const { skin, p } of roofs(k.lod)) {
    let b = bySkin.get(skin); if (!b) bySkin.set(skin, (b = { quad: [], tri: [] }));
    if (p.length === 4) b.quad.push(p.flat()); else for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(flatFace(p), [])) b.tri.push([p[i], p[j], p[l]].flat());
  }
  for (const [skin, { quad, tri }] of bySkin) { if (quad.length) quads(k, quad, SKIN[skin]); if (tri.length) { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3)); g.computeVertexNormals(); k.add(g, SKIN[skin]); } }
  if (k.lod > 1) for (const s of SIDES) if (s.kind === 'gala') { const b = balcony(s, s.len - 1); skirt(k, b, Y.balcony - 0.35, b, Y.balcony, iron); }
  if (k.lod < 2) for (const s of SIDES) { if (s.kind === 'gala' || s.kind === 'pavilion') gala(k, s); else if (s.kind === 'street') street(k, s); else if (s.kind === 'plain') plain(k, s); }
  portal(k); dome(k);
  if (!k.lod) for (const [x, z] of [[33.4, -34.7], [38.3, -34.6]]) cone(k, x, z, 28.2, 31.4, 0.16, 0, 4, gold);
  if (!k.lod) quads(k, [[33.4, 28.2, -34.6, 38.3, 28.2, -34.5, 38.3, 29.3, -34.5, 33.4, 29.3, -34.6], [38.3, 28.2, -34.5, 33.4, 28.2, -34.6, 33.4, 29.3, -34.6, 38.3, 29.3, -34.5]], gold);
}
/** průmět mnohoúhelníku do roviny kolmé na jeho největší složku normály (pro rozklad na trojúhelníky) */
export function flatFace(p: readonly (readonly [number, number, number])[]): THREE.Vector2[] {
  const n = [0, 0, 0]; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); });
  const m = n.map(Math.abs), ax = m[0] > m[1] && m[0] > m[2] ? 0 : m[1] > m[2] ? 1 : 2, s = n[ax] < 0 ? -1 : 1, [i, j] = [[1, 2], [2, 0], [0, 1]][ax];
  return p.map((q) => new THREE.Vector2(q[i] * s, q[j]));
}
