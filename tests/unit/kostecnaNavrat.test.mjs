import { describe, expect, it } from 'vitest';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { cast, gableSection, triangles } from '../../tools/ipr-3d/kostecna-navrat.mjs';

function example(roof = 'gabled') {
  // Umělá sedlová hmota, záměrně jiné rozměry, orientace i identita.
  const p = Float32Array.of(10,10, 40,10, 41.2,22, 10,22);
  const b = { id: 17, p, h: 16, roof };
  const mesh = buildLodGeometry([{ b, base: 0, tx: 0, tz: 0 }],undefined,true);
  const length = Math.hypot(p[4]-p[2],12);
  const wall = { from: [p[2],10], to: [p[4],22], towardB: [12/length,(p[2]-p[4])/length], exact: true };
  return { mesh, wall };
}

describe('Řez štítem po zaokrouhlení ve Float32', () => {
  it('rekonstruuje jen analytickou kopii, paprsek zasahuje původní líc', () => {
    const { mesh, wall } = example();
    const before = structuredClone(mesh);
    const { projected, peak, eave, offset, gable } = gableSection(mesh,wall);
    expect(offset).not.toBe(0);
    expect(gableSection(projected,wall)).toBeNull();
    const faces = triangles(mesh), y = (peak.y+eave)/2;
    expect(cast(faces,wall,.5,y).map(h => h.face)).toEqual([gable.face]);
    expect(cast(faces,wall,.5,y,-1)).toEqual([]);
    expect(cast(faces,wall,.5,peak.y+.01)).toEqual([]);
    expect(mesh).toEqual(before);
  });

  it.each(['chybí','rub','dvakrát','posun','bez svahu','bez fasády'])('nezakryje vadu: %s', fault => {
    const { mesh, wall } = example();
    const { gable, peak, eave } = gableSection(mesh,wall);
    const index = [...mesh.index], start = 3*gable.face;
    if (fault === 'chybí') index.splice(start,3);
    if (fault === 'rub') index.splice(start,3,...index.slice(start,start+3).reverse());
    if (fault === 'dvakrát') index.push(...index.slice(start,start+3));
    if (fault === 'posun') {
      for (let k = 0; k < mesh.position.length; k += 3)
        if (mesh.position[k] === peak.x && mesh.position[k+2] === peak.z) mesh.position[k] += .0001;
    }
    if (fault.startsWith('bez')) {
      const t = triangles(mesh).find(t => t.face !== gable.face &&
        t.points.filter(v => gable.points.some(w => w.equals(v))).length === 2 &&
        (fault === 'bez svahu' ? t.normal.y > 0 : t.normal.y === 0));
      index.splice(3*t.face,3);
    }
    mesh.index = Uint16Array.from(index);
    expect(gableSection(mesh,wall)).toBeNull();
    if (fault === 'rub' || fault === 'chybí')
      expect(cast(triangles(mesh),wall,.5,(eave+peak.y)/2)).toEqual([]);
  });

  it('nepřijme valbu, blízkého souseda ani opačný směr', () => {
    const { mesh, wall } = example();
    expect(gableSection(example('hipped').mesh,wall)).toBeNull();
    expect(gableSection(mesh,{ ...wall, exact: false })).toBeNull();
    expect(gableSection(mesh,{ ...wall, towardB: wall.towardB.map(x => -x) })).toBeNull();
  });
});
