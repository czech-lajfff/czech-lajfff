// Temeno kolejnice je asi 6 cm nad povrchem. Vedení i horní plocha smýkadla
// mají stejnou výšku vůči počátku modelu na zemi.
export const CONTACT_HEIGHT = 5.7;

// Podjezdy sdílejí parametry věšení drátu a pohybu sběrače. V Průběžné
// měříme jen podél z, na Výtoni sledujeme i boční větve křižovatky.
const vyton = { x: -440, z: 2256, half: 20, length: 10, low: 4.25, slope: 35, maxY: 9, limit: 72 };
const sections = [
  { x: 5930, z: 2826, half: 50, length: 23, low: 4.45, slope: 50, maxY: 53, limit: 50 },
  vyton,
];

export function belowVyton(x: number, z: number) {
  return Math.abs(x - vyton.x) < vyton.half && Math.abs(z - vyton.z) < vyton.length;
}

export function contactHeight(x: number, z: number) {
  for (const s of sections) {
    const dx = Math.abs(x - s.x);
    if (dx > s.limit) continue;
    const d = Math.max(dx - s.half, Math.abs(z - s.z) - s.length, 0);
    return Math.min(CONTACT_HEIGHT, s.low + d / s.slope);
  }
  return CONTACT_HEIGHT;
}

// Smýkadlo se posouvá celé, ramena se skládají nad střechou.
export const collectorGLSL = `
#ifdef USE_BATCHING
${sections.map(s => `
if (position.y > 3.75 && batchingMatrix[3].y < ${s.maxY}.0 &&
    abs(batchingMatrix[3].x - (${s.x}.0)) < ${s.limit}.0) {
  vec2 dWire = abs(batchingMatrix[3].xz - vec2(${s.x}.0,${s.z}.0)) - vec2(${s.half}.0,${s.length}.0);
  float drop = max(0., ${CONTACT_HEIGHT} - ${s.low} - max(0.,max(dWire.x,dWire.y))/${s.slope}.0);
  transformed.y -= drop * (position.y > 5.35 ? 1.0 : 0.48);
}`).join('\n')}
#endif
`;
