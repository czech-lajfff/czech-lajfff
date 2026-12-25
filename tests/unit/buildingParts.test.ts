// OSM building:part (#40): části bez min_height na nižší části se zvednou na její okap, obrys s částmi jen nad
// zemí zůstane jako spodek (zvonice u sv. Mikuláše, Staroměstská radniční věž), podloubí se nevyplní. Brány (#43):
// tělo věže nad průchodem začne na min_height obrysu, obrys nad pilíři zůstane a pilíře končí pod ním.
import { describe, it, expect } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { raiseStackedParts, replaceOutlines, eaveOf, fixGate, flattenSupports, outlineRest } from '../../tools/lib/buildingParts.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { ringArea } from '../../tools/lib/outline.mjs';

type Rec = { id: number; p: number[]; h: number; minH?: number; roof?: string; name?: string; holes?: number[][] };
const rect = (x: number, z: number, w: number, d: number): number[] => [x, z, x + w, z, x + w, z + d, x, z + d];
const circle = (x: number, z: number, r: number, n = 12): number[] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r]).flat();
/** obrys → části podle těžiště (jako build-world) */
const partsInOf = (parts: Rec[]) => (b: Rec) => parts.map((p, i) => [p, i] as const).filter(([p]) => {
  let cx = 0, cz = 0;
  for (let i = 0; i < p.p.length; i += 2) { cx += p.p[i]; cz += p.p[i + 1]; }
  cx /= p.p.length / 2; cz /= p.p.length / 2;
  const [x0, z0, x1, , , z1] = [b.p[0], b.p[1], b.p[2], b.p[3], b.p[4], b.p[5]];
  return cx > x0 && cx < x1 && cz > z0 && cz < z1;
}).map(([, i]) => i);

describe('raiseStackedParts', () => {
  it('věžička bez min_height na lodi kostela začne na okapu lodi (sv. Mikuláš, way 854167599)', () => {
    const nave: Rec = { id: 1, p: rect(0, 0, 40, 30), h: 27, roof: 'gabled' };
    const turret: Rec = { id: 2, p: circle(10, 5, 2), h: 40, roof: 'onion' };
    const raised = raiseStackedParts([nave, turret]);
    expect([...raised]).toEqual([2]);
    expect(turret.minH).toBeCloseTo(eaveOf(nave), 1);
    expect(turret.minH).toBeGreaterThan(20);
    expect(nave.minH).toBeUndefined();
  });
  it('nechá části vedle sebe, části s min_height, vyšší podklad a části přečnívající přes okraj', () => {
    const nave: Rec = { id: 1, p: rect(0, 0, 40, 30), h: 27 };
    const tower: Rec = { id: 2, p: rect(40, 0, 10, 10), h: 60 }; // přiléhá zvenku
    const dome: Rec = { id: 3, p: circle(20, 15, 8), h: 57, minH: 27 }; // má vlastní min_height
    const low: Rec = { id: 4, p: rect(5, 5, 4, 4), h: 10 }; // nižší než loď: nástavba to není
    const edge: Rec = { id: 5, p: rect(36, 10, 10, 6), h: 45 }; // většina obrysu mimo loď
    const parts = [nave, tower, dome, low, edge];
    expect(raiseStackedParts(parts).size).toBe(0);
    expect(parts.map((p) => p.minH)).toEqual([undefined, undefined, 27, undefined, undefined]);
  });
});

describe('replaceOutlines', () => {
  it('obrys s částí od země se nahradí a předá jméno', () => {
    const parts: Rec[] = [{ id: 10, p: rect(1, 1, 8, 8), h: 30 }, { id: 11, p: rect(2, 2, 6, 6), h: 40, minH: 30 }];
    const b: Rec = { id: 1, p: rect(0, 0, 10, 10), h: 20, name: 'Kostel' };
    const r = replaceOutlines([b], parts, partsInOf(parts));
    expect(r.buildings).toEqual([]);
    expect(r.replaced).toBe(1);
    expect(parts[0].name).toBe('Kostel');
  });
  it('obrys pod částmi jen nad zemí zůstane (zvonice 0–38 m pod částí 38–66 m), střecha many → plochá', () => {
    const parts: Rec[] = [{ id: 10, p: rect(1, 1, 8, 8), h: 66, minH: 38, roof: 'pyramidal' }];
    const belfry: Rec = { id: 1, p: rect(0, 0, 10, 10), h: 38, name: 'Zvonice', roof: 'many' };
    const r = replaceOutlines([belfry], parts, partsInOf(parts));
    expect(r.kept).toBe(1);
    expect(r.buildings).toEqual([{ ...belfry, roof: 'flat' }]);
  });
  it('podloubí (části od 1. patra) se nevyplní', () => {
    const parts: Rec[] = [{ id: 10, p: rect(0, 0, 10, 10), h: 15, minH: 3.3 }];
    const r = replaceOutlines([{ id: 1, p: rect(0, 0, 10, 10), h: 15 }], parts, partsInOf(parts));
    expect(r.buildings).toEqual([]);
  });
});

describe('zbytek obrysu pokrytého částmi jen zčásti (outlineRest, #100)', () => {
  const net = (b: Rec) => Math.abs(ringArea(b.p)) - (b.holes ?? []).reduce((s, h) => s + Math.abs(ringArea(h)), 0);
  it('U Kamenného zvonu: přední dům je částí, zadní křídlo zůstane jako zbytek obrysu', () => {
    // relation 10437481 (zjednodušený obrys) a těleso 462411200 (0–20 m) se střechou 462411201 (20–32 m)
    const outline: Rec = { id: 10437481, h: 10.9, name: 'U Kamenného zvonu', p: [43.3, -40.4, 45.6, -41.1, 48.1, -39.5, 48.5, -38.4, 56.3, -41.5, 52.7, -50.8, 72.1, -57.6, 73.9, -58, 80.2, -39.7, 52.2, -28.6, 41.5, -24.1, 41.2, -23.7, 40.9, -24, 41.1, -24.2, 36.2, -34.2, 36, -34.8, 41.5, -37.8] };
    const body: Rec = { id: 462411200, h: 20, p: [36, -34.8, 46.5, -40.5, 52.2, -28.6, 41.5, -24.1, 41.1, -24.2] };
    const roof: Rec = { id: 462411201, h: 32, minH: 20, roof: 'hipped', p: [37.4, -34.3, 46.5, -39.3, 51.4, -29, 41.8, -25.1] };
    const r = replaceOutlines([outline], [body, roof], () => [0, 1]);
    expect(r.partial).toBe(1);
    expect(r.replaced).toBe(0);
    expect(r.buildings).toHaveLength(1);
    const wing = r.buildings[0];
    expect(wing).toMatchObject({ id: 10437481, h: 10.9, name: 'U Kamenného zvonu' });
    expect(net(wing)).toBeCloseTo(net(outline) - Math.abs(ringArea(body.p)), -1);
    expect(Math.sign(ringArea(wing.p))).toBe(Math.sign(ringArea(outline.p)));
  });
  it('věž uprostřed velkého obrysu (Klementinum): obrys zůstane s dvorem pod věží, části nad obrysem se neodečítají', () => {
    const tower: Rec = { id: 2, p: rect(40, 40, 8, 8), h: 42 };
    const lantern: Rec = { id: 3, p: rect(10, 10, 20, 20), h: 52, minH: 42 };
    const b: Rec = { id: 1, p: rect(0, 0, 100, 100), h: 15, roof: 'hipped' };
    const rest = outlineRest(b, [tower, lantern]);
    expect(rest).toHaveLength(1);
    expect(rest[0].holes).toHaveLength(1);
    expect(net(rest[0])).toBeCloseTo(10000 - 64, 0);
    expect(rest[0].roof).toBe('hipped');
    // ring díry má opačnou orientaci než obrys
    expect(Math.sign(ringArea(rest[0].holes[0]))).toBe(-Math.sign(ringArea(rest[0].p)));
  });
  it('obrys pokrytý z 90 % nebo se zbytkem pod 20 m² se nahradí celý, úzké proužky se zahodí', () => {
    const b: Rec = { id: 1, p: rect(0, 0, 20, 20), h: 15 };
    expect(outlineRest(b, [{ id: 2, p: rect(0, 0, 20, 18.2), h: 20 }])).toBeNull(); // 91 %
    expect(outlineRest({ ...b, p: rect(0, 0, 10, 10) }, [{ id: 2, p: rect(0, 0, 10, 8.2), h: 20 }])).toBeNull(); // 18 m²
    // nepřesně zakreslená část: proužek 1,1 m podél dlouhé strany (110 m², 11 % obrysu) se zahodí
    expect(outlineRest({ id: 1, p: rect(0, 0, 100, 10), h: 15 }, [{ id: 2, p: rect(0, 1.1, 100, 8.9), h: 20 }])).toBeNull();
    // zadní polovina zůstane, proužek podél části ne
    const rest = outlineRest(b, [{ id: 2, p: rect(0.5, 0, 19.5, 10), h: 20 }]);
    expect(rest).toHaveLength(1);
    expect(net(rest[0])).toBeCloseTo(205, 0); // 20 × 10 + proužek 0,5 × 10 připojený k zadní polovině
  });
});

describe('brány (fixGate, #43)', () => {
  it('Staroměstská mostecká věž: tělo bez min_height přes celý obrys začne na min_height obrysu (9 m)', () => {
    const parts: Rec[] = [
      { id: 10, p: rect(0.2, 0.2, 13.6, 13.6), h: 26 }, // tělo
      { id: 11, p: rect(0.5, 0.5, 13, 4.5), h: 9 }, // pilíř
      { id: 12, p: rect(0.5, 9, 13, 4.5), h: 9 }, // pilíř, průchod mezi nimi
      { id: 13, p: rect(11, 11, 2, 2), h: 42, roof: 'pyramidal' }, // schodišťová věžička od země
      { id: 14, p: rect(2, 2, 10, 10), h: 50, minH: 31, roof: 'hipped' },
    ];
    const tower: Rec = { id: 1, p: rect(0, 0, 14, 14), h: 18.7, minH: 9, name: 'Staroměstská mostecká věž' };
    const r = replaceOutlines([tower], parts, partsInOf(parts));
    expect(r.buildings).toEqual([]);
    expect(parts.map((p) => p.minH)).toEqual([9, undefined, undefined, undefined, 31]);
    expect(parts.map((p) => p.h)).toEqual([26, 9, 9, 42, 50]);
    expect([...r.gates]).toEqual([10]);
  });
  it('Prašná brána: obrys 10–44 m nad pilíři zůstane s plochou střechou, pilíře končí v 10 m', () => {
    const parts: Rec[] = [
      { id: 10, p: rect(0.5, 0.5, 16, 6), h: 45 },
      { id: 11, p: rect(0.5, 10.5, 16, 6), h: 45 },
      { id: 12, p: rect(0, 0, 17, 17), h: 47, minH: 44 },
      { id: 13, p: rect(1.5, 1.5, 14, 14), h: 65, minH: 47, roof: 'hipped' },
    ];
    const gate: Rec = { id: 1, p: rect(0, 0, 17, 17), h: 44, minH: 10, roof: 'hipped', name: 'Prašná brána' };
    const r = replaceOutlines([gate], parts, partsInOf(parts));
    expect(r.buildings).toEqual([{ ...gate, roof: 'flat' }]);
    expect(r.kept).toBe(1);
    expect(parts.map((p) => p.h)).toEqual([10, 10, 47, 65]);
    expect([...r.gates]).toEqual([1]);
  });
  it('oblouk Malostranských mosteckých věží (8–12 m) nad pilíři 0–9 m zůstane, střecha beze změny', () => {
    const parts: Rec[] = [{ id: 10, p: rect(0.5, 0.5, 10, 1.5), h: 9 }, { id: 11, p: rect(0.5, 6, 10, 2), h: 9 }];
    const arch: Rec = { id: 1, p: rect(0, 0, 11, 8.5), h: 12, minH: 8 };
    expect(fixGate(arch, parts, [0, 1])).toBe('keep');
    expect(parts.map((p) => p.h)).toEqual([8, 8]);
  });
  it('nechá obrysy bez min_height, s nízkým min_height a s vysokou částí přes obrys (věž nad obrysem)', () => {
    const tall: Rec[] = [{ id: 10, p: rect(1, 1, 8, 8), h: 118 }];
    expect(fixGate({ id: 1, p: rect(0, 0, 10, 10), h: 70, minH: 69.5 }, tall, [0])).toBeNull();
    expect(tall[0].minH).toBeUndefined();
    expect(tall[0].h).toBe(118);
    const tower: Rec[] = [{ id: 10, p: rect(3, 3, 4, 4), h: 53 }]; // věž 0–53 m prostrčená ochozem 36–39 m
    expect(fixGate({ id: 1, p: rect(0, 0, 10, 10), h: 39, minH: 36 }, tower, [0])).toBeNull();
    const arcade: Rec[] = [{ id: 10, p: rect(0, 0, 3, 3), h: 3 }];
    expect(fixGate({ id: 1, p: rect(0, 0, 10, 10), h: 15, minH: 3.3 }, arcade, [0])).toBeNull();
    expect(fixGate({ id: 1, p: rect(0, 0, 10, 10), h: 15 }, arcade, [0])).toBeNull();
  });
});

describe('flattenSupports (#90)', () => {
  it('U Kamenného zvonu: tělo 0–20 m bez roof:shape pod zvednutou střechou 20–32 m dostane plochou střechu', () => {
    const body: Rec = { id: 462411200, p: rect(0, 0, 16, 10), h: 20 };
    const roof: Rec = { id: 462411201, p: rect(1, 1, 14, 8), h: 32, roof: 'hipped' };
    const parts = [body, roof];
    expect([...raiseStackedParts(parts)]).toEqual([462411201]);
    expect(roof.minH).toBe(20);
    expect([...flattenSupports(parts)]).toEqual([462411200]);
    expect(body.roof).toBe('flat');
    expect(roof.roof).toBe('hipped');
  });
  it('podpěra s min_height nástavby kousek pod horní hranou (Juditina věž 0–17 m, střecha od 15 m)', () => {
    const tower: Rec = { id: 1, p: rect(0, 0, 10, 10), h: 17 };
    const top: Rec = { id: 2, p: rect(1, 1, 8, 8), h: 29, minH: 15, roof: 'hipped' };
    expect([...flattenSupports([tower, top])]).toEqual([1]);
    expect(tower.roof).toBe('flat');
  });
  it('nechá vlastní roof:shape podpěry, nižší i vyšší dům, části vedle a podloubí', () => {
    const gabled: Rec = { id: 1, p: rect(0, 0, 10, 10), h: 20, roof: 'gabled' };
    const onGabled: Rec = { id: 2, p: rect(2, 2, 6, 6), h: 30, minH: 20 };
    const low: Rec = { id: 3, p: rect(20, 0, 10, 10), h: 12 }; // pod částí 20–30 m (most mezi domy) mezera zůstane
    const bridge: Rec = { id: 4, p: rect(22, 2, 6, 6), h: 30, minH: 20 };
    const tall: Rec = { id: 5, p: rect(40, 0, 10, 10), h: 30 }; // část prochází domem, střecha domu je vidět
    const inTall: Rec = { id: 6, p: rect(42, 2, 6, 6), h: 35, minH: 20 };
    const beside: Rec = { id: 7, p: rect(60, 0, 10, 10), h: 20 };
    const next: Rec = { id: 8, p: rect(70, 0, 10, 10), h: 30, minH: 20 }; // přiléhá zvenku
    const arcade: Rec = { id: 9, p: rect(80, 0, 10, 10), h: 15, minH: 3.3 }; // podloubí nad chodníkem
    const kerb: Rec = { id: 10, p: rect(80, 0, 10, 2), h: 1 };
    const all = [gabled, onGabled, low, bridge, tall, inTall, beside, next, arcade, kerb];
    expect(flattenSupports(all).size).toBe(0);
    expect(all.map((b) => b.roof)).toEqual(['gabled', ...Array(9).fill(undefined)]);
  });
});
