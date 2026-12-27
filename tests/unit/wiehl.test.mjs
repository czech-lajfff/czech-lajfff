import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { Box3, Triangle, Vector3 } from 'three';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { sampleHeight } from '../../src/world/heightfield';
import { decodeTerrain, unpackTerrainSync, decodeBase, decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { buildTileQuadrants, buildLodGeometry, markArcades, markFreeEdges } from '../../src/world/buildingGeometry';
import { MODEL_PANE, addShopRooms, ROOM_STEP } from '../../src/world/shopRooms';
import { SHOP_PACK_MIN } from '../../src/world/shopFrontPlan';
import { PASSAGE_H, PASSAGE_PLASTER, inPassage } from '../../src/world/passageShape';
import { pointInRing } from '../../src/core/util';
import { placeHouseNumbers } from '../../src/world/houseNumberLayout';
import { drawnDoors } from '../../src/world/doorFronts';
import { WIEHL, WIEHL_DOOR, WIEHL_DOOR_EDGE, WIEHL_EAVE, WIEHL_GABLE_EDGES, WIEHL_GROUND_DEPTH, wiehlFront, wiehlGableProfile, wiehlGableSpecs, wiehlGroundOpenings, wiehlRoof } from '../../src/world/wiehl';

it('Wiehlův dům před načtením IPR a po něm zachová polohu lucerny a všech svítících polí', () => {
  const read = path => Uint8Array.from(readFileSync('public/data/'+path)).buffer;
  const file = 't_0_1.bin';
  const rec = decodeTile(read('world/'+file)).buildings.find(b => b.id === WIEHL);
  const b = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === 0 && t.tz === 1).buildings.find(b => b.id === WIEHL);
  const base = 13; // Shodná referenční pata obou sítí.
  const iprRoof = fitIprRoof(rec, decodeIprTile(read('ipr-3d/'+roofFile(file)),0,1).get(1235), base);
  const info = {rec, base, top:base+rec.h, iprRoof};
  const fallback = {rec,base,top:base+rec.h};
  markFreeEdges([fallback]);
  markFreeEdges([info]);
  const initial = buildTileQuadrants([fallback],()=>false,250,750).find(Boolean);
  const near = buildTileQuadrants([info],()=>false,250,750).find(Boolean);
  const far = buildLodGeometry([{b,base,tx:0,tz:1}],undefined,true,new Map([[WIEHL,info]]));
  const tip = ({position,index}) => {
    expect(position.every(Number.isFinite)).toBe(true);
    expect(index.length/3).toBeLessThan(6000);
    let at = 0;
    for (let i=3;i<position.length;i+=3) if (position[i+1]>position[at+1]) at=i;
    expect(position[at+1]).toBeCloseTo(iprRoof.eave+15);
    return position.slice(at,at+3);
  };
  expect(tip(near)).toEqual(tip(far));
  expect(tip(initial)[1]).toBeCloseTo(tip(near)[1], 4);
  const panes = g => {
    const points = [];
    for (let i=0; i<g.extra.length; i+=4) {
      const [u,v,kind,len] = g.extra.subarray(i,i+4);
      if (kind !== MODEL_PANE && !(kind >= SHOP_PACK_MIN && v <= MODEL_PANE)) continue;
      const j = i/4*3;
      points.push([u,v,kind,len,...g.position.subarray(j,j+3)]);
    }
    return points;
  };
  const expected = panes(initial), actual = panes(near);
  expect(actual).toHaveLength(expected.length);
  for (const [i,point] of actual.entries()) {
    expect(point.slice(0,4)).toEqual(expected[i].slice(0,4));
    for (let k=4;k<7;k++) expect(point[k]).toBeCloseTo(expected[i][k],4);
  }
  const { extra } = near;
  // Celá římsa včetně podhledu a šikmého krytu se musí vejít mezi rámy.
  for (const g of [near,initial]) {
    const ys = Array.from(g.index.slice(g.detail.start), v => g.position[3*v+1]);
    expect(ys.length).toBeGreaterThan(0);
    expect(Math.min(...ys)).toBeGreaterThan(base+0.796*(WIEHL_EAVE-base));
    expect(Math.max(...ys)).toBeLessThan(base+0.83*(WIEHL_EAVE-base));
  }
  expect(info.ledges).toEqual(fallback.ledges);
  const before = extra.slice();
  addShopRooms(near, [{x:338,z:615,hours:9}]);
  let shops = 0, upper = 0;
  for (let i=0; i<extra.length; i+=4) {
    const [u,v,kind] = before.subarray(i,i+3);
    if (kind >= SHOP_PACK_MIN && v <= MODEL_PANE) {
      shops++;
      if (extra[i] !== u) expect(Math.round((extra[i]-u)/ROOM_STEP)).toBeGreaterThan(0);
    }
    if (kind === MODEL_PANE) {
      expect(v).toBeLessThan(-1);
      upper++;
    }
    if (u === PASSAGE_PLASTER[0] && v === PASSAGE_PLASTER[1]) expect(kind).toBe(0);
  }
  expect(shops).toBe(11*4);
  expect(upper).toBeGreaterThan(12*4);
  expect(extra).not.toEqual(before);
});

it('bez IPR zachová sousedům polohu, normály, barvy a parametry fasád', () => {
  const { buildings } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_0_1.bin')).buffer);
  const house = id => {
    const rec = buildings.find(b => b.id === id);
    return {rec, base:13, top:13+rec.h};
  };
  const block = list => buildTileQuadrants(list,()=>false,250,750)[1];
  for (const id of [4830298, 27916779, 394112284]) {
    const alone = block([house(id)]);
    const combined = block([house(WIEHL), house(id)]);
    const { houses } = combined;
    for (const field of ['position','normal','color','extra']) {
      const stride = field === 'extra' ? 4 : 3;
      const data = [];
      for (let i=0; i<houses.length; i+=2) {
        if (houses[i+1] === -1) continue;
        data.push(...combined[field].subarray(houses[i]*stride, i+2<houses.length ? houses[i+2]*stride : undefined));
      }
      expect(data).toEqual(Array.from(alone[field]));
    }
  }
});

it('arkýř a všechny tři štíty dosedají na zeď bez zásahu do sousedních domů', () => {
  const { buildings } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_0_1.bin')).buffer);
  const { p } = buildings.find(b => b.id === WIEHL);
  // Vlastní věžička je v OSM samostatnou částí uvnitř domu.
  const tower = buildings.find(b => b.id === 1121248153);
  expect(tower.name).toBe('Wiehlův dům');
  expect(tower.roof).toBe('onion');
  for (let i=0; i<tower.p.length; i+=2) expect(pointInRing(tower.p[i],tower.p[i+1],p)).toBe(true);
  const neighbours = buildings.filter(b => b.id !== WIEHL && b !== tower && b.p.some((x,i) =>
    !(i%2) && Math.hypot(x-328,b.p[i+1]-625)<55));
  expect(neighbours.length).toBeGreaterThanOrEqual(3);
  const base = 13, h = WIEHL_EAVE-base;
  const triangles = draw => {
    const points = [], faces = [];
    draw({
      setColor() {},
      vert(x,y,z) { return points.push([x,y,z].map(Math.fround))-1; },
      tri(a,b,c) { faces.push([points[a],points[b],points[c]]); },
    });
    for (const face of faces) {
      const x = face.reduce((s,v)=>s+v[0],0)/3, z = face.reduce((s,v)=>s+v[2],0)/3;
      for (const b of neighbours) {
        if (pointInRing(x,z,b.p) && !b.holes?.some(ring=>pointInRing(x,z,ring)))
          throw new Error(`Výzdoba zasahuje do domu ${b.id} v bodě ${x}, ${z}`);
      }
    }
    return faces;
  };
  // Souřadnice podél stěny a kolmo k ní, od počátku hrany v půdorysu.
  const local = (faces,i) => {
    const [x,z,bx,bz] = p.slice(i,i+4), dx = bx-x, dz = bz-z, len = Math.hypot(dx,dz);
    return faces.map(face=>face.map(([u,y,v])=>[
      ((u-x)*dx+(v-z)*dz)/len, y, ((u-x)*dz-(v-z)*dx)/len,
    ]));
  };
  for (const i of [0,2,3]) {
    const faces = triangles(g=>wiehlFront(g,base,p,i,WIEHL_EAVE));
    if (i !== 3) continue;
    const sides = local(faces,6).filter(face=>face.some(([, ,d])=>Math.abs(d-1.08)<0.001)
      && face.some(([, ,d])=>Math.abs(d)<0.001));
    expect(sides).toHaveLength(8); // obě bočnice, horní a spodní plocha
    for (const y of [base+0.44*h,base+0.81*h]) {
      const ends = sides.flat().filter(([,v,d])=>Math.abs(v-y)<0.001 && Math.abs(d)<0.001).map(([s])=>s);
      expect(Math.max(...ends)-Math.min(...ends)).toBeCloseTo(3.2,3);
    }
  }
  for (const tile of [undefined,[0,1]]) {
    const faces = triangles(g=>wiehlRoof(g,p,WIEHL_EAVE,tile));
    for (const i of [0,4,6]) {
      const sides = local(faces,i).filter(face=>face.some(([,y,d])=>Math.abs(y-WIEHL_EAVE)<0.001 && d < 0)
        && face.some(([,y,d])=>Math.abs(y-WIEHL_EAVE)<0.001 && d > 0));
      const feet = sides.flat().filter(([,y,d])=>Math.abs(y-WIEHL_EAVE)<0.001 && Math.abs(d-0.08)<0.001);
      const ends = [...new Set(feet.map(([s])=>s))].sort((a,b)=>a-b);
      expect(ends).toHaveLength(2);
      expect(ends[1]-ends[0]).toBeCloseTo(i === 4 ? 6.0 : 5.3, 3);
    }
  }
});

it('tabule i výkladce používají po interpolaci stálý klíč světla a běžné sklo', async () => {
  const { ShaderLib } = await import('three');
  const { Buildings } = await import('../../src/world/Buildings');
  const { GLASS_DAY_GLSL } = await import('../../src/world/windowGlass');
  const { material } = new Buildings({tileSize:500});
  const shader = {...ShaderLib.standard, uniforms:{}};
  material.onBeforeCompile(shader, null);
  const { vertexShader, fragmentShader } = shader;
  expect(vertexShader).toContain('wallV = -1.0;');
  const block = fragmentShader.split('if (modelPane) {')[1].split('\n}')[0];
  expect(block).toContain('bi = floor(vFac.x + 0.5)');
  expect(block).toContain('fl = floor(-vFac.y - 0.5)');
  expect(block).toContain('len = floor(vWal.z * 20.0 + 0.5) * 0.05');
  expect(block).toContain('gPane = vec3(bi, fl, len);');
  expect(block.match(/bh\([^;]+/g)).toEqual(['bh(gPane)', 'bh(vec3(float(roomHours(bi)) + 0.5, 3.0, len))']);
  expect(block).toContain(GLASS_DAY_GLSL);
  expect(fragmentShader).toContain('flat in highp uint vShopPlan;');
  expect(fragmentShader).toContain('float r = bh(vec3(bi, fl, len));');
});

it('průchod z Vodičkovy je volný mezi výlohami před načtením IPR i po něm', () => {
  const read = path => Uint8Array.from(readFileSync('public/data/'+path)).buffer;
  const file = 't_0_1.bin';
  const tile = decodeTile(read('world/'+file));
  const placed = tile.buildings.map(rec => ({rec}));
  markArcades(placed,tile.roads);
  const house = placed.find(b => b.rec.id === WIEHL);
  expect(house.arcades).toBeUndefined();
  const { rec } = house;
  const roads = decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage);
  const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
  const streetHeight = (x,z) => sampleHeight(terrain,x,z);
  const heights = Array.from({length:rec.p.length/2},(_,i)=>streetHeight(rec.p[2*i],rec.p[2*i+1]));
  const base = Math.min(...heights), top = Math.max(...heights)+rec.h;
  const passage = passagePlanner(roads, streetHeight)([rec.p, ...(rec.holes ?? [])]);
  const [[a,b]] = passage.opens[0][0];
  expect(b-a).toBeCloseTo(2.5, 2);
  const [x,z,u,v] = rec.p, len = Math.hypot(u-x,v-z), dx = (u-x)/len, dz = (v-z)/len;
  for (const s of [a+0.05,(a+b)/2,b-0.05]) {
    expect(inPassage(passage,x+dx*s-dz*0.1,z+dz*s+dx*0.1)).toBe(true);
  }
  // Nadpraží sleduje přímku mezi oběma výškami ulice.
  const floor = s => streetHeight(x+dx*s,z+dz*s);
  const start = floor(a), slope = (floor(b)-start)/(b-a);
  // V lokálních osách stěny kontrolujeme celé trojúhelníky včetně přesahů před líc.
  const opening = new Box3(new Vector3(a+0.001,0.001,-0.0001),new Vector3(b-0.001,PASSAGE_H-0.001,0.45));
  const roof = fitIprRoof(rec, decodeIprTile(read('ipr-3d/'+roofFile(file)),0,1).get(1235), base);
  const front = iprRoof => {
    const info = {rec, base, top, iprRoof, passage, streetHeight};
    const g = buildTileQuadrants([info],()=>false,250,750).find(Boolean);
    const point = i => {
      const px = g.position[3*i]-x, pz = g.position[3*i+2]-z;
      const s = px*dx+pz*dz;
      return new Vector3(s,g.position[3*i+1]-start-(s-a)*slope,px*dz-pz*dx);
    };
    const panes = [];
    for (let k=0;k<g.index.length;k+=3) {
      const i = g.index[k], p = point(i);
      if (opening.intersectsTriangle(new Triangle(p,point(g.index[k+1]),point(g.index[k+2]))))
        throw new Error(`Trojúhelník ${k/3} zakrývá průchod`);
      if (g.extra[4*i+2] >= SHOP_PACK_MIN && p.z>0 && p.z<0.2 && p.x>=0 && p.x<=len) panes.push(p.x);
    }
    expect(panes.some(s=>s<a)).toBe(true);
    expect(panes.some(s=>s>b)).toBe(true);
    return panes.sort((l,r)=>l-r);
  };
  expect(front(roof)).toEqual(front(undefined));
});

it('domovní dveře a tabulky s číslem do Vodičkovy leží volně před kamenným obkladem', () => {
  const read = path => Uint8Array.from(readFileSync('public/data/' + path)).buffer;
  const tile = decodeTile(read('world/t_0_1.bin'));
  const idx = tile.buildings.findIndex(b => b.id === WIEHL);
  const rec = tile.buildings[idx];
  const roads = decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage);
  const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
  const streetHeight = (x, z) => sampleHeight(terrain, x, z);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const passage = passagePlanner(roads, streetHeight)([rec.p, ...(rec.holes ?? [])]);
  const info = { rec, base, top, passage, streetHeight };
  const placed = tile.buildings.map((r, i) => i === idx ? info : { rec: r, base, top: base + r.h });
  const records = (tile.houseNumbers ?? []).filter(h => h.building === idx);
  expect(records).toHaveLength(2);
  const plates = placeHouseNumbers(records, placed);
  expect(plates.filter(p => p.text === '792')).toHaveLength(2);
  expect(plates.some(p => p.text === '40')).toBe(true);
  expect(plates.some(p => p.text === '34')).toBe(true);
  expect(WIEHL_GROUND_DEPTH).toBeLessThan(0.02);
  const [ax, az, bx, bz] = rec.p.slice(0, 4), len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  const vodickova = plates.filter(p => p.text === '40' || (p.text === '792' && Math.hypot(p.x - (ax + ux * 9.85), p.z - (az + uz * 9.85)) < 1));
  expect(vodickova).toHaveLength(2);
  const openings = wiehlGroundOpenings(len, 0, passage.opens[0][0]);
  for (const plate of vodickova) {
    const s = (plate.x - ax) * ux + (plate.z - az) * uz;
    for (const o of openings) {
      if (plate.y - base + 0.1 > o.y0 && plate.y - base - 0.1 < o.y1)
        expect(s < o.u0 - 0.1 || s > o.u1 + 0.1).toBe(true);
    }
  }
  const doors = drawnDoors(info);
  expect(doors).toHaveLength(1);
  const mid = (WIEHL_DOOR[0] + WIEHL_DOOR[1]) / 2;
  expect(WIEHL_DOOR_EDGE).toBe(0);
  expect(doors[0].x).toBeCloseTo(ax + ux * mid, 4);
  expect(doors[0].z).toBeCloseTo(az + uz * mid, 4);
});

it('zadní stěny všech tří štítů vůči místní krytině a uzavřené horní i zadní plochy nárožního štítu (LOD0 i LOD1)', () => {
  const read = path => Uint8Array.from(readFileSync('public/data/' + path)).buffer;
  const file = 't_0_1.bin';
  const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === WIEHL);
  const roof = fitIprRoof(rec, decodeIprTile(read('ipr-3d/' + roofFile(file)), 0, 1).get(1235), 12.185);
  const { p } = rec;
  // Místní výška skutečného trojúhelníku krytiny ležícího pod bodem (x, z) v půdorysu.
  const triY = ([a, b, c], x, z) => {
    const v0x = c[0] - a[0], v0z = c[2] - a[2], v1x = b[0] - a[0], v1z = b[2] - a[2];
    const v2x = x - a[0], v2z = z - a[2], den = v0x * v1z - v1x * v0z;
    if (Math.abs(den) < 1e-10) return null;
    const u = (v2x * v1z - v1x * v2z) / den, v = (v0x * v2z - v2x * v0z) / den;
    return u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4 ? a[1] + u * (c[1] - a[1]) + v * (b[1] - a[1]) : null;
  };
  const localRoofY = (x, z) => {
    for (const set of [roof.near, roof.far]) {
      let best = null;
      for (const t of set) { const y = triY(t, x, z); if (y !== null && (best === null || y > best)) best = y; }
      if (best !== null) return best;
    }
    return null;
  };
  // Největší převýšení vodorovné úsečky A → B nad místními trojúhelníky krytiny (vzorky i průsečíky hran v půdorysu).
  const maxOverSegment = (ax, az, bx, bz, wy) => {
    const ts = [0, 1];
    for (let k = 1; k < 24; k++) ts.push(k / 24);
    for (const [a, b, c] of roof.near) {
      for (const [p0, p1] of [[a, b], [b, c], [c, a]]) {
        const rx = bx - ax, rz = bz - az, sx = p1[0] - p0[0], sz = p1[2] - p0[2];
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-10) continue;
        const t = ((p0[0] - ax) * sz - (p0[2] - az) * sx) / den;
        const u = ((p0[0] - ax) * rz - (p0[2] - az) * rx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
    }
    let maxOver = -Infinity, covered = 0;
    for (const t of ts) {
      const ry = localRoofY(ax + (bx - ax) * t, az + (bz - az) * t);
      if (ry === null) continue;
      covered++;
      maxOver = Math.max(maxOver, wy - ry);
    }
    return { maxOver, covered, total: ts.length };
  };
  for (const tile of [undefined, [0, 1]]) {
    const faces = [], pts = [];
    wiehlRoof({
      setColor() {},
      vert(x, y, z, nx, ny, nz) { return pts.push([x, y, z, nx, ny, nz]) - 1; },
      tri(a, b, c) { faces.push([pts[a], pts[b], pts[c]]); },
    }, p, roof.eave, tile);
    // Rámec každé hrany přesně podle portalParts: A = [p[i+2], p[i+3]], B = [p[i], p[i+1]], normála ven = (−uz, ux).
    for (const i of WIEHL_GABLE_EDGES) {
      const ax = p[i + 2], az = p[i + 3], bx = p[i], bz = p[i + 1], len = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux;
      const cx = (ax + bx) / 2, cz = (az + bz) / 2;
      const spec = wiehlGableSpecs(i, len)[0], prof = wiehlGableProfile(spec.width, spec.hs);
      const x = spec.centre - len / 2;
      const toW = (s, d) => [cx + ux * s + nx * d, cz + uz * s + nz * d];
      const tiers = [
        ['T1', prof.u, 0, prof.y1],
        ['T2', prof.u2, prof.y1, prof.y2],
        ['T3', prof.u3, prof.y2, prof.y3],
      ];
      // Najdi skutečnou zadní hloubku každého stupně přímo z jeho bočních stěn (dotýkají se čela d = 0,08).
      for (const [label, hw, y0, yTop] of tiers) {
        const sideFaces = faces.filter(f => {
          const nDotU = Math.abs(f[0][3] * ux + f[0][5] * uz);
          if (nDotU < 0.95) return false;
          const ds = f.map(v => (v[0] - cx) * nx + (v[2] - cz) * nz);
          const ss = f.map(v => Math.abs((v[0] - cx) * ux + (v[2] - cz) * uz - x));
          const ys = f.map(v => v[1] - roof.eave);
          return ds.some(d => Math.abs(d - 0.08) < 0.02) &&
            ss.every(s => Math.abs(s - hw) < 0.02) &&
            Math.max(...ys) <= yTop + 0.02 && Math.min(...ys) >= y0 - 0.02;
        });
        expect(sideFaces.length, `hrana ${i} ${label} bez bočních stěn`).toBeGreaterThan(0);
        const backD = Math.min(...sideFaces.flat().map(v => (v[0] - cx) * nx + (v[2] - cz) * nz));
        const [a0x, a0z] = toW(x - hw, backD), [a1x, a1z] = toW(x + hw, backD);
        const res = maxOverSegment(a0x, a0z, a1x, a1z, roof.eave + yTop);
        if (i === 4) {
          // Nárožní štít je tenká štítová zeď (hloubka do 0,25 m), T1/T2 pod krytinou, T3 smí vystoupit jen u vnější hrany (≤ 0,30 m).
          expect(res.covered, `hrana 4 ${label} nekrytá`).toBe(res.total);
          expect(res.maxOver, `hrana 4 ${label} přesah`).toBeLessThanOrEqual(label === 'T3' ? 0.30 : 0);
          expect(Math.abs(backD), `hrana 4 ${label} hloubka`).toBeLessThanOrEqual(0.25);
        } else if (res.covered > 0) {
          // U hran 6 a 0 část vzorků T2/T3 na hraně 6 leží nad vnitřním otvorem bez trojúhelníku v near i far; kryté musí být pod střechou.
          expect(res.maxOver, `hrana ${i} ${label} přesah`).toBeLessThanOrEqual(0);
        }
      }
      if (i === 4) {
        // Zadní stěna všech 3 stupňů musí být uzavřená v LOD0 i LOD1 (normála dovnitř −nx, −nz).
        const backs = faces.filter(f => f[0][3] * nx + f[0][5] * nz < -0.95 && f[0][1] > roof.eave - 0.01 &&
          Math.hypot((f[0][0] + f[1][0] + f[2][0]) / 3 - cx, (f[0][2] + f[1][2] + f[2][2]) / 3 - cz) < 4);
        expect(backs.length).toBeGreaterThanOrEqual(6);
        if (tile) {
          // V LOD1 musejí být uzavřené i horní plochy všech 3 stupňů (ny > 0,99).
          const tops = faces.filter(f => f[0][4] > 0.99 && f[0][1] > roof.eave + 0.5 &&
            Math.hypot((f[0][0] + f[1][0] + f[2][0]) / 3 - cx, (f[0][2] + f[1][2] + f[2][2]) / 3 - cz) < 4);
          expect(tops.length).toBeGreaterThanOrEqual(6);
        }
      }
    }
  }
});
