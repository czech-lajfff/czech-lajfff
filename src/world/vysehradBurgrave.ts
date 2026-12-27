// Staré purkrabství na Vyšehradě. Sedlo podle IPR Praha, CC BY 4.0, p2-11, objekt 124150.
// Rozteče otvorů odhadem z https://commons.wikimedia.org/wiki/File:Staré_purkrabství_(Vyšehrad).jpg
import { Color, Vector3 } from 'three';
import { portalParts, type PortalMesh, type P } from './portalParts';
import { COVER } from './roofDetails';

export const BURGRAVE = 49810585;
export const BURGRAVE_RIDGE = 55.8;
const eave = 50.9;
const points: P[] = [
  [-296.8, eave, 2724.5], [-264.1, eave, 2721.4], [-263.1, eave, 2732.4], [-295.7, eave, 2735.5],
  [-263.6, BURGRAVE_RIDGE, 2726.9], [-296.2, BURGRAVE_RIDGE, 2730.1],
];
const faces = [[5, 2, 4], [2, 5, 3], [5, 1, 0], [1, 5, 4]];
export const burgraveRoof = () => Float32Array.from(faces.flatMap(face => face.flatMap(i => points[i])));
const lime = new Color('#dfd4bc'), clay = new Color('#b45836'), stone = new Color('#ad9b80');
const glass = new Color('#383632'), oak = new Color('#543d2e');

export function burgrave(gb: PortalMesh, footprint: ArrayLike<number>, base: number, tile?: [number, number]) {
  const mesh: PortalMesh = {
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz) => tile
      ? gb.vert(x, y, z, nx, ny, nz, ...tile, 1)
      : gb.vert(x, y, z, nx, ny, nz, x * nz - z * nx, y - base, 0.3),
  };
  // Kolizní obvod je z OSM. Okapy IPR přesahují líc zhruba o půl metru.
  // V obou dlaždicích začíná obrys jihozápadním rohem, park je na severu.
  const walls: P[] = [1, 2, 3, 0].map(i => [footprint[2*i], eave, footprint[2*i+1]]);
  for (let i = 0; i < 4; i++) {
    const [x,,z] = walls[i], [u,,v] = walls[(i + 1) % 4];
    const { flat, half } = portalParts(mesh, 0, [u, v], [x, z]);
    gb.setColor(lime);
    flat(-half, half, base - 3, eave, 0);
    // Spoj líc OSM s okapem IPR. Dlouhé strany mají vodorovný podhled,
    // na krátkých uzavírá štít vějíř až ke skutečnému konci hřebene.
    const j = (i + 1) % 4;
    const face = (a: P, b: P, c: P) => {
      const n = new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...c).sub(new Vector3(...a))).normalize();
      const vertex = (p: P) => mesh.vert(...p, n.x, n.y, n.z, 0, 0, 0);
      gb.tri(vertex(a), vertex(b), vertex(c));
    };
    if (i === 1 || i === 3) {
      const ridge = points[i === 1 ? 4 : 5];
      face(walls[j], walls[i], ridge);
      face(walls[i], points[i], ridge);
      face(points[j], walls[j], ridge);
    } else {
      face(points[i], points[j], walls[j]);
      face(points[i], walls[j], walls[i]);
    }
    const opening = (s: number, y: number, width: number, height: number, color = glass) => {
      const a = s - width / 2, b = s + width / 2;
      if (!tile) {
        gb.setColor(stone);
        flat(a - 0.1, b + 0.1, y - 0.1, y + height + 0.1, 0.035);
      }
      gb.setColor(color);
      flat(a, b, y, y + height, 0.07);
    };
    // K parku tři vysoká okna, pod prostředním dveře. K baště je zeď bez výloh.
    if (i === 0) {
      for (const s of [-11.6, -0.5, 8.6]) opening(s, 47.5, 1.15, 1.95);
      opening(-0.5, 44.6, 1.2, 2.65, oak);
      opening(11.5, 44.6, 2.3, 2.8, oak);
    } else if (i === 1) {
      opening(0, 47.5, 1, 1.8);
      if (!tile) opening(0, 52.3, 0.28, 0.42);
    }
  }
  gb.setColor(clay);
  for (const [a, b, c] of faces) {
    const p = (i: number) => new Vector3(...points[i]);
    const n = p(b).sub(p(a)).cross(p(c).sub(p(a))).normalize();
    const vertex = (i: number) => {
      const [x, y, z] = points[i];
      return tile ? gb.vert(x, y, z, n.x, n.y, n.z, ...tile, 0)
        : gb.vert(x, y, z, n.x, n.y, n.z, x * n.z - z * n.x, -1 - (y - eave) / Math.hypot(n.x, n.z), COVER.tile, -1 - (y - eave));
    };
    gb.tri(vertex(a), vertex(b), vertex(c));
  }
}
