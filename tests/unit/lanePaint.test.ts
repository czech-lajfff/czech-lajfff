import { describe, expect, it } from 'vitest';
import { laneProfile } from '../../tools/lib/lane-paint.mjs';
import { inferTurns, laneBits } from '../../src/roads/lanePaint';
import { RoadIndex } from '../../src/roads/workerRoads';
import { approachArrows } from '../../src/roads/approachArrows';
import { signalStops } from '../../src/roads/signals';
import { readRoads } from '../../tools/lib/road-files.mjs';

describe('vodorovné značení podle OSM', () => {
  it('rozezná BUS od pouhého povolení autobusu, cyklopruh od sdíleného pruhu', () => {
    expect(laneProfile({ lane_markings: 'no' }, 2, true)?.turns).toEqual(['0','0']);
    expect(laneProfile({ 'turn:lanes': 'left|through|right' }, 2, true)?.turns[0]).toBe('0');
    expect(laneProfile({ 'bus:lanes': 'yes|yes', 'cycleway:right': 'shared_lane' }, 2, true)).toBeNull();
    expect(laneProfile({ 'bus:lanes': '|designated', 'cycleway:right': 'share_busway' }, 2, true)).toMatchObject({ bus: 2, cycle: 0 });
    expect(laneProfile({ 'lanes:bus:backward': '1' }, 4, false)).toMatchObject({ bus: 1 });
    expect(laneProfile({ 'cycleway:both': 'lane', 'cycleway:right:lane': 'advisory' }, 2, false)).toMatchObject({ cycle: 3, advisory: 2 });
  });
  it('parkovací čáru vyžaduje současně tag barvy, podélné stání a místo v dlaždici', () => {
    const p = laneProfile({ 'parking:both:orientation': 'parallel', 'parking:left:markings': 'yes' }, 2, false)!;
    expect((laneBits(p, 1, 1) >> 9) & 3).toBe(1);
    expect(laneBits(p, undefined, 1)).toBe(0);
    expect(laneProfile({ 'parking:left': 'lane' }, 2, false)).toBeNull();
  });
  it('odhad jen při pokračování rovně a odbočce pro víceproudý příjezd', () => {
    expect(inferTurns(1, [0, 1.4])).toEqual([]);
    expect(inferTurns(2, [0.02, Math.PI])).toEqual([]);
    expect(inferTurns(2, [-1.4, 1.4])).toEqual([]);
    expect(inferTurns(3, [0, -1.6, 1.4])).toEqual([3, 2, 6]);
  });
  it('na skutečném příjezdu Žitnou dodrží turn:lanes i šířku cyklopruhu', () => {
    const ri = new RoadIndex(readRoads());
    const id = 984926706, p = ri.way(id)!.paint!;
    expect(p.turns).toEqual(['326', '']);
    const st = signalStops(ri.d, ri.carDegree, ri.nodeWidth).find(s => ri.d.ways.id[ri.d.edges.way[s.edge]] === id && s.forward && s.s >= 6)!;
    const arrows = approachArrows(ri.d, st, [], p);
    expect(arrows.map(a => a.turns)).toEqual([3, 2, 6]);
    expect(arrows[0].width * 3).toBeCloseTo(ri.way(id)!.w - 1.45);
    expect(approachArrows(ri.d, { ...st, s: 3 }, [], p)).toEqual([]);
  });
});
