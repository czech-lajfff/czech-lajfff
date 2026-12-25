import { describe, expect, it } from 'vitest';
import { photoPlan } from '../../src/ui/photoTiles';

describe('dlaždice fotografie', () => {
  it('respektuje buffer i limit GPU a pokrývá okraje právě jednou', () => {
    const plan = photoPlan(7, 5, 2, 4, 9, 6)!;
    const pixels = new Uint8Array(14 * 10);
    for (const {x,y,w,h} of plan.tiles()) {
      expect(w).toBeLessThanOrEqual(4);
      expect(h).toBeLessThanOrEqual(5);
      for (let j=y; j<y+h; j++) for (let i=x; i<x+w; i++) pixels[j*14+i]++;
    }
    expect(pixels.every(n => n === 1)).toBe(true);
    expect(photoPlan(500,500,4,500,500,256)?.tw).toBe(256);
  });
  it('odmítne nadlimitní bitmapu i ztracený buffer', () => {
    expect(photoPlan(4000,3000,4,2000,1500,4096)).toBeNull();
    expect(photoPlan(100,100,2,0,0,2048)).toBeNull();
  });
});
