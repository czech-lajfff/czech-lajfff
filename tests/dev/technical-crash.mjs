// Vyproštění po dopravní nehodě: šest kroků, řidič v kabině a potom na nosítkách, úklid scény.
// STEP_SHOTS=/tmp/nehoda uloží snímek po každém kroku (/tmp/nehoda-1.jpg …), SHOT výchozí stav.
import assert from 'node:assert/strict';
import { technicalCall } from './lib/technical-call.mjs';

const scene = page => page.evaluate(() => {
  const g = window.game, find = n => g.scene.getObjectByName(n), patient = find('crash-patient'), a = g.technical.call;
  return { glass: !!find('crash-glass')?.visible, medic: !!find('crash-medic'),
    off: patient && a ? Math.hypot(patient.position.x - a.target.x, patient.position.z - a.target.z) : null };
});
await technicalCall('crash', 'clear', 5.5, { side: 5, check: async (page, step) => {
  const s = await scene(page);
  if (step === 5) assert.deepEqual(s, { glass: false, medic: false, off: null }, 'Po výjezdu zůstali na místě lidé nebo skla');
  else {
    assert.equal(s.glass, step < 2, 'Skla po kroku ' + (step + 1));
    assert.ok(s.medic && (step < 4 ? s.off < 1 : s.off > 1.8 && s.off < 3), 'Řidič po kroku ' + (step + 1) + ': ' + s.off);
  }
} });
