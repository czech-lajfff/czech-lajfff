import { Mesh, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { Navigation } from '../../src/roads/Navigation';

describe('šipky navigace na fotce', () => {
  const setup = () => {
    const nav = Object.create(Navigation.prototype) as Navigation, line = new Mesh(), camera = new PerspectiveCamera();
    Object.assign(nav, { line, concealed: false });
    return { nav, line, drawn: () => line.visible && line.layers.test(camera.layers) };
  };
  it('při focení se nekreslí, ani když je trasa mezitím znovu zapne', () => {
    const { nav, line, drawn } = setup();
    nav.conceal(true);
    line.visible = true;
    expect(drawn()).toBe(false);
  });
  it('po zavření fotoaparátu se vrátí, bez trasy zůstanou skryté', () => {
    const { nav, line, drawn } = setup();
    nav.conceal(true); nav.conceal(false);
    expect(drawn()).toBe(true);
    line.visible = false;
    expect(drawn()).toBe(false);
  });
  it('mimo focení nechá čáru skrytou skriptem snímků', () => {
    const { nav, line, drawn } = setup();
    line.layers.mask = 0;
    nav.conceal(false);
    expect(drawn()).toBe(false);
  });
});
