import { pointInRing } from '../../src/core/util';
import { tollBankGrass, tollBankStone } from '../../src/world/kosarekBank';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight, surfaceHeight } from '../../src/world/heightfield';
import { levelStreetGround, streetHeights } from '../../src/world/streetLevels';
import { stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';
import { indexedRoofHeight } from '../../src/world/roofIndex';
import { groundWaterSampler } from '../../src/world/groundWater';
import { joinRiver } from '../../src/world/riverPools.mjs';

const t = decodeTerrain(readFileSync('public/data/terrain.bin'));
const base = decodeBase(readFileSync('public/data/world/base.bin'));
fitStartTerrain(t, base);
levelStreetGround(t);
const tile = decodeTile(readFileSync('public/data/world/t_-2_-1.bin'));
const street = streetHeights(t, { minX: -1000, minZ: -500, maxX: -500, maxZ: 0 })!;
const road = tile.roads.find(r => r.id === 41382880)!;

it('u akademie leží asfalt, obě spojky, lampy a pěší trasa na vykresleném břehu', () => {
  const geo = stefanikTerrainJoin(t,t,'kosarek');
  const p = geo.attributes.position, indices = geo.index!.array;
  const tris: Float32Array[] = [];
  for (let k=0;k<indices.length;k+=3) {
    if (p.getX(indices[k]) > -500) continue;
    tris.push(Float32Array.from([0,1,2].flatMap(j => {
      const i=indices[k+j];
      return [p.getX(i),p.getY(i),p.getZ(i)];
    })));
  }
  function check(x: number,z: number,id: number) {
    const y = sampleHeight(t,x,z);
    expect(y).toBeCloseTo(surfaceHeight(t,x,z),3);
    expect(street(id)?.(x,z) ?? y).toBeCloseTo(y,3);
    const drawn = tris.map(q => indexedRoofHeight(q,0,x,z)).find(h => h !== undefined);
    expect(drawn, `${x},${z}`).toBeCloseTo(y,2);
    return y;
  }
  for (let k=0;k<road.p.length-2;k+=2) {
    const x=road.p[k], z=road.p[k+1], dx=road.p[k+2]-x, dz=road.p[k+3]-z, len=Math.hypot(dx,dz);
    for(let i=0;i<=len+1;i++) {
      const f = Math.min(1,i/len), a=x+dx*f, b=z+dz*f;
      const at = (d: number) => check(a+dz*d/len,b-dx*d/len,road.id);
      at(0);
      if (b < -490) { at(-3.25); at(3.25); continue; }
      expect(Math.abs(at(-3.25)-at(3.25))).toBeLessThan(.17);
      expect(Math.abs(at(3.85)-at(4.35))).toBeLessThan(.02);
      expect(at(4.35)).toBeGreaterThan(3.7);
    }
  }
  for(const id of [1408122116,1408122117,1183641624,1183641625]) {
    const r=tile.roads.find(r => r.id===id)!;
    for(const f of [0,.25,.5,.75,1]) check(r.p[0]+(r.p[2]-r.p[0])*f,r.p[1]+(r.p[3]-r.p[1])*f,id);
  }
  // Mezi svahem a mýtnicí postupuje čára vody bez výběžku a protějšího zářezu.
  for (let z=-340; z<=-324; z+=.5) {
    const x = -653.4 - .41*(z+340);
    expect(check(x-1,z,road.id)).toBeGreaterThan(0);
    expect(check(x+1,z,road.id)).toBeLessThan(0);
  }
  // Také u jižního rohu musí kresba i výška pro pohyb končit u líce zdi.
  for(let z=-310;z<=-300;z+=.5) {
    const x=-665.6-(z+310.7)*6.3/11.3;
    expect(check(x+.4,z,road.id)).toBeLessThan(0);
    expect(check(x-1,z,road.id)).toBeGreaterThan(0);
  }
  geo.dispose();
});

it('u jižního přechodu drží oba okraje asfaltu sklon až k dlážděné ulici', () => {
  const x = road.p.at(-2)!, z = road.p.at(-1)!;
  const paved = street(41382878)!;
  expect(paved(x,z)).toBeCloseTo(street(road.id)!(x,z), 3);
  expect(paved(x,z)).toBeCloseTo(3.87, 2);
  expect(Math.abs(paved(x,z) - paved(-667.5,-339.5))).toBeLessThan(.05);
});

it('barva břehu u domku a na sousedních úsecích odpovídá viditelnému terénu nad hladinou', () => {
  const json = (name: string) => JSON.parse(readFileSync('public/data/' + name + '.json', 'utf8'));
  const water = groundWaterSampler(base.water, t, base.bbox, joinRiver(json('river'), json('river-levels')));
  // Bývalá špička je pod vodou, o čtyři metry západněji zůstává kamenný svah.
  expect(water.sunk(-655.544,-326.422)).toBe(true);
  expect(water.sunk(-664.5,-309)).toBe(true);
  for (const [x,z] of [[-659.544,-326.422],[-667.5,-309],[-675.5,-289],[-524.5,-529]]) {
    const level = water.waterLevelAt(x,z)!;
    expect(surfaceHeight(t,x,z)).toBeGreaterThan(level);
    expect(water.heightAt(x,z)).toBeCloseTo(surfaceHeight(t,x,z), 3);
  }
});

it('mezi mýtnicí a molem zůstává pod trávníkem u vody kamenná pata', () => {
  for (const [z, lawn, stone] of [[-304,-672,-670.4], [-300,-674,-672.5], [-296,-677,-674.6], [-290,-681,-676.5]]) {
    expect(pointInRing(lawn,z,tollBankGrass)).toBe(true);
    expect(pointInRing(stone,z,tollBankGrass)).toBe(false);
    expect(pointInRing(stone,z,tollBankStone)).toBe(true);
    expect(surfaceHeight(t,lawn,z)).toBeGreaterThan(surfaceHeight(t,stone,z));
  }
  for (const p of [tollBankGrass,tollBankStone]) {
    expect(pointInRing(-680.7,-305,p)).toBe(false); // chodník
    expect(pointInRing(-685.1,-282.3,p)).toBe(false); // nástup na molo
    expect(pointInRing(-666,-311,p)).toBe(false); // mýtnice
  }
});
