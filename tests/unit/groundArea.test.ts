// Povrch plochy podle OSM tagů (tools/lib/groundArea.mjs); materiál se nehádá ze sportu ani z podzemí.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { groundArea } from '../../tools/lib/groundArea.mjs';

describe('groundArea: povrch plochy z OSM tagů', () => {
  it('odmítne budovy, podzemí, zápornou vrstvu a most, bridge=no povolí', () => {
    expect(groundArea({ building: 'yes', landuse: 'industrial' })).toBeNull();
    expect(groundArea({ 'building:part': 'yes', leisure: 'pitch', surface: 'clay' })).toBeNull();
    expect(groundArea({ indoor: 'yes', landuse: 'railway' })).toBeNull();
    expect(groundArea({ location: 'underground', amenity: 'parking' })).toBeNull();
    expect(groundArea({ layer: '-1', landuse: 'construction' })).toBeNull();
    expect(groundArea({ bridge: 'yes', landuse: 'brownfield' })).toBeNull();
    expect(groundArea({ bridge: 'viaduct', landuse: 'allotments' })).toBeNull();
    expect(groundArea({ bridge: 'no', landuse: 'brownfield' })).toBe('brownfield');
  });

  it('hřiště: umělý trávník, antuka a tartan nebo rubber', () => {
    expect(groundArea({ leisure: 'pitch', surface: 'artificial_turf' })).toBe('pitch_turf');
    expect(groundArea({ leisure: 'pitch', surface: 'clay' })).toBe('pitch_clay');
    expect(groundArea({ leisure: 'pitch', surface: 'tartan' })).toBe('pitch_rubber');
    expect(groundArea({ leisure: 'pitch', surface: 'rubber' })).toBe('pitch_rubber');
  });

  it('hřiště: tvrdé a písčité povrchy a výchozí pitch bez zařazeného povrchu', () => {
    for (const surface of ['asphalt', 'concrete', 'paved', 'acrylic'])
      expect(groundArea({ leisure: 'pitch', surface })).toBe('pitch_hard');
    for (const surface of ['sand', 'gravel', 'dirt/sand', 'fine_gravel', 'compacted', 'ground', 'dirt'])
      expect(groundArea({ leisure: 'pitch', surface })).toBe('pitch_sand');
    expect(groundArea({ leisure: 'pitch' })).toBe('pitch');
    expect(groundArea({ leisure: 'pitch', surface: 'grass' })).toBe('pitch');
  });

  it('hřbitov pozná podle amenity i landuse', () => {
    expect(groundArea({ amenity: 'grave_yard' })).toBe('cemetery');
    expect(groundArea({ landuse: 'cemetery' })).toBe('cemetery');
    expect(groundArea({ amenity: 'grave_yard', landuse: 'residential' })).toBe('cemetery');
  });

  it('parkoviště rozliší štěrk, trávu a nadzemní či podzemní typ', () => {
    expect(groundArea({ amenity: 'parking' })).toBe('parking');
    expect(groundArea({ amenity: 'parking', parking: 'surface', surface: 'asphalt' })).toBe('parking');
    expect(groundArea({ amenity: 'parking', parking: 'uncovered' })).toBe('parking');
    for (const surface of ['gravel', 'fine_gravel', 'compacted', 'ground', 'dirt', 'unpaved'])
      expect(groundArea({ amenity: 'parking', surface })).toBe('parking_gravel');
    expect(groundArea({ amenity: 'parking', surface: 'grass' })).toBe('grass');
    expect(groundArea({ amenity: 'parking', parking: 'underground' })).toBeNull();
    expect(groundArea({ amenity: 'parking', parking: 'multi-storey', surface: 'grass' })).toBeNull();
  });

  it('průmysl, dráhu, stavbu, brownfield a zahrádky převezme, jiné landuse ne', () => {
    for (const landuse of ['industrial', 'railway', 'construction', 'brownfield', 'allotments'])
      expect(groundArea({ landuse })).toBe(landuse);
    expect(groundArea({ landuse: 'residential' })).toBeNull();
    expect(groundArea({ landuse: 'forest' })).toBeNull();
    expect(groundArea({ leisure: 'park' })).toBeNull();
    expect(groundArea({})).toBeNull();
  });
});
