// Vlastní kapesní interiéry atrakcí (systém Interiors.custom): Zlatá ulička, Národní technické muzeum,
// Strahovská knihovna (pohled do sálů z chodby jako ve skutečnosti), Národní památník na Vítkově, Trojský zámek,
// skleník Fata Morgana, Planetárium a Hydropolis. Statická geometrie je sloučená podle materiálu (barvy ve vrcholech).
import * as THREE from 'three';
import type { BuiltInterior } from '../interiors/Interiors';
import { Kit } from './interiorKit';
import { museumRoom } from './museumRooms';
import { buildMirrorMaze } from './MirrorMaze';
import type { Attractions } from './Attractions';
import { part, mergeParts } from './common';
import { buildObservatory } from './observatory';
import { mulberry32 } from '../core/util';
import { t, type TKey, type Params } from '../i18n';
import type { TileData } from '../data/types';
import { buildVitCathedral } from '../interiors/vitCathedral';
import { buildArtCentre, buildMarketHall } from './holesoviceRooms';
import { buildVitTower } from '../interiors/vitTower';

const lights = (scene: THREE.Scene, sky: string, ground: string, k: number, points: [number, number, number, number][] = [], color = '#fff2dd'): void => {
  scene.add(new THREE.HemisphereLight(sky, ground, k));
  for (const [x, y, z, i] of points) { const l = new THREE.PointLight(color, i, 30, 1.5); l.position.set(x, y, z); scene.add(l); }
};

export function registerInteriors(a: Attractions): void {
  const reg = a.deps.interiors.custom;
  const info = (key: TKey, params?: Params) => () => a.ctx.hud.notify(t(key, params), 'info', 7000);
  reg.set('zlata-ulicka', (_n, exit) => zlata(info, exit));
  reg.set('maze', (_n, exit) => buildMirrorMaze(a.ctx.player.avatar, info('maze.history'), exit));
  reg.set('observatory', (_n, exit) => buildObservatory(new Kit({ x0: -4, z0: -4, x1: 4, z1: 4 }), a, exit));
  for (const id of ['florenc', 'veletrzni'] as const) {
    reg.set(id, async (_name, exit) => {
      const kit = new Kit(id === 'florenc' ? { x0: -6, x1: 6, z0: -8, z1: 8 } : { x0: -3, x1: 3, z0: -4, z1: 4 });
      const read = info(id === 'florenc' ? 'museum.florencInfo' : 'museum.veletrzniInfo');
      let mapData: { tiles: TileData[]; water: typeof a.ctx.world.base.water } | undefined;
      if (id === 'florenc') {
        let tiles = a.ctx.world.tilesNear(-250, 0, 450).map(({ data }) => data);
        try { tiles = await a.ctx.world.loadTileDataAround(-250, 0, 450); }
        catch {
          if (!tiles.length) a.ctx.hud.notify(t('museum.mapUnavailable'), 'bad', 8000);
        }
        mapData = { tiles, water: a.ctx.world.base.water };
      }
      return museumRoom(kit, id, read, exit, mapData);
    });
  }
  reg.set('ntm', (_n, exit) => ntm(info, exit));
  reg.set('strahov', (_n, exit) => strahov(info, exit));
  reg.set('vitkov', (_n, exit) => vitkov(info, exit));
  reg.set('troja', (_n, exit) => troja(info, exit));
  reg.set('fatamorgana', (_n, exit) => fatamorgana(info, exit));
  reg.set('planetarium', (_n, exit) => planetarium(info, exit));
  reg.set('hydropolis', (_n, exit) => hydropolis(info, exit));
  reg.set('market-hall', (_n, exit) => buildMarketHall(a, exit));
  reg.set('art-centre', (_n, exit) => buildArtCentre(a, exit));
  reg.set('vit-cathedral', (name, exit) => buildVitCathedral(a.ctx, name, exit));
  reg.set('vit-tower', (name, exit) => buildVitTower(a.ctx, name, exit, () => {
    a.deps.places.showViewpoint(name, -1490.4, -345.2, 56, Math.PI * 16 / 180);
  }));
}

type Info = (key: TKey, params?: Params) => () => void;

/** Zlatá ulička: úzká ulička s barevnými domky v hradbách; čp. 22 = Kafka (1916–1917) */
function zlata(info: Info, exit: () => void): BuiltInterior {
  const L = 60, W = 7;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 }, '#9db7cf');
  k.box(W + 20, 0.1, L, [0, -0.05, 0], '#7b746a');
  // hradba za domky (sever = −x) a protější zeď s ochozem
  k.box(1.2, 12, L, [-W / 2 - 3.6, 6, 0], '#b8ab94');
  k.box(1.0, 5, L, [W / 2 + 0.5, 2.5, 0], '#c2b59c');
  const colors = ['#e8c547', '#6aa1c9', '#d97b5e', '#8fbf7a', '#e6a0b0', '#f2e3b3', '#b48ccf', '#e39b4a', '#7fc4bd', '#d8d0c0', '#c2554c', '#9fb2c8', '#f0d07a', '#a3c98b', '#d9a7c7', '#88a7d8'];
  const houses = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
  const notes: Record<number, TKey> = { 22: 'ix.zlata.22', 14: 'ix.zlata.14', 12: 'ix.zlata.12', 16: 'ix.zlata.16' };
  const step = (L - 6) / houses.length;
  houses.forEach((n, i) => {
    const z = -L / 2 + 3 + step * (i + 0.5), w = step - 0.15, h = 4.2 + ((n * 7) % 5) * 0.25;
    const c = colors[i % colors.length];
    k.box(3.0, h, w, [-W / 2 - 1.5, h / 2, z], c);
    k.geo(new THREE.ConeGeometry(Math.max(w, 3) * 0.75, 1.6, 4), [-W / 2 - 1.5, h + 0.8, z], '#7a3b2a', [0, Math.PI / 4, 0], [0.75, 1, w / Math.max(w, 3)]);
    k.box(0.08, 1.9, 0.9, [-W / 2 + 0.02, 0.95, z - w * 0.2], '#4a3020');
    k.box(0.06, 0.7, 0.7, [-W / 2 + 0.02, 2.3, z + w * 0.25], '#f7e9b0', false);
    k.box(0.05, 0.25, 0.4, [-W / 2 + 0.03, 2.9, z - w * 0.2], '#2a4a6a');
    k.box(1.2, 0.5, 0.5, [-W / 2 + 0.25, 0.25, z + w * 0.3], '#5a4030', true);
    k.spot(-W / 2 + 1.1, z - w * 0.2, () => t('ix.zlata.peek', { n }), notes[n] ? info(notes[n]) : info('ix.zlata.house', { n }));
  });
  k.spot(W / 2 - 1, -L / 2 + 3, 'ix.zlata.walk', info('ix.zlata.walkInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, L / 2 - 0.05], '#4a3020');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#e8f0ff', '#8a7a62', 1.6);
  const sun = new THREE.DirectionalLight('#fff4dc', 1.6);
  sun.position.set(10, 20, 6);
  k.scene.add(sun);
  return k.finish({ x: 0, z: L / 2 - 2 });
}

/** Národní technické muzeum: hala dopravy se skleněnou střechou, auta, lokomotiva, letadla pod stropem */
function ntm(info: Info, exit: () => void): BuiltInterior {
  const W = 34, L = 70, H = 16;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 });
  k.shell(H, '#bdb7ad', '#e7e1d6', '#dfe7ee');
  for (let z = -L / 2 + 5; z < L / 2; z += 10) for (const x of [-W / 2 + 4, W / 2 - 4]) k.box(0.5, H, 0.5, [x, H / 2, z], '#7c8790');
  for (let z = -L / 2 + 5; z < L / 2; z += 10) k.box(W, 0.4, 0.4, [0, H - 0.2, z], '#7c8790');
  // galerie po stranách
  for (const x of [-W / 2 + 2, W / 2 - 2]) k.box(4, 0.3, L, [x, 6, 0], '#9aa1a8');
  // auta (low-poly), každé s popiskem (ntm.cz a starší zdroje)
  const car = (x: number, z: number, c: string, long: number, tall: number, label: TKey, rot = 0) => {
    k.box(1.7, 0.7, long, [x, 0.6, z], c, true, rot);
    k.box(1.5, tall, long * 0.5, [x, 0.95 + tall / 2, z - long * 0.05], c, false, rot);
    for (const sx of [-0.85, 0.85]) for (const sz of [-long * 0.33, long * 0.33]) k.geo(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 10), [x + sx * Math.cos(rot) + sz * Math.sin(rot), 0.34, z - sx * Math.sin(rot) + sz * Math.cos(rot)], '#151515', [0, rot, Math.PI / 2]);
    k.spot(x + 2.2, z, () => t('ix.inspect', { name: t(label) }), info(label));
  };
  car(-8, -24, '#2c4a2c', 3.4, 0.9, 'ix.ntm.voiturette');
  car(-8, -14, '#1b1b1b', 5.2, 1.0, 'ix.ntm.tatra80');
  car(-8, -4, '#b9b9b9', 4.8, 0.85, 'ix.ntm.tatra87', 0.2);
  // motocykl Jawa 750 (1935)
  k.box(0.4, 0.5, 1.8, [-8, 0.6, 6], '#7a1010', true);
  for (const sz of [-0.7, 0.7]) k.geo(new THREE.CylinderGeometry(0.33, 0.33, 0.1, 12), [-8, 0.33, 6 + sz], '#151515', [0, 0, Math.PI / 2]);
  k.spot(-6, 6, 'ix.ntm.jawa', info('ix.ntm.jawaInfo'));
  // parní lokomotiva Kladno (1855) s tendrem na kolejích
  for (const x of [7.3, 8.7]) k.box(0.12, 0.12, 30, [x, 0.06, 4], '#555');
  k.box(2.2, 2.0, 7, [8, 1.6, 0], '#1f2a1f', true);
  k.geo(new THREE.CylinderGeometry(0.95, 0.95, 5.5, 14), [8, 2.4, 0.6], '#232d23', [Math.PI / 2, 0, 0]);
  k.geo(new THREE.CylinderGeometry(0.28, 0.4, 1.6, 10), [8, 3.9, 2.8], '#111');
  k.box(2.2, 2.6, 2.2, [8, 2.4, -3.6], '#3b2f24');
  for (const sz of [-2, 0, 2]) for (const sx of [-1.15, 1.15]) k.geo(new THREE.CylinderGeometry(0.7, 0.7, 0.15, 14), [8 + sx, 0.75, sz], '#7a1d12', [0, 0, Math.PI / 2]);
  k.box(2.0, 1.6, 4.5, [8, 1.4, 6.5], '#26302a', true);
  k.spot(5.5, 0, 'ix.ntm.kladno', info('ix.ntm.kladnoInfo'));
  // salonní vůz
  k.box(2.6, 3.0, 12, [8, 2.0, 18], '#5b1f24', true);
  k.spot(5.5, 18, 'ix.ntm.saloon', info('ix.ntm.saloonInfo'));
  // letadla pod stropem (Blériot XI, Spitfire)
  const plane = (x: number, y: number, z: number, span: number, len: number, c: string, rot: number) => {
    k.box(0.7, 0.7, len, [x, y, z], c, false, rot);
    k.box(span, 0.12, 1.6, [x, y + 0.1, z + len * 0.12], c, false, rot);
    k.box(span * 0.35, 0.08, 0.8, [x, y + 0.2, z - len * 0.42], c, false, rot);
    k.box(0.1, 0.9, 0.7, [x, y + 0.6, z - len * 0.42], c, false, rot);
    k.box(0.04, 2, 0.04, [x, y + 1.4, z], '#333');
  };
  plane(-4, 10, -18, 8.9, 7.6, '#d8c8a0', 0.3);
  plane(2, 11, 14, 11.2, 9.5, '#5f6b52', -0.4);
  k.spot(-2, -18, 'ix.ntm.bleriot', info('ix.ntm.bleriotInfo'));
  k.spot(2, 10, 'ix.ntm.spitfire', info('ix.ntm.spitfireInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, L / 2 - 0.05], '#4a3020');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#f4f8ff', '#8a8478', 1.9, [[0, H - 2, -15, 60], [0, H - 2, 15, 60]]);
  return k.finish({ x: 0, z: L / 2 - 2 }, 0.7);
}

/** Strahovská knihovna: chodba se dvěma vstupy, do sálů se nevstupuje (kvůli klimatu), pohled od zábradlí */
function strahov(info: Info, exit: () => void): BuiltInterior {
  const CL = 40, CW = 3.6, H = 4;
  // chodba po ose z, sály za provazem: Teologický (−x) a Filozofický (+x)
  const k = new Kit({ x0: -CW / 2, z0: -CL / 2, x1: CW / 2, z1: CL / 2 });
  k.box(CW, 0.1, CL, [0, -0.05, 0], '#8a6f52');
  k.box(CW, 0.1, CL, [0, H + 0.05, 0], '#efe6d2');
  k.box(CW, H, 0.2, [0, H / 2, -CL / 2 - 0.1], '#e9e0cc');
  k.box(CW, H, 0.2, [0, H / 2, CL / 2 + 0.1], '#e9e0cc');
  const wallWithDoor = (x: number, doorZ: number) => {
    const dw = 2.4;
    k.box(0.3, H, doorZ - dw / 2 + CL / 2, [x, H / 2, (-CL / 2 + doorZ - dw / 2) / 2], '#e9e0cc');
    k.box(0.3, H, CL / 2 - doorZ - dw / 2, [x, H / 2, (CL / 2 + doorZ + dw / 2) / 2], '#e9e0cc');
    k.box(0.3, 0.8, dw, [x, H - 0.4, doorZ], '#e9e0cc');
    // zábradlí s provazem ve dveřích
    k.box(0.1, 1.0, 0.1, [x + Math.sign(-x) * 0.3, 0.5, doorZ - 1.1], '#c9a640');
    k.box(0.1, 1.0, 0.1, [x + Math.sign(-x) * 0.3, 0.5, doorZ + 1.1], '#c9a640');
    k.box(0.06, 0.06, 2.2, [x + Math.sign(-x) * 0.3, 0.9, doorZ], '#8a1020');
  };
  wallWithDoor(-CW / 2 - 0.15, -8);
  wallWithDoor(CW / 2 + 0.15, 8);
  // sály vedou od dveří kolmo od chodby, návštěvník je vidí po celé délce (jako ve skutečnosti)
  // Teologický sál (1671–1674): valená klenba se štukem a freskami, skříně podél stěn, glóby
  const tW = 10, tL = 30, tH = 5, tz = -8, tx0 = -CW / 2 - 0.3;
  const tcx = tx0 - tL / 2;
  k.box(tL, 0.1, tW, [tcx, -0.05, tz], '#6b4f36');
  for (const sz of [-1, 1]) k.box(tL, tH, 0.3, [tcx, tH / 2, tz + sz * tW / 2], '#efe6d2');
  k.box(0.3, tH + tW / 2, tW, [tx0 - tL, (tH + tW / 2) / 2, tz], '#e9dcc0');
  k.geo(new THREE.CylinderGeometry(tW / 2, tW / 2, tL, 16, 1, true, 0, Math.PI), [tcx, tH, tz], '#f1ead8', [0, 0, Math.PI / 2]);
  for (let i = 0; i < 6; i++) k.geo(new THREE.CylinderGeometry(tW / 2 - 0.05, tW / 2 - 0.05, 2.2, 16, 1, true, 0, Math.PI), [tx0 - 3 - i * 5, tH, tz], i % 2 ? '#c9b07a' : '#9fb3c9', [0, 0, Math.PI / 2]);
  for (let x = tx0 - 2; x > tx0 - tL + 1; x -= 2.8) for (const sz of [-1, 1]) {
    k.box(2.6, 2.8, 1.0, [x, 1.4, tz + sz * (tW / 2 - 0.65)], '#4a2f1c');
    for (let r = 0; r < 4; r++) k.box(2.3, 0.42, 0.1, [x, 0.45 + r * 0.62, tz + sz * (tW / 2 - 1.17)], ['#7a2a1a', '#5a4a2a', '#2a3a5a', '#6a5a3a'][r]);
  }
  for (const x of [tx0 - 8, tx0 - 20]) { k.geo(new THREE.SphereGeometry(0.6, 12, 8), [x, 1.6, tz], '#c9b07a'); k.geo(new THREE.CylinderGeometry(0.1, 0.4, 1, 8), [x, 0.5, tz], '#4a2f1c'); }
  k.spot(-CW / 2 + 0.6, tz, 'ix.strahov.theo', info('ix.strahov.theoInfo'));
  // Filozofický sál (1783–1785): ořechové skříně přes dvě patra s galerií, strop F. A. Maulbertsche
  const fW = 10, fL = 30, fH = 14, fz = 8, fx0 = CW / 2 + 0.3;
  const fcx = fx0 + fL / 2;
  k.box(fL, 0.1, fW, [fcx, -0.05, fz], '#6b4f36');
  k.box(fL, 0.2, fW, [fcx, fH, fz], '#c7b28a');
  k.geo(new THREE.PlaneGeometry(fL - 2, fW - 1.5), [fcx, fH - 0.12, fz], '#8fa6c8', [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 5; i++) k.geo(new THREE.PlaneGeometry(4, 3), [fx0 + 4 + i * 5.5, fH - 0.14, fz + (i % 2 ? 1 : -1)], ['#d9b58a', '#c98a6a', '#e6d2a0', '#9a7ab0', '#d0a070'][i], [Math.PI / 2, 0, 0]);
  for (const sz of [-1, 1]) {
    k.box(fL, fH - 0.5, 1.2, [fcx, (fH - 0.5) / 2, fz + sz * (fW / 2 - 0.6)], '#5a3a22');
    for (let r = 0; r < 14; r++) k.box(fL - 1, 0.5, 0.1, [fcx, 0.6 + r * 0.9, fz + sz * (fW / 2 - 1.22)], ['#6a2a1a', '#4a3a22', '#2a3a4a', '#7a5a2a', '#3a2a1a'][r % 5]);
    k.box(fL, 0.15, 1.4, [fcx, 6.5, fz + sz * (fW / 2 - 1.6)], '#4a2f1c');
    k.box(fL, 1.0, 0.06, [fcx, 7.1, fz + sz * (fW / 2 - 2.3)], '#c9a640');
  }
  k.box(0.3, fH, fW, [fx0 + fL, fH / 2, fz], '#5a3a22');
  k.spot(CW / 2 - 0.6, fz, 'ix.strahov.philo', info('ix.strahov.philoInfo'));
  // kabinet kuriozit v chodbě
  for (const z of [-16, 16]) k.box(1.0, 1.8, 2.4, [CW / 2 - 0.5, 0.9, z], '#3a2a1a', true);
  k.spot(CW / 2 - 1.4, 16, 'ix.strahov.cabinet', info('ix.strahov.cabinetInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, CL / 2 - 0.05], '#4a3020');
  k.spot(0, CL / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#fff3dc', '#5a4632', 0.9, [[tcx, 5, tz, 50], [fcx, 10, fz, 90], [0, 3.6, 0, 12]], '#ffe2b0');
  return k.finish({ x: 0, z: CL / 2 - 2 });
}

/** Národní památník na Vítkově: Slavnostní síň a výstava Symboly státnosti */
function vitkov(info: Info, exit: () => void): BuiltInterior {
  const W = 18, L = 42, H = 12;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 });
  k.shell(H, '#c9c3b6', '#e8e2d4', '#f2eee6');
  for (let z = -L / 2 + 6; z < L / 2 - 4; z += 6) for (const x of [-W / 2 + 2.5, W / 2 - 2.5]) { k.box(1.1, H, 1.1, [x, H / 2, z], '#d6cdb8', true); }
  k.box(W - 2, 0.6, 3, [0, 0.3, -L / 2 + 2], '#5a5550', true);
  k.box(6, 3, 0.4, [0, 3.5, -L / 2 + 0.6], '#b08a3a');
  for (let i = 0; i < 6; i++) {
    const z = -L / 2 + 10 + i * 4.5, x = i % 2 ? 4 : -4;
    k.box(1.6, 1.1, 1.0, [x, 0.55, z], '#3a3a3a', true);
    k.box(1.3, 0.6, 0.1, [x, 1.4, z], '#d8c690');
  }
  k.spot(0, -L / 2 + 5, 'ix.vitkov.hall', info('ix.vitkov.hallInfo'));
  k.spot(-2, -L / 2 + 12, 'ix.vitkov.symbols', info('ix.vitkov.symbolsInfo'));
  k.spot(2, 4, 'ix.vitkov.roof', info('ix.vitkov.roofInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, L / 2 - 0.05], '#4a3020');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#ffffff', '#8a8478', 1.3, [[0, H - 1, -10, 40], [0, H - 1, 10, 40]]);
  return k.finish({ x: 0, z: L / 2 - 2 });
}

/** Trojský zámek: Císařský sál s nástěnnými malbami (Abraham a Izák Godinové, 1691–1697) */
function troja(info: Info, exit: () => void): BuiltInterior {
  const W = 16, L = 26, H = 12;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 });
  k.shell(H, '#a8865a', '#d9c39a', '#c9b6e0');
  const rnd = mulberry32(1685);
  // „fresky“: barevná pole na stěnách a stropě
  for (let i = 0; i < 18; i++) {
    const z = -L / 2 + 1.5 + (i % 9) * 2.8, x = i < 9 ? -W / 2 + 0.02 : W / 2 - 0.02;
    k.box(0.05, 3 + rnd() * 2, 2.2, [x, 5 + rnd() * 3, z], new THREE.Color().setHSL(0.05 + rnd() * 0.6, 0.4, 0.5).getStyle());
  }
  for (let i = 0; i < 12; i++) k.box(3, 0.05, 3, [-4.5 + (i % 4) * 3, H - 0.06, -L / 2 + 4 + Math.floor(i / 4) * 7], new THREE.Color().setHSL(0.55 + rnd() * 0.2, 0.45, 0.6).getStyle());
  for (let z = -L / 2 + 4; z < L / 2 - 2; z += 5) for (const x of [-W / 2 + 0.6, W / 2 - 0.6]) k.box(0.6, H, 0.6, [x, H / 2, z], '#e8d9b0');
  k.geo(new THREE.CylinderGeometry(1.2, 0.2, 1.4, 10), [0, H - 1.5, 0], '#f2e6b0', [0, 0, 0], undefined, true);
  k.spot(0, 0, 'ix.troja.hall', info('ix.troja.hallInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, L / 2 - 0.05], '#4a3020');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#fff4e0', '#7a5a3a', 1.4, [[0, H - 2, -6, 40], [0, H - 2, 6, 40]], '#ffe8c0');
  return k.finish({ x: 0, z: L / 2 - 2 });
}

/** skleník Fata Morgana: suchomilné rostliny, tropický nížinný a horský les, jezírko s lávkou */
function fatamorgana(info: Info, exit: () => void): BuiltInterior {
  const W = 16, L = 60, H = 9;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 }, '#b9d6e8');
  k.box(W, 0.1, L, [0, -0.05, 0], '#5a4a32');
  k.box(3, 0.12, L, [0, 0.01, 0], '#b8a98a');
  const rnd = mulberry32(2004);
  const glass: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI, a1 = ((i + 1) / 10) * Math.PI, am = (a0 + a1) / 2;
    const seg = new THREE.BoxGeometry(Math.abs(Math.cos(a0) - Math.cos(a1)) * W / 2 + 0.2, 0.06, L);
    glass.push(part(seg, { color: '#d8f0ff', pos: [Math.cos(am) * W / 2, 2 + Math.sin(am) * (H - 2), 0], rot: [0, 0, Math.atan2(Math.sin(a1) - Math.sin(a0), Math.cos(a1) - Math.cos(a0)) * ((H - 2) / (W / 2)) * 0.5] }));
  }
  for (let z = -L / 2; z <= L / 2; z += 5) k.box(W, 0.15, 0.15, [0, H, z], '#e8e8e8');
  // rostliny: kaktusy a sukulenty (sucho), palmy a liány (nížina), stromové kapradiny (hory)
  const zones: [number, number, string][] = [[-L / 2 + 2, -12, 'dry'], [-12, 10, 'low'], [10, L / 2 - 3, 'mountain']];
  for (const [z0, z1, zone] of zones) for (let i = 0; i < 40; i++) {
    const z = z0 + rnd() * (z1 - z0), side = rnd() < 0.5 ? -1 : 1, x = side * (2.2 + rnd() * (W / 2 - 3));
    if (zone === 'dry') { const h = 0.6 + rnd() * 2.2; k.geo(new THREE.CylinderGeometry(0.2, 0.25, h, 7), [x, h / 2, z], '#4f7a3a'); if (rnd() < 0.4) k.geo(new THREE.ConeGeometry(0.5, 0.5, 6), [x + 0.6, 0.25, z], '#8aa05a'); }
    else if (zone === 'low') { const h = 3 + rnd() * 4; k.geo(new THREE.CylinderGeometry(0.15, 0.2, h, 6), [x, h / 2, z], '#6a5034'); k.geo(new THREE.ConeGeometry(1.6, 1.2, 7), [x, h + 0.3, z], '#2f7a34', [Math.PI, 0, 0]); }
    else { const h = 2 + rnd() * 3; k.geo(new THREE.CylinderGeometry(0.18, 0.22, h, 6), [x, h / 2, z], '#4a3a26'); k.geo(new THREE.SphereGeometry(1.1, 7, 5), [x, h + 0.4, z], '#3d8a4a', [0, 0, 0], [1, 0.5, 1]); }
    k.solid(x - 0.4, z - 0.4, x + 0.4, z + 0.4);
  }
  // jezírko s lávkou v nížinné části
  k.geo(new THREE.CircleGeometry(3.5, 20), [4.5, 0.03, -2], '#2f6a7a', [-Math.PI / 2, 0, 0]);
  k.box(1.4, 0.2, 7.5, [4.5, 0.25, -2], '#7a5a3a');
  k.spot(0, -20, 'ix.fata.dry', info('ix.fata.dryInfo'));
  k.spot(0, -2, 'ix.fata.lowland', info('ix.fata.lowlandInfo'));
  k.spot(0, 18, 'ix.fata.montane', info('ix.fata.montaneInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, L / 2 - 0.05], '#4a3020');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#f2fbff', '#4a6a3a', 1.7);
  const sun = new THREE.DirectionalLight('#fff8e0', 1.4);
  sun.position.set(6, 20, 4);
  k.scene.add(sun);
  const built = k.finish({ x: 0, z: L / 2 - 2 });
  const g = new THREE.Mesh(mergeParts(glass), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.25, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  built.scene.add(g);
  return built;
}

/** Planetárium: kopule s hvězdnou oblohou; projekci řídí planetariumShow. */
function planetarium(info: Info, exit: () => void): BuiltInterior {
  const R = 12;
  const k = new Kit({ x0: -R * 0.7, z0: -R * 0.7, x1: R * 0.7, z1: R * 0.7 }, '#05060c');
  k.geo(new THREE.CircleGeometry(R, 32), [0, 0, 0], '#2a2a35', [-Math.PI / 2, 0, 0]);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, rr = 3.5 + r * 1.6;
    k.box(0.7, 0.6, 0.6, [Math.cos(a) * rr, 0.3, Math.sin(a) * rr], '#6a1a2a', false, -a);
  }
  k.geo(new THREE.CylinderGeometry(0.5, 0.7, 1.6, 10), [0, 0.8, 0], '#333');
  k.geo(new THREE.SphereGeometry(0.6, 12, 8), [0, 1.9, 0], '#222');
  k.solid(-0.8, -0.8, 0.8, 0.8);
  k.spot(2, 0, 'ix.planet.projector', info('ix.planet.projectorInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, R * 0.7 - 0.05], '#4a3020');
  k.spot(0, R * 0.7 - 1, 'ix.leave', exit);
  const built = k.finish({ x: 0, z: R * 0.7 - 2 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0a0d1e', side: THREE.BackSide }));
  dome.name = 'planetarium:dome';
  built.scene.add(dome);
  const rnd = mulberry32(299);
  const pts: number[] = [];
  for (let i = 0; i < 1500; i++) {
    const u = rnd(), v = rnd() * 0.95, th = u * Math.PI * 2, ph = Math.acos(v);
    pts.push(Math.sin(ph) * Math.cos(th) * (R - 0.2), Math.cos(ph) * (R - 0.2), Math.sin(ph) * Math.sin(th) * (R - 0.2));
  }
  const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), new THREE.PointsMaterial({ color: '#fff', size: 2, sizeAttenuation: false, transparent: true }));
  stars.name = 'planetarium:stars';
  built.scene.add(stars);
  built.scene.add(new THREE.HemisphereLight('#6070a0', '#101018', 0.5));
  return built;
}

/** Hydropolis (od otevření na jaře 2028): bývalý podzemní vodojem se sloupy a vodní hladinou */
function hydropolis(info: Info, exit: () => void): BuiltInterior {
  const W = 30, L = 40, H = 6;
  const k = new Kit({ x0: -W / 2, z0: -L / 2, x1: W / 2, z1: L / 2 }, '#0b1418');
  k.shell(H, '#6f7a7e', '#a59a8a', '#8e8576');
  for (let x = -W / 2 + 4; x < W / 2; x += 5) for (let z = -L / 2 + 4; z < L / 2 - 4; z += 5) k.box(0.7, H, 0.7, [x, H / 2, z], '#b3a894', true);
  k.geo(new THREE.PlaneGeometry(W - 6, L - 14), [0, 0.06, -3], '#2f7f9a', [-Math.PI / 2, 0, 0], undefined, true);
  k.spot(0, L / 2 - 6, 'ix.hydro.reservoir', info('ix.hydro.reservoirInfo'));
  k.box(1.6, 2.4, 0.2, [0, 1.2, L / 2 - 0.05], '#4a3020');
  k.spot(0, L / 2 - 1, 'ix.leave', exit);
  lights(k.scene, '#bfe8ff', '#203038', 0.9, [[0, H - 1, 0, 50]], '#a8e4ff');
  return k.finish({ x: 0, z: L / 2 - 2 });
}
