import { BufferGeometry, Float32BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { cross, type Point } from '../../src/roads/platformProfile';
import { KIND, type RoadGeo } from '../../src/roads/roadGeometry';
import { refineStefanikApproach, stefanikApproach, stefanikFan, stefanikGround, stefanikRefuge } from '../../src/world/stefanikApproach';
import { stefanikAxis as axis } from '../../src/world/stefanikProfile';

// Malá síť z obou čel. Souřadnice nezávislé na implementaci: staničení,
// příčný posun a směr od desky ven. Sklon krytu se uprostřed láme.
const cases = [
  { name: 'jih', s: -24, u: 0, ds: 0, du: 1, out: [-1,0] },
  { name: 'sever', s: 284 + 0.14*21, u: 21, ds: 0.14, du: 1, out: [1,0] },
  { name: 'západ', s: 265, u: -90, ds: 1, du: 0, out: [0,-1] },
  { name: 'východ', s: 285, u: 90, ds: 1, du: 0, out: [0,1] },
];
const cover = new Float32Array([
  [-24,-12.5],[-24,12.5],[271.4,-90],[296.6,90],[260,-90],[274.6,90],
  ...cases.flatMap(({s,u,ds,du}) => [-1,0,1].map(t => [s+ds*t,u+du*t,t === 0 ? 0.005 : 0])),
].flatMap(([s,u,h]) => {
  const [x,z] = axis.point(s,u);
  return [x, 10.04 + (h ?? 0), z];
}));

function fixture({s,u,ds,du,out}: typeof cases[number], kind: number = KIND.tram) {
  function pt(t: number, d: number) {
    return axis.point(s+ds*t+out[0]*d, u+du*t+out[1]*d);
  }
  const points = [pt(-1,0),pt(1,0),pt(0,1)];
  const order = cross(points[0],points[1],points[2]) < 0 ? [0,1,2] : [1,0,2];
  const join = new BufferGeometry();
  join.setAttribute('position', new Float32BufferAttribute(points.flatMap(([x,z]) => [x,9.99,z]),3));
  join.setIndex(order);
  const road: RoadGeo = {
    position: new Float32Array(points.flatMap(([x,z]) => [x,10.26,z])),
    color: new Uint8Array(9).fill(140),
    road: new Float32Array([-1,1,0].flatMap(v => [v,8+v,1.5,kind << 8])),
    lane: new Uint16Array(3).fill(123),
    mask: new Uint8Array([0,200,100]),
    index: new Uint32Array(order),
  };
  return { road, join, pt };
}

function area(g: RoadGeo) {
  const v = (i: number): Point => [g.position[3*g.index[i]], g.position[3*g.index[i]+2]];
  let sum = 0;
  for (let i = 0; i < g.index.length; i += 3) {
    const det = cross(v(i),v(i+1),v(i+2));
    expect(det).toBeLessThan(0);
    sum -= det / 2;
  }
  return sum;
}

describe('Napojení horních pásů Štefánikova mostu', () => {
  it.each(cases)('převezme i zlom uvnitř oříznuté hrany: $name', c => {
    const { join, road, pt } = fixture(c);
    const stop = fixture(c,KIND.stopline).road;
    for (let i = 1; i < stop.position.length; i += 3) stop.position[i] = 9.9;
    const [a,b,empty] = stefanikApproach(join, cover, [road,stop,null]);
    expect(empty).toBeNull();
    expect(a!.position).toEqual(b!.position);
    for (const g of [a!,b!]) {
      expect(area(g)).toBeCloseTo(area(road), 3);
      const [x,z] = pt(0,0);
      const j = g.index.find(i => Math.hypot(g.position[3*i]-x, g.position[3*i+2]-z) < 0.0001)!;
      expect(g.position[3*j+1]).toBeCloseTo(10.045, 4);
      expect(g.road[4*j]).toBeCloseTo(0, 4);
      expect(g.road[4*j+1]).toBeCloseTo(8, 4);
      expect(g.road[4*j+3] >> 8).toBe(g === a ? KIND.tram : KIND.stopline);
      expect(g.mask[j]).toBe(100);
      expect(g.lane[j]).toBe(123);
      expect(g.color[3*j]).toBe(140);
    }
    expect(road.position[1]).toBeCloseTo(10.26, 4);
    expect(join.getAttribute('position').getY(0)).toBeCloseTo(9.99, 4);
  });

  it('na východě přebírají obě kolejnice třícentimetrový zdvih hlavy na mostě', () => {
    const { join, road } = fixture(cases[3]);
    road.road[0] = -1.5;
    road.road[4] = 1.5;
    const [out] = stefanikApproach(join, cover, [road]);
    for (const sign of [-1, 1]) {
      const rail = [...out!.index].filter(i => Math.abs(out!.road[4*i] - sign * 0.77) < 0.001);
      expect(rail.length).toBeGreaterThan(0);
      const y = rail.map(i => out!.position[3*i+1]);
      expect(Math.max(...y)).toBeCloseTo(10.04 + 0.005 * (1 - 0.77 / 1.5) + 0.03, 4);
      expect(Math.min(...y)).toBeLessThan(Math.max(...y));
    }
  });

  it('nepřepisuje chodník ani svislé obruby', () => {
    for (const kind of [KIND.sidewalk,KIND.curb,KIND.mosaic]) {
      const { join, road } = fixture(cases[0],kind);
      const [out] = stefanikApproach(join, cover, [road]);
      for (let i = 0; i < 3; i++) {
        const a = out!.index[i]*3, b = road.index[i]*3;
        expect(out!.position.slice(a,a+3)).toEqual(road.position.slice(b,b+3));
      }
    }
  });

  it('odmítne dvojí výšku, ztracené čelo, nedostatečný odstup a díru', () => {
    const { join, road } = fixture(cases[1]);
    const run = (c: Float32Array) => stefanikApproach(join,c,[road]);
    expect(() => run(cover.slice(3))).toThrow(/hrana/);
    const bad = new Float32Array([...cover,...cover.slice(0,3)]);
    bad[1]++;
    expect(() => run(bad)).toThrow(/výška/);
    expect(() => run(cover.map((v,i) => i%3 === 1 ? v-0.02 : v))).toThrow(/Odstup/);
    join.getAttribute('position').setX(2,join.getAttribute('position').getX(2)+0.01);
    expect(() => run(cover)).toThrow(/Neúplné/);
  });

  it('přes SNAP zachová pokračování všech ramen, ale nepůlí jemnou buňku ani celé město', () => {
    for (const [x,z] of [[420,-580],[440,-500],[160,-840],[260,-880],[500,-920]]) {
      expect(refineStefanikApproach(x,z,20)).toBe(true);
      expect(refineStefanikApproach(x,z,10)).toBe(false);
    }
    expect(refineStefanikApproach(280,-800,40)).toBe(false);
    expect(refineStefanikApproach(0,0,320)).toBe(false);
  });
});

describe('Mezera mezi kolejemi na východě', () => {
  function strip() {
    const pos: number[] = [], road: number[] = [];
    for (const u of [65, 70]) {
      for (const [r, y, d, k] of [[275, 10, -7.4, KIND.sidewalk], [277.4, 10.24, -5, KIND.sidewalk],
        [277.4, 10.24, -5, KIND.curb], [277.4, 10.12, -5, KIND.curb]]) {
        const [x,z] = axis.point(r + 0.14*65, u);
        pos.push(x,y,z);
        road.push(d,u,7.4,k << 8);
      }
    }
    return {
      position: new Float32Array(pos), road: new Float32Array(road),
      color: new Uint8Array(24), lane: new Uint16Array(8), mask: new Uint8Array(8),
      index: new Uint32Array([0,4,1,1,4,5,2,6,3,3,6,7]),
    };
  }
  const rail = (r: number) => [axis.point(r+0.14*65, 60), axis.point(r+0.14*65, 75)];

  it('ponechá týž počet ploch, posune obrubu spolu s hranou a zachová sklon', () => {
    const before = strip(), after = stefanikRefuge(before, [rail(275.1), rail(277.2)]);
    expect(after.index).toEqual(before.index);
    expect(after.road).toEqual(before.road);
    const p = after.position;
    for (const i of [0,12]) {
      const left = axis.station(p[i],p[i+2]), right = axis.station(p[i+3],p[i+5]);
      expect(left).toBeCloseTo(275.28+0.14*65, 4);
      expect(right).toBeCloseTo(277.02+0.14*65, 4);
      expect((p[i+4]-p[i+1])/(right-left)).toBeCloseTo(0.1, 4);
      expect(p.slice(i+3,i+6)).toEqual(p.slice(i+6,i+9));
      expect(p[i+7]-p[i+10]).toBeCloseTo(0.12, 4);
    }
    expect(before.position[1]).toBe(10);
  });

  it('neprohodí okraje v příliš úzké mezeře a nepřijme neúplný pás', () => {
    const before = strip();
    expect(() => stefanikRefuge(before, [rail(276),rail(276.6)])).toThrow(/Nedostatek/);
    before.road[0] = 7.4;
    expect(() => stefanikRefuge(before, [])).toThrow(/Neúplný/);
  });
});

describe('Hranice jemné sítě', () => {
  it('nedělí rovinu zbytečně, ale zachová zlom, uzel DMR i obvod záplaty', () => {
    const join = new BufferGeometry();
    const corners = [[0,0],[0,10],[10,10],[10,0]];
    const triangles = [0,1,4, 1,2,4, 2,3,4, 3,0,4];
    join.setIndex(triangles);
    for (const [size, lift, n] of [[10,0,2],[10,0.01,4],[20,0,4]]) {
      const xyz = corners.concat([[5,5]]).flatMap(([x,z],i) =>
        [size*x/10, 4 + x/10 + z/5 + (i === 4 ? lift : 0), size*z/10]);
      join.setAttribute('position', new Float32BufferAttribute(xyz,3));
      const out = stefanikGround(join);
      expect(out.index!.count).toBe(3*n);
      expect(out.getAttribute('position').count).toBe(n === 2 ? 4 : 5);
      expect(Array.from(join.index!.array)).toEqual(triangles);
      const p = out.getAttribute('position');
      let area = 0;
      for (let i = 0; i < out.index!.count; i += 3) {
        const [a,b,c] = [0,1,2].map((j): Point => {
          const k = out.index!.getX(i+j);
          return [p.getX(k),p.getZ(k)];
        });
        expect(cross(a,b,c)).toBeLessThan(0);
        area -= cross(a,b,c)/2;
      }
      expect(area).toBe(size*size);
    }
  });

  it('připojí i vícenásobně dělené hrany hrubého pole bez T-spoje', () => {
    const p: Point[] = [[0,0],[0,10],[0,30],[0,40],[20,40],[40,40],[40,30],[40,0],[30,0],[20,0]];
    const ids: number[] = [];
    stefanikFan(p.map((_,i) => i), i => p[i][0], i => p[i][1], ids);
    expect(ids).toHaveLength(3*(p.length-2));
    const edges = new Set<string>();
    let area = 0;
    for (let i = 0; i < ids.length; i+=3) {
      const [a,b,c] = ids.slice(i,i+3);
      const det = cross(p[a],p[b],p[c]);
      expect(det).toBeLessThan(0);
      area -= det/2;
      for (const [u,v] of [[a,b],[b,c],[c,a]]) {
        if (!edges.delete(v+':'+u)) edges.add(u+':'+v);
      }
    }
    expect(area).toBe(1600);
    expect(edges).toEqual(new Set(p.map((_,i) => i+':'+(i+1)%p.length)));
  });
});
