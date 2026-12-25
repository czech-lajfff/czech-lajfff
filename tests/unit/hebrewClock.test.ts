// Hebrejské hodiny Židovské radnice: číslice i ručičky jdou proti směru běžných hodin a ukazují stejný čas.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { HEBREW_CLOCK_NUMERALS, HEBREW_STROKES, jewishClockAngles, jewishClockNumeralPositions } from '../../src/world/jewishTownHallClock';
import { Mason, unpack } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { Hands } from '../../src/world/ultra/landmarks/runs';

const VALUE: Record<string, number> = { aleph: 1, bet: 2, gimel: 3, dalet: 4, he: 5, vav: 6, zayin: 7, chet: 8, tet: 9, yod: 10 };

it('hodinová ručička ukazuje v každou celou hodinu na číslici téže hodnoty', () => {
  const at = jewishClockNumeralPositions(0.9, true);
  for (let h = 0; h < 12; h++) {
    const a = jewishClockAngles(h).hour, tip = [-Math.sin(a), Math.cos(a)];
    const i = at.map(([x, y]) => x * tip[0] + y * tip[1]).reduce((best, d, k, all) => (d > all[best] ? k : best), 0);
    expect(HEBREW_CLOCK_NUMERALS[i].reduce((s, l) => s + VALUE[l], 0), `${h} hodin`).toBe(h || 12);
    for (const l of HEBREW_CLOCK_NUMERALS[i]) expect(HEBREW_STROKES[l].length).toBeGreaterThan(0);
  }
});

it('v Ultra jdou ručičky hebrejských hodin doleva a ručičky věže doprava', () => {
  const m = new Mason(2); MODELS.jewishTownHall.build(m, new Map());
  const parts = m.pack().parts;
  expect(parts.map((p) => p.name).sort()).toEqual(['hourRadnice0', 'hourRadnice1', 'hourRadnice2', 'hourRadnice3', 'hourVlevo', 'minuteRadnice0', 'minuteRadnice1', 'minuteRadnice2', 'minuteRadnice3', 'minuteVlevo']);
  for (const [name, side] of [['hourVlevo', -1], ['hourRadnice0', 1]] as const) {
    const part = parts.find((p) => p.name === name)!, matrix = new THREE.Matrix4().fromArray(part.matrix);
    const hands = new Hands([{ name, matrix, geometry: part.geometry }], (g) => new THREE.Mesh(unpack(g)));
    hands.set(3);
    // ve tři hodiny leží hrot vodorovně: vlevo na hebrejském, vpravo na římském ciferníku
    const p = hands.mesh.geometry.getAttribute('position'), back = matrix.clone().invert(), v = new THREE.Vector3(); let far = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(back); if (v.length() > far.length()) far = v.clone(); }
    expect(far.x * side).toBeGreaterThan(0.3); expect(Math.abs(far.y)).toBeLessThan(0.1);
  }
});
