import * as THREE from 'three';
import { mergeParts, part, vcMaterial } from '../attractions/common';
import { t } from '../i18n';
import { InteriorCollision, type Box } from './InteriorCollision';
import type { BuiltInterior } from './Interiors';

type V = [number, number, number];
const ivory = '#e0cfb0', gilt = '#bc9651', walnut = '#482e25', bronze = '#594738';
const lightMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
lightMaterial.userData.shared = true;
const hallSubject = new THREE.Vector3(0, 4.7, -16);
const mayorSubject = new THREE.Vector3(0, 5.85, 20);

/** Jeden záběr může nahradit snímek fasády. Musí být ze sálu a mířit na varhany nebo malbu. */
export function municipalPhoto(cam: THREE.PerspectiveCamera): boolean {
  const { x, z } = cam.position;
  if (z >= 9 && (z <= 14.5 || Math.hypot(x, z - 20) >= 5.85)) return false;
  const to = (z < 9 ? hallSubject : mayorSubject).clone().sub(cam.position);
  return to.lengthSq() > 0.25 && cam.getWorldDirection(new THREE.Vector3()).angleTo(to) < 0.40;
}

export function buildMunicipalHouse(exit: () => void, mayorLocked: boolean): BuiltInterior & { unlockMayor: () => void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#25201c');
  const solids: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const boxes: Box[] = [], walls: Box[] = [];
  const bounds = { x0: -11, x1: 11, z0: -18, z1: 26.1 };
  const geo = (g: THREE.BufferGeometry, pos: V, color: string, rot: V = [0, 0, 0], scale?: V, lit = false) => {
    (lit ? glow : solids).push(part(g, { pos, rot, color, scale }));
  };
  const box = (w: number, h: number, d: number, pos: V, color: string, yaw = 0, lit = false) =>
    geo(new THREE.BoxGeometry(w, h, d), pos, color, [0, yaw, 0], undefined, lit);
  const ell = (pos: V, scale: V, color: string, lit = false) =>
    geo(new THREE.SphereGeometry(1, 8, 5), pos, color, [0, 0, 0], scale, lit);
  const ring = (pos: V, r: number, tube: number, sy: number, color: string, rot: V = [0, 0, 0], arc = 2 * Math.PI) =>
    geo(new THREE.TorusGeometry(r, tube, 5, 28, arc), pos, color, rot, [1, sy, 1]);
  const block = (x0: number, z0: number, x1: number, z1: number, wall = false) => {
    const b = { x0, z0, x1, z1 };
    boxes.push(b);
    if (wall) walls.push(b);
  };
  const floor = (w: number, d: number, z: number, color: string) => box(w, .14, d, [0, -.07, z], color);
  const partition = (z: number, width: number, gap: number, h: number, color: string) => {
    for (const s of [-1, 1]) {
      box((width - gap) / 2, h, .35, [s * (width + gap) / 4, h / 2, z], color);
      block(s < 0 ? -width / 2 : gap / 2, z - .175, s < 0 ? -gap / 2 : width / 2, z + .175, true);
      box(.16, 3.2, .47, [s * gap / 2, 1.6, z], walnut);
    }
    box(gap, h - 3.1, .35, [0, (h + 3.1) / 2, z], color);
    box(gap + .32, .16, .5, [0, 3.12, z], gilt);
  };
  const lamp = (x: number, y: number, z: number, size = 1) => {
    ell([x, y, z], [.13 * size, .22 * size, .13 * size], '#ffdda3', true);
    ell([x, y + .24 * size, z], [.15 * size, .07 * size, .15 * size], bronze);
  };

  // Smetanova síň: dva bloky sedadel, volné uličky, pódium a varhanní prospekt v ose.
  floor(22, 27, -4.5, '#947358');
  for (let i = 0; i < 80; i++) box(.018, .008, 27, [-10.9 + i * .275, .001, -4.5], '#80644b');
  for (const x of [-9.2, 0, 9.2]) {
    box(1.63, .014, 23.3, [x, .011, -3.1], '#73413a');
    for (const s of [-1, 1]) box(.046, .01, 23.3, [x + s * .75, .022, -3.1], '#b4945e');
  }
  for (let row = 0; row < 13; row++) {
    const z = 6.75 - row * 1.14;
    for (const s of [-1, 1]) {
      for (let col = 0; col < 10; col++) {
        const x = s * (1.3 + col * .73);
        box(.56, .11, .49, [x, .415, z], '#b39173');
        box(.045, .43, .47, [x - s * .29, .22, z], walnut);
        box(.59, .54, .09, [x, .71, z + .24], walnut);
        ell([x, .72, z + .186], [.243, .23, .047], '#c6a889');
      }
      block(s < 0 ? -8.19 : .99, z - .26, s < 0 ? -.99 : 8.19, z + .3);
    }
  }
  box(17, 1.1, 7, [0, .55, -14.5], walnut);
  box(17.25, .085, 7.1, [0, 1.13, -14.5], '#ad895e');
  block(-8.63, -18, 8.63, -10.95);
  box(10, 4.55, .8, [0, 3.35, -17.46], walnut);
  for (const [x, n, h] of [[-4.1, 5, 4.1], [-2.4, 7, 3.05], [0, 9, 5.15], [2.4, 7, 3.05], [4.1, 5, 4.1]]) {
    const w = n * .305;
    box(w + .22, h + .72, .62, [x, 1.24 + (h + .72) / 2, -16.9], bronze);
    for (let j = 0; j < n; j++) {
      const ph = h - .19 * Math.abs(j - (n - 1) / 2);
      geo(new THREE.CylinderGeometry(.112, .112, ph, 8), [x + (j - (n - 1) / 2) * .305, 1.62 + ph / 2, -16.5], j % 2 ? '#c1bba4' : '#969788');
      box(.13, .055, .029, [x + (j - (n - 1) / 2) * .305, 2.26, -16.384], bronze);
    }
    box(w + .35, .14, .82, [x, h + 1.91, -16.95], gilt);
  }
  box(22, 12, .25, [0, 6, -18.1], ivory);
  for (const s of [-1, 1]) {
    // Stylizované štukové skupiny kolem pódia, nikoli odlitky Šalounových soch.
    for (let i = 0; i < 3; i++) {
      const x = s * (6.2 + i * .93), h = 2.17 + .53 * Math.sin(i * 1.5);
      geo(new THREE.CylinderGeometry(.18, .49, h * .74, 9), [x, 2 + h * .37, -17.6], '#c7ab8b', [0, 0, s * .1 * (i - 1)]);
      ell([x, 2 + h * .84, -17.58], [.24, .32, .21], '#d6bd9e');
    }
  }
  box(17, .18, .9, [0, 1.86, -17.55], '#cba789');
  partition(9, 22, 2.8, 12, ivory);
  for (const s of [-1, 1]) {
    box(.24, 12, 27, [s * 11.06, 6, -4.5], ivory);
    box(.13, 1.17, 27, [s * 10.91, .59, -4.5], '#b6a48a');
    // Patrové boční lóže s vystupujícími parapety a rytmem pilastrů.
    for (const y of [3.7, 7.15]) {
      box(1.76, .35, 25.65, [s * 10.02, y, -4.55], ivory);
      box(.25, .67, 25.65, [s * 9.23, y + .41, -4.55], '#d6c3a9');
      box(.3, .075, 25.65, [s * 9.21, y + .78, -4.55], gilt);
      for (let z = -16.6; z < 8; z += 1.72) {
        ell([s * 9.09, y + .4, z], [.065, .16, .16], gilt);
        if (y < 4) lamp(s * 9.31, y - .37, z, .65);
      }
    }
    for (const z of [-17, -11.2, -4.7, 1.8, 8.1]) {
      box(.59, 11.8, .91, [s * 10.7, 5.9, z], '#d6c1a6');
      for (const y of [3.5, 7, 10.15]) box(.83, .21, 1.16, [s * 10.55, y, z], '#b49b75');
    }
    for (const z of [-13.9, -8, -1.45, 5]) {
      for (const y of [1.32, 5.05, 8.63]) {
        box(.045, 2, 1.26, [s * 10.922, y, z], '#77644c');
        ring([s * 10.893, y + .82, z], .63, .053, .55, gilt, [0, -s * Math.PI / 2, 0], Math.PI);
      }
    }
  }
  box(21.3, .32, 1.5, [0, 4.85, 8.1], ivory);
  box(21.3, .7, .23, [0, 5.2, 7.4], '#c7b191');
  for (let x = -10; x <= 10; x += 1) lamp(x, 4.5, 7.43, .6);

  // Oválný prosklený světlík a klenuté náběhy. Každý prstenec tvoří různě zbarvená pole v jedné dávce.
  const ceiling = (a: number, r: number): V => [11 * r * Math.cos(a), 14.8 - 3.5 * r * r, -4.5 + 13.5 * r * Math.sin(a)];
  const patch = (a: V, b: V, c: V, d: V, color: string, lit = false) => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    g.computeVertexNormals();
    geo(g, [0, 0, 0], color, [0, 0, 0], undefined, lit);
  };
  for (let i = 0; i < 40; i++) {
    const a = i * Math.PI / 20, b = (i + 1) * Math.PI / 20;
    for (const [lo, hi] of [[0, .24], [.24, .52], [.52, .57], [.57, .81], [.81, 1.42]]) {
      const lit = hi <= .52, trim = lo === .52;
      const col = trim ? gilt : lit ? ['#aecfdb', '#d2e8e9', '#acc2ba', '#e4e6cc'][i % 4]
        : ['#a28973', '#b69f88', '#857d79', '#9d8b76'][Math.floor(i / 5) % 4];
      patch(ceiling(a, lo), ceiling(a, hi), ceiling(b, hi), ceiling(b, lo), col, lit);
    }
    if (i % 2 === 0) {
      const [x0, y0, z0] = ceiling(a, .24), [x1, y1, z1] = ceiling(a, .52);
      const rib = new THREE.BoxGeometry(.046, .075, Math.hypot(x1-x0, z1-z0));
      geo(rib, [(x0+x1)/2, (y0+y1)/2 - .09, (z0+z1)/2], '#63777d',
        [Math.atan2(y0-y1, Math.hypot(x1-x0,z1-z0)), Math.atan2(x1-x0,z1-z0), 0]);
    }
    const [x, y, z] = ceiling(a, .552);
    lamp(x, y - .21, z, .54);
  }
  for (const [r, width] of [[.24, .046], [.52, .13], [.57, .2], [.9, .18]]) {
    const rot: V = [Math.PI / 2, 0, 0];
    geo(new THREE.TorusGeometry(1, width / 11, 6, 48), [0, ceiling(0, r)[1] - .07, -4.5], r < .53 ? bronze : ivory,
      rot, [11 * r, 13.5 * r, 11 * r]);
  }

  // Zkrácený spojovací vestibul: na stejné úrovni jako obě místnosti.
  floor(4.4, 6.2, 12.1, '#b3a797');
  for (const s of [-1, 1]) {
    box(.23, 3.7, 6.2, [s * 2.2, 1.85, 12.1], '#b29d85');
    block(s < 0 ? -11 : 2.08, 9.18, s < 0 ? -2.08 : 11, 14.78, true);
  }
  box(4.4, .18, 6.2, [0, 3.7, 12.1], ivory);
  lamp(0, 3.37, 11.6, 1.25);
  for (const s of [-1, 1]) box(.073, .014, 6.2, [s * 1.74, .005, 12.1], bronze);
  box(.96, 2.35, .07, [2.065, 1.18, 11.45], walnut, Math.PI / 2);
  ell([2.02, 1.02, 11.76], [.065, .051, .067], gilt);
  // Za dveřmi není další pokoj; interakce se vrací k hlavnímu vstupu ven.

  // Primátorský sál: kruhový půdorys ~95 m², osm polí, lunety a stropní medailon.
  const cz = 20, R = 5.5;
  geo(new THREE.CylinderGeometry(R + .12, R + .12, .14, 24), [0, -.07, cz], '#9b765b');
  geo(new THREE.CircleGeometry(3.92, 48), [0, .009, cz], '#746b55', [-Math.PI / 2, 0, 0]);
  ring([0, .018, cz], 3.68, .029, 1, '#c3a77a', [Math.PI / 2, 0, 0]);
  ring([0, .017, cz], 3.48, .029, 1, '#a28b64', [Math.PI / 2, 0, 0]);
  const rim = (a: number, r: number, y: number): V => [Math.sin(a) * r, y, cz - Math.cos(a) * r];
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i - .5) * 2 * Math.PI / n, b = (i + .5) * 2 * Math.PI / n, mid = (a + b) / 2;
    const A = rim(a, R, 0), B = rim(b, R, 0), [x, ,z] = rim(mid, R * Math.cos(Math.PI / n), 0);
    const w = 2 * R * Math.sin(Math.PI / n) + .025;
    const doorway = i === 0;
    box(w, doorway ? 2.87 : 5.95, .15, [x, doorway ? 4.515 : 2.975, z], '#cdbc99', -mid);
    if (!doorway) {
      box(w, 1.04, .18, [x, .52, z], '#705347', -mid);
      box(w, .075, .222, [x, 1.075, z], gilt, -mid);
      block(Math.min(A[0], B[0]) - .09, Math.min(A[2], B[2]) - .09, Math.max(A[0], B[0]) + .09, Math.max(A[2], B[2]) + .09, true);
    }
    const [wx, ,wz] = rim(mid, R - .14, 0);
    if (i % 3 === 0) {
      const [u, ,v] = rim(mid, R - .36, 0);
      const archBase = doorway ? 3.28 : 1.24;
      const spring = doorway ? 0 : 2.39;
      const g = new THREE.Shape();
      g.moveTo(-1.07, 0); g.lineTo(1.07, 0); g.lineTo(1.07, spring);
      g.absellipse(0, spring, 1.07, .85, 0, Math.PI);
      g.closePath();
      geo(new THREE.ShapeGeometry(g, 14), [u, archBase, v], ['#315662', '#446369', '#575168'][Math.floor(i / 3) % 3], [0, -mid, 0]);
      ring([u, archBase + spring, v], 1.12, .044, .76, gilt, [0, -mid, 0], Math.PI);
      for (const dx of [-1.12, 1.12]) {
        box(.076, spring + .21, .075, [u + Math.cos(mid) * dx, archBase + spring/2 - .09, v + Math.sin(mid) * dx], gilt, -mid);
      }
      if (!doorway) {
        const [px, ,pz] = rim(mid, R - .387, 0);
        const glaze = i === 3 || i === 21;
        if (glaze) {
          box(1.54, 2.29, .048, [px, 2.42, pz], '#718689', -mid);
          for (const dx of [-.54, 0, .54]) {
            box(.035, 2.31, .092, [px + Math.cos(mid) * dx, 2.42, pz + Math.sin(mid) * dx], gilt, -mid);
          }
          for (const y of [2.05, 2.77, 3.55]) box(1.59, .054, .095, [px, y, pz], gilt, -mid);
        } else {
          // Lunety naznačují hloubku kompozice překryvem tří siluet v oblečení z různých období.
          for (const [j, dx] of [-.56, .13, .57].entries()) {
            const x = px + Math.cos(mid) * dx, z = pz + Math.sin(mid) * dx;
            const y = 1.56 + j * .36;
            const figure = [[-.29,0],[-.19,.67],[-.28,.94],[-.12,1.19],[.16,1.16],[.27,.91],[.17,.72],[.28,0]];
            geo(new THREE.ShapeGeometry(new THREE.Shape(figure.map(([a,b]) => new THREE.Vector2(a,b)))), [x,y,z],
              ['#7a8e8d','#989084','#446871'][j], [0,-mid,0]);
            geo(new THREE.CircleGeometry(.12, 10), [x,y+1.24,z], '#ac9477', [0,-mid,0]);
          }
        }
      }
    } else if (i % 3 === 1) {
      // Svislé figury mezi lunetami: barevné plochy, drapérie a zlaté rozviliny.
      const shades = ['#707c71', '#8e634d', '#a88c70', '#686079'];
      geo(new THREE.ShapeGeometry(new THREE.Shape([[-.34,0],[-.21,.68],[-.28,1.1],[-.11,1.34],[.13,1.28],[.29,.94],[.17,.77],[.36,0]].map(([u,v]) => new THREE.Vector2(u,v)))),
        [wx, 3.58, wz], shades[(i + Math.floor(i / 3)) % shades.length], [0, -mid, 0]);
      geo(new THREE.CircleGeometry(.15, 11), [wx, 5.02, wz], '#b38b67', [0, -mid, 0]);
      ring([wx, 3.38, wz], .34, .028, .65, gilt, [0, -mid, 0], Math.PI);
    }
    // Nízký nábytek jen ve vybraných výklencích.
    if ([4, 8, 12, 16, 20].includes(i)) {
      const [sx, ,sz] = rim(mid, 4.32, 0);
      box(1.48, .39, .59, [sx, .24, sz], walnut, -mid);
      box(1.51, .12, .59, [sx, .48, sz], '#74735d', -mid);
      const [bx, ,bz] = rim(mid, 4.57, 0);
      box(1.54, .51, .12, [bx, .75, bz], '#807d67', -mid);
      block(sx - .62, sz - .58, sx + .62, sz + .58);
    }
    const [lx, ,lz] = rim(mid, 4.8, 0);
    if (i % 3 === 1) lamp(lx, 2.5, lz);
    for (const [lo, hi, y0, y1] of [[2.34, 3.76, 5.9, 5.78], [3.76, 5.52, 5.78, 4.96]]) {
      patch(rim(a, lo, y0), rim(b, lo, y0), rim(b, hi, y1), rim(a, hi, y1), i % 3 ? '#c6b393' : '#9d9787');
    }
    if (i % 3 === 2) {
      const [u, y, v] = rim(mid, 4.13, 5.51);
      box(.045, .06, 2.99, [u, y, v], gilt, -mid);
    }
  }
  // Boční zábrany ukončíme u úzkého prahu, uprostřed zůstává průchod do kruhu.
  block(-11, 14.78, -1, 15, true);
  block(1, 14.78, 11, 15, true);
  geo(new THREE.CircleGeometry(2.42, 48), [0, 5.915, cz], '#586062', [Math.PI / 2, 0, 0]);
  geo(new THREE.CircleGeometry(1.47, 36), [0, 5.908, cz], '#8b8576', [Math.PI / 2, 0, 0]);
  for (const r of [2.37, 2.47]) ring([0, 5.89, cz], r, .071, 1, gilt, [Math.PI / 2, 0, 0]);
  // Slovanská svornost: zjednodušená tmavá silueta sokola obklopená věncem postav.
  const falcon = [[-.98,.42],[-.67,.37],[-.3,.16],[-.16,-.02],[-.18,-.34],[-.12,-.57],[0,-.46],[.13,-.56],[.19,-.34],[.15,-.03],[.32,.16],[.73,.34],[1.02,.37],[.73,.12],[.45,-.08],[.23,-.33],[.29,-.56],[.09,-.78],[-.09,-.78],[-.29,-.56],[-.23,-.36],[-.5,-.05]];
  geo(new THREE.ShapeGeometry(new THREE.Shape(falcon.map(([x, y]) => new THREE.Vector2(x, y)))), [0, 5.897, cz], '#30363a', [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    const robe = [[-.18,-.21],[-.15,.06],[-.24,.2],[-.17,.29],[-.05,.17],[.12,.16],[.18,.04],[.13,-.09],[.24,-.31],[.05,-.27]];
    geo(new THREE.ShapeGeometry(new THREE.Shape(robe.map(([x, y]) => new THREE.Vector2(x, y)))),
      rim(a, 1.99, 5.881), ['#9e7d59','#b79c72','#78857e','#896955'][i % 4], [Math.PI / 2, 0, -a]);
    ell(rim(a, 1.73, 5.861), [.074,.025,.080], '#bb9c78');
    for (const [j, r] of [[-.08, 2.21], [.08,2.25], [.12,1.57]]) {
      const leaf = new THREE.CircleGeometry(1, 5);
      geo(leaf, rim(a + j, r, 5.871), '#718178', [Math.PI / 2, 0, -a-j], [.043,.095,1]);
    }
  }

  const hemi = new THREE.HemisphereLight('#fff2df', '#b7a08a', 1.46), replaced: THREE.Object3D[] = [];
  scene.add(hemi);
  for (const [x, y, z, power, range] of [[0,9,-10, 245,24], [0,8,4,206,24], [0,2.85,20,24,11]]) {
    const light = new THREE.PointLight('#ffdfb3', power, range, 2);
    light.position.set(x, y, z);
    scene.add(light); replaced.push(light);
  }

  const shell = new THREE.Mesh(mergeParts(solids), vcMaterial(.82, { side: THREE.DoubleSide, forceSinglePass: true }));
  shell.name = 'municipal:architecture';
  const fittings = new THREE.Mesh(mergeParts(glow), lightMaterial);
  fittings.name = 'municipal:lamps';
  scene.add(shell, fittings); replaced.push(fittings);
  const gate = { x0: -1, x1: 1, z0: 14.78, z1: 15 };
  if (mayorLocked) { boxes.push(gate); walls.push(gate); }
  return {
    unlockMayor: () => {
      for (const obstacles of [boxes, walls]) {
        const i = obstacles.indexOf(gate);
        if (i !== -1) obstacles.splice(i, 1);
      }
    },
    ultra: { type: 'municipal', W: 22, D: 54, H: 15, seed: 1912, tables: [], furniture: shell, replaced, hemi },
    scene, spawn: { x: 0, z: 7.45 }, collision: new InteriorCollision(bounds, boxes, walls),
    spots: [
      { x: 1.32, z: 11.45, radius: 1.55, label: () => t('municipal.leave'), action: exit },
    ],
  };
}
