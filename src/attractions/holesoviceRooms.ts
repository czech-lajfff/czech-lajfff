// Vnitřky v Holešovicích (#1123): hala 22 Pražské tržnice se stánky a výstavní sál centra současného umění.
// Hala je zkrácený výřez skutečné třílodní haly se střešním světlíkem. Výstava je vlastní: půdorysy a model
// z dat OSM a jednoduché hmoty domů, žádné skutečné dílo ani architektura budovy. Podlahu a stěny, stánky a zboží
// kreslí oddělené pojmenované sítě, aby je podrobná podoba v Ultra mohla nahradit.
import * as THREE from 'three';
import { canUseOpenInterior } from '../activities/openingDoors';
import { formatKc, mulberry32 } from '../core/util';
import type { TileData } from '../data/types';
import { toLocal } from '../geo/proj';
import { t } from '../i18n';
import type { BuiltInterior } from '../interiors/Interiors';
import type { CastSpot, InteriorCast } from '../interiors/interiorPeople';
import type { Attractions } from './Attractions';
import { mergeParts, part, vcMaterial } from './common';
import { clipRing, HALL, marketColumns, marketStalls, PLANS, PLAN_HALF, stallGoods, STALL_W, type Stall, type StallKind } from './holesovice';
import { Kit } from './interiorKit';

const UP = Math.PI / 2;

/** síla denního světla (0–1) z výšky slunce a oblačnosti */
const daylight = (cloud: number, elevation: number): number =>
  Math.max(0, Math.min(1, Math.sin(elevation) * 3 + 0.15)) * (1 - cloud * 0.45);

/** barva plátna nad stánkem podle druhu zboží */
const CANVAS: Record<StallKind, string> = {
  vegetables: '#4d7a45', fruit: '#a8483a', bakery: '#c79a55', cheese: '#d9c98a', honey: '#c98a2b', flowers: '#8a5a86', snacks: '#5b6670',
};

export function buildMarketHall(a: Attractions, exit: () => void): BuiltInterior {
  const { ctx } = a, { hw, hl, eaves, ridge, lantern } = HALL;
  const month = a.day.m;
  const k = new Kit({ x0: -hw, z0: -hl, x1: hw, z1: hl }, '#c9d6de');
  const steel = '#4a5a5c', brick = '#a4583c', plaster = '#e6dcc6', wood = '#8a6440';
  const roofY = (x: number) => eaves + (hw - Math.abs(x)) * (ridge - 1 - eaves) / (hw - lantern);

  // podlaha s odtokovým žlabem v obou uličkách, sokl a cihelné lizény mezi okny
  k.box(2 * hw, 0.1, 2 * hl, [0, -0.05, 0], '#a7a49c');
  for (const x of [-5, 5]) k.box(0.3, 0.012, 2 * hl - 4, [x, 0.004, 0], '#6d6c68');
  const glass: THREE.BufferGeometry[] = [];
  const pane = (w: number, h: number, d: number, pos: [number, number, number], rotZ = 0) =>
    glass.push(part(new THREE.BoxGeometry(w, h, d), { color: '#ffffff', pos, rot: [0, 0, rotZ] }));
  for (const s of [-1, 1]) {
    k.box(0.2, eaves, 2 * hl, [s * (hw + 0.1), eaves / 2, 0], plaster);
    k.box(0.12, 1.1, 2 * hl, [s * (hw - 0.02), 0.55, 0], brick);
    for (let z = -hl + 1; z <= hl; z += 5) k.box(0.24, eaves, 0.7, [s * (hw - 0.06), eaves / 2, z], brick);
    for (let z = -hl + 3.5; z < hl - 1; z += 5) {
      pane(0.06, 1.5, 2.6, [s * (hw - 0.05), 3.9, z]);
      for (const dz of [-0.65, 0, 0.65]) k.box(0.08, 1.5, 0.05, [s * (hw - 0.08), 3.9, z + dz], steel);
      k.box(0.08, 0.05, 2.6, [s * (hw - 0.08), 3.9, z], steel);
    }
    // střešní rovina od okapu k světlíku a jeho svislé zasklení
    const run = hw - lantern, rise = ridge - 1 - eaves, len = Math.hypot(run, rise);
    k.geo(new THREE.BoxGeometry(len, 0.12, 2 * hl), [s * (hw + lantern) / 2, (eaves + ridge - 1) / 2 + 0.08, 0], '#d3c4a4', [0, 0, -s * Math.atan2(rise, run)]);
    pane(0.05, 0.9, 2 * hl, [s * lantern, ridge - 0.55, 0]);
    // štíty
    const gable = new THREE.Shape([[-hw, 0], [hw, 0], [hw, eaves], [lantern, ridge - 1], [lantern, ridge], [-lantern, ridge], [-lantern, ridge - 1], [-hw, eaves]].map(([x, y]) => new THREE.Vector2(x, y)));
    k.geo(new THREE.ShapeGeometry(gable), [0, 0, s * hl], plaster, [0, s > 0 ? Math.PI : 0, 0]);
    k.box(2 * hw, 1.1, 0.1, [0, 0.55, s * (hl - 0.05)], brick);
    for (const x of [-7, 0, 7]) if (x || s < 0) {
      pane(2.4, 2, 0.06, [x, 3.9, s * (hl - 0.05)]);
      for (const dx of [-0.6, 0, 0.6]) k.box(0.05, 2, 0.08, [x + dx, 3.9, s * (hl - 0.09)], steel);
    }
  }
  k.box(2 * lantern + 0.4, 0.12, 2 * hl, [0, ridge, 0], '#d3c4a4');
  // ocelové vazníky, sloupy a táhla
  for (let z = -hl + 1; z <= hl; z += 5) {
    k.box(2 * hw, 0.1, 0.1, [0, eaves, z], steel);
    for (const s of [-1, 1]) {
      const run = hw - lantern, rise = ridge - 1 - eaves;
      k.geo(new THREE.BoxGeometry(Math.hypot(run, rise), 0.18, 0.12), [s * (hw + lantern) / 2, (eaves + ridge - 1) / 2 - 0.08, z], steel, [0, 0, -s * Math.atan2(rise, run)]);
      k.box(0.08, ridge - 1 - eaves, 0.08, [s * lantern, (eaves + ridge - 1) / 2, z], steel);
    }
  }
  for (const c of marketColumns()) {
    const h = roofY(c.x);
    k.geo(new THREE.CylinderGeometry(0.09, 0.11, h, 8), [c.x, h / 2, c.z], steel);
    k.box(0.34, 0.24, 0.34, [c.x, 0.12, c.z], '#7e7b74', true);
  }

  // stánky v samostatné síti, zboží instancemi jedné kuličky (jeden draw call)
  const stallKit = new Kit(k.room);
  const goods: { pos: THREE.Vector3; scale: THREE.Vector3; color: string }[] = [];
  const rnd = mulberry32(2200 + month);
  const stalls = marketStalls();
  for (const s of stalls) dressStall(stallKit, s, month, goods, rnd, wood);
  // Řady jsou pro chůzi souvislé: za pult se nechodí. Prostřední řady rozděluje příčná ulička.
  for (const [z0, z1] of [[-22.2, -2.8], [2.8, 17.2]]) {
    k.solid(-2.6, z0, 2.6, z1);
    k.solid(-hw, z0, -7.5, z1);
    k.solid(7.5, z0, hw, z1);
  }

  for (const s of stalls) {
    k.spot(s.x + s.face * 1.6, s.z, () => t(`market.stall.${s.kind}`), () => {
      if (!canUseOpenInterior(ctx, a.deps.interiors, k.scene)) return;
      ctx.hud.dialog(t(`market.stall.${s.kind}`), `<p>${t(`market.offer.${s.kind}`)}</p>`, stallGoods(s.kind, a.day.m).map(item => ({
        label: t('interior.item', { label: t(item.key), price: formatKc(item.price) }),
        action: () => {
          if (!canUseOpenInterior(ctx, a.deps.interiors, k.scene)) return;
          const label = t(item.key);
          if (!ctx.economy.spend(item.price, label)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
          ctx.audio.coin();
          ctx.hud.notify(t('interior.bought', { label, price: formatKc(item.price) }), 'good');
          a.deps.interiors.onBuy?.(item.key);
        },
      })));
    });
  }
  // informační tabule a východ
  k.box(1.7, 1.2, 0.08, [-3.2, 1.6, hl - 0.12], '#34423d');
  k.box(1.5, 1, 0.02, [-3.2, 1.6, hl - 0.17], '#e9e2cf');
  k.spot(-3.2, hl - 1.2, 'market.board', () => ctx.hud.dialog(t('market.name'), `<p>${t('market.history')}</p>`, []));
  k.box(2.6, 2.7, 0.14, [0, 1.35, hl - 0.05], steel);
  k.box(2.3, 2.5, 0.16, [0, 1.25, hl - 0.07], '#9db4bb');
  k.spot(0, hl - 1, 'ix.leave', exit);

  const built = k.finish({ x: 0, z: hl - 2.2 });
  built.scene.children[0].name = 'market:hall';
  const furniture = stallKit.finish({ x: 0, z: 0 }).scene.children[0];
  furniture.name = 'market:stalls';
  built.scene.add(furniture, goodsMesh(goods));
  const glassMat = new THREE.MeshBasicMaterial({ color: '#dbe9f2' });
  const panes = new THREE.Mesh(mergeParts(glass), glassMat);
  panes.name = 'market:glass';
  const hemi = new THREE.HemisphereLight('#eef4f8', '#a08c72', 1.5);
  built.scene.add(panes, hemi);
  for (const z of [-17, 0, 17]) {
    const lamp = new THREE.PointLight('#ffe9c4', 26, 26, 1.5);
    lamp.position.set(0, eaves - 0.4, z);
    built.scene.add(lamp);
  }
  built.updateLight = (cloud, elevation) => {
    const d = daylight(cloud, elevation);
    hemi.intensity = 0.7 + 1.1 * d;
    glassMat.color.setRGB(0.04 + 0.86 * d, 0.06 + 0.88 * d, 0.1 + 0.86 * d);
  };
  built.updateLight(0, (ctx.time.hours - 6) * Math.PI / 12);
  built.cast = marketCast(stalls);
  return built;
}

function dressStall(k: Kit, s: Stall, month: number, goods: { pos: THREE.Vector3; scale: THREE.Vector3; color: string }[], rnd: () => number, wood: string): void {
  const items = stallGoods(s.kind, month), color = CANVAS[s.kind], back = -s.face;
  k.box(1.3, 0.78, STALL_W, [s.x, 0.39, s.z], wood);
  k.box(1.42, 0.05, STALL_W + 0.1, [s.x, 0.8, s.z], '#b99467');
  // plátno na čtyřech tyčích s lemem v barvě stánku
  for (const dz of [-1, 1]) for (const dx of [-0.6, 0.6]) k.box(0.05, 2.5, 0.05, [s.x + dx, 1.25, s.z + dz * (STALL_W / 2 - 0.05)], '#5b6063');
  k.geo(new THREE.BoxGeometry(1.7, 0.04, STALL_W + 0.2), [s.x + s.face * 0.1, 2.52, s.z], color, [0, 0, -s.face * 0.14]);
  k.box(0.03, 0.26, STALL_W + 0.2, [s.x + s.face * 0.94, 2.3, s.z], color);
  if (s.wall) {
    // regál u stěny s přepravkami
    for (const y of [0.4, 1.1, 1.8]) k.box(0.45, 0.04, STALL_W - 0.4, [s.x + back * 2.4, y, s.z], wood);
    for (let i = 0; i < 6; i++) k.box(0.36, 0.26, 0.5, [s.x + back * 2.4, (i % 2 ? 0.55 : 1.25), s.z - 1.4 + i * 0.56], i % 3 ? '#a77f4f' : '#5f7f5a');
  }
  const cols = 5, pitch = STALL_W / cols;
  for (let c = 0; c < cols; c++) for (let r = 0; r < 2; r++) {
    const item = items[c % items.length];
    const z = s.z - STALL_W / 2 + pitch * (c + 0.5), x = s.x + s.face * (r ? 0.32 : -0.32), y = r ? 0.84 : 0.98;
    const crate = s.kind === 'vegetables' || s.kind === 'fruit' || s.kind === 'bakery';
    if (crate) {
      k.box(0.58, y - 0.72, pitch - 0.08, [x, (y + 0.8) / 2 - 0.02, z], '#9d774a');
      const loaf = s.kind === 'bakery', n = loaf ? 4 : 12;
      for (let i = 0; i < n; i++) {
        const u = loaf ? (i % 2 - 0.5) * 0.28 : (i % 3 - 1) * 0.17, v = loaf ? (Math.floor(i / 2) - 0.5) * 0.36 : (Math.floor(i / 3) - 1.5) * 0.16;
        const size = loaf ? 0.13 : 0.075 + rnd() * 0.012;
        goods.push({ pos: new THREE.Vector3(x + u + (rnd() - 0.5) * 0.03, y + 0.06, z + v + (rnd() - 0.5) * 0.03),
          scale: loaf ? new THREE.Vector3(size, size * 0.62, size * 1.25) : new THREE.Vector3(size, size, size), color: item.color });
      }
    } else if (s.kind === 'cheese') {
      for (let i = 0; i < 2; i++) k.geo(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 12), [x, 0.88 + i * 0.09, z], item.color);
    } else if (s.kind === 'honey') {
      for (let i = 0; i < 6; i++) k.geo(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8), [x + (i % 2 - 0.5) * 0.2, 0.89, z + (Math.floor(i / 2) - 1) * 0.2], i % 2 ? '#dba23c' : item.color);
    } else if (s.kind === 'flowers') {
      k.geo(new THREE.CylinderGeometry(0.15, 0.11, 0.3, 10), [x, 0.97, z], '#5f7d86');
      k.geo(new THREE.ConeGeometry(0.2, 0.34, 8), [x, 1.2, z], '#54753f', [Math.PI, 0, 0]);
      for (let i = 0; i < 9; i++) {
        const q = i * 2.4, rad = 0.05 + (i % 3) * 0.06;
        goods.push({ pos: new THREE.Vector3(x + Math.cos(q) * rad, 1.4 + rnd() * 0.06, z + Math.sin(q) * rad), scale: new THREE.Vector3(0.05, 0.045, 0.05), color: ['#d5698c', '#f0d36a', '#f3f0ea'][(i + c) % 3] });
      }
    } else if (r) {
      k.geo(new THREE.CylinderGeometry(0.13, 0.12, 0.02, 12), [x, 0.84, z], '#eceae4');
      k.geo(new THREE.CapsuleGeometry(0.02, 0.14, 2, 6), [x, 0.87, z], '#8b4229', [UP, 0, 0]);
    } else k.geo(new THREE.CylinderGeometry(0.04, 0.03, 0.1, 10), [x, 0.88, z], '#f1efe9');
  }
}

function goodsMesh(goods: readonly { pos: THREE.Vector3; scale: THREE.Vector3; color: string }[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 }), goods.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  goods.forEach((g, i) => {
    mesh.setMatrixAt(i, m.compose(g.pos, q, g.scale));
    mesh.setColorAt(i, c.set(g.color).offsetHSL(0, 0, ((i * 37) % 11 - 5) * 0.008));
  });
  mesh.name = 'market:goods';
  mesh.computeBoundingSphere();
  return mesh;
}

/** Prodavači za pulty (střídavě po celé hale), nakupující u stánků a procházející smyčkami kolem prostřední řady. */
export function marketCast(stalls: readonly Stall[]): InteriorCast {
  const facing = (face: number) => face > 0 ? UP : -UP;
  const staff: CastSpot[] = stalls.map(s => ({ x: s.x - s.face * (s.wall ? 1.35 : 1.3), z: s.z, heading: facing(s.face) }));
  const stands: CastSpot[] = stalls.flatMap(s => [-1.1, 1].map(dz => ({ x: s.x + s.face * 1.25, z: s.z + dz, heading: facing(-s.face) })));
  const loop = (x: number, z0: number, z1: number) => [{ x: -x, z: z0 }, { x, z: z0 }, { x, z: z1 }, { x: -x, z: z1 }];
  return {
    kind: 'market', seats: [], stands,
    // 28 stánků, krok 5 projde celou halu a prvních deset prodavačů se nehromadí v jednom rohu
    staff: staff.map((_, i) => staff[(i * 5) % staff.length]),
    routes: [loop(4.6, -23.6, 0), loop(5.2, 0, 19), loop(4.9, -23.8, 19.6), loop(5.5, -23.2, 0.6).reverse(), loop(4.4, -0.6, 18.6).reverse(), loop(5.8, -24, 20).reverse()],
    uniform: 0x3f5a48,
  };
}

// ---------- výstavní sál ----------

export function buildArtCentre(a: Attractions, exit: () => void): BuiltInterior {
  const { ctx } = a, W = 16, L = 24, H = 5;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 }, '#e9e9e6');
  const white = '#f1f0ec', grey = '#8c8d8c';
  k.shell(H, grey, white, '#dcdcd8');
  for (const x of [-4.5, 0, 4.5]) k.geo(new THREE.BoxGeometry(0.5, 0.06, L - 5), [x, H - 0.04, 0], '#fffaf0', [0, 0, 0], undefined, true);
  for (const s of [-1, 1]) k.box(0.03, 0.12, L, [s * (W / 2 - 0.015), 0.06, 0], '#5d5e5e');

  const panel = 3.2;
  const frames = PLANS.map((plan, i) => ({ plan, s: i % 2 ? 1 : -1, z: i < 2 ? 4 : -4.5 }));
  for (const f of frames) {
    k.box(0.06, panel + 0.3, panel + 0.3, [f.s * (W / 2 - 0.04), 2.2, f.z], '#fbfaf6');
    k.box(0.03, 0.3, 0.45, [f.s * (W / 2 - 0.03), 1.3, f.z + 2.2], '#ffffff');
    k.spot(f.s * (W / 2 - 1.7), f.z, () => t(f.plan.key), () => ctx.hud.dialog(t(f.plan.key), `<p>${t('gallery.planInfo')}</p>`, []));
  }

  // stůl s modelem okolí tržnice
  const table = 2.8, tz = 0;
  k.box(table + 0.3, 0.9, table + 0.3, [0, 0.45, tz], '#e4e2dc', true);
  k.box(table, 0.02, table, [0, 0.91, tz], '#bdbab1');
  k.spot(0, tz + 2.4, 'gallery.model', () => ctx.hud.dialog(t('gallery.model'), `<p>${t('gallery.modelInfo')}</p>`, []));

  // tři domovní hmoty na soklech u čelní stěny
  const plinth = (x: number) => k.box(1.3, 0.8, 1.3, [x, 0.4, -9.6], white, true);
  for (const x of [-4.5, 0, 4.5]) plinth(x);
  const clay = '#c9a88c';
  k.box(1, 0.6, 1, [-4.5, 1.1, -9.6], clay);
  k.box(0.5, 0.62, 0.5, [-4.5, 1.1, -9.6], '#7c6250');
  k.geo(new THREE.CylinderGeometry(0.2, 0.2, 1.05, 6), [-4.1, 1.33, -9.2], clay);
  k.box(0.32, 1.5, 0.32, [0.12, 1.55, -9.6], '#9aa3a6');
  k.box(0.9, 0.3, 0.7, [0, 0.95, -9.6], '#9aa3a6');
  k.box(0.7, 0.42, 0.55, [4.5, 1.01, -9.6], '#d8d2c2');
  k.geo(new THREE.ConeGeometry(0.56, 0.34, 4), [4.5, 1.39, -9.6], '#8f5a44', [0, Math.PI / 4, 0], [1, 1, 0.82]);
  for (const [x, key] of [[-4.5, 'gallery.piece.block'], [0, 'gallery.piece.tower'], [4.5, 'gallery.piece.villa']] as const) {
    k.spot(x, -8, key, () => ctx.hud.dialog(t(key), `<p>${t(`${key}Info`)}</p>`, []));
  }
  for (const s of [-1, 1]) k.box(0.5, 0.45, 2.2, [s * 4.2, 0.225, tz], '#6d5a48', true);

  // pokladna a východ
  k.box(2.4, 1.05, 0.7, [5, 0.525, L / 2 - 2.6], '#3d4346', true);
  k.box(1.8, 2.5, 0.12, [0, 1.25, L / 2 - 0.05], '#3d4346');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  k.spot(5, L / 2 - 4, 'gallery.desk', () => ctx.hud.dialog(t('gallery.name'), `<p>${t('gallery.exhibition')}</p>`, []));

  const built = k.finish({ x: 0, z: L / 2 - 2.4 });
  built.scene.children[0].name = 'gallery:hall';
  built.scene.add(new THREE.HemisphereLight('#ffffff', '#b9b4aa', 1.7));
  for (const z of [-6, 6]) { const l = new THREE.PointLight('#fff6e6', 22, 22, 1.5); l.position.set(0, H - 0.6, z); built.scene.add(l); }
  built.cast = {
    kind: 'museum', uniform: 0x2b2e31, seats: [-1, 1].flatMap(s => [-0.6, 0.5].map(dz => ({ x: s * 4.2, z: tz + dz, heading: s * UP, top: 0.45 }))),
    staff: [{ x: 5, z: L / 2 - 1.6, heading: Math.PI }],
    stands: [
      ...frames.flatMap(f => [-0.8, 0.7].map(dz => ({ x: f.s * (W / 2 - 2.6), z: f.z + dz, heading: f.s * UP }))),
      { x: -2.2, z: tz, heading: UP }, { x: 2.2, z: tz + 0.6, heading: -UP }, { x: -4.4, z: -7.6, heading: Math.PI }, { x: 4.7, z: -7.7, heading: Math.PI },
    ],
    routes: [[{ x: -3, z: 7 }, { x: -3, z: -6 }, { x: 3, z: -6 }, { x: 3, z: 7 }]],
  };

  // Půdorysy se dokreslí po stažení dlaždic; na vstup do sálu data nečekají.
  let gone = false;
  built.dispose = () => { gone = true; };
  void Promise.allSettled(PLANS.map(p => a.ctx.world.loadTileDataAround(...toLocal(p.lat, p.lon), PLAN_HALF))).then(results => {
    if (gone) return;
    const parts: THREE.BufferGeometry[] = [];
    results.forEach((result, i) => {
      if (result.status !== 'fulfilled') return;
      const { plan, s, z } = frames[i];
      planParts(result.value, toLocal(plan.lat, plan.lon), panel / (2 * PLAN_HALF),
        (shape) => parts.push(part(new THREE.ShapeGeometry(shape), { color: '#26282a', pos: [s * (W / 2 - 0.08), 2.2, z], rot: [0, -s * UP, 0] })));
      if (plan.key !== 'gallery.plan.market') return;
      const scale = table / (2 * PLAN_HALF);
      planParts(result.value, toLocal(plan.lat, plan.lon), scale, (shape, h) =>
        parts.push(part(new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.012, h * scale), bevelEnabled: false }), { color: '#f3f0e8', pos: [0, 0.92, tz], rot: [-UP, 0, 0] })));
    });
    if (parts.length) {
      const mesh = new THREE.Mesh(mergeParts(parts), vcMaterial(0.85, { side: THREE.DoubleSide }));
      mesh.name = 'gallery:plans';
      built.scene.add(mesh);
    }
    if (results.some(r => r.status === 'rejected')) ctx.hud.notify(t('gallery.plansUnavailable'), 'bad', 8000);
  });
  return built;
}

/** Obrysy budov výřezu v měřítku panelu (x = východ, y = sever); každá budova jednou, i když leží na hraně dlaždic. */
export function planParts(tiles: readonly TileData[], [cx, cz]: readonly [number, number], scale: number, add: (shape: THREE.Shape, height: number) => void): void {
  const seen = new Set<number>();
  const points = (ring: ArrayLike<number>) => clipRing(ring, cx, cz, PLAN_HALF).map(([x, z]) => new THREE.Vector2(x * scale, -z * scale));
  for (const tile of tiles) for (const b of tile.buildings) {
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    const outline = points(b.p);
    if (!outline.length) continue;
    const shape = new THREE.Shape(outline);
    for (const hole of b.holes ?? []) { const p = points(hole); if (p.length) shape.holes.push(new THREE.Path(p)); }
    add(shape, b.h);
  }
}
