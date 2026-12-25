import { describe, expect, it } from 'vitest';
import { facadeStyle, FLOOR_H } from '../../src/world/facade';
import { HEAD_BASE, HEAD_CROWN, HEAD_SHADE, windowHeadProfile } from '../../src/world/windowRelief';

describe('profily nástavců oken', () => {
  it('přiřazuje doložené pravoúhlé římsy levému domu v Křižíkově', () => {
    const facade = { id: 42148562, h: 17.5, t: 'residential' };
    expect(facadeStyle(facade, 'hipped')).toBe(1);
    expect(facadeStyle(facade, 'flat')).toBe(0);
    expect(facadeStyle({ ...facade, id: 42148563 }, 'hipped')).toBe(0);
  });

  it('nepřidávají štuk hladkým, malovaným ani moderním fasádám', () => {
    for (const style of [0, 4, 5, 6, 7, 8, 9, 16]) expect(windowHeadProfile(style)).toBeUndefined();
  });

  it('ve standardním patře zůstávají nástavce mezi oknem a horní hranou modulu', () => {
    expect(HEAD_BASE - HEAD_SHADE).toBeGreaterThan(2.75); // horní hrana stávajícího okna
    for (const style of [1, 2, 3]) {
      const profile = windowHeadProfile(style)!;
      expect(HEAD_BASE + HEAD_CROWN + profile.rise).toBeLessThan(FLOOR_H);
      expect(profile.halfWidth).toBeGreaterThan(0.74); // vnější hrana šambrány
    }
  });

  it('drží fronton jen v prvním patře, rovné a segmentové nástavce ve dvou patrech', () => {
    expect(windowHeadProfile(1)).toMatchObject({ floors: 2, rise: 0 });
    expect(windowHeadProfile(2)).toMatchObject({ floors: 1 });
    expect(windowHeadProfile(3)).toMatchObject({ floors: 2 });
    expect(windowHeadProfile(2)!.rise).toBeGreaterThan(windowHeadProfile(3)!.rise);
    expect(windowHeadProfile(3)!.rise).toBeGreaterThan(0);
  });
});
