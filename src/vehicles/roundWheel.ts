// Kulaté kolo nákladních a pracovních vozů pro Ultra: profil pneumatiky s drážkami, ráfek s otvory a šrouby.
// Běžné kvality mají dál válec z `wheelGeo`.
import * as THREE from 'three';
import { ColorGeo } from './colorGeo';

/** dílů po obvodu; od tohoto počtu staví `appendBatchWheels` podrobné kolo */
export const ROUND_WHEEL = 56;
const TYRE = '#151515', RIM = '#b4b9bf', HUB = '#7d8388', DARK = '#1f2124';
type Profile = readonly (readonly [x: number, r: number])[];

/** Kolo se středem v počátku, vnější stranou k `side`; `deep` = zadní kolo s ráfkem hluboko uvnitř, přední má náboj ven. */
export function roundWheelGeo(r: number, w: number, side: number, deep: boolean): ColorGeo {
  const g = new ColorGeo(), h = w / 2, rim = r * 0.6;
  const put = (geo: THREE.BufferGeometry, color: string) => {
    geo.deleteAttribute('uv');
    if (side < 0) geo.rotateY(Math.PI);
    g.add(geo, color);
  };
  // profil (napříč, poloměr) od vnitřní strany k vnější → rotační plocha kolem osy x; jeden vrchol míří dolů
  const lathe = (p: Profile, color: string) =>
    put(new THREE.LatheGeometry(p.map(([x, q]) => new THREE.Vector2(q, x)), ROUND_WHEEL).rotateZ(-Math.PI / 2), color);
  const tread = [-0.36, 0, 0.36].flatMap((k): Profile => { const c = k * h; return [[c - 0.009, r], [c - 0.006, r - 0.01], [c + 0.006, r - 0.01], [c + 0.009, r]]; });
  lathe([[-h + 0.012, rim], [-h, rim + (r - rim) * 0.45], [-h + 0.012, r - 0.022], [-h + 0.036, r], ...tread,
    [h - 0.036, r], [h - 0.012, r - 0.022], [h, rim + (r - rim) * 0.45], [h - 0.012, rim]], TYRE);
  lathe([[-h + 0.012, rim], [-h + 0.02, 0]].reverse() as unknown as Profile, DARK);
  const disc = deep ? h - 0.36 * w : h - 0.045, hub = deep ? disc + 0.05 : h + 0.008;
  lathe([[h - 0.012, rim], [h - 0.004, rim - 0.008], [h - 0.014, rim - 0.02], [disc, rim * 0.86], [disc + 0.012, rim * 0.62], [hub - 0.012, rim * 0.46]], RIM);
  lathe([[hub - 0.012, rim * 0.46], [hub, rim * 0.4], [hub, rim * 0.24], [hub + 0.03, rim * 0.2], [hub + 0.034, 0]], HUB);
  const around = (n: number, q: number, x: number, make: () => THREE.BufferGeometry, color: string) => {
    for (let i = 0; i < n; i++) { const a = (i + 0.5) * 2 * Math.PI / n; put(make().translate(x, Math.cos(a) * q, Math.sin(a) * q), color); }
  };
  around(8, rim * 0.74, disc + 0.009, () => new THREE.CircleGeometry(rim * 0.085, 12).rotateY(Math.PI / 2), DARK);
  around(10, rim * 0.33, hub + 0.007, () => new THREE.CylinderGeometry(0.011, 0.011, 0.016, 6).rotateZ(-Math.PI / 2), RIM);
  return g;
}
