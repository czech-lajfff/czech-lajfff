// N01 night check: noční fasáda, několik střech a dálka v dlaždici 1/3.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const camera = (name, eye, target, pitch, distance) => {
  const [lat, lon] = toLatLon(eye[0], eye[1]);
  const [tLat, tLon] = toLatLon(target[0], target[1]);
  return [name, lat, lon, tLat, tLon, pitch, distance];
};

await shootViews({
  out: pos[0] ?? 'test-results/p2-n01/night',
  only: arg('only')?.split(','),
  cols: 3,
  moving: false,
  states: [{ label: 'noc', date: arg('date', '2026-06-15'), hour: +(arg('hour', '22')), wet: 0, snow: 0 }],
  views: [
    camera('p2-ulice', [780, 1650], [800, 1680], 0.01, 7),
    camera('p2-strechy', [790, 1680], [800, 1760], 0.28, 130),
    camera('p2-dalky', [1350, 1750], [800, 1760], 0.2, 340),
  ],
});
