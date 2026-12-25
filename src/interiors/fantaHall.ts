import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';
import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import type { BuiltInterior, InteriorBuilder } from './Interiors';
import { FantaCollision } from './fantaCollision';
import {
  FANTA_CAFE, FANTA_COUNTER, FANTA_EXIT, FANTA_FRONT, FANTA_RIM, FANTA_SPAWN, FANTA_TABLES, FANTA_VIEW, FANTA_VOID,
  fantaCafeOpen, fantaDaylight, type HallPoint,
} from './fantaPlan';
import { roomMaterial } from './roomMaterials';

const plaster = '#d9af66', trim = '#f1d8a2', ochre = '#b4844e', pale = '#f5e1b5';
const brass = '#ac8250', red = '#aa5c42', teal = '#588f88', dark = '#344f4b', wood = '#573a2d';
const spring = 10.7, rise = 10.2;
const voidSteps = 48;
type XYZ = [number, number, number];

// Výplně oken a koule svítidel nejsou průhledné. Jediná druhá dávka, bez bodových světel a stínů.
const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
// Tmavší spodky tabulí a měkká záře nahoře, bez další textury nebo průchodu.
// Koule lamp zůstanou v téže dávce, ale nečtou gradient tabulí.
glow.onBeforeCompile = shader => {
  shader.vertexShader = 'attribute float surface; varying float windowShade;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nwindowShade = surface;');
  shader.fragmentShader = 'varying float windowShade;\n' + shader.fragmentShader
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= windowShade;');
};
glow.userData.shared = true;
const night = new THREE.Color('#73818d');
const day = new THREE.Color('#fff5df');

function geometry(scene: THREE.Scene) {
  const shell: THREE.BufferGeometry[] = [], panes: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: string, dst = shell, surface = 0) => {
    const piece = part(g, { color, extra: { surface: [surface] } });
    if (dst === panes) {
      const attr = piece.getAttribute('surface'), pos = piece.getAttribute('position');
      for (let i = 0; i < attr.count; i++) attr.setX(i, color === '#ffe4a8' ? 1 : .40 + .60 * Math.min(1, pos.getY(i) / 5.2));
    }
    dst.push(piece);
  };
  const quad = (a: XYZ, b: XYZ, c: XYZ, d: XYZ, color: string, surface = 0) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    g.computeVertexNormals();
    add(g, color, shell, surface);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, angle = 0) =>
    add(new THREE.BoxGeometry(w, h, d).rotateY(angle).translate(x, y, z), color);
  const cylinder = (r: number, h: number, x: number, y: number, z: number, color: string) =>
    add(new THREE.CylinderGeometry(r, r, h, 12).translate(x, y, z), color);
  const profile = (w: number, h: number, rise = w / 2) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w / 2, h);
    shape.absellipse(0, h, w / 2, rise, 0, Math.PI, false);
    shape.closePath();
    return shape;
  };

  // Galerii tvoří podlaha kolem eliptického otvoru do současné odbavovací haly.
  const floor = new THREE.Shape(FANTA_RIM.map(p => new THREE.Vector2(p.x, -p.z)));
  const v = FANTA_VOID;
  const edge = (i: number, y: number, outset = 0): XYZ => {
    const a = i * 2 * Math.PI / voidSteps;
    return [v.x + (v.rx + outset) * Math.cos(a), y, v.z + (v.rz + outset) * Math.sin(a)];
  };
  floor.holes.push(new THREE.Path(Array.from({ length: voidSteps }, (_, i) => {
    const [x, , z] = edge(i, 0);
    return new THREE.Vector2(x, -z);
  })));
  add(new THREE.ShapeGeometry(floor).rotateX(-Math.PI / 2), '#c1ab96', shell, 3);
  const well = new THREE.CircleGeometry(1, voidSteps).rotateX(-Math.PI / 2).scale(v.rx, 1, v.rz).translate(v.x, -4.8, v.z);
  add(well, '#675e54', shell, 3);
  for (let i = 0; i < voidSteps; i++) {
    quad(edge(i, 0), edge(i, -4.8), edge(i + 1, -4.8), edge(i + 1, 0), '#dfd1bd', 1);
    // Pásy teraca podél zábradlí, madlo a patka.
    for (const [inner, outer, color] of [[0, .28, '#e1d3bf'], [.28, .34, red], [.34, .58, '#b98872']] as const) {
      quad(edge(i, .006, outer), edge(i, .006, inner), edge(i + 1, .006, inner), edge(i + 1, .006, outer), color);
    }
    const [x, , z] = edge(i, 0, .09), [qx, , qz] = edge(i + 1, 0, .09);
    const len = Math.hypot(qx - x, qz - z), ang = Math.atan2(z - qz, qx - x);
    box(len + .025, .055, .085, (x + qx) / 2, 1.04, (z + qz) / 2, brass, ang);
    box(len + .012, .04, .045, (x + qx) / 2, .22, (z + qz) / 2, dark, ang);
    box(.045, 1.02, .045, x, .51, z, teal);
    box(.031, .77, .031, (x + qx) / 2, .63, (z + qz) / 2, teal);
  }

  for (let i = 0; i < FANTA_RIM.length - 1; i++) {
    const p = FANTA_RIM[i], q = FANTA_RIM[i + 1];
    const dome = (r: HallPoint, j: number): XYZ => {
      const a = (Math.PI / 2) * j / 12;
      return [r.x * Math.cos(a), spring + rise * Math.sin(a), FANTA_FRONT + (r.z - FANTA_FRONT) * Math.cos(a)];
    };
    quad([p.x, 0, p.z], [p.x, spring, p.z], [q.x, spring, q.z], [q.x, 0, q.z], plaster, 1);
    for (let j = 0; j < 12; j++) {
      const rib = { x: p.x * .965 + q.x * .035, z: p.z * .965 + q.z * .035 };
      quad(dome(p, j), dome(p, j + 1), dome(rib, j + 1), dome(rib, j), trim);
      const col = i % 2 ? '#cca05b' : '#d4a660';
      if (j === 1) {
        // Barevné tabulky mezi žebry, nikoli erby či figurální reliéf.
        const panel = (u: number) => ({ x: p.x + (q.x - p.x) * u, z: p.z + (q.z - p.z) * u });
        const p1 = panel(.35), p2 = panel(.65);
        quad(dome(rib, j), dome(rib, j + 1), dome(p1, j + 1), dome(p1, j), col, 1);
        quad(dome(p1, j), dome(p1, j + 1), dome(p2, j + 1), dome(p2, j), teal);
        quad(dome(p2, j), dome(p2, j + 1), dome(q, j + 1), dome(q, j), col, 1);
      } else {
        quad(dome(rib, j), dome(rib, j + 1), dome(q, j + 1), dome(q, j), col, 1);
      }
    }
  }

  // Lokální rovina okna s osou +u zleva doprava při pohledu zevnitř. Kladné odsazení jde do sálu.
  const bay = (a: HallPoint, b: HallPoint) => {
    const w = Math.hypot(b.x - a.x, b.z - a.z);
    const ang = Math.atan2(a.z - b.z, b.x - a.x);
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const at = (g: THREE.BufferGeometry, u: number, y: number, d: number, c: string, dst = shell) =>
      add(g.translate(u, y, d).rotateY(ang).translate(x, 0, z), c, dst);
    const bar = (u: number, y: number, bw: number, h: number, d: number, c: string, inset = .09) =>
      at(new THREE.BoxGeometry(bw, h, d), u, y, inset, c);
    const arch = (width: number, y: number, base: number, top: number, d: number, c: string, dst = shell) =>
      at(new THREE.ShapeGeometry(profile(width, base, top), 12), 0, y, d, c, dst);
    return { w, at, bar, arch };
  };
  for (let i = 1; i < FANTA_RIM.length; i++) {
    const { w, at, bar, arch } = bay(FANTA_RIM[i], FANTA_RIM[i - 1]);
    const ww = w * .81, r = ww / 2;
    const opening = (i === 3 || i === 9);
    const low = opening ? .09 : .85;
    arch(ww + .23, .05, 3.78, r + .12, .023, trim);
    arch(ww, .12, 3.65, r, .047, wood);
    arch(ww - .15, low, 3.73 - low, r - .075, .06, opening ? '#6d8692' : '#637784', panes);
    for (let j = -3; j <= 3; j++) {
      const u = j * ww / 8;
      const top = 3.73 + Math.sqrt((r - .075) ** 2 - u * u);
      bar(u, (top + low) / 2, j === 0 ? .105 : .044, top - low, .055, wood);
    }
    for (const y of [1.32, 2.67, 3.73]) bar(0, y, ww - .12, y === 2.67 ? .12 : .064, .06, wood);
    if (!opening) {
      bar(0, .48, ww - .12, .68, .14, dark);
      bar(0, .86, ww + .08, .15, .26, brass);
    }
    for (const [y, h, d, c] of [[.28, .56, .13, dark], [6.36, .12, .22, red], [6.51, .16, .37, trim],
      [7.05, .86, .10, ochre], [7.59, .25, .48, trim], [7.78, .09, .27, red], [10.7, .23, .43, trim]] as const) {
      bar(0, y, w + .035, h, d, c, d * .45);
    }
    for (let j = -2; j <= 2; j++) {
      bar(j * w / 5, 7.07, w * .151, .46, .10, teal);
      bar(j * w / 5, 7.49, .15, .15, .27, brass, .18);
    }
    bar(w * .47, 3.42, .20, 4.12, .23, red);
    bar(w * .47, 5.57, .38, .25, .31, pale);
    bar(w * .47, 1.26, .19, .23, .27, brass);
    at(new THREE.SphereGeometry(.13, 8, 5), w * .46, 3.2, .23, '#ffe4a8', panes);
    for (const u of [-.23, .10]) {
      bar(u * w, 9.16, w * .26, 2.23, .12, trim, .08);
      at(new THREE.PlaneGeometry(w * .224, 1.91), u * w, 9.16, .147, '#889a9d', panes);
      bar(u * w, 9.16, .047, 1.99, .08, wood, .162);
      bar(u * w, 9.58, w * .234, .073, .08, wood, .162);
    }
  }

  // Rovné západní průčelí: velká vitráž nad dveřmi, barevné tabulky místo figurálních motivů.
  const front = bay(FANTA_RIM[0], FANTA_RIM.at(-1)!);
  front.arch(front.w, 0, spring, rise, 0, plaster);
  front.arch(17.6, 5.35, 3.45, 8.8, .03, trim);
  front.arch(17, 5.62, 3.18, 8.5, .05, wood);
  front.arch(16.7, 5.74, 3.06, 8.36, .067, '#96b8c5', panes);
  const paneTop = (x: number) => 8.8 + 8.36 * Math.sqrt(1 - (x / 8.35) ** 2);
  for (let j = -7; j <= 7; j++) {
    const x = j * 1.05, top = paneTop(x);
    front.bar(x, (top + 5.74) / 2, j % 3 === 0 ? .12 : .055, top - 5.74, .065, wood);
  }
  for (const y of [6.55, 8.8, 10.75, 12.7, 14.72, 16.23]) {
    const half = 8.35 * Math.sqrt(1 - (Math.max(0, y - 8.8) / 8.36) ** 2);
    front.bar(0, y, 2 * half, .09, .055, dark);
    for (let j = -7; j < 7; j++) {
      const x = (j + .5) * 1.05;
      if (Math.abs(x) + .36 < half)
        front.at(new THREE.PlaneGeometry(.72, .31), x, y - .27, .075, ['#80ad9c', '#d2bc85', '#8494b3', '#b97264'][(j + 7) % 4], panes);
    }
  }
  for (const u of [-3.35, 0, 3.35]) {
    front.bar(u, 1.55, 2.95, 3.1, .22, trim);
    front.bar(u, 1.43, 2.62, 2.86, .14, wood, .17);
    for (const side of [-.65, .65]) {
      front.at(new THREE.PlaneGeometry(1.15, 1.35), u + side, 1.92, .246, '#738688', panes);
      front.bar(u + side * .15, 1.13, .08, .25, .08, brass, .27);
    }
  }
  front.bar(0, 3.56, 13, .19, .48, trim);
  front.bar(0, .24, 25, .48, .09, dark, .005);

  for (const { x, z } of FANTA_TABLES) {
    cylinder(.42, .066, x, .76, z, '#eee3d2');
    cylinder(.047, .73, x, .365, z, dark);
    cylinder(.26, .04, x, .02, z, dark);
    for (const d of [-1, 1]) {
      box(.42, .065, .4, x, .44, z + d * .75, wood);
      box(.42, .37, .052, x, .71, z + d * .94, wood);
      for (const dx of [-.16, .16]) for (const dz of [-.15, .15]) box(.048, .43, .048, x + dx, .22, z + d * .75 + dz, dark);
    }
  }
  const b = FANTA_COUNTER, bx = (b.x0 + b.x1) / 2, bz = (b.z0 + b.z1) / 2;
  box(1, 1.02, 3.6, bx, .51, bz, wood);
  box(1.10, .09, 3.7, bx, 1.04, bz, '#d6c6b1');
  box(.54, .38, .62, bx, 1.28, bz - .96, dark);
  box(.55, .28, 1.14, bx, 1.23, bz + .86, '#bbac96');

  const solid = new THREE.Mesh(mergeParts(shell), roomMaterial);
  solid.name = 'fanta-hall:room';
  const windows = new THREE.Mesh(mergeParts(panes), glow);
  windows.name = 'fanta-hall:windows';
  scene.add(solid, windows);
  return { solid, windows };
}

export function buildFantaHall(ctx: GameCtx, exit: Parameters<InteriorBuilder>[1]): BuiltInterior {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#28211d');
  const { solid, windows } = geometry(scene);
  const ambient = new THREE.HemisphereLight('#ffe3b4', '#d4b8a5');
  const daylight = new THREE.DirectionalLight('#e4efff');
  daylight.position.set(-5, 9, 12);
  scene.add(ambient, daylight);
  const updateLight = (cloud: number, elevation: number) => {
    const strength = fantaDaylight(elevation, cloud);
    ambient.intensity = .96 + .64 * strength;
    daylight.intensity = .12 + .92 * strength;
    windows.material.color.copy(night).lerp(day, strength);
  };
  updateLight(0, (ctx.time.hours - 6) * Math.PI / 12);
  return {
    ultra: { type: 'fanta', W: 25, D: 22, H: 21, seed: 1909, tables: [], furniture: solid, replaced: [windows, daylight], hemi: ambient },
    scene, collision: new FantaCollision(), spawn: FANTA_SPAWN, updateLight,
    spots: [
      { ...FANTA_EXIT, label: () => t('interior.leave'), action: () => { if (!ctx.outdoors) void exit(); } },
      { ...FANTA_VIEW, label: () => t('fanta.inspect'), action: () => ctx.hud.notify(t('fanta.info'), 'info', 6500) },
      {
        ...FANTA_CAFE, radius: 1.3,
        label: () => fantaCafeOpen(ctx.time.hours)
          ? t('fanta.order', { price: formatKc(59) }) : t('fanta.cafeClosed'),
        action: () => {
          if (ctx.outdoors) return;
          if (!fantaCafeOpen(ctx.time.hours)) { ctx.hud.notify(t('fanta.cafeClosed')); return; }
          const label = t('item.espresso');
          if (!ctx.economy.spend(59, label)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
          ctx.audio.coin();
          ctx.hud.notify(t('interior.bought', { label, price: formatKc(59) }), 'good');
        },
      },
    ],
  };
}
