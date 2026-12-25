import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';
import type { Stars } from '../activities/lodgingLogic';
import { t } from '../i18n';
import { InteriorCollision, type BuiltInterior, type InteriorSpot } from './Interiors';
import { hotelRoomPlan } from './hotelRoomPlan';
import { roomMaterial } from './roomMaterials';
import { CityWindowView } from './cityView';

const cream = '#eee7db', wood = '#785a42', linen = '#f6f1e7';
const accents: Record<Stars, string> = { 2: '#8b6555', 3: '#496e7a', 4: '#647a5e', 5: '#947442' };

/** En-suite hotel room; higher estimated classes gain floor area and a lounge zone. */
export function buildHotelRoom(stars: Stars, sleep: () => void, exit: () => void, dress: () => void): BuiltInterior {
  const plan = hotelRoomPlan(stars), W = plan.width / 2, D = plan.depth / 2, H = plan.ceiling;
  const scene = new THREE.Scene();
  const parts: THREE.BufferGeometry[] = [];
  const boxes: { x0: number; z0: number; x1: number; z1: number }[] = [];
  const spots: InteriorSpot[] = [];
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => {
    parts.push(part(new THREE.BoxGeometry(w, h, d), { color, pos: [x, y, z] }));
  };
  const plane = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, color: string) => {
    parts.push(part(new THREE.PlaneGeometry(w, h), { color, pos: [x, y, z], rot: [rx, ry, 0] }));
  };
  const floorProp = (w: number, h: number, d: number, x: number, z: number, color: string) => {
    block(w, h, d, x, h / 2, z, color);
    boxes.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  };

  scene.background = new THREE.Color('#d7d1c7');
  const hemi = new THREE.HemisphereLight('#fff0d6', '#a69b90', 1.55);
  scene.add(hemi);
  const lamp = new THREE.DirectionalLight('#e4efff', 1.05);
  lamp.position.set(-2, 4, 3);
  scene.add(lamp);
  plane(plan.width, plan.depth, 0, 0, 0, -Math.PI / 2, 0, '#92775e');
  plane(plan.width, plan.depth, 0, H, 0, Math.PI / 2, 0, cream);
  plane(plan.width, H, 0, H / 2, -D, 0, 0, '#e8e1d6');
  plane(plan.width, H, 0, H / 2, D, 0, Math.PI, '#e9e1d4');
  plane(plan.depth, H, -W, H / 2, 0, 0, Math.PI / 2, '#e5ddd1');
  plane(plan.depth, H, W, H / 2, 0, 0, -Math.PI / 2, '#e5ddd1');

  // Okno, parapet a závěsy bez značek či cizích textur.
  block(1.75, 1.25, .055, 0, 1.95, -D + .025, '#829da5');
  block(1.86, .08, .11, 0, 1.31, -D + .02, cream);
  for (const x of [-.88, 0, .88]) block(.045, 1.28, .075, x, 1.95, -D + .04, wood);
  for (const x of [-1, 1]) block(.12, 1.47, .12, x, 1.98, -D + .08, accents[stars]);
  block(1.8, .045, .045, 0, 1.95, -D + .11, cream);

  // Vchod a volný prostor před ním zůstávají průchozí.
  block(1.02, 2.12, .08, 0, 1.06, D - .04, wood);
  block(.08, .08, .08, .34, 1.03, D - .12, '#c2a876');
  spots.push({ x: 0, z: D - .7, label: () => t('interior.leave'), action: exit });

  // Postel s čalouněným čelem, matrací, přehozem a polštáři.
  const bedX = -W + plan.bedWidth / 2 + .48, bedZ = -D + 1.55;
  floorProp(plan.bedWidth + .2, .26, 2.16, bedX, bedZ, wood);
  block(plan.bedWidth, .19, 2.04, bedX, .43, bedZ, linen);
  block(plan.bedWidth * .92, .075, 1.25, bedX, .56, bedZ + .32, accents[stars]);
  block(plan.bedWidth * .42, .11, .38, bedX - plan.bedWidth * .25, .59, bedZ - .69, linen);
  block(plan.bedWidth * .42, .11, .38, bedX + plan.bedWidth * .25, .59, bedZ - .69, linen);
  block(plan.bedWidth + .22, 1.05, .13, bedX, .95, bedZ - 1.08, accents[stars]);
  spots.push({ x: bedX + plan.bedWidth / 2 + .48, z: bedZ + .52, label: () => t('energy.sleep'), action: sleep });

  // Noční stolky, skříň a zavazadlová lavice jsou samostatné objemy v jediné sloučené geometrii.
  for (let side = 0; side < plan.nightstands; side++) {
    const x = bedX + (side === 0 ? -1 : 1) * (plan.bedWidth / 2 + .33);
    floorProp(.42, .52, .43, x, bedZ - .77, stars >= 4 ? '#745d44' : wood);
    block(.13, .08, .13, x, .84, bedZ - .77, '#c3a269');
  }
  floorProp(.73, 1.88, .66, -W + .43, D - .88, wood);
  block(.045, .22, .08, -W + .71, 1.07, D - 1.2, '#c3a269');
  spots.push({ x: -W + 1.2, z: D - 1, label: () => t('ui.look'), action: dress });
  if (stars >= 4) {
    floorProp(1.14, .56, .48, bedX, bedZ + 1.55, '#765d46');
    block(1.02, .11, .12, bedX, .64, bedZ + 1.55, '#c3a269');
  }

  if (plan.desk) {
    floorProp(1.15, .76, .52, -.1, -D + .42, wood);
    block(.96, .035, .39, -.1, .79, -D + .42, '#b4936d');
    floorProp(.43, .48, .43, -.1, -D + 1.05, '#5d4a3b');
    block(.45, .48, .07, -.1, .99, -D + 1.25, accents[stars]);
    block(.22, .035, .15, -.1, .83, -D + .42, '#b5c1bd');
  }

  // Kompaktní hotelová koupelna: sprchová vanička, zástěna, umyvadlo, zrcadlo a toaleta.
  const bathZ = -D + 1.16;
  block(1.5, .035, 2.2, W - .78, .055, bathZ, '#c5c6be');
  block(1.55, .045, 2.25, W - .78, .055, bathZ, '#d6d5cc');
  block(.08, 1.22, 1.45, W - 1.55, .61, bathZ + .33, '#ded8cc');
  block(.07, 1.95, 1.2, W - .08, .975, bathZ + .2, '#ded8cc');
  block(.79, .1, .9, W - .52, .11, -D + .48, '#f2f0e9');
  block(.045, 1.65, .86, W - .95, .95, -D + .47, '#9cb2b4');
  block(.7, .14, .5, W - .5, .88, -D + 1.58, '#f3f0e9');
  block(.52, .5, .4, W - .5, .57, -D + 1.58, '#f3f0e9');
  block(.45, .055, .38, W - .5, 1.18, -D + 1.58, '#a7b6b5');
  block(.52, .1, .66, W - .52, .12, -D + 2.0, '#f3f0e9');
  block(.44, .54, .52, W - .52, .41, -D + 2.0, '#f3f0e9');
  block(.42, .035, .5, W - .52, .69, -D + 2.0, '#a7b6b5');
  if (plan.doubleVanity) {
    block(.12, .65, .035, W - 1.16, 1.74, -D + 2.18, '#a7b6b5');
    block(.12, .65, .035, W - .68, 1.74, -D + 2.18, '#a7b6b5');
  }

  if (plan.minibar) {
    floorProp(.68, .84, .55, W - .43, D - .85, '#6d5744');
    block(.52, .35, .43, W - .43, .66, D - .85, '#8a9b98');
    block(.11, .04, .11, W - .43, 1.12, D - .85, '#c3a269');
  }
  if (plan.lounge === 'armchair') {
    floorProp(.82, .72, .78, W - 1.3, .35, '#71817a');
    block(.82, .54, .12, W - 1.3, 1.0, .01, '#61766f');
    floorProp(.62, .4, .45, W - 1.3, -.3, wood);
  } else if (plan.lounge === 'sofa') {
    floorProp(1.8, .68, .76, W - 2, .45, '#75847a');
    block(1.8, .62, .15, W - 2, .99, .1, '#66786f');
    floorProp(.95, .43, .58, W - 2, -.2, wood);
    block(.48, .035, .38, W - 2, .91, -.2, '#c3a269');
  }

  const mesh = new THREE.Mesh(mergeParts(parts), roomMaterial);
  mesh.name = 'lodging:hotel-room';
  mesh.userData.hotelStars = stars;
  mesh.userData.hotelPlan = plan;
  scene.add(mesh);
  // živý výhled těsně před tabulkou, za příčkami okna; stejný otvor má i podoba v Ultra (roomHome.ts, northWindow)
  const cityView = new CityWindowView(scene, { x: 0, y: 1.95, z: -D + .062, width: 1.68, height: 1.2, panes: 2 });
  return {
    scene,
    cityView,
    collision: new InteriorCollision({ x0: -W, x1: W, z0: -D, z1: D }, boxes),
    spots,
    spawn: { x: 0, z: D - 1.45 },
    ultra: { type: `hotel${stars}`, W: plan.width, D: plan.depth, H, seed: stars, tables: [], furniture: mesh, hemi },
  };
}
