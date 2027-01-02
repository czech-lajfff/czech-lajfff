// Temeno kolejnice je asi 6 cm nad povrchem. Vedení i horní plocha smýkadla
// mají stejnou výšku vůči počátku modelu na zemi.
export const CONTACT_HEIGHT = 5.7;

// Podjezdy sdílejí parametry věšení drátu a pohybu sběrače. V Průběžné
// měříme jen podél z, na Výtoni sledujeme i boční větve křižovatky.
const vyton = { x: -440, z: 2256, half: 20, length: 10, low: 4.25, slope: 35, maxY: 9, limit: 72 };
const sections = [
  { x: 5930, z: 2826, half: 50, length: 23, low: 4.45, slope: 50, maxY: 53, limit: 50 },
  vyton,
  // Chotkova pod lávkou pro pěší: nejvýš 4,5 m, aby drát zůstal aspoň 0,3 m pod deskou.
  { x: -844, z: -777, half: 4, length: 2.6, low: 4.5, slope: 35, maxY: 48, limit: 30 },
  // Chaplinovo náměstí pod lávkou pro pěší: spodek desky asi 4,9 m nad kolejí.
  { x: -3130, z: 5831, half: 6, length: 8, low: 4.5, slope: 35, maxY: 135, limit: 52 },
  // Povltavská nad Zenklovou: tramvaj i trolejbus; maxY nechá být vozy nahoře na mostě.
  { x: 3730, z: -2608, half: 8, length: 6, low: 4.25, slope: 35, maxY: 15, limit: 65 },
  // Zenklova pod estakádou přes Rokytku: spodek desky asi 4,5 m nad vozovkou.
  { x: 3795, z: -2657, half: 10, length: 10, low: 4.3, slope: 35, maxY: 17, limit: 65 },
  // Seifertova pod železničním svazkem: spodek desky asi 4,4 m nad sníženou vozovkou.
  { x: 1244, z: 162, half: 30, length: 22, low: 4.2, slope: 35, maxY: 22, limit: 75 },
  // Bělehradská pod železničními mosty u Nuselských schodů: spodek desky asi 4,5 m nad kolejí.
  { x: 1103, z: 2160, half: 6, length: 12, low: 4.3, slope: 35, maxY: 19, limit: 45 },
  // Křesomyslova pod železničními mosty: spodek desky asi 4,85 m nad kolejí.
  { x: 902, z: 2455, half: 12, length: 14, low: 4.45, slope: 35, maxY: 14, limit: 45 },
  // Pod Krejcárkem: spodek desky asi 5,4 m nad kolejí.
  { x: 3389, z: -492, half: 12, length: 20, low: 4.3, slope: 35, maxY: 62, limit: 62 },
];

export function belowVyton(x: number, z: number) {
  return Math.abs(x - vyton.x) < vyton.half && Math.abs(z - vyton.z) < vyton.length;
}

/** Úseky se mohou překrývat (podjezdy blízko sebe): platí nejnižší drát ze všech. */
export function contactHeight(x: number, z: number, list = sections) {
  let height = CONTACT_HEIGHT;
  for (const s of list) {
    const dx = Math.abs(x - s.x);
    if (dx > s.limit) continue;
    const d = Math.max(dx - s.half, Math.abs(z - s.z) - s.length, 0);
    height = Math.min(height, s.low + d / s.slope);
  }
  return height;
}

/** Číslo jako desetinný literál GLSL: `.0` dostane jen celé číslo (`2.6.0` shader nepřeloží). */
const num = (n: number) => Number.isInteger(n) ? `${n}.0` : `${n}`;

// Smýkadlo se posouvá celé, ramena se skládají nad střechou.
export const collectorGLSL = `
#ifdef USE_BATCHING
// Překryté úseky se nesčítají: platí největší pokles, stejně jako nejnižší drát v contactHeight.
float wireDrop = 0.;
${sections.map(s => `
if (position.y > 3.75 && batchingMatrix[3].y < ${num(s.maxY)} &&
    abs(batchingMatrix[3].x - (${num(s.x)})) < ${num(s.limit)}) {
  // Podle polohy vrcholu, ne počátku vozu: špička tyče trolejbusu je 9 m za ním.
  vec2 wireAt = (batchingMatrix * vec4(position, 1.0)).xz;
  vec2 dWire = abs(wireAt - vec2(${num(s.x)},${num(s.z)})) - vec2(${num(s.half)},${num(s.length)});
  wireDrop = max(wireDrop, ${CONTACT_HEIGHT} - ${num(s.low)} - max(0.,max(dWire.x,dWire.y))/${num(s.slope)});
}`).join('\n')}
transformed.y -= wireDrop * (position.y > 5.35 ? 1.0 : 0.48);
#endif
`;
