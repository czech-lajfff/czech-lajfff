// Morzinský palác, Nerudova 5. Fotografie po obnově a popis soch:
// https://www.npu.cz/cs/novinky/129662-sidlo-rumunske-ambasady-na-male-strane-ma-opravenou-fasadu
import { Color, Vector2, Vector3 } from 'three';
import { clamp, ringArea } from '../core/util';
import { triangulateBuildingShape } from './buildingTriangulation';
import { portalParts, type P, type PortalMesh } from './portalParts';
import { clipPanel } from './iprClip';
import type { PartyWalls } from './iprPartyWalls';
import { COVER } from './roofDetails';
import { wingRoof } from './wingRoof';

export const MORZIN = 86177;

const east = [-1437.3, -112.1], west = [-1479.6, -108.6];
const cx = (east[0] + west[0]) / 2, cz = (east[1] + west[1]) / 2;
const width = Math.hypot(west[0] - east[0], west[1] - east[1]);
const ux = (west[0] - east[0]) / width, uz = (west[1] - east[1]) / width;
const point = (s: number, d: number) => [cx + ux * s - uz * d, cz + uz * s + ux * d];
// Předstup v obrysu kolísá mezi 0,57 a 1,54 m i se sokly a pilastry.
// Čistý líc mezi těmito prvky má přibližně 0,9 m, nároží jej obloukem sváže s křídlem.
const center = 8.55, bevel = 0.28, centerFace = center-bevel, projection = 0.90;

// Podrobný obrys OSM 86177 z t_-3_-1. V LOD je jen obdélníkový obal,
// který by zastřešil nádvoří i část sousedních domů.
const outer = [-1435.1,-76.6, -1434.2,-71.4, -1433.4,-63.4, -1448,-62.4, -1448.3,-67.3, -1471.9,-66.1, -1473.2,-45.9,
  -1451.2,-40, -1452.8,-31.7, -1460.5,-34, -1460,-35.2, -1462.6,-36.1, -1462.7,-35.8, -1469.5,-37.4, -1469.4,-37.7,
  -1481.6,-40.9, -1480.5,-55, -1480.1,-64.7, -1474.3,-64.7, -1473.9,-72.2, -1473.2,-72.2, -1476.2,-87.3, -1477,-90.3,
  -1475,-90.5, -1475.9,-97.5, -1478,-97.1, ...west, -1467.3,-110.7, -1467.3,-111.1, -1466.1,-110.9, -1466.2,-111.1,
  -1465.7,-111.3, -1461.9,-111.4, -1462.1,-111.2, -1461.6,-111.1, -1461.6,-111.3, -1461,-111.3, -1460.7,-111.7,
  -1460.3,-111.2, -1457.6,-111.3, -1457.3,-111.8, -1456.9,-111.3, -1456.4,-111.5, -1456.4,-111.3, -1455.9,-111.3,
  -1456.1,-111.6, -1455.4,-111.9, -1451.7,-111.7, -1451.7,-111.5, -1450.7,-111.7, -1450.6,-112, -1450.2,-111.6,
  -1438.3,-112, -1437.8,-112.4, ...east, -1436.4,-93].map(Math.fround);
const court = [-1468.2,-77.4, -1461.6,-77.5, -1461.8,-72.8, -1457.3,-73, -1457.4,-73.2, -1452.5,-73.4,
  -1452.4,-73.2, -1448.3,-73.4, -1448.5,-77.6, -1443.2,-77.9, -1444.2,-92.5, -1464.5,-91.7,
  -1464.3,-91, -1470.1,-90].map(Math.fround);
const frontStart = 26, frontEnd = 54;
// Společné hrany s 31616517, 31616514 a 5651347 ve vydané dlaždici.
const partyEdges = new Set([13, 14, 18, 19, 21, 55]);
const footprint = [outer, court].map(ring => {
  const points: [number, number][] = [];
  for (let i = 0; i < ring.length; i += 2) points.push([ring[i], ring[i + 1]]);
  points.push(points[0]);
  return points;
});
const streetBand = -0.08;
const roofStrip = (from: number, to: number) => clipPanel(footprint, [
  [-100, from], [100, from], [100, to], [-100, to], [-100, from],
].map(([s, d]) => point(s, d) as [number, number]));
// Členění obrysu OSM před římsou patří souvislému nízkému pásu tašek.
// Valba za ním má přímý okap, takže z každého zubu nevyrůstá další nároží.
const wingRings = roofStrip(-100, streetBand).map(rings => rings.map(ring => ring.slice(0, -1).flat()));
const streetRings = roofStrip(streetBand, 10).map(rings => rings.map(ring => ring.slice(0, -1).flat()));
const wings = wingRings.map(rings => ({ rings, roof: wingRoof(rings, 11, true) }));

// IPR, DMP po 1 m v Bpv, dlaždice 6/8. První body krytiny na bocích 225,1–225,5,
// střed 229,5–231,0, hřebeny 230–231,5 a 234,9. Okap je níž než první pixel krytiny.
// https://www.arcgis.com/home/item.html?id=b5db29c4f156475086de2d25e430d290
const sideEave = 39.9, centerEave = 44.25;
const frontStation = (x: number, z: number) => (x - cx) * ux + (z - cz) * uz;
const frontDepth = (x: number, z: number) => (z - cz) * ux - (x - cx) * uz;
const wingEave = (z: number) => sideEave - 7.8 * clamp((z + 70) / 26, 0, 1);
export const isMorzinFront = (ring: number, edge: number) => ring === 0 && edge >= frontStart && edge < frontEnd;

/** Koruna hrany OSM, s vodorovným schodem tam, kde průčelí přechází do rizalitu. */
export function morzinWallProfile(front: boolean, ax: number, az: number, bx: number, bz: number) {
  if (!front) {
    const a = wingEave(az), b = wingEave(bz);
    return { cuts: [], top: (t: number) => a + (b - a) * t };
  }
  const start = frontStation(ax, az), end = frontStation(bx, bz);
  const cuts = [-center, center].map(s => (s - start) / (end - start))
    .filter(t => t > 1e-4 && t < 1 - 1e-4).sort((a, b) => a - b);
  return { cuts, top: (t: number) => Math.abs(start + (end - start) * t) < center ? centerEave : sideEave };
}

export function morzinBodyTop(x: number, z: number): number {
  return Math.abs(frontStation(x, z)) < center && frontDepth(x, z) >= -15 ? centerEave : wingEave(z);
}
// DMR (chodník před průčelím): Bpv 210,51 na východě, 211,58 u středu, 212,98 na západě.
// Herní výšky jsou od Bpv 185,1.
const pavement = (s: number) => 26.48 + 0.067 * s;

const plaster = new Color('#e7cda6'), trim = new Color('#f4ddba'), sill = new Color('#d9bc98');
const plinth = new Color('#aa9077'), stone = new Color('#9e8264'), sculpture = new Color('#9a826b');
const paint = new Color('#f3ebd7'), glass = new Color('#627077'), oak = new Color('#49332a');
const metal = new Color('#4a4036'), tileColor = new Color('#a65c44');
const atlasStone = new Color('#8d7f70'), drapery = new Color('#817361');

// Osově souměrné průčelí má pět os uprostřed a čtyři po každé straně.
const axes = [-19.45,-16.3,-13.1,-10.05,-6.8,-3.38,0,3.38,6.8,10.05,13.1,16.3,19.45];

// Torza, ohnuté končetiny a pláště nosných postav podle detailů Brokofových soch.
// https://commons.wikimedia.org/wiki/Category:Morzinsk%C3%BD_pal%C3%A1c
function atlas(mesh: PortalMesh, quad: ReturnType<typeof portalParts>['quad'], s: number, y: number, d: number,
  h: number, side: number, distant: boolean): void {
  const at = (u: number,v: number,w: number): P => [s+side*u*h,y+v*h,d+w*h];
  /** Profil má osu, dva poloměry a jednotlivé stupně posunuté podle postoje postavy. */
  const tube = (profile: readonly (readonly [number,number,number,number,number])[], sides: number) => {
    const nodes = profile.map(([a,b,c]) => new Vector3(...at(a,b,c)));
    const rings = nodes.map((p,i) => {
      const axis = nodes[Math.min(i+1,nodes.length-1)].clone().sub(nodes[Math.max(0,i-1)]).normalize();
      const u = new Vector3(0,0,1).cross(axis).normalize(), v = axis.clone().cross(u);
      return Array.from({length:sides},(_,j) => {
        const theta = (j+.5)*Math.PI*2/sides;
        const radial = u.clone().multiplyScalar(Math.cos(theta)).addScaledVector(v,Math.sin(theta));
        const world = p.clone().addScaledVector(u,h*profile[i][3]*Math.cos(theta)).addScaledVector(v,h*profile[i][4]*Math.sin(theta));
        const point: P = [world.x,world.y,world.z], normal: P = [radial.x,radial.y,radial.z];
        return { point, normal };
      });
    });
    for (let i=0;i<rings.length-1;i++) for (let j=0;j<sides;j++) {
      const k = (j+1)%sides, a = rings[i][j], b = rings[i][k], c = rings[i+1][k], d = rings[i+1][j];
      const out: P = [a.normal[0]+b.normal[0],a.normal[1]+b.normal[1],a.normal[2]+b.normal[2]];
      quad(a.point,b.point,c.point,d.point,out,[a.normal,b.normal,c.normal,d.normal]);
    }
  };
  mesh.setColor(atlasStone);
  const sides = distant ? 4 : 6;
  tube([[.015,.34,-.014,.098,.061],[.01,.50,.006,.105,.067],[.015,.62,.023,.077,.061],
    [0,.75,.054,.126,.069],[-.008,.84,.065,.09,.055]],sides);
  tube([[-.006,.80,.069,.061,.061],[-.018,.88,.089,.059,.054],[-.025,.94,.085,.057,.062],
    [-.026,.978,.071,0,0]],sides);
  // Úzké nohy u ostění mají stejný čelní profil i se čtyřmi stěnami.
  tube([[-.09,0,.02,.026,.037],[-.09,.23,.04,.039,.037],[-.04,.46,.015,.057,.055]],4);
  tube([[.074,0,.054,.030,.037],[.09,.215,.005,.037,.034],[.057,.435,-.015,.054,.052]],4);
  // Vnitřní ruka obou postav sahá k ostění. Jen východní postava má vnější loket nad hlavou.
  tube([[-.08,.78,.055,.061,.053],[-.17,.758,.025,.048,.045],[-.23,.818,-.009,.033,.031],
    [-.26,.865,-.021,.028,.029]],sides);
  if (side < 0) {
    tube([[.078,.77,.038,.057,.044],[.155,.925,.039,.046,.039],[.101,.987,.002,.033,.032],
      [.017,.968,.002,.038,.028]],sides);
  } else {
    tube([[.079,.778,.024,.054,.042],[.147,.66,-.018,.044,.034],[.096,.53,.022,.028,.029]],sides);
  }
  if (!distant) {
    const nose = at(-.025,.887,.159);
    quad(at(-.011,.900,.128),at(-.04,.896,.129),nose,nose,[0,0,1]);
    quad(at(-.04,.896,.129),at(-.024,.866,.138),nose,nose,[0,0,1]);
  }
  mesh.setColor(drapery);
  // Lomené pásy od ramene po bok tvoří záhyby a podél zad dosedají k ostění.
  const folds = [[.076,.82,.025],[.108,.64,.001],[.095,.48,.074],[.128,.33,.041],[.123,.133,.015],[.115,.05,-.015]] as const;
  const hem = (i: number) => {
    const [u,v,w] = folds[i];
    return [at(u-.045,v,w),at(u+.045,v,w+.045),at(u+.092,v,w-.061)] as const;
  };
  for (let i=0;i<folds.length-1;i++) {
    const [a,b,c] = hem(i), [d,e,f] = hem(i+1);
    quad(a,d,e,b,[0,0,1]);
    quad(b,e,f,c,[side,0,1]);
  }
}

export function morzinRoof(mesh: PortalMesh, tile?: [number, number]): void {
  // Střecha po křídlech s volným dvorem. Stejná výška a půdorys i v přehledu.
  mesh.setColor(tileColor);
  const roofFace = (a: P, b: P, c: P, run = a, ux = 1, uz = 0) => {
    const u = new Vector2(b[0]-a[0],b[2]-a[2]), v = new Vector2(c[0]-a[0],c[2]-a[2]);
    const dy = b[1]-a[1], ey = c[1]-a[1], ny = -u.cross(v);
    if (Math.abs(ny) < 1e-6) return;
    if (ny < 0) { roofFace(a,c,b,run,ux,uz); return; }
    const nx = dy*v.y-u.y*ey, nz = u.x*ey-dy*v.x, len = Math.hypot(nx,ny,nz);
    const ids = [a,b,c].map(([x,y,z]) => tile ? mesh.vert(x,y,z,nx/len,ny/len,nz/len,...tile,0,-1-Math.max(0,y-run[1]))
      : mesh.vert(x,y,z,nx/len,ny/len,nz/len,(x-run[0])*ux+(z-run[2])*uz,
        -1-Math.abs((z-run[2])*ux-(x-run[0])*uz),COVER.tile,-1-Math.max(0,y-run[1])));
    mesh.tri(ids[0],ids[1],ids[2]);
  };
  const cap = (rings: number[][], depth: number) => {
    const pts = rings.map(ring => Array.from({length: ring.length/2},(_,i) => new Vector2(ring[2*i],ring[2*i+1])));
    const points = pts.flat().map(({x,y:z}): P => [x,wingEave(z) + .62 * depth,z]);
    for (const [a,b,c] of triangulateBuildingShape(pts[0],pts.slice(1))) roofFace(points[a],points[b],points[c]);
  };
  for (const { rings, roof } of wings) {
    for (const face of roof?.faces ?? []) {
      const [ax,az,bx,bz] = face.eave, len = Math.hypot(bx-ax,bz-az);
      const points = face.points.map(([x,z,d]): P => [x,wingEave(z)+.62*d,z]);
      for (const [a,b,c] of face.tris) roofFace(points[a],points[b],points[c],[ax,wingEave(az),az],(bx-ax)/len,(bz-az)/len);
    }
    // Zaklopit úzké záhyby i v případě, že se valbu nepodaří rozdělit.
    for (const ringsAtTop of roof?.cap ?? [rings]) cap(ringsAtTop, roof?.depth ?? 0);
  }
  for (const rings of streetRings) cap(rings, 0);

  // Vyšší křídlo je vidět od Petřína i na konci ulice. Uzavírá je vlastní valba.
  const p = (s: number,y: number,d: number): P => {
    const [x,z] = point(s,d);
    return [x,y,z];
  };
  mesh.setColor(tileColor);
  const a = p(-centerFace,centerEave,projection), b = p(centerFace,centerEave,projection);
  const c = p(center,centerEave,-15), d = p(-center,centerEave,-15);
  const r = p(-3.1,49.8,-7.2), t = p(3.1,49.8,-7.2);
  const m = p(center-.07,centerEave,.51), n = p(-center+.07,centerEave,.51);
  const j = p(center,centerEave,0), k = p(-center,centerEave,0);
  for (const [x,y,z] of [[a,b,t],[a,t,r],[b,m,t],[m,j,t],[j,c,t],[c,d,r],[c,r,t],[d,k,r],[k,n,r],[n,a,r]]) {
    const ring = [x,y,z,x].map(([px,,pz]): [number, number] => [px,pz]);
    const bx = y[0] - x[0], bz = y[2] - x[2], cx = z[0] - x[0], cz = z[2] - x[2];
    const area = bx * cz - bz * cx;
    for (const clipped of clipPanel(footprint, ring)) {
      const points = clipped.map(loop => loop.slice(0, -1).map(([px, pz]) => new Vector2(px, pz)));
      const verts = points.flat().map(({ x: px, y: pz }): P => {
        const dx = px - x[0], dz = pz - x[2];
        const u = (dx * cz - dz * cx) / area, v = (bx * dz - bz * dx) / area;
        return [px, x[1] + u * (y[1] - x[1]) + v * (z[1] - x[1]), pz];
      });
      for (const [i,j,k] of triangulateBuildingShape(points[0], points.slice(1))) roofFace(verts[i],verts[j],verts[k],a,ux,uz);
    }
  }
}

export function morzinPalace(mesh: PortalMesh, tile?: [number, number], party?: PartyWalls): void {
  const lod = tile ? {
    setColor: (c: Color) => mesh.setColor(c),
    tri: (a: number, b: number, c: number) => mesh.tri(a,b,c),
    vert: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => mesh.vert(x,y,z,nx,ny,nz,...tile,1),
  } : mesh;
  const { flat, quad, block, lathe, pane, half } = portalParts(lod, 0, east, west);
  const relief = (s0: number, s1: number, y0: number, y1: number, d0: number, d1: number) =>
    tile || s1-s0 < .65 ? flat(s0,s1,y0,y1,d1) : block(s0,s1,y0,y1,d0,d1);

  mesh.setColor(plaster);
  for (const ring of [outer,court]) {
    const sign = Math.sign(ringArea(ring)) * (ring === court ? -1 : 1);
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const ax = ring[i], az = ring[i+1], bx = ring[j], bz = ring[j+1];
      if (ring === outer && isMorzinFront(0, i / 2)) continue;
      const len = Math.hypot(bx - ax,bz - az), nx = sign * (bz - az) / len, nz = sign * (ax - bx) / len;
      const wall = (x: number, y: number, z: number) => tile
        ? mesh.vert(x,y,z,nx,0,nz,...tile,1) : mesh.vert(x,y,z,nx,0,nz,0,y - 22,0);
      const bottom = 21, aTop = wingEave(az), bTop = wingEave(bz);
      // Společná zeď se porovnává jako obdélník. Šikmý díl nad ním
      // doplní stejný okap i tam, kde se výška od jednoho konce mění.
      const top = ring === outer && partyEdges.has(i / 2) ? Math.min(aTop, bTop) : undefined;
      const a = wall(ax,bottom,az), b = wall(bx,bottom,bz);
      const c = wall(bx,top ?? bTop,bz), d = wall(ax,top ?? aTop,az);
      const tri = (a: number, b: number, c: number) => sign > 0 ? mesh.tri(a,c,b) : mesh.tri(a,b,c);
      tri(a,b,c);
      tri(a,c,d);
      if (top !== undefined) {
        party?.add(ax, az, bx, bz, { owner: MORZIN, outward: sign > 0, eligible: true,
          low: bottom, high: Math.fround(top), start: a, end: d + 1 });
        if (bTop > top) tri(d,c,wall(bx,bTop,bz));
        else if (aTop > top) tri(d,c,wall(ax,aTop,az));
      }
    }
  }

  morzinRoof(mesh, tile);

  mesh.setColor(plaster);
  flat(-half,-center,23,sideEave,0);
  flat(center,half,23,sideEave,0);
  flat(-centerFace,centerFace,23,centerEave,projection);

  mesh.setColor(plaster);
  for (const sign of [-1,1]) {
    const s = sign*center;
    const f = sign*centerFace, mid = sign*(center - .07);
    quad([s,39.9,0],[s,39.9,-15],[s,centerEave,-15],[s,centerEave,0],[sign,0,0]);
    const corner = (y0: number, y1: number, d = 0) => {
      quad([s,y0,d],[mid,y0,.51+d],[mid,y1,.51+d],[s,y1,d],[sign,0,.2]);
      quad([mid,y0,.51+d],[f,y0,projection+d],[f,y1,projection+d],[mid,y1,.51+d],[sign,0,.5]);
    };
    corner(23,centerEave);
    mesh.setColor(plinth);
    corner(23,pavement(s)+.62,.016);
    mesh.setColor(sill);
    corner(30.55,30.78,.13);
    mesh.setColor(trim);
    corner(39.35,39.86,.24);
    mesh.setColor(plaster);
  }
  quad([-center,39.5,-15],[center,39.5,-15],[center,centerEave,-15],[-center,centerEave,-15],[0,0,-1]);

  const bands = (left: number,right: number,d: number) => {
    const molding = (bottom: number,top: number,overhang: number) => {
      flat(left,right,bottom,top,d+overhang);
      if (!tile) {
        quad([left,top,d],[right,top,d],[right,top,d+overhang],[left,top,d+overhang],[0,1,0]);
        quad([left,bottom,d],[right,bottom,d],[right,bottom,d+overhang],[left,bottom,d+overhang],[0,-1,0]);
      }
    };
    mesh.setColor(plinth);
    quad([left,23,d+.016],[right,23,d+.016],[right,pavement(right)+.62,d+.016],[left,pavement(left)+.62,d+.016],[0,0,1]);
    mesh.setColor(sill);
    molding(30.55,30.78,.13);
    mesh.setColor(trim);
    molding(39.35,39.86,.24);
    if (!tile) {
      mesh.setColor(paint);
      flat(left,right,39.31,39.35,d+.14);
    }
  };
  bands(-half,-center,0); bands(-centerFace,centerFace,projection); bands(center,half,0);
  for (const sign of [-1,1]) {
    const side = (inner: number, outer: number, y0: number, y1: number, d: number) => {
      flat(Math.min(sign*inner,sign*outer),Math.max(sign*inner,sign*outer),y0,y1,d);
    };
    mesh.setColor(plaster);
    side(center,8.94,39.86,40.31,.10);
    side(12.99,17.4,39.86,40.49,.10);
    mesh.setColor(trim);
    side(9.03,12.92,39.88,40.03,.22);
    side(9.03,12.92,40.64,40.78,.22);
    for (const s of [9.23,12.7]) side(s-.25,s+.25,39.86,40.86,.28);
    for (let s = 9.65; s < 12.55; s += tile ? .56 : .45) side(s-.055,s+.055,40.02,40.65,.14);
  }
  mesh.setColor(trim);
  relief(-center,center,43.91,44.22,projection,projection+.23);
  mesh.setColor(plaster);
  const ped = (s: number,y: number): P => [s,y,projection+.055];
  quad(ped(-5.2,44.09),ped(5.2,44.09),ped(0,46.07),ped(0,46.07),[0,0,1]);
  mesh.setColor(trim);
  for (const s of [-5.2,5.2]) {
    const tip: P = [0,46.07,projection+.29], base: P = [s,44.09,projection+.29];
    quad(base,tip,[0,46.28,projection+.29],[s,44.3,projection+.29],[0,0,1]);
    quad(ped(s,44.09),ped(0,46.07),tip,base,[0,-1,0]);
    quad(ped(s,44.3),ped(0,46.28),[0,46.28,projection+.29],[s,44.3,projection+.29],[0,1,0]);
    quad(ped(s,44.09),base,[s,44.3,projection+.29],ped(s,44.3),[Math.sign(s),0,0]);
  }

  const window = (s: number, bottom: number, top: number, w: number, d: number, row: number) => {
    const l = s-w, r = s+w, y = bottom, z = top;
    if (row === 1) {
      mesh.setColor(sill);
      flat(l-.12,r+.12,y-.11,z+.11,d+.086);
    }
    mesh.setColor(paint);
    flat(l,r,y,z,d+.103);
    mesh.setColor(glass);
    const bars = row > 0 ? 0.055 : 0.045;
    pane(Math.round((s+half)/3.2),row+2,width,() => {
      flat(l+bars,r-bars,y+bars,z-bars,d+.127);
    });
    mesh.setColor(paint);
    flat(s-.032,s+.032,y+bars,z-bars,d+.177);
    for (const f of [.39,.67]) {
      const h = y+(z-y)*f;
      flat(l+bars,r-bars,h-.027,h+.027,d+.151);
    }
    if (tile) return;
    mesh.setColor(trim);
    flat(l-.19,r+.19,y-.14,y-.035,d+.2);
    if (row === 0) {
      mesh.setColor(metal);
      for (const f of [.22,.39,.61,.78]) {
        const x = l+(r-l)*f;
        flat(x-.014,x+.014,y+.08,z-.09,d+.163);
      }
    }
  };
  for (let i = 0; i < axes.length; i++) {
    const s = axes[i], raised = Math.abs(s) < center, d = raised ? projection : 0;
    window(s,31.42,34.41,.84,d,1);
    window(s,36.16,38.41,.71,d,2);
    if (raised) window(s,41.02,43.05,.63,d,3);
    if (!raised || Math.abs(s) > 5) window(s,Math.max(27.78,pavement(s)+.74),29.52,.83,d,0);
    if (tile) continue;
    // Segmentová zvlněná nadpraží a mělké štukové pásy nad okny.
    mesh.setColor(trim);
    const pediment = [-1.12,-.35,.35,1.12], rising = [.02,.29,.29,.02];
    for (let k=0;k<pediment.length-1;k++) {
      const q = (j: number, y: number): P => [s+pediment[j],34.58+rising[j]+y,d+.17];
      quad(q(k,0),q(k+1,0),q(k+1,.15),q(k,.15),[0,0,1]);
    }
    for (const sign of [-1,1]) {
      quad([s,38.68,d+.15],[s+sign*.82,38.58,d+.15],[s+sign*.82,38.70,d+.15],[s,38.82,d+.15],[0,0,1]);
    }
  }
  for (const s of [-20.94,-14.76,-centerFace+.27,centerFace-.27,14.76,20.94]) {
    const d = Math.abs(s)<center ? projection : 0;
    mesh.setColor(sill);
    relief(s-.16,s+.16,pavement(s)+.6,39.43,d,d+.095);
  }

  // Vlevo skutečný vjezd, vpravo slepý. Obě historické busty stojí v koruně portálu.
  const portal = (s: number, blind: boolean) => {
    const radius = 1.18, spring = 29.63, base = pavement(s)-.12, d = projection;
    mesh.setColor(blind ? stone : oak);
    flat(s-radius,s+radius,base,spring,d+.10);
    const segments = tile ? 4 : 6;
    for (let i = 0; i < segments; i++) {
      const arc = (k: number,r: number,depth: number): P => [
        s-r*Math.cos(k*Math.PI/segments),spring+r*Math.sin(k*Math.PI/segments),depth,
      ];
      mesh.setColor(blind ? stone : oak);
      const origin: P = [s,spring,d+.1];
      quad(origin,arc(i,radius,d+.1),arc(i+1,radius,d+.1),arc(i+1,radius,d+.1),[0,0,1]);
      mesh.setColor(sill);
      quad(arc(i,radius,d+.25),arc(i+1,radius,d+.25),arc(i+1,1.5,d+.25),arc(i,1.5,d+.25),[0,0,1]);
    }
    if (blind) window(s,base+.5,spring-.18,.66,d+.15,0);
    else {
      mesh.setColor(metal);
      flat(s-.026,s+.026,base,spring+radius-.13,d+.136);
    }
    mesh.setColor(stone);
    for (const side of [-1,1]) {
      const k = s+side*1.35;
      relief(k-.15,k+.15,base,spring,d,d+.25);
    }
    relief(s-.69,s+.69,31.09,31.32,d,d+.53);
    mesh.setColor(sculpture);
    lathe(s,d+.23,[[.28,31.30],[.56,31.59],[.36,31.76],[.145,31.91],[.24,32.15],[0,32.34]],4);
  };
  const figure = (s: number,y: number,d: number,h: number,bust = false) => {
    mesh.setColor(sculpture);
    const v = (r: number, level: number): [number,number] => [r*h,y+level*h];
    lathe(s,d,[v(.14,0),v(bust ? .27 : .16,.58),v(.09,.88),v(0,1)],4);
  };
  portal(-3.38,false); portal(3.38,true);
  window(0,27.64,29.77,.67,projection,0);
  for (const sign of [-1,1]) {
    const s = sign*1.07, y = pavement(s);
    mesh.setColor(stone);
    relief(s-.38,s+.38,y,y+.55,projection,projection+.48);
    atlas(mesh,quad,s,y+.50,projection+.31,30.81-y-.50,sign,!!tile);
    figure(sign*12.7,40.84,.10,1.48);
    figure(sign*9.23,40.84,.10,1.48);
    figure(sign*5.45,44.15,projection,.74,true);
  }

  // Půdorys středního balkonu: dvě ramena přecházejí do vypouklého čela.
  const curve = [[-1.82,.15],[-1.40,.63],[-.72,.92],[0,1.03],[.72,.92],[1.40,.63],[1.82,.15]];
  for (let i = 0; i < curve.length-1; i++) {
    const [s,a] = curve[i], [t,b] = curve[i+1], q = projection+a, r = projection+b;
    mesh.setColor(stone);
    quad([s,30.71,q],[t,30.71,r],[t,31.07,r],[s,31.07,q],[0,0,1]);
    quad([s,31.07,projection],[t,31.07,projection],[t,31.07,r],[s,31.07,q],[0,1,0]);
    quad([s,30.71,projection],[t,30.71,projection],[t,30.71,r],[s,30.71,q],[0,-1,0]);
    mesh.setColor(metal);
    quad([s,31.98,q],[t,31.98,r],[t,32.06,r],[s,32.06,q],[0,0,1]);
    const count = tile ? 2 : 3;
    for (let k = 0; k < count; k++) {
      const f = k/count, x = s+(t-s)*f;
      flat(x-.024,x+.024,31.07,32, q+(r-q)*f);
    }
  }
  mesh.setColor(stone);
  const crest = (s: number,y: number): P => [s,y,projection+.26];
  const tip = crest(0,34.67);
  quad(tip,crest(.72,35.34),crest(.94,36.25),crest(0,36.10),[0,0,1]);
  quad(crest(0,36.10),crest(-.94,36.25),crest(-.72,35.34),tip,[0,0,1]);
  // Spodní obrys koruny navazuje přímo na lomený vršek kartuše.
  for (const sign of [-1,1]) {
    const edge = 36.10+(.15/.94)*.51;
    quad(crest(0,36.10),crest(sign*.51,edge),crest(sign*.45,36.44),crest(0,36.44),[0,0,1]);
  }
  for (const s of [-.35,0,.35]) {
    const tip = crest(s,36.70-.12*Math.abs(s));
    quad(crest(s-.10,36.44),crest(s+.10,36.44),tip,tip,[0,0,1]);
  }
}
