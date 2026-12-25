import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { mulberry32 } from '../core/util';
import { t } from '../i18n';
import { BOY, GIRL, MAN, WOMAN, SENIOR, figureGeometry, statuePose } from '../world/monumentModels';
import { Kit } from './interiorKit';

// Šest exponátů Gorlice, nikoli celý soubor z mostu. Obecné postavy, nikoli kopie řezeb.
const exhibits = [
  ['cas.bernard', [WOMAN, MAN, BOY]], ['cas.adalbert', [MAN]], ['cas.anne', [WOMAN, GIRL, BOY]],
  ['cas.augustine', [SENIOR, BOY]], ['cas.ludmila', [WOMAN, BOY]], ['cas.nicholas', [MAN, BOY]],
] as const;

export function buildCasemates(ctx: GameCtx, exit: () => void) {
  const k = new Kit({ x0: -5, x1: 5, z0: -29, z1: 16 });
  const rnd = mulberry32(1654);
  // Valená klenba: úseky s plochým lícem, v pásech vystupují cihelná žebra.
  function vault(r: number, spring: number, z: number, depth: number, rib: boolean) {
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * (i + 0.5) / 16;
      k.geo(new THREE.BoxGeometry(2 * r * Math.tan(Math.PI / 32) + 0.04, 0.16, depth),
        [Math.cos(a) * r, spring + Math.sin(a) * r, z], rib ? '#8b6550' : '#805e50', [0, 0, a - Math.PI / 2]);
    }
  }
  for (const [r, h, z, depth] of [[5, 7, -14.5, 29], [1.35, 1.8, 8, 16]]) {
    k.box(2 * r, 0.12, depth, [0, -0.06, z], '#826d5c');
    vault(r, h, z, depth, false);
    for (let dz = -depth / 2 + 1; dz < depth / 2; dz += 4) vault(r - 0.07, h, z + dz, 0.22, true);
    for (const side of [-1, 1]) {
      k.box(0.35, h, depth, [side * (r + 0.175), h / 2, z], '#795d4d');
      // Jedna geometrie líců zdiva pro celou stěnu (spáry nechávají vidět podklad).
      // K sálu přiléhá z jedné strany starší, nepravidelně zděná stěna.
      const stone = r === 5 && side === -1;
      const palette = (stone ? ['#897b66', '#94836d', '#837866', '#9c8b72']
        : ['#966c59', '#89604f', '#9b725d', '#845f50']).map(c => new THREE.Color(c));
      const verts: number[] = [], normals: number[] = [], colors: number[] = [];
      const rowH = stone ? 0.33 : 0.20, span = stone ? 0.91 : 0.52;
      for (let y = 0, row = 0; y < h; y += rowH, row++) {
        for (let a = -(row % 2) * span / 2; a < depth;) {
          const width = span * (stone ? 0.6 + rnd() * 0.8 : 1);
          const z0 = z - depth / 2 + Math.max(0, a);
          const z1 = z - depth / 2 + Math.min(depth, a + width - 0.015);
          a += width;
          if (z1 <= z0) continue;
          const c = palette[Math.floor(rnd() * palette.length)];
          const y1 = Math.min(h, y + rowH - 0.012), x = side * (r - 0.008);
          // Normály i orientace k návštěvníkovi (materiál je oboustranný).
          const front = side > 0 ? z0 : z1, back = side > 0 ? z1 : z0;
          verts.push(x,y,front, x,y,back, x,y1,back, x,y,front, x,y1,back, x,y1,front);
          for (let j = 0; j < 6; j++) { normals.push(-side, 0, 0); colors.push(c.r, c.g, c.b); }
        }
      }
      const faces = new THREE.BufferGeometry();
      for (const [key, values] of [['position', verts], ['normal', normals], ['color', colors]] as const) {
        faces.setAttribute(key, new THREE.Float32BufferAttribute(values, 3));
      }
      k.parts.push(faces);
    }
  }
  k.box(10, 12, 0.2, [0, 6, -29], '#877769');
  k.box(2.7, 3.2, 0.2, [0, 1.6, 16], '#533b30');
  k.box(10, 8.9, 0.3, [0, 7.55, 0], '#806454');
  for (const s of [-1, 1]) {
    k.box(3.65, 3.1, 0.3, [s * 3.175, 1.55, 0], '#806454');
    k.solid(s < 0 ? -5 : 1.35, 0, s < 0 ? -1.35 : 5, 16);
  }
  exhibits.forEach(([label, cast], i) => {
    const s = i % 2 ? 1 : -1, x = s * 3.85, z = -7 - Math.floor(i / 2) * 8;
    k.box(1.7, 0.18, 2.3, [x, 0.09, z], '#7a7064', true);
    k.box(1.48, 1.12, 2.02, [x, 0.74, z], '#857b6b');
    k.box(1.65, 0.16, 2.2, [x, 1.38, z], '#968b78');
    // Vpadlá výplň dříku směrem do uličky a kordonová římsa.
    k.box(0.06, 0.79, 1.65, [x - s * 0.75, 0.74, z], '#756956');
    cast.forEach((arch, j) => {
      const pose = label === 'cas.bernard' && j === 1
        ? statuePose({ ll: [-1.4, 1.4], rl: [-1.4, 1.4], la: [-0.5, -1.5], ra: [-0.5, -1.5], sit: 1 })
        : statuePose({ ra: [-0.5, -0.4 - (i % 3) * 0.45], la: [-0.35, -1.2] });
      const held = j === 2;
      const g = figureGeometry({ arch, x: x - (held ? 0.35 * s : 0), y: held ? 2.9 : 1.46,
        z: z + (j === 1 ? 0.69 : -0.18), s: held ? 0.45 : j ? 0.94 : 1.48, ry: -s * 1.2, pose }, 0);
      k.geo(g, [0, 0, 0], '#625e52');
      if (!j) {
        // Splývavé roucho: nepravidelně hluboké záhyby od pasu po sokl.
        const robe = new THREE.CylinderGeometry(0.32, 0.51, 1.37, 18, 1, true);
        const pos = robe.attributes.position;
        for (let v = 0; v < pos.count; v++) {
          const fold = 1 + 0.13 * Math.cos(9 * Math.atan2(pos.getX(v), pos.getZ(v)));
          pos.setXYZ(v, pos.getX(v) * fold, pos.getY(v), pos.getZ(v) * fold);
        }
        robe.computeVertexNormals();
        k.geo(robe, [x, 2.15, z - 0.18], '#625e52');
        if (label === 'cas.augustine' || label === 'cas.adalbert') {
          g.computeBoundingBox();
          k.geo(new THREE.ConeGeometry(0.24, 0.47, 4), [x, g.boundingBox!.max.y + 0.14, z - 0.18], '#6f6759');
        }
      }
    });
    k.spot(s * 2.6, z, label, () => ctx.hud.dialog(t(label), '<p>' + t(`${label}Info`) + '</p>', []));
  });
  const commentary = (key: 'cas.passage' | 'cas.hall') => () => ctx.hud.dialog(t('cas.guide'), '<p>' + t(key) + '</p>', []);
  k.spot(0, 10, 'cas.guide', commentary('cas.passage'));
  k.spot(0.9, -2, 'cas.guide', commentary('cas.hall'));
  k.spot(0, 15.4, 'ix.leave', exit);
  k.scene.add(new THREE.HemisphereLight('#e0cec3', '#69584b', 0.78));
  for (const [z, y, power] of [[8, 2.1, 15], [-8, 4.4, 57], [-23, 4.4, 66]]) {
    const light = new THREE.PointLight('#ffd29a', power, 23, 1.6);
    light.position.set(0, y, z); k.scene.add(light);
    if (z < 0) {
      // Příčná táhla a dvojice malých reflektorů podle snímku Gorlice.
      k.box(10, 0.075, 0.075, [0, y + 0.35, z], '#49433d');
      for (const s of [-1, 1]) k.geo(new THREE.CylinderGeometry(0.10, 0.15, 0.24, 8),
        [s * 2.8, y + 0.23, z], '#4c4843', [0, 0, s * 0.63]);
    }
  }
  return { ...k.finish({ x: 0, z: 13 }), cast: { kind: 'museum' as const, staff: [{ x: 0.9, z: -2, heading: 0 }], seats: [], stands: [], routes: [] } };
}
