// Kamenná zvonice, Mockerův vysoký krov s vyhlídkovými vikýři a štíhlou střední vížkou.
import { distantTower } from './distantTower';
import type { TowerKit } from './towerModels';

const stone = '#887c68',
  ashlar = '#ac9d82',
  slate = '#606970',
  copper = '#71877f';
export function jindrisskaTower(k: TowerKit) {
  k.matteOnly = true;
  const w = 11.76,
    d = 10.75;
  k.wall([-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], 33.1);
  if (k.lod === 2) {
    // V LOD datech zbývá ze zvonice jediný blok (10 tr.). Zachovat výšku i tmavou špici.
    distantTower(k, [[-6.97, -6.46], [6.97, -6.46], [0, 6.46]], 33.1, [0, 65.7, 0], stone, slate);
    return;
  }
  k.box(0, 0, w, d, -k.under, 33.1, stone);
  k.box(0, 0, w + 0.6, d + 0.6, 32.45, 33.2, ashlar);
  k.parapet([-6.1, -5.7, 6.1, -5.7, 6.1, 5.7, -6.1, 5.7], 33.2, 33.8, 0.22, stone);
  k.hipRoof(0, 0, w - 0.7, d - 0.7, 1.3, 33.2, 54.2, slate);
  k.prism(0, 0, 1.02, 8, 52.4, 56.5, copper);
  k.spire(0, 0, 1.22, 8, 56.5, 65, copper);
  k.spire(0, 0, 0.12, 4, 65, 65.7, '#a99665');
  for (const x of [-w / 2, w / 2])
    for (const z of [-d / 2, d / 2]) {
      k.turret(x, z, 1.05, 31.8, 36.9, 44, stone, copper);
    }
  for (const s of [-1, 1]) {
    k.hipRoof(0, s * 2.15, 2.4, 2.2, 0, 47, 51.4, slate);
    k.box(0, s * 2.15, 1.8, 1.9, 45.1, 47.1, stone);
    k.window(0, s * 3.1, 0, s, 45.4, 1.05, 1.25);
  }
  // Na uličních čelech hodiny v trojúhelném štítu, o patro níže dvojice lomených oken.
  for (const s of [-1, 1]) {
    k.hipRoof(0, (s * d) / 2, 5.3, 0.85, 0, 33.1, 36.5, stone);
    const start = k.group.children.length;
    k.clock(0, 33.6, d / 2 + 0.45, 1.23);
    if (!k.lod) {
      k.box(-0.26, d / 2 + 0.65, 0.55, 0.06, 33.55, 33.65, '#efda9d');
      k.box(0, d / 2 + 0.65, 0.08, 0.06, 33.6, 34.4, '#efda9d');
    }
    if (s < 0) for (const child of k.group.children.slice(start)) child.rotation.y = Math.PI;
  }
  k.windows4(0, 0, w, d, [24], 2, 2.6, 5.3);
  if (k.lod < 2) {
    for (const y of [6.8, 14, 22.4]) k.box(0, 0, w + 0.22, d + 0.22, y, y + 0.28, ashlar);
    k.windows4(0, 0, w, d, [8.1, 15.2], 1, 0.8, 2);
    k.window(0, d / 2, 0, 1, 0, 2.5, 3.8, '#433e37');
  }
  if (!k.lod) {
    // Nárožní kvádry přerušují tmavou plochu pískovce.
    for (let i = 0; i < 18; i++)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          const width = i % 2 ? 0.8 : 1.15;
          k.box(
            (sx * (w - width)) / 2,
            (sz * (d - 0.8)) / 2,
            width + 0.08,
            0.88,
            1 + i * 1.72,
            1.48 + i * 1.72,
            ashlar,
          );
        }
  }
}
