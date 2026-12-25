import { describe, expect, it } from 'vitest';
import { checkProfile, lengthM, unmeasuredProfile, wallPoint } from '../../tools/ipr-3d/petrin-pet-os.mjs';

// Výhradně syntetická zkouška, nikoli odečty domu. Záměrně nestejné mezery,
// vstup mimo geometrickou polovinu, nenulový počátek a jednotka 1 cm.
const flat = () => 270;
function fixture() {
  const p = unmeasuredProfile();
  p.survey = {
    ruian: 21664935, face: 'east', source: 'Test', date: '2026-01-02', method: 'Syntetická zkouška',
    licence: 'Test', attribution: 'Test', reuseApproved: true, sha256: 'a'.repeat(64),
  };
  p.northU = 2300;
  p.southU = 130;
  p.metresPerUnit = 0.01;
  p.errorM = 0.01;
  p.axes.forEach((axis, i) => {
    const s = [2, 5, 10, 14, 19][i];
    Object.assign(axis, {
      role: i === 2 ? 'entrance' : 'window', u: 2300 - s * 100, width: i === 2 ? 200 : 80, height: 210, bottomBpv: i === 2 ? 270 : 271,
      controlXZ: [-1626.8 + s * 0.0092, 404 + s], pavingBpv: [270, 270, 270],
    });
  });
  return p;
}

describe('Petřín čp. 393 – připravenost východního průčelí', () => {
  it('ponechá skutečný profil bez metrik a bez souhlasu k použití', () => {
    const p = unmeasuredProfile();
    expect(p.survey).toBeNull();
    expect(p.axes.map(a => a.role)).toEqual([null, null, 'entrance', null, null]);
    for (const { number, role, ...values } of p.axes) expect(Object.values(values).every(v => v === null)).toBe(true);
    expect(checkProfile(p, flat).ready).toBe(false);
  });

  it('měří od severu k jihu a nevyžaduje souměrnost', () => {
    expect(wallPoint(0)).toEqual([Math.fround(-1626.8), 404]);
    expect(wallPoint(lengthM)).toEqual([Math.fround(-1626.6), Math.fround(425.7)]);
    expect(checkProfile(fixture(), flat)).toEqual({ ready: true, reasons: [] });
  });

  it.each([
    ['zrcadlená nároží', p => { [p.northU, p.southU] = [p.southU, p.northU]; }, /zrcadlení/],
    ['obrácené středy', p => { for (const a of p.axes) a.u = p.northU + p.southU - a.u; }, /pořadí/],
    ['zrcadlení i po přečíslování', p => {
      const us = p.axes.map(a => p.northU + p.southU - a.u).reverse();
      p.axes.forEach((a, i) => { a.u = us[i]; });
    }, /nezávislý bod/],
    ['šestá osa', p => p.axes.push({ ...p.axes[0], number: 6 }), /pět/],
    ['nepotvrzený druh', p => { p.axes[3].role = null; }, /druh/],
    ['druhý vstup', p => { p.axes[3].role = 'entrance'; }, /druh/],
    ['okno místo vstupu', p => { p.axes[2].role = 'window'; }, /druh/],
    ['chybějící měřítko', p => { delete p.metresPerUnit; }, /měřítko/],
    ['chybná kalibrace', p => { p.metresPerUnit *= 1.01; }, /délce/],
    ['dotyk ostění v mezi chyby', p => { p.axes[1].u = p.axes[0].u - 81; }, /překryv/],
    ['přesah konce', p => { p.axes[4].width = 550; }, /přesah/],
    ['nadpraží nad okapem', p => { p.axes[1].height = 430; }, /okapem/],
    ['chybí šířka', p => { p.axes[4].width = null; }, /Osa 5/],
    ['neurčitá výška', p => { p.axes[0].height = NaN; }, /Osa 1/],
    ['chybí kontrolní bod', p => { p.axes[0].controlXZ = null; }, /Osa 1/],
    ['chybí kóta u ostění', p => { delete p.axes[2].pavingBpv[2]; }, /Osa 3/],
    ['práh pod dlažbou', p => { p.axes[2].pavingBpv[0] += 0.1; }, /Práh/],
    ['neznámá chyba', p => { p.errorM = null; }, /chyby/],
    ['nadměrná chyba', p => { p.errorM = 1; }, /chyby/],
    ['chybí oprávnění', p => { p.survey.reuseApproved = false; }, /doklad/],
    ['neplatné datum', p => { p.survey.date = '2026-02-29'; }, /doklad/],
    ['jiný dům', p => { p.survey.ruian++; }, /doklad/],
    ['jiná stěna', p => { p.survey.face = 'south'; }, /doklad/],
    ['chybí otisk', p => { p.survey.sha256 = null; }, /doklad/],
  ])('odmítne: %s', (_, change, reason) => {
    const p = fixture();
    change(p);
    const result = checkProfile(p, flat);
    expect(result.ready).toBe(false);
    expect(result.reasons.join(' ')).toMatch(reason);
  });

  it('nestačí shoda ve středu prahu, ve svahu zkontroluje každé ostění', () => {
    const centreZ = wallPoint(10)[1];
    for (const sign of [-1, 1]) {
      const slope = (_, z) => 270 + Math.max(0, sign * (z - centreZ)) * 0.08;
      expect(checkProfile(fixture(), slope).reasons).toEqual([expect.stringMatching(/Osa 3: Práh/)]);
    }
  });

  it('nevyplní neznámou výšku terénu kótou z měření', () => {
    expect(checkProfile(fixture(), () => null).ready).toBe(false);
  });
});
