// #1129 – identifikátory slouží pouze k vyhledání případů v testu. Žádné výjimky z geometrie.
import assert from 'node:assert/strict';
import { doorExits } from '../../../src/interiors/doorExit';
import { SHOPS } from '../../../src/interiors/mallLayout';

export const regressionTiles = new Set([
  '0,1','-4,-4','-4,-3','-4,-1','-3,-1','-4,0','-3,0','-1,0','3,0','4,0','-3,2',
  '-2,2','-1,2','-3,3','-2,3','-1,3','3,4','4,4','3,5','4,5',
]);

export function checkRegression(places, collision, world, mall) {
  const cases = [944545,641239,453559,476704,267290,501617,983896,634334,163152,30630,919989,360147,477236,743233];
  // Stejný práh v obou pořadích načítání. Souřadnice jsou v metrech, na centimetry.
  const expected = new Map([
    [944545, '-1786.09,-1335.97'], [641239, '-1798.81,-1347.70'], [453559, '-1796.31,-1345.67'],
    [476704, '-246.48,1447.13'], [267290, '-227.21,1444.94'], [501617, '-246.13,1449.51'],
    [983896, '-1615.75,-58.15'], [634334, '2095.52,184.44'], [163152, '2145.24,2379.18'],
  ]);
  assert.equal(world.tiles.size, regressionTiles.size);
  assert.equal(places.doors.some(d => d.poi === 14008416763), false);
  assert.equal(SHOPS.filter(s => s.key === 'mall.fastFood').length, 1);
  const gate = collision.freeSpot(mall.x, mall.z, .45, 3.6);
  assert.ok(gate, 'hlavní vstup obchodního centra');
  const outside = collision.freeSpot(gate.x, gate.z, .45, 6);
  assert.ok(outside && Math.hypot(outside.x-mall.x, outside.z-mall.z) <= 3, 'odchod z centra');
  const positions = new Set([[gate.x, gate.z].map(n => n.toFixed(2)).join(',')]);
  for (const seed of cases) {
    const door = places.doors.find(d => d.seed === seed);
    assert.ok(door, 'chybí ' + seed);
    if (seed === 163152) assert.equal(door.buildingId, 49731025);
    if (seed === 634334) assert.equal(door.buildingId, 49674121);
    const key = [door.x,door.z].map(n => n.toFixed(2)).join(',');
    if (expected.has(seed)) {
      assert.equal(key, expected.get(seed), 'práh ' + seed);
      assert.equal(door.name, null, 'pouze kategorie ' + seed);
    }
    assert.ok(!positions.has(key), 'stejná poloha ' + key);
    positions.add(key);
    const start = collision.freeSpot(door.x, door.z, .35, 0) ?? [...places.approaches(door.x, door.z)].find(Boolean);
    assert.ok(start && Math.hypot(start.x-door.x,start.z-door.z) < 2.2, 'vstup ' + seed);
    const from = { ...start, heightHint: collision.groundAt(start.x,start.z).y };
    const job = doorExits(collision, world, door, from);
    const before = performance.now();
    let step;
    do { step = job.next(); } while (!step.done);
    const at = step.value[0];
    console.log('Návrat',seed,key,door.buildingId,Math.round((performance.now()-before)*100)/100,'ms',at);
    assert.ok(at && Math.hypot(at.x-door.x,at.z-door.z) <= 3, 'odchod ' + seed);
    assert.ok(!collision.blocksExit({ ...from, y: from.heightHint }, { ...at, y: at.heightHint }));
    if (seed === 477236) assert.ok(Number.isFinite(at.heading));
  }
}
