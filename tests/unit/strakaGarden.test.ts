import { VARIANTS } from '../../src/world/seasons';
import { KIND } from '../../src/world/treeKinds';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { inStrakaParterre, strakaBankTrees, strakaFence } from '../../src/world/strakaGarden';
import { strakaFenceMesh } from '../../src/world/strakaFenceMesh';
import { layoutLamps } from '../../src/city/lampLayout';
import { TREE_SHAPE } from '../../src/world/treeShapes';
import { plantTile } from '../../src/world/planting';

const t = decodeTerrain(readFileSync('public/data/terrain.bin'));
const base = decodeBase(readFileSync('public/data/world/base.bin'));
fitStartTerrain(t,base);
levelStreetGround(t);
const heightAt = (x:number,z:number) => sampleHeight(t,x,z);
const tile = (z:number) => decodeTile(readFileSync(`public/data/world/t_-2_${z}.bin`));

it('mříž má průchozí bránu, navazuje přes šev a mizí s dlaždicí', () => {
  const c = new Collision({bbox:base.bbox,heightAt} as never,{walls:[]} as never);
  const hits = (x:number,z:number) => c.resolve(x,z,.35,heightAt(x,z)).hit;
  for (const z of [-1,-2]) {
    const data = tile(z);
    c.addTile(`-2,${z}`,[],data.roads);
    for(const {ax,az,bx,bz} of strakaFence(z===-2,heightAt)) {
      expect(hits((ax+bx)/2+.05,(az+bz)/2)).toBe(true);
    }
    for (const road of data.roads.filter(r=>[166153063,1408122121,87249747].includes(r.id))) {
      for(let i=2;i<road.p.length;i+=2) {
        const [x,a,u,b]=road.p.slice(i-2,i+2);
        for(let j=0;j<=100;j++) expect(hits(x+(u-x)*j/100,a+(b-a)*j/100)).toBe(false);
      }
    }
  }
  expect(hits(-605.5,-451.5)).toBe(false);
  c.removeTile('-2,-1');
  c.removeTile('-2,-2');
  expect(c.segmentCount).toBe(0);
});

it('plot má vlastní rozpočet v obou dlaždicích i dohromady',()=>{
  let triangles=0, vertices=0;
  for(const north of [true,false]) {
    const start = triangles;
    const bars = strakaFenceMesh({setColor(){},vert(...v){if(!v.every(Number.isFinite)) throw Error('vrchol');return vertices++},tri(){triangles++}},north,heightAt);
    expect(triangles-start).toBeGreaterThan(0);
    expect(triangles-start).toBeLessThanOrEqual(north ? 700 : 2096);
    expect(bars).toHaveLength(strakaFence(north,heightAt).length);
    for (const field of bars) {
      const first = triangles;
      field.draw();
      expect(triangles-first).toBeGreaterThan(0);
      expect(triangles-first).toBeLessThanOrEqual(64);
    }
    expect(triangles-start).toBeLessThanOrEqual(north ? 1300 : 3900);
  }
  expect(triangles).toBeLessThanOrEqual(5200);
});

it('kamenná podezdívka sleduje terén',()=>{
  for(const north of [true,false]) {
    for(const {ax,az,bx,bz,ay,by} of strakaFence(north,heightAt)) {
      for(let i=0;i<1;i+=.1) expect(Math.abs(heightAt(ax+i*(bx-ax),az+i*(bz-az))-(ay+i*(by-ay)))).toBeLessThan(.35);
    }
  }
});

it('stromy stojí na svahu mimo vozovku a pěší trasy',()=>{
  const data=tile(-1);
  const trees=plantTile(data,500,heightAt,()=>false,(x,z)=>heightAt(x,z)<0)!;
  const lamps=layoutLamps(data.roads,data.areas);
  for(const {x,z,kind} of strakaBankTrees) {
    expect(heightAt(x,z)).toBeGreaterThan(0);
    const index=trees.matrices.findIndex((v,i)=>i%16===12 && v===Math.fround(x) && trees.matrices[i+2]===Math.fround(z));
    expect(index).toBeGreaterThan(0);
    const radius=TREE_SHAPE[kind].radius*Math.hypot(trees.matrices[index-12],trees.matrices[index-10]);
    for(const l of lamps) {
      const gap=Math.hypot(l.x-x,l.z-z);
      if(gap<10) expect(gap,`lampa u z=${z}`).toBeGreaterThan(radius+.5);
    }
    for(const r of data.roads.filter(r=>r.id===41382880)) for(let k=2;k<r.p.length;k+=2) {
      const [a,b,u,v]=r.p.slice(k-2,k+2),dx=u-a,dz=v-b;
      const f=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
      expect(Math.hypot(x-a-dx*f,z-b-dz*f)).toBeGreaterThan(r.w/2+Math.max(2,radius+1));
    }
  }
});

it('kmenům zůstává místo i u pilířů na severním konci zahrady',()=>{
  for (const z of [-2,-1]) {
    const data=tile(z);
    const trees=plantTile(data,500,heightAt,()=>false,(x,w)=>heightAt(x,w)<0)!;
    const runs=strakaFence(z===-2,heightAt);
    for(let i=0;i<trees.count;i++){
      const x=trees.matrices[16*i+12], w=trees.matrices[16*i+14];
      for(const {ax,az,bx,bz} of runs){
        const dx=bx-ax,dz=bz-az;
        const f=Math.max(0,Math.min(1,((x-ax)*dx+(w-az)*dz)/(dx*dx+dz*dz)));
        const distance=Math.hypot(x-ax-f*dx,w-az-f*dz);
        if(distance<1)expect(distance,`${x},${w}`).toBeGreaterThan(.70);
      }
    }
  }
});

it('dvě řady za branou zachovávají středy korun a pět mezer podle ortofota', () => {
  const rows = [0, 0];
  const removed: string[] = [];
  for (const tz of [-1, -2]) {
    const data = tile(tz);
    const trees = plantTile(data, 500, heightAt, () => false)!;
    for (let i = 0; i < data.trees.length; i += 2) {
      const x = data.trees[i], z = data.trees[i+1];
      const d = -(x+605.5+.64*(z+451.5))/Math.hypot(1,.64);
      const u = (z+451.5-.64*(x+605.5))/Math.hypot(1,.64);
      if (d < 0 || d > 14 || u < -60 || u > (d < 7 ? 60 : 54)) continue;
      const j = trees.matrices.findIndex((v,k) => k%16 === 12 && v === x && trees.matrices[k+2] === z);
      if (j === -1) {
        removed.push(`${x.toFixed(1)},${z.toFixed(1)}`);
        continue;
      }
      expect(j).toBeGreaterThan(0);
      rows[d < 7 ? 0 : 1]++;
      expect(trees.infos[(j-12)/16*3]).toBe(KIND.jinan);
      expect(Math.floor(trees.infos[(j-12)/16*3+1] * VARIANTS)).toBe(0);
      const h = trees.matrices[j-7]*TREE_SHAPE.jinan.height;
      expect(h).toBeGreaterThanOrEqual(7);
      expect(h).toBeLessThanOrEqual(9);
      expect(Math.hypot(trees.matrices[j-12], trees.matrices[j-10])*TREE_SHAPE.jinan.radius).toBeLessThanOrEqual(1.5);
    }
  }
  expect(rows).toEqual([12,10]);
  expect(removed.sort()).toEqual([
    '-578.2,-496.4', '-587.2,-498.3', '-595.8,-470.4', '-599.7,-479.7', '-633.6,-428.8',
  ]);
});

it('parter bez náhodné výplně zachovává pět nízkých stromů na místech z OSM', () => {
  const targets = [[-627.9,-520.5], [-678.3,-460.4], [-635.3,-501.9], [-644.5,-494.6], [-661.2,-471.4]];
  let found = 0;
  for (const tz of [-1,-2]) {
    const data = tile(tz);
    const trees = plantTile(data, 500, heightAt, () => false)!;
    for (let i = 0; i < trees.count; i++) {
      const x = trees.matrices[i*16+12], z = trees.matrices[i*16+14];
      if (!inStrakaParterre(x,z)) continue;
      expect(i).toBeLessThan(trees.fixed);
      if (!targets.some(([a,b]) => x === Math.fround(a) && z === Math.fround(b))) continue;
      expect(trees.infos[i*3+2]).toBe(5);
      found++;
    }
  }
  expect(found).toBe(5);
  for (const [x,z] of [[-628.4,-476.9], [-651.2,-441.7], [-624.2,-493.8]]) expect(inStrakaParterre(x,z)).toBe(true);
  for (const [x,z] of [[-570,-523], [-690,-410], [-598,-446]]) expect(inStrakaParterre(x,z)).toBe(false);
});
