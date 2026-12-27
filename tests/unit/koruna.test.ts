import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import roof from '../../src/data/korunaRoof.json';
import { buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport, markShopEdges, simplifyLodList, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { KORUNA, KORUNA_PLAN } from '../../src/world/koruna';
import { isFullShopPlan, SHOP_PACK_MIN } from '../../src/world/shopFrontPlan';
import { BAY_W, FLOOR_H, packFacade } from '../../src/world/facade';

const rec = decodeTile(readFileSync('public/data/world/t_0_0.bin')).buildings.find(b => b.id === KORUNA)!;
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const feet = Array.from({length:rec.p.length/2},(_,i)=>sampleHeight(terrain,rec.p[2*i],rec.p[2*i+1]));
const base = Math.min(...feet);
const info: PlacedBuilding = { rec, base, top: Math.max(...feet)+rec.h };
markShopEdges([info],[]);
const near = buildTileGeometry([info],()=>false)!;
const far = buildLodGeometry(simplifyLodList([{b:rec,base,tx:0,tz:0}],500))!;

it('Koruna drží nad oběma mansardami společnou siluetu i v dálce', () => {
  expect(rec.p).toEqual(KORUNA_PLAN);
  expect(base+terrain.waterLevelAsl).toBeCloseTo(roof.foot,1);
  expect(near.index.length/3).toBeLessThan(6000);
  expect(far.index.length).toBeLessThan(near.index.length);
  for(const p of [near.position,far.position,buildWalkableRoofSupport(info)!]) {
    const heights = p.filter((_,i)=>i%3===1).map(y=>y+terrain.waterLevelAsl);
    for(const y of [roof.prikopy,roof.square,roof.squareBreak[0][2],roof.prikopyBreak[0][2],roof.ridge[0][2]])
      expect(heights.some(h=>Math.abs(h-y)<.02)).toBe(true);
    if(p===near.position || p===far.position) expect(Math.max(...heights)).toBeCloseTo(roof.peak,1);
  }
});

it('Koruna předává shaderu široké výkladce, běžná noční okna válce a osvětlené stěny LOD', () => {
  for(const i of [21,24]) expect(info.shopFullRuns?.has(i)).toBe(true);
  const a=near.extra;
  expect(a.some((v,i)=>i%4===2 && v>=SHOP_PACK_MIN && isFullShopPlan(v))).toBe(true);
  const u=new Set<number>();
  for(let i=0;i<a.length;i+=4) if(a[i+2]===Math.fround(8*BAY_W) && a[i+3]===Math.fround(packFacade(2*FLOOR_H,0))) u.add(a[i]);
  expect(u.size).toBe(33);
  expect(far.extra.some((v,i)=>i%4===2 && v===0 && far.position[(i-2)/4*3+1]>base+30)).toBe(true);
});

it('krytina před osazením věže pokryje půdorys bez přeložených ploch', () => {
  const p = buildWalkableRoofSupport(info)!;
  let area = 0, expected = 0;
  for(let i=0;i<rec.p.length;i+=2) {
    const j=(i+2)%rec.p.length;
    expected+=rec.p[i]*rec.p[j+1]-rec.p[j]*rec.p[i+1];
  }
  for(let i=0;i<p.length;i+=9) {
    // Ochoz a víko věže se v půdorysu překrývají s mansardami.
    if(Math.min(p[i+1],p[i+4],p[i+7]) + terrain.waterLevelAsl > roof.tower[2]) continue;
    area+=Math.abs((p[i+3]-p[i])*(p[i+8]-p[i+2])-(p[i+6]-p[i])*(p[i+5]-p[i+2]));
  }
  expect(area/2).toBeCloseTo(Math.abs(expected)/2,2);
});

it.each([['detail',near],['LOD',far]] as const)('Koruna – %s má pás mezi okapy i oba konce lícem ven', (_, mesh) => {
  const { position: p, index, normal } = mesh;
  const wall = (i: number) => [rec.p[2*i],rec.p[2*i+1]];
  // Procházíme hranici vyššího křídla tak, aby interiér zůstal vlevo.
  const path = [roof.squareBreak[0], ...Array.from({ length: 8 },(_,i)=>wall(17+i)), roof.prikopyBreak[0]];
  const counts = Array<number>(path.length-1).fill(0);
  const low = base + roof.prikopy - roof.foot;
  for (let i=0;i<index.length;i+=3) {
    const a=3*index[i], b=3*index[i+1], c=3*index[i+2];
    if (Math.abs(Math.min(p[a+1],p[b+1],p[c+1])-low)>.001) continue;
    const ids = [a,b,c].map(k=>path.findIndex(([x,z])=>Math.hypot(p[k]-x,p[k+2]-z)<.001));
    const edge = Math.min(...ids);
    if (edge<0 || Math.max(...ids)!==edge+1) continue;
    const dx=path[edge+1][0]-path[edge][0], dz=path[edge+1][1]-path[edge][1];
    const len=Math.hypot(dx,dz);
    const nx=(p[b+1]-p[a+1])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c+1]-p[a+1]);
    const nz=(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]);
    expect.soft((nx*dz-nz*dx)/(len*Math.hypot(nx,nz)),`pořadí hrany ${edge}`).toBeCloseTo(1);
    for (const k of [a,b,c]) expect.soft((normal[k]*dz-normal[k+2]*dx)/len,`normála hrany ${edge}`).toBeCloseTo(1);
    counts[edge]++;
  }
  expect(counts).toEqual([1,2,2,2,2,2,2,2,1]);
});
