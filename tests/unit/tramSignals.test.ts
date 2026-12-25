import { describe, it, expect } from 'vitest';
import { Polyline } from '../../src/core/util';
import { tramSignals, switchArrow, tramHasPriority } from '../../src/transit/tramSignals';

describe('návěsti na trase linky', () => {
  it('použije nejbližší souběžnou stopčáru, nikoli odbočku nebo protisměr', () => {
    const track = new Polyline([0,0,0,100]);
    const stop = { x:3,z:42,h:0,ctrl:1,group:0 as const,forward:true,edge:1,node:1,s:0,u0:0,u1:3 };
    const hits = tramSignals(track, [stop, {...stop,x:9,z:40}, {...stop,h:Math.PI},
      {...stop,h:Math.PI/2}, {...stop,x:25}, {...stop,z:85,ctrl:2}]);
    expect(hits.map(h => h.s)).toEqual([42,85]);
    expect(hits[0].stop).toBe(stop);
  });
  it('drží příčný vjezd před soupravou a uvolní ho za ní', () => {
    const tram = {x:0,z:0,h:0,length:30,speed:5};
    expect(tramHasPriority(tram,0,29,Math.PI/2)).toBe(true);
    expect(tramHasPriority(tram,0,-20,Math.PI/2)).toBe(false);
    expect(tramHasPriority(tram,0,29,0)).toBe(false);
    expect(tramHasPriority(tram,10,29,Math.PI/2)).toBe(false);
  });
  it('rozliší levou, pravou a přímou větev i přes hranici úhlu', () => {
    expect(switchArrow(0,0.3)).toBe('↖');
    expect(switchArrow(0,-0.5)).toBe('↗');
    expect(switchArrow(Math.PI,-Math.PI)).toBe('↑');
  });
});
