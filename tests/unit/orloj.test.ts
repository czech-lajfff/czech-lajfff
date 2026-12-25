// Staroměstský orloj (F5 B2, #57): provozní hodiny průvodu, úhly ručiček a prstenců astronomického ciferníku
// (stereografická projekce), kalendářní deska, průběh průvodu a model v rámci skříně před stěnou věže.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  ORLOJ_HOURS, orlojShows, orlojState, processionPose, PROCESSION_S, almucantar, projR, isPragueDst, dayOfYear,
  OBLIQUITY, LAT, eclipticToEquatorial, rayToCircle,
} from '../../src/world/orlojLogic';
import { orlojModel, ORLOJ, ORLOJ_PARTS } from '../../src/world/orlojModel';
import { TowerKit } from '../../src/world/towerModels';
import { TOWERS } from '../../src/world/landmarkRules';

const TAU = Math.PI * 2;
/** rozdíl úhlů v (−π, π] */
const dAng = (a: number, b: number) => { const d = ((a - b) % TAU + TAU) % TAU; return d > Math.PI ? d - TAU : d; };
/** bod na ciferníku (poloměr rovníku 1) */
const pt = (theta: number, r: number) => [r * Math.sin(theta), r * Math.cos(theta)];

describe('orloj: provozní hodiny (prague.eu: 8–23 h)', () => {
  it('průvod v 8, 9 a 23 h, ne v 7 a 0 h', () => {
    expect(ORLOJ_HOURS).toEqual({ first: 8, last: 23 });
    expect([7, 8, 9, 23, 0].map(orlojShows)).toEqual([false, true, true, true, false]);
    expect(orlojShows(24)).toBe(false);
    expect(Array.from({ length: 24 }, (_, h) => h).filter(orlojShows).length).toBe(16);
  });
});

describe('orloj: astronomický ciferník', () => {
  it('zlatá ručička ukazuje středoevropský čas: poledne nahoře, půlnoc dole, ráno vlevo (ORTUS)', () => {
    expect(dAng(orlojState(2026, 12, 2, 12).sun, 0)).toBeCloseTo(0, 6);
    expect(dAng(orlojState(2026, 12, 2, 0).sun, Math.PI)).toBeCloseTo(0, 6);
    expect(dAng(orlojState(2026, 12, 2, 6).sun, -Math.PI / 2)).toBeCloseTo(0, 6);
    expect(dAng(orlojState(2026, 12, 2, 18).sun, Math.PI / 2)).toBeCloseTo(0, 6);
    // v létě ciferník zůstává na SEČ: 13:00 SELČ = poledne SEČ
    expect(dAng(orlojState(2026, 7, 1, 13).sun, 0)).toBeCloseTo(0, 6);
  });
  it('Slunce na ručičce: v létě u obratníku Raka, v zimě u Kozoroha', () => {
    expect(orlojState(2026, 6, 21, 12).sunR).toBeCloseTo(projR(OBLIQUITY), 2);
    expect(orlojState(2026, 12, 21, 12).sunR).toBeCloseTo(projR(-OBLIQUITY), 2);
    expect(orlojState(2026, 3, 20, 12).sunR).toBeCloseTo(1, 1);
  });
  it('Slunce přechází obzor ciferníku v čase skutečného východu (Praha, ±15 min)', () => {
    const hor = almucantar(0);
    const sunrise = (y: number, m: number, d: number) => {
      for (let min = 120; min < 600; min++) {
        const s = orlojState(y, m, d, min / 60);
        const [x, yy] = pt(s.sun, s.sunR);
        if (Math.hypot(x, yy - hor.cy) < hor.r) return min;
      }
      return -1;
    };
    // východ Slunce v Praze: 21. 6. 4:52 SELČ, 21. 12. 7:59 SEČ (horní okraj s refrakcí, střed disku o pár minut později)
    expect(Math.abs(sunrise(2026, 6, 21) - (4 * 60 + 52))).toBeLessThan(15);
    expect(Math.abs(sunrise(2026, 12, 21) - (7 * 60 + 59))).toBeLessThan(15);
  });
  it('prstenec zvěrokruhu prochází Sluncem na ručičce (kružnice mezi obratníky)', () => {
    const rCap = projR(-OBLIQUITY), rCan = projR(OBLIQUITY), rho = (rCap + rCan) / 2, zc = (rCap - rCan) / 2;
    for (const [m, d, h] of [[1, 15, 9], [4, 2, 14.5], [8, 30, 7], [11, 11, 20]]) {
      const s = orlojState(2026, m, d, h);
      // střed prstence v rámci prstence (zc, 0) otočený po směru hodinových ručiček o s.zodiac
      const cx = zc * Math.cos(s.zodiac), cy = -zc * Math.sin(s.zodiac);
      const [x, y] = pt(s.sun, s.sunR);
      expect(Math.hypot(x - cx, y - cy), `${m}/${d}`).toBeCloseTo(rho, 3);
    }
  });
  it('fáze Měsíce: úplněk 24. 12. 2026, nov 9. 12. 2026', () => {
    expect(Math.abs(dAng(orlojState(2026, 12, 24, 2.5).phase, Math.PI))).toBeLessThan(0.3);
    expect(Math.abs(dAng(orlojState(2026, 12, 9, 1.5).phase, 0))).toBeLessThan(0.3);
    // Měsíc v úplňku stojí naproti Slunci
    const s = orlojState(2026, 12, 24, 2.5);
    expect(Math.abs(dAng(s.moon, s.sun + Math.PI))).toBeLessThan(0.35);
  });
  it('letní čas a den v roce, kalendářní deska: dnešní den nahoře', () => {
    expect([isPragueDst(2026, 3, 28), isPragueDst(2026, 3, 29), isPragueDst(2026, 10, 24), isPragueDst(2026, 10, 25), isPragueDst(2026, 12, 2)]).toEqual([false, true, true, false, false]);
    expect(dayOfYear(2026, 12, 31)).toEqual({ day: 364, days: 365 });
    expect(dayOfYear(2028, 12, 31)).toEqual({ day: 365, days: 366 });
    expect(orlojState(2026, 1, 1, 10).calendar).toBeCloseTo(0, 6);
    expect(Math.abs(dAng(orlojState(2026, 7, 2, 10).calendar, Math.PI))).toBeLessThan(0.01);
    // deska se otáčí proti směru hodinových ručiček (další dny přicházejí zprava)
    expect(dAng(orlojState(2026, 2, 1, 10).calendar, 0)).toBeLessThan(0);
  });
});

describe('orloj: průvod', () => {
  it('klid mimo průvod, okénka zavřená na začátku a na konci, apoštolové projdou jednou dokola', () => {
    const rest = { shutter: 0, carousel: 0, deathArm: 0, hourglass: 0, turk: 0, miser: 0, vanity: 0 };
    expect(processionPose(-1)).toEqual(rest);
    expect(processionPose(PROCESSION_S + 1)).toEqual(rest);
    expect(processionPose(0).shutter).toBe(0);
    expect(processionPose(20).shutter).toBe(1);
    expect(processionPose(PROCESSION_S).shutter).toBe(0);
    expect(processionPose(PROCESSION_S).carousel).toBeCloseTo(TAU, 6);
    expect(processionPose(1).deathArm).toBeGreaterThan(0);
    expect(processionPose(PROCESSION_S).hourglass).toBeCloseTo(Math.PI, 6);
  });
});

describe('orloj: model', () => {
  const build = (lod: number) => { const k = new TowerKit(); k.lod = lod; orlojModel(k); return k; };
  const parts = (k: TowerKit) => { const s = new Set<string>(); k.group.traverse((o) => { if (typeof o.userData.part === 'string') s.add(o.userData.part); }); return s; };
  const tris = (o: THREE.Object3D) => { let n = 0; o.traverse((m) => { const g = (m as THREE.Mesh).geometry; if ((m as THREE.Mesh).isMesh) n += (g.index ? g.index.count : g.attributes.position.count) / 3; }); return n; };

  it('rámec orloje má natočení jižní stěny radniční věže a leží před ní', () => {
    const th = TOWERS.find((t) => t.key === 'townHall')!, o = TOWERS.find((t) => t.key === 'orloj')!;
    expect(o.a).toBe(th.a);
    // střed rámce v rámci věže: uprostřed stěny, před jižní stěnou (tělo věže ±5,6 m)
    const dx = o.c[0] - th.c[0], dz = o.c[1] - th.c[1], c = Math.cos(th.a), s = Math.sin(th.a);
    expect(Math.abs(dx * c + dz * s)).toBeLessThan(0.2);
    expect(-dx * s + dz * c).toBeGreaterThan(5.6);
    // zadní strana skříně = stěna věže (v rámci věže v = 5,4 m)
    expect(-dx * s + dz * c + ORLOJ.back).toBeCloseTo(5.4, 1);
  });
  it('lícem ven, v obrysu OSM části, pohyblivé díly jen v plném detailu', () => {
    const o = TOWERS.find((t) => t.key === 'orloj')!;
    const k = build(0);
    const box = new THREE.Box3().setFromObject(k.group);
    expect(box.max.z).toBeLessThan(o.d / 2 + 0.05);
    expect(box.min.z).toBeGreaterThan(-o.d / 2 - 0.05);
    expect(box.min.x).toBeGreaterThan(-o.w / 2 - 0.15);
    expect(box.max.x).toBeLessThan(o.w / 2 + 0.15);
    expect(box.max.y).toBeCloseTo(ORLOJ.spire.y1, 1);
    expect([...parts(k)].sort()).toEqual([...ORLOJ_PARTS].sort());
    expect(parts(build(1)).size).toBe(0);
    expect(parts(build(2)).size).toBe(0);
    // ciferník a kalendář před lícem skříně
    for (const name of ['sunHand', 'moonHand', 'zodiac', 'calendar']) {
      let p: THREE.Object3D | undefined;
      k.group.traverse((x) => { if (x.userData.part === name) p = x; });
      const b = new THREE.Box3().setFromObject(p!);
      expect(b.min.z, name).toBeGreaterThan(ORLOJ.face);
    }
    expect(k.walls.length).toBe(1);
    expect(k.walls[0].top).toBe(ORLOJ.top);
    // hrubší úrovně: méně trojúhelníků, plný model v rozpočtu (dávky památek, žádný draw call navíc)
    const t0 = tris(k.group), t1 = tris(build(1).group), t2 = tris(build(2).group);
    expect(t0).toBeLessThan(15000);
    expect(t1).toBeLessThan(t0 / 3);
    expect(t2).toBeLessThan(t1);
  });
});

describe('orlojLogic rayToCircle', () => {
  it('paprsek vzhůru trefí kružnici ve vzdálenosti cy + r a dolů v r − cy', () => {
    expect(rayToCircle(0, 2, 3)).toBeCloseTo(5, 12);
    expect(rayToCircle(Math.PI, 2, 3)).toBeCloseTo(1, 12);
    expect(rayToCircle(0, 0.5, 1)).toBeCloseTo(1.5, 12);
  });

  it('vodorovný paprsek trefí kružnici ve vzdálenosti odmocnina z r² − cy²', () => {
    expect(rayToCircle(Math.PI / 2, 2, 3)).toBeCloseTo(Math.sqrt(5), 12);
    expect(rayToCircle(-Math.PI / 2, 2, 3)).toBeCloseTo(Math.sqrt(5), 12);
  });

  it('bod ve vrácené vzdálenosti leží na kružnici pro různé úhly a středy', () => {
    for (const [theta, cy, r] of [[0.4, 1.5, 2.5], [1.2, -0.5, 2], [2.5, 0.8, 1.8], [-0.9, 2, 3]] as const) {
      const d = rayToCircle(theta, cy, r);
      expect(d).toBeGreaterThan(0);
      expect(Math.hypot(d * Math.sin(theta), d * Math.cos(theta) - cy)).toBeCloseTo(r, 10);
    }
  });

  it('když střed ciferníku není uvnitř kružnice, vodorovný paprsek vrací nulu', () => {
    expect(rayToCircle(Math.PI / 2, 3, 2)).toBeCloseTo(0, 12);
    expect(rayToCircle(Math.PI / 2, 2, 2)).toBeCloseTo(0, 12);
  });
});

describe('orlojLogic eclipticToEquatorial a LAT', () => {
  it('jarní bod je počátek: rektascenze i deklinace nulové', () => {
    const eq = eclipticToEquatorial(0);
    expect(eq.ra).toBe(0);
    expect(eq.dec).toBe(0);
  });

  it('letní slunovrat má deklinaci +sklon ekliptiky a rektascenzi π/2', () => {
    const eq = eclipticToEquatorial(Math.PI / 2);
    expect(eq.dec).toBeCloseTo(OBLIQUITY, 12);
    expect(eq.ra).toBeCloseTo(Math.PI / 2, 12);
  });

  it('podzimní bod a zimní slunovrat drží znaménka na opačných stranách', () => {
    const autumn = eclipticToEquatorial(Math.PI);
    expect(autumn.ra).toBeCloseTo(Math.PI, 10);
    expect(autumn.dec).toBeCloseTo(0, 10);
    const winter = eclipticToEquatorial(3 * Math.PI / 2);
    expect(winter.dec).toBeCloseTo(-OBLIQUITY, 12);
    expect(winter.ra).toBeCloseTo(-Math.PI / 2, 10);
    const negative = eclipticToEquatorial(-Math.PI / 2);
    expect(negative.dec).toBeCloseTo(-OBLIQUITY, 12);
  });

  it('LAT odpovídá zeměpisné šířce Staroměstského náměstí 50,087°', () => {
    expect(LAT * 180 / Math.PI).toBeCloseTo(50.087, 10);
  });
});
