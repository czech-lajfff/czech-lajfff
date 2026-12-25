import { describe, expect, it } from 'vitest';
import { classifyBuilding } from '../../src/world/buildingClass';
import { cladStyle, HALL_STYLE, MARKET_HALL_PROFILE_CODE, OFFICE_STYLE, PANEL_STYLE, packFacade, packStreet, STREET_FLAG, traditionalHall } from '../../src/world/facade';
import { buildTileGeometry, buildingStyle } from '../../src/world/buildingGeometry';
import { PROFILE_FLAG } from '../../src/world/modernFacadeProfile';

const slab = { h: 26, t: 'residential', p: [3000, 0, 3040, 40, 3030, 50, 2990, 10] };
describe('typ domu podle dostupných dokladů', () => {
  it('pozná natočený obytný blok, ne však dvůr, šikmou střechu nebo dům v centru', () => {
    expect(classifyBuilding(slab, 800)).toBe('panel');
    expect(classifyBuilding({ ...slab, holes: [[]] }, 800)).toBe('historic');
    expect(classifyBuilding({ ...slab, roof: 'mansard' }, 800)).toBe('historic');
    expect(classifyBuilding({ ...slab, p: slab.p.map((v,i) => i % 2 ? v : v - 3000) }, 800)).toBe('historic');
  });
  it('rozlišuje využití domu a nezaměňuje starší kancelář za skleněnou', () => {
    expect(classifyBuilding({ ...slab, t: 'warehouse' }, 800)).toBe('hall');
    expect(classifyBuilding({ ...slab, t: 'office' }, 800)).toBe('office');
    expect(classifyBuilding({ ...slab, t: 'office', start_date: '1895' }, 800)).toBe('historic');
    expect(classifyBuilding({ ...slab, start_date: '1932-06' }, 800)).toBe('interwar');
    expect(classifyBuilding({ ...slab, 'building:architecture': 'functionalism' }, 800)).toBe('interwar');
  });
  it('použije kompaktní pole built i u kancelářského bloku s dvorem', () => {
    expect(classifyBuilding({ ...slab, t: 'commercial', roof: 'flat', holes: [[]] }, 800)).toBe('office');
    expect(classifyBuilding({ ...slab, t: 'commercial', roof: 'flat', built: '1932', holes: [[]] }, 800)).toBe('interwar');
    expect(classifyBuilding({ ...slab, t: 'commercial', roof: 'flat', holes: [[]], p: slab.p.map((v, i) => i % 2 ? v : v - 3000) }, 800)).toBe('historic');
  });
  it('pro malou kancelář upřednostní doložené sklo, počet pater pomůže u krátké obytné sekce', () => {
    const small = { ...slab, p: [3000, 0, 3020, 0, 3020, 15, 3000, 15] };
    expect(classifyBuilding({ ...small, t: 'office', 'building:material': 'glass' }, 300)).toBe('office');
    expect(classifyBuilding({ ...small, t: 'office' }, 300)).toBe('historic');
    expect(classifyBuilding(small, 300)).toBe('historic');
    expect(classifyBuilding({ ...small, 'building:levels': '9' }, 300)).toBe('panel');
  });
  it('panel zůstane rastrový a kancelář prosklená, činžovní plášť se nezamění za kancelář', () => {
    const facade = { ...slab, id: 1 };
    expect(cladStyle(facade, 'panel', 'flat', 800)).toBe(PANEL_STYLE);
    expect(cladStyle(facade, 'office', 'flat', 800)).toBe(OFFICE_STYLE);
    expect(cladStyle(facade, 'historic', 'flat', 800)).not.toBe(OFFICE_STYLE);
  });
  it('nejvyšší styl i chodník uchová přesně ve Float32', () => {
    const facade = packFacade(799, HALL_STYLE);
    const packed = -Math.fround(packStreet(facade, 25));
    expect(Math.floor(packed / STREET_FLAG)).toBe(100);
    expect(packed % STREET_FLAG / 20).toBe(facade);
  });
});

describe('plášť haly v LOD0', () => {
  const b = { id: 1, t: 'retail', h: 8 };
  it('rozezná prodejní halu, ale ne obchod v uliční zástavbě nebo ve dvoře', () => {
    expect(cladStyle(b, 'historic', 'flat', 1200)).toBe(HALL_STYLE);
    expect(cladStyle(b, 'historic', 'flat', 200)).not.toBe(HALL_STYLE);
    expect(cladStyle(b, 'historic', 'gabled', 1200)).not.toBe(HALL_STYLE);
    expect(cladStyle({ ...b, holes: [[]] }, 'historic', 'flat', 1200)).not.toBe(HALL_STYLE);
  });
  it('sklad dostane vrata jen na objektu od terénu', () => {
    expect(cladStyle(b, 'hall', 'gabled', 500)).toBe(HALL_STYLE);
    expect(cladStyle({ ...b, minH: 5 }, 'hall', 'flat', 500)).not.toBe(HALL_STYLE);
  });

  it('nízký sklad tržního měřítka dostane zděný rastr, ne plechový plášť', () => {
    const hall = { ...b, t: 'warehouse', h: 10.9, p: new Float32Array([1620, -1232, 1620, -1216, 1693, -1212, 1693, -1228]) };
    expect(traditionalHall(hall, 1193)).toBe(true);
    expect(cladStyle(hall, 'hall', 'gabled', 1193)).toBe(HALL_STYLE);
    const rec = { ...hall, id: 24400004 };
    expect(buildingStyle(rec, 1193).roofShape).toBe('gabled');
    const geo = buildTileGeometry([{ rec, base: 0, top: 10.9 }], () => false)!;
    expect(Array.from(geo.extra).some((v, i) => i % 4 === 2 && Math.floor(v / PROFILE_FLAG) === MARKET_HALL_PROFILE_CODE)).toBe(true);
    expect(traditionalHall({ ...hall, roof: 'flat' }, 1193, 'flat')).toBe(false);
    expect(traditionalHall({ ...hall, built: '2001' }, 1193)).toBe(false);
    expect(traditionalHall({ ...hall, h: 22 }, 1193)).toBe(false);
  });
});
