import { expect, it } from 'vitest';
// @ts-expect-error pomocník prohlížečových skriptů nemá typy
import { overlapping } from '../lib/hud-overlap.mjs';

const box = (name: string, left: number, top: number, w: number, h: number) => ({ name, left, top, right: left + w, bottom: top + h });

it('najde každou překrytou dvojici panelů, nejen překryv s dokladem', () => {
  // rozměry ze snímku revizor-pc-cs: lišta kláves ležela přes panel jízdy
  const ride = box('hud-ride', 662, 440, 320, 142), help = box('hud-help', 132, 540, 736, 50), prompt = box('hud-prompt', 252, 380, 400, 110);
  expect(overlapping([ride, help, prompt])).toEqual(['hud-ride × hud-help']);
});

it('dotyk hran není překryv', () => {
  expect(overlapping([box('a', 0, 0, 10, 10), box('b', 10, 0, 10, 10), box('c', 0, 9.5, 10, 10)])).toEqual([]);
});
