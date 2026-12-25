import { BoxGeometry, Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { groundFigure } from '../../src/render/groundedShadow';

describe('stín postavy u země', () => {
  it('sítě se na `castShadow` zeptá jen jednou, ne každý snímek', () => {
    // síť kreslená jen do stínové mapy pozná stínový průchod podle toho, že se na `castShadow` ptá; další dotaz by ji ukázal i v obraze
    const mesh = new Mesh(new BoxGeometry()), root = new Group().add(mesh);
    let asked = 0;
    Object.defineProperty(mesh, 'castShadow', { get: () => { asked++; return true; } });
    for (let frame = 0; frame < 5; frame++) groundFigure(root);
    expect(asked).toBe(1);
  });
});
