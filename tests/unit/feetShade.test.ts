import { OrthographicCamera, Mesh, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { feetCast, shadeFeet } from '../../src/people/feetShade';
import { PeopleSlots } from '../../src/people/peopleSlots';
import { STATE } from '../../src/people/rig';
import { groundShadow } from '../../src/render/groundedShadow';
import { ContactShade } from '../../src/vehicles/contactShade';
import { FEET_ROW } from '../../src/world/groundTable';

/** Čte tytéž tabulky jako shader země: skvrny zasahující do buňky bodu. */
function spots(s: ContactShade, x: number, z: number): number[][] {
  const cells = s.uniforms.uCarGrid.value.image.data!, poses = s.uniforms.uCarPoses.value.image.data!, slot = ((Math.floor(z) & 63) * 64 + (Math.floor(x) & 63)) * 4 + 256 * 256 * 4;
  return Array.from(cells.slice(slot, slot + 4)).filter(Boolean).map((id) => Array.from(poses.slice((FEET_ROW * 256 + id) * 4, (FEET_ROW * 256 + id) * 4 + 4)));
}
const frame = (s: ContactShade, put: () => void, on = true, cast: [number, number] = [0, 0]) => { s.beginMoving(true); s.end(0.7); s.beginFeet(on, ...cast); put(); s.endFeet(0.5); };

describe('skvrna pod nohama', () => {
  it('leží pod postavou i bez aut kolem, zmizí s ní a v Ultra není', () => {
    const s = new ContactShade();
    frame(s, () => s.addFeet(-3.5, 2, 7.5, 0.4, 1));
    expect(spots(s, -3.5, 7.5)).toHaveLength(1); expect(spots(s, -3.5, 7.5)[0].slice(0, 3)).toEqual([-3.5, 2, 7.5]);
    expect(spots(s, -6.5, 7.5)).toEqual([]); expect(s.uniforms.uFeet.value.z).toBe(0.5);
    frame(s, () => {}); expect(spots(s, -3.5, 7.5)).toEqual([]); expect(s.uniforms.uFeet.value.z).toBe(0);
    frame(s, () => s.addFeet(-3.5, 2, 7.5, 0.4, 1), false); expect(s.uniforms.uFeet.value.z).toBe(0);
  });
  it('protažená skvrna je ve všech buňkách, kam dosáhne', () => {
    const s = new ContactShade(); frame(s, () => s.addFeet(5.5, 0, 5.5, 0.4, 1), true, [0.35, 0]);
    expect(spots(s, 6.2, 5.5)).toHaveLength(1); expect(spots(s, 4.5, 5.5)).toEqual([]);
  });
  it('auta nechají mřížku lidí být', () => {
    const s = new ContactShade(), sedan = { width: 1.8, length: 4.7 };
    frame(s, () => s.addFeet(5.5, 0, 5.5, 0.4, 1)); s.beginMoving(true); s.add(5, 0, 5, 0, sedan); s.end(0.7);
    expect(spots(s, 5.5, 5.5)).toHaveLength(1);
  });
  it('nahrává po jednom řádku textury (three delší rozsah pošle s neplatnou šířkou) a jen změněné řádky', () => {
    const s = new ContactShade(), t = s.uniforms.uCarGrid.value, poses = s.uniforms.uCarPoses.value;
    frame(s, () => s.addFeet(5.5, 0, 5.5, 0.4, 1)); for (const q of [t, poses]) { q.onUpdate!(q); q.clearUpdateRanges(); }
    const rows = () => { const r = t.updateRanges.map((q) => q.start / 1024); t.clearUpdateRanges(); return r; };
    frame(s, () => { s.addFeet(5.5, 0, 5.5, 0.4, 1); s.addFeet(5.5, 0, 40.5, 0.4, 1); });
    for (const q of [...t.updateRanges, ...poses.updateRanges]) expect(Math.floor(q.start / 1024)).toBe(Math.floor((q.start + q.count - 1) / 1024));
    expect(rows()).toEqual([257, 266]);
    frame(s, () => s.addFeet(5.5, 0, 40.5, 0.4, 1)); expect(rows()).toEqual([257, 266]);
    frame(s, () => {}); expect(rows()).toEqual([266]); frame(s, () => {}); expect(rows()).toEqual([]);
  });
  it('dostanou ji chodci a sedící, ne řidič a lidé ve voze', () => {
    const p = new PeopleSlots(8), s = new ContactShade(); p.grow(8);
    [STATE.WALK, STATE.SIT, STATE.DRIVE, STATE.STAND].forEach((state, i) => { p.add(i, 0, 1, state); p.x[i] = i * 4 + 0.5; p.z[i] = 0.5; });
    p.aboard[3] = 1; p.step(0.02, 0, 0, 0);
    frame(s, () => shadeFeet(s, p));
    expect([0, 4, 8, 12].map((x) => spots(s, x + 0.5, 0.5).length)).toEqual([1, 1, 0, 0]);
    expect(spots(s, 4.5, 0.5)[0][2]).toBeGreaterThan(0.7); // pod koleny, ne pod pánví
  });
  it('míří od Slunce, při nízkém dál, pod mraky a v noci nikam', () => {
    const noon = feetCast({ x: 0.3, y: 0.9, z: 0.3 }, 0, 0), low = feetCast({ x: 0.9, y: 0.15, z: 0 }, 0, 0);
    expect(noon[0]).toBeLessThan(0); expect(noon[1]).toBeLessThan(0);
    expect(Math.hypot(...low)).toBeGreaterThan(2 * Math.hypot(...noon)); expect(Math.hypot(...low)).toBeLessThanOrEqual(0.35);
    expect(feetCast({ x: 0.9, y: 0.15, z: 0 }, 0.95, 0)).toEqual([0, 0]); expect(feetCast({ x: 0.9, y: 0.15, z: 0 }, 0, 1)).toEqual([0, 0]);
  });
});

it('stín ve stínové mapě začíná pod podrážkou: posun postavy vyruší posun čtení na zemi', () => {
  const cam = new OrthographicCamera(-90, 90, 90, -90, 1, 600); cam.position.set(100, 30, 40); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.userData.lift = 0.08;
  const body = new Mesh(); body.position.set(3, 0, -2); body.rotation.y = 1; body.scale.setScalar(0.7); body.updateMatrixWorld();
  body.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, body.matrixWorld); groundShadow(body, cam);
  const sole = new Vector3().applyMatrix4(body.modelViewMatrix), ground = new Vector3(3, 0.08, -2).applyMatrix4(new Matrix4().copy(cam.matrixWorldInverse));
  expect(sole.distanceTo(ground)).toBeLessThan(1e-6);
});
