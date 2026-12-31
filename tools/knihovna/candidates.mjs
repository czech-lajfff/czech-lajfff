// Pořadí posuzování. Zkušební výstup nesmí vstoupit do sestavení webu.
export const candidates = [
  'mikulas', 'belfry', 'rudolfinum', 'municipalHouse', 'vysehradChurch', 'loreta',
  'staronovaSynagogue', 'belvedere', 'strahovMonastery', 'jubileeSynagogue', 'stateOpera',
  'estatesTheatre', 'czernin', 'schwarzenberg', 'kinsky', 'stoneBell',
  'leopoldGate', 'taborGate', 'brickGate', 'krizovnici', 'salvator', 'svJakub', 'svIgnac',
  'tomas', 'pannaMarieSnezna', 'brevnovMargaret', 'maiselSynagogue', 'klausSynagogue',
  'jewishTownHall', 'stUrsula', 'newTownHall', 'wallenstein', 'fantaStation',
  'palackehoBridge', 'legiiBridge', 'cechBridge',
];

export async function bridges() {
  const { readFileSync } = await import('node:fs');
  const { decodeBase, decodeTerrain } = await import('../../src/data/worldCodec.mjs');
  const { Bridges, charlesUltraData } = await import('../../src/world/Bridges');
  const { RiverMask } = await import('../../src/world/river');
  const { Terrain } = await import('../../src/world/Terrain');
  const { readRiver } = await import('../lib/river-files.mjs');
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const terrain = new Terrain(decodeTerrain(readFileSync('public/data/terrain.bin')), base.bbox,
    new RiverMask(base.water, readRiver(), base.bbox), 1);
  const city = new Bridges(base, terrain);
  const { statueFrames } = await import('../../src/world/charlesLayout');
  const { CHARLES_STATUES } = await import('../../src/data/charlesBridge');
  const { toLocal } = await import('../../src/geo/proj');
  const frames = statueFrames(city.named.filter(b => b.name === 'Karlův most'), CHARLES_STATUES, toLocal);
  // Stejná výška podstavce k hladině jako v Landmarks.statueUnder.
  const statues = Object.fromEntries(frames.map(f => ['charles:' + f.statue.id, {
    origin: [f.x, f.z], a: -f.rotY,
    under: f.statue.kind === 'bruncvik' ? Math.max(3, f.y - terrain.waterLevelAt(f.x, f.z) + 0.5) : 1.5,
  }]));
  return { ...statues, charlesBridge: { ...charlesUltraData(city.charlesBody), origin: city.charlesBody.p.slice(0, 2) }, palackehoBridge: city.palackehoBody, legiiBridge: city.legiiBody, cechBridge: city.cechBody };
}
