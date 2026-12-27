import { indexedRoofHeight } from './roofIndex';

// Kosárkovo nábřeží před Strakovou akademií. Osa podle OSM 41382880,
// výška podle pěšiny v zahradě. Na DMR po 10 m sjížděl asfalt až o 2,6 m.
// https://commons.wikimedia.org/wiki/File:Academia_de_Straka,_Praga,_República_Checa,_2022-07-02,_DD_32.jpg
const scale = Math.hypot(1, .64);
const axis = (z: number) => -597.6 - .64 * (z + 445.8);
const offset = (x: number, z: number) => (x - axis(z)) / scale;
const garden = -7.6, crest = 5.4, foot = 10.6;
// U mýtnice se břeh rozšiřuje k čelu kamenné terasy. Lom leží
// na hraně buňky DMR, takže řez zůstává v každém trojúhelníku přímý.
const toe = (z: number) => z <= -320 ? foot + .2 * Math.max(0, z + 340) : 14.6 + .085*(z+320);
// Za domkem se hrana svahu přimyká ke kamenné zdi, rovnoběžně s jejím lícem.
const bankTop = (z: number) => z <= -320 ? crest : z < -310 ? crest + .72*(z+320) : toe(z)-2.85;
const street = (d: number) => 3.86 - .022 * d;

// Za krajem asfaltu (3,25 m) zbývá místo pro lampy (3,85 m) a chodce (4,35 m).
// Pod patou pokračuje původní dno. Konce se plynule vracejí na původní břeh.
function vertexHeight(x: number, z: number, ground: number) {
  if (z <= -510 || z >= -290 || x < -690 || x > -530) return ground;
  const d = offset(x,z);
  const edge = toe(z);
  if (z > -320) {
    const rim = bankTop(z);
    if (d <= rim-3 || d >= edge+4) return ground;
    const blend = Math.min(1,(z+320)/10,(-290-z)/10,(d-rim+3)/3,(edge+4-d)/4);
    const y = 3.8 - 4.25*Math.min(1,Math.max(0,(d-rim)/(edge-rim)));
    return ground + blend*(y-ground);
  }
  if (d <= -11 || d >= edge+4.4) return ground;
  // Držet rovinu přes přechod k dlážděné ulici a svah až k mýtnici.
  // Původní mřížka vybíhala do řeky a za cípem se propadala pod dům.
  const blend = Math.min(1, (z+510)/20, (-320-z)/4, (d+11)/(garden+11), (edge+4.4-d)/4.4);
  const top = street(crest);
  const y = d <= crest ? street(d) : top - (top+.45) * Math.min(1,(d-crest)/(edge-crest));
  return ground + blend * (y-ground);
}

export const kosarekArea = {
  x0: -700, x1: -520, z0: -520, z1: -290,
  cuts: [
    (p: Point) => offset(p.x,p.z)-garden,
    (p: Point) => offset(p.x,p.z)-bankTop(p.z),
    (p: Point) => offset(p.x,p.z)-toe(p.z),
    (p: Point) => p.z+324,
  ],
};

function strip(lo: number, hi: number) {
  return [[-499,lo],[-499,hi],[-350,hi],[-350,lo]].flatMap(([z,d]) => [axis(z)+scale*d,z]);
}
export const kosarekGrass = strip(3.2,8.35);
export const kosarekStone = strip(8.35,10.6);

// Trávník na nízké kamenné podezdívce jižně od mýtnice, až k nástupu na molo.
// https://commons.wikimedia.org/wiki/File:Praha,_Malá_Strana,_Kosárkovo_nábřeží_01.jpg
// Západní okraj podle Ortofota ČR, východní podle vrstevnice 1,4 m
// nad vodou na stávajícím svahu. Kámen zasahuje pod trávu i pod hladinu.
const verge = [-675.8,-307, -685.9,-284, -686.7,-283.1];
export const tollBankStone = [...verge, -683,-282, -673,-288, -666,-304, -670,-307];
export const tollBankGrass = [...verge, -684,-282.3, -680.5,-288, -678,-290, -677.7,-292, -673,-300, -669.3,-307];

type Point = { x: number; z: number };
type Cut = (p: Point) => number;

export function terrainCell(x: number, z: number, cuts: readonly Cut[]) {
  const a = {x,z}, b = {x:x+10,z}, c = {x:x+10,z:z+10}, e = {x,z:z+10};
  let fields = [[a,e,c],[a,c,b]];
  for (const cut of cuts) fields = fields.flatMap(poly => split(poly,cut));
  return fields;
}

// Stejný řez i u souseda přes úhlopříčku a přes hranici buňky DMR.
function split(poly: Point[], cut: Cut) {
  const left: Point[] = [], right: Point[] = [];
  let a = poly.at(-1)!;
  for (const b of poly) {
    const da = cut(a), db = cut(b);
    if (da * db < 0) {
      const f = da / (da - db);
      const v = { x: a.x + f * (b.x - a.x), z: a.z + f * (b.z - a.z) };
      left.push(v);
      right.push(v);
    }
    if (db <= 0) left.push(b);
    if (db >= 0) right.push(b);
    a = b;
  }
  return [left, right].filter(p => p.length >= 3);
}

// V přechodech se mísí původní terén s novým sklonem. Směs není rovina,
// proto ji počítáme jen ve vrcholech a uvnitř čteme stejný vějíř jako při kresbě.
const cells = new WeakMap<object, Map<number, Float32Array>>();
export function invalidateKosarekSurface(t: object) { cells.delete(t); }
export function inKosarek(x: number, z: number) {
  return z >= -520 && z <= -290 && x >= -700 && x <= -520 && Math.abs(offset(x,z)) < 30;
}
export function kosarekSurface<T extends object>(t: T, x: number, z: number, raw: (t:T,x:number,z:number)=>number) {
  const x0 = Math.floor(x/10)*10, z0 = Math.floor(z/10)*10, key = x0*1000 + z0;
  let cache = cells.get(t);
  if (!cache) cells.set(t,cache = new Map());
  let triangles = cache.get(key);
  if (!triangles) {
    const fields = terrainCell(x0,z0,kosarekArea.cuts);
    const data: number[] = [];
    for (const poly of fields) for (let i=2;i<poly.length;i++) {
      for (const p of [poly[0],poly[i-1],poly[i]]) {
        const u=Math.fround(p.x), v=Math.fround(p.z);
        data.push(u,vertexHeight(u,v,raw(t,u,v)),v);
      }
    }
    cache.set(key,triangles = Float32Array.from(data));
  }
  for (let i=0;i<triangles.length;i+=9) {
    const h = indexedRoofHeight(triangles,i,x,z);
    if (h !== undefined) return h;
  }
  return raw(t,x,z);
}
