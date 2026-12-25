// Prachárna na Vyšehradě, OSM 49810584. Datový podklad © IPR Praha, CC BY 4.0,
// p2-11, objekt 123063. Čtyři trojúhelníky sedla v lokálních metrech.
// Pohled od řeky https://commons.wikimedia.org/wiki/File:Vysehrad_as_seen_over_the_Vltava_from_Cisarska_louka_732.jpg
import { Color, Vector3 } from 'three';
import { portalParts, type PortalMesh, type P } from './portalParts';
import { COVER } from './roofDetails';

export const PRACHARNA = 49810584;
export const POWDER_RIDGE = 51.8;
const eave = 47.3;
const corners: P[] = [
  [-350.1,eave,2657.7], [-340.1,eave,2661.6], [-344.9,eave,2674.3], [-355,eave,2670.4],
  [-342.6,POWDER_RIDGE,2668.1], [-352.6,POWDER_RIDGE,2664.2],
];
const faces = [[4,5,0],[0,1,4],[4,2,3],[3,5,4]];
export const powderRoof = () => Float32Array.from(faces.flatMap(([a,b,c]) => [a,c,b].flatMap(i => corners[i])));
const stone = new Color('#877969'), lime = new Color('#eadbb7'), clay = new Color('#91472e');
const reveal = new Color('#c3ae89'), glass = new Color('#38332d'), oak = new Color('#60412d');

export function pracharna(gb: PortalMesh, base: number, tile?: [number,number]) {
  const mesh: PortalMesh = {
    setColor: c => gb.setColor(c),
    tri: (a,b,c) => gb.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => tile
      ? gb.vert(x,y,z,nx,ny,nz,...tile,1)
      : gb.vert(x,y,z,nx,ny,nz,x*nz-z*nx,y-base,0.3),
  };
  for (let i=0;i<4;i++) {
    const [x,,z] = corners[i], [u,,v] = corners[(i+1)%4];
    const { flat, half } = portalParts(mesh,0,[u,v],[x,z]);
    gb.setColor(stone);
    flat(-half,half,base-3,41.6,0);
    gb.setColor(lime);
    flat(-half,half,41.6,eave,0);
    if (i===1 || i===3) {
      const p = corners[i===1 ? 4 : 5];
      const len = 2*half, nx = (v-z)/len, nz = (x-u)/len;
      const apex = mesh.vert(...p,nx,0,nz,0,0,0);
      gb.tri(mesh.vert(u,eave,v,nx,0,nz,0,0,0),mesh.vert(x,eave,z,nx,0,nz,0,0,0),apex);
    }
    if (i===0) {
      // Vstup z parkové cesty u bodu Galerie Vyšehrad.
      gb.setColor(oak);
      flat(-2.28,-0.65,37.75,41.63,0.06);
    }
    if (i===3 || i===1) for (const s of [-2.7,2.7]) {
      gb.setColor(reveal);
      if (!tile) flat(s-0.64,s+0.64,43.53,44.86,0.04);
      gb.setColor(glass);
      flat(s-0.45,s+0.45,43.7,44.7,0.09);
    }
  }
  gb.setColor(clay);
  for (const [a,b,c] of faces) {
    const point = (i: number) => new Vector3(...corners[i]);
    const n = point(c).sub(point(a)).cross(point(b).sub(point(a))).normalize();
    const vert = (i: number) => {
      const [x,y,z] = corners[i];
      return tile ? gb.vert(x,y,z,n.x,n.y,n.z,...tile,0)
        : gb.vert(x,y,z,n.x,n.y,n.z,x*n.z-z*n.x,-1-(y-eave)/Math.hypot(n.x,n.z),COVER.tile,-1-(y-eave));
    };
    gb.tri(vert(a),vert(c),vert(b));
  }
}
