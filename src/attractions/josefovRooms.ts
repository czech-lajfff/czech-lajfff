// Kapesní, schematické prohlídky: bez kopií exponátů, nápisů, náhrobků a chráněných děl.
import * as THREE from 'three';
import { Kit } from './interiorKit';
import type { Attractions } from './Attractions';
import { t, type TKey } from '../i18n';

export function registerJosefovRooms({ ctx, deps }: Attractions): void {
  const info = (title: TKey, text: TKey) => () => ctx.hud.dialog(t(title), `<p>${t(text)}</p>`, []);
  for (const [type, spanish] of [['josefov-old-new', false], ['josefov-spanish', true]] as const) {
    deps.interiors.custom.set(type, (_name, exit) => {
      const k = new Kit({ x0: -5.5, x1: 5.5, z0: -8, z1: 8 });
      const trim = spanish ? '#b58248' : '#9d907a';
      k.shell(spanish ? 9 : 6, '#a08c74', spanish ? '#754339' : '#cec1a8', spanish ? '#593b44' : '#d4c6a9');
      k.box(1.7, 2.4, 0.15, [0, 1.2, 7.95], '#513827');
      if (spanish) {
        // Galerie po stranách a náznak tmavomodrého středu kupole. Nejde o přesné rozměry ani vzory výmalby.
        for (const x of [-4.25, 4.25]) {
          k.box(2.4, 0.32, 13, [x, 4, -0.5], trim);
          k.box(0.13, 0.8, 13, [x - Math.sign(x) * 1.12, 4.5, -0.5], trim);
          for (const z of [-5, -1, 3]) k.box(0.3, 4, 0.3, [x - Math.sign(x) * 1.1, 2, z], trim, true);
        }
        k.geo(new THREE.SphereGeometry(3.35, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 6, -0.5], '#334360');
      } else {
        // Dvě lodi oddělené pilíři; žebra a klenby pouze načrtnuté, bez vybavení bohoslužby.
        for (const z of [-4, 3]) {
          k.box(0.66, 4.4, 0.66, [0, 2.2, z], trim, true);
          k.box(0.85, 0.25, 0.85, [0, 4.35, z], trim);
        }
        for (const x of [-2.75, 2.75]) {
          k.geo(new THREE.CylinderGeometry(2.75, 2.75, 15.8, 12, 1, true, -Math.PI / 2, Math.PI), [x, 3.2, 0], '#c3b397', [-Math.PI / 2, 0, 0]);
        }
        k.box(2.0, 0.38, 2.4, [0, 0.19, -0.5], '#827a69', true);
      }
      k.spot(0, 6.9, 'ix.leave', exit);
      const title = spanish ? 'visit.spanish' : 'visit.oldNew';
      k.spot(1.7, 0, 'visit.read', info(title, spanish ? 'visit.spanishNote' : 'visit.oldNewNote'));
      k.scene.add(new THREE.HemisphereLight('#fff0ce', '#a8a2ac', 2.1));
      return k.finish({ x: 0, z: 5.4 });
    });
  }

  deps.interiors.custom.set('josefov-cemetery', (_name, exit) => {
    const k = new Kit({ x0: -3.6, x1: 3.6, z0: -9, z1: 9 }, '#abc2d7');
    k.box(8, 0.2, 18, [0, -0.1, 0], '#767a54');
    k.box(2.2, 0.04, 18, [0, 0, 0], '#9f947e');
    for (const side of [-1, 1]) {
      k.box(0.35, 2.6, 18, [side * 3.6, 1.3, 0], '#9f9277');
      // Nízké kameny podél návštěvnické pěšiny, jen anonymní siluety bez čitelných nápisů.
      for (let i = 0; i < 13; i++) {
        const h = 0.42 + (i % 5) * 0.14;
        const x = side * (1.72 + (i % 3) * 0.48), z = -7.6 + i * 1.1;
        k.box(0.5, h, 0.19, [x, h / 2, z], i % 2 ? '#8a8070' : '#b0a58a', true, Math.sin(i * 3) * 0.32);
      }
    }
    for (const z of [-9, 9]) k.box(7.5, 2.6, 0.3, [0, 1.3, z], '#9f9277');
    k.box(1.55, 2.2, 0.12, [0, 1.1, 8.82], '#534c43');
    k.spot(0, 7.7, 'ix.leave', exit);
    k.spot(0, -4.5, 'visit.read', info('visit.cemetery', 'visit.cemeteryNote'));
    k.scene.add(new THREE.HemisphereLight('#e7efff', '#aca397', 2.2));
    return k.finish({ x: 0, z: 6.1 });
  });
}
