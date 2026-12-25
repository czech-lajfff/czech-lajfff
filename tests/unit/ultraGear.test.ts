import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fitHead, probe } from '../../src/people/ultra/ultraGear';
import { gearKey, isHivis } from '../../src/people/ultra/ultraGearLook';
import { PART } from '../../src/people/rig';
import { DEFAULT_LOOK } from '../../src/player/playerLook';
import { wearCareerUniform } from '../../src/player/careerUniforms';

const points = (list: number[][]) => new THREE.BufferAttribute(new Float32Array(list.flat()), 3);

describe('výstroj Ultra', () => {
  it('výstražný oděv mají záchranáři, ne policie, řidiči ani žluté tričko chodce', () => {
    const top = (u: Parameters<typeof wearCareerUniform>[1]) => wearCareerUniform(DEFAULT_LOOK, u).top;
    expect(isHivis(top('ems-duty'))).toBe(true);
    expect(isHivis(0xe2d621)).toBe(true); // kolega v AmbulanceScene
    for (const u of ['police-duty', 'tram-summer', 'tram-winter'] as const) expect(isHivis(top(u))).toBe(false);
    for (const c of [0xe8c547, 0xd8b02a, 0xf2f2f0]) expect(isHivis(c)).toBe(false);
  });
  it('stejná výstroj má stejný klíč, jiná jiný', () => {
    expect(gearKey({ head: 'guard', headColor: '#fff' })).toBe(gearKey({ head: 'guard', headColor: '#fff' }));
    expect(gearKey({ duty: 'police', rank: 1 })).not.toBe(gearKey({ duty: 'police', rank: 2 }));
  });
  it('hlava: čelo se měří nad očima, uši zvlášť, tělo pod bradou se nepočítá', () => {
    const f = fitHead(points([[0.075, 1.65, 0.02], [-0.075, 1.65, 0.02], [0, 1.65, 0.11], [0, 1.65, -0.09], [0.09, 1.59, 0], [0, 1.73, 0], [0.4, 1.2, 0]]), [0.031, 1.6, 0.1], 1.5);
    expect(f.rx).toBeCloseTo(0.075); expect(f.rz).toBeCloseTo(0.1); expect(f.z).toBeCloseTo(0.01);
    expect(f.ears).toBeCloseTo(0.09); expect(f.top).toBeCloseTo(1.73);
  });
  it('povrch trupu: vzdálenost ve směru azimutu bez rukávů', () => {
    const position = points([[0, 1.3, 0.14], [0, 1.3, -0.1], [0.18, 1.3, 0.02], [0.3, 1.3, 0.02]]);
    const meta = new THREE.BufferAttribute(new Uint8Array([PART.TOP, PART.TOP, PART.TOP, PART.SLEEVE]), 1);
    expect(probe({ position, meta }, 1.3, 0)).toMatchObject({ r: expect.closeTo(0.12), z0: expect.closeTo(0.02) });
    expect(probe({ position, meta }, 1.3, Math.PI / 2).r).toBeCloseTo(0.18);
  });
});
