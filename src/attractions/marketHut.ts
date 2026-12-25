// Dřevěná bouda trhu (vánoční trh na Staroměstském náměstí, Matějská pouť): procedurální z kvádrů, obecný tvar.
// Čelo s pultem míří na +z, počátek na zemi pod středem půdorysu (3,2 × 2,2 m).
import * as THREE from 'three';

export interface HutPart {
  /** neindexovaná geometrie bez UV (position, normal) */
  geo: THREE.BufferGeometry;
  color: string;
  /** svítící díl (řetěz světel pod okapem): kreslí se svítícím materiálem, mimo dávky barev */
  glow?: boolean;
  /** prosvětlený otvor prodejního okna: na vánočním trhu svítí teplým světlem zevnitř (vlastní materiál) */
  lit?: boolean;
}

/** strop trojúhelníků boudy (tests/unit/cityModels.test.ts); trh má 16–18 bud, Silvestr na náměstí má malou rezervu */
export const HUT_MAX_TRIS = 80;

function prep(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry {
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  out.deleteAttribute('uv');
  return out;
}

/**
 * Díly boudy: korpus, prosvětlený otvor prodejního okna, pult, vyklopená okenice jako stříška, sedlová střecha
 * s přesahy (hřeben podél čela), štíty a řetěz světel pod okapem. 76 trojúhelníků.
 */
export function marketHutParts(roof = '#b23a2e', wood = '#7a5233'): HutPart[] {
  const W = 3.2, D = 2.2, H = 2.3, ridge = 3.3, eave = H, half = D / 2 + 0.15;
  const slope = Math.atan2(ridge - eave, half);
  const len = Math.hypot(ridge - eave, half);
  const gable = (side: number) => {
    // trojúhelník štítu v rovině x = side·W/2, normála ven (±x)
    const g = new THREE.BufferGeometry();
    const x = (side * W) / 2;
    const v = side > 0 ? [x, eave, D / 2, x, eave, -D / 2, x, ridge - 0.05, 0] : [x, eave, -D / 2, x, eave, D / 2, x, ridge - 0.05, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  };
  const opening = new THREE.PlaneGeometry(W - 0.4, 1.05);
  return [
    { geo: prep(new THREE.BoxGeometry(W, H, D), 0, H / 2, 0), color: wood },
    { geo: prep(opening, 0, 1.62, D / 2 + 0.006), color: '#d9a35a', lit: true },
    { geo: prep(new THREE.BoxGeometry(W - 0.1, 0.06, 0.42), 0, 1.07, D / 2 + 0.2), color: '#a8774a' },
    { geo: prep(new THREE.BoxGeometry(W - 0.3, 0.04, 0.55), 0, 2.12, D / 2 + 0.25, 0.35), color: '#5f3e24' },
    { geo: prep(new THREE.BoxGeometry(W + 0.4, 0.08, len), 0, (eave + ridge) / 2, half / 2, slope), color: roof },
    { geo: prep(new THREE.BoxGeometry(W + 0.4, 0.08, len), 0, (eave + ridge) / 2, -half / 2, -slope), color: roof },
    { geo: gable(1), color: wood },
    { geo: gable(-1), color: wood },
    { geo: prep(new THREE.BoxGeometry(W, 0.07, 0.07), 0, eave - 0.06, half - 0.05), color: '#ffcc66', glow: true },
  ];
}
