import { EAST, EAST_GATE, EAST_RING, FOREWALL, TOWER_RING } from '../../src/world/castle/blackTowerPlan';
import { FRAME, PALACE_PARTS } from '../../src/world/castle/castlePlan';
import { castleTriangles, toWorld } from '../../src/world/castle/castleMesh';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyFloodlight, CASTLE_AREA, SKYLINE_VERTEX, castleLit, floodFill, GABLE_LIGHT, floodUniforms, floodlightEffectRemaining, nearestFloodZonePoint, plasterGlow, setFloodlightColorEffect, setStreetLit, STATUE_LAMP, statueLampGain, STREET_LIT, streetGlow, ultraFlood, updateFloodlightEffect, zoneMask } from '../../src/world/floodlight';
import { FLOODLIT, type FloodZone } from '../../src/data/floodlit';
import { statueFrames, statueZone, type DeckLine } from '../../src/world/charlesLayout';
import { TOWERS, siteZone } from '../../src/world/landmarkRules';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import type { CharlesStatue } from '../../src/data/charlesBridge';
import { FENCE_SHADE } from '../../src/world/maiselFence';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

describe('noční nasvícení památek', () => {
  it('z dálky zesílí jen reflektory Hradu a malostranské věže, bez skoku na hranici detailu', () => {
    const ramp = (a: number, b: number, d: number) => {
      const t = Math.max(0, Math.min(1, (d - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const expression = /return (1\.0 \+ tower[^;]+);/.exec(SKYLINE_VERTEX)![1];
    const gain = new Function('tower', 'castle', 'dist', 'smoothstep', 'return ' + expression);
    expect(gain(0, 0, 2000, ramp)).toBe(1);
    expect(gain(1, 0, 100, ramp)).toBe(1);
    expect(gain(1, 0, 350, ramp)).toBeGreaterThan(2);
    expect(gain(0, 1, 250, ramp)).toBe(1);
    expect(gain(0, 1, 1900, ramp)).toBeGreaterThan(gain(0, 1, 900, ramp));
    for (const mode of ['buildings', 'blocks', 'landmarks'] as const) {
      const m = new THREE.MeshStandardMaterial(); applyFloodlight(m, mode);
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
      m.onBeforeCompile(sh as never, null as never);
      expect(sh.vertexShader).toContain('vSkyline = skylineGain(fw.xz, length(mvPosition.xyz))');
      expect(sh.fragmentShader).toContain('vSkyline * floodFar(');
    }
  });

  it('z dálky ztlumí horní stěny lodi a silněji střechu, věže nechá svítit', () => {
    const glsl = /float cathedralNaveShade\([^)]*\) \{([^}]+)\}/.exec(SKYLINE_VERTEX)![1];
    // Funkce je skalární po převodu do souřadnic Hradu. Ověřit přímo výraz v shaderu.
    const shade = new Function('p', 'uv', 'up', 'dist', 'smoothstep', 'mix', 'abs', 'distance', 'vec2',
      glsl.replace(/^\s*vec2 .*;$/gm, '').replace(/\b(float|bool) /g, 'const '));
    const ramp = (a: number, b: number, d: number) => {
      const t = Math.max(0, Math.min(1, (d - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const gain = (x: number, y: number, z: number, up: number, dist: number): number => {
      const c = Math.cos(FRAME.a), s = Math.sin(FRAME.a), dx = x - FRAME.x, dz = z - FRAME.z;
      return shade({ y }, { x: dx * c + dz * s, y: dz * c - dx * s }, up, dist, ramp,
        (a: number, b: number, t: number) => a + (b - a) * t, Math.abs,
        (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y),
        (x: number, y: number) => ({ x, y }));
    };
    for (const id of [565398669, 565398673, 279536188]) for (const far of [false, true]) {
      const tris = castleTriangles(id, far, [])!;
      const roofs = tris.filter(t => t.eave === 110.6 && t.n[1] > 0.30);
      expect(roofs.length).toBeGreaterThan(0);
      for (const t of roofs) for (let i = 0; i < 9; i += 3) {
        const [x, y, z] = t.p.slice(i, i + 3);
        expect(gain(x, y, z, t.n[1], 200)).toBe(1);
        expect(gain(x, y, z, t.n[1], 900)).toBeCloseTo(0.23);
      }
    }
    const [x, z] = toWorld(40, -7.9);
    expect(gain(x, 105, z, 0, 900)).toBeCloseTo(0.65);
    expect(gain(x, 85, z, 0, 900)).toBe(1);
    for (const t of TOWERS.filter(t => ['vitusNorth', 'vitusSouth', 'vitusMain'].includes(t.key))) {
      expect(gain(t.c[0], 115, t.c[1], 0, 900)).toBe(1);
    }
    for (const [id, far] of [[243800050, false], [565398673, true]] as const) {
      // Sanktusník zblízka vlastní díl, v dálce součást chóru. Spodní vrcholy jsou pod hřebenem.
      const drumBottom = castleTriangles(id, far, [])!.flatMap(t =>
        [0, 3, 6].map(i => t.p.slice(i, i + 3)).filter(([, y]) => y === 118));
      expect(drumBottom.length).toBeGreaterThan(0);
      for (const [x, y, z] of drumBottom) expect(gain(x, y, z, 0, 900)).toBe(1);
    }
    const [u, v] = toWorld(21.5, -13);
    expect(gain(u, 123.3, v, 0.42, 900)).toBeCloseTo(0.23);
    expect(gain(u, 134, v, 0.4, 900)).toBe(1);
  });

  it('zlatý odstín katedrály zachová jas světla', () => {
    const shift = /vFloodTint \+= vec3\(([^)]+)\)/.exec(SKYLINE_VERTEX)![1].split(',').map(Number);
    expect(shift[0]).toBeGreaterThan(0);
    expect(shift[2]).toBeLessThan(0);
    expect(new THREE.Vector3(...shift).dot(new THREE.Vector3(0.2126, 0.7152, 0.0722))).toBeCloseTo(0, 5);
  });

  it('maska zóny: uvnitř 1, za okrajem měkce k 0, natočení', () => {
    const z: FloodZone = { name: 't', x: 100, z: 50, angle: Math.PI / 2, hx: 20, hz: 5 };
    expect(zoneMask([z], 100, 50)).toBe(1);
    // osa x zóny míří po natočení o 90° podél +z: 20 m podél z ještě uvnitř, podél x už ne
    expect(zoneMask([z], 100, 69)).toBe(1);
    expect(zoneMask([z], 106.5, 50)).toBeCloseTo(0.5);
    expect(zoneMask([z], 109, 50)).toBe(0);
  });

  it('Staronová synagoga a Židovská radnice nemají reflektory, jen slabé světlo ulice u země', () => {
    expect(streetGlow(2)).toBeLessThan(0.5);
    expect(streetGlow(12)).toBeLessThan(0.1);
    expect(streetGlow(25)).toBeGreaterThan(0);
    expect(MODELS.jewishTownHall).toMatchObject({ flood: 0, farFlood: 'street' });
    // Staronová má jediný reflektor, na východní štít: normála štítu je osa střechy (−z rámce)
    expect(MODELS.staronovaSynagogue.farFlood).toBe('gable'); expect(STREET_LIT[0]).toBe('staronovaSynagogue');
    const roof = TOWERS.find((t) => t.key === 'staronovaSynagogue')!.a;
    expect(GABLE_LIGHT.x * Math.sin(roof) - GABLE_LIGHT.z * Math.cos(roof)).toBeGreaterThan(0.999);
    expect(GABLE_LIGHT.x).toBeGreaterThan(0.9);
    const sites = STREET_LIT.map((key) => TOWERS.find((t) => t.key === key)!);
    const zones = sites.map((t) => ({ name: t.key, x: t.c[0], z: t.c[1], angle: t.a, hx: t.w / 2 + 1, hz: t.d / 2 + 1 }));
    // ostatní památky Josefova zůstávají mimo
    for (const t of TOWERS) if (!(STREET_LIT as readonly string[]).includes(t.key)) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const c = Math.cos(t.a), s = Math.sin(t.a), x = u * t.w / 2, z = v * t.d / 2;
      expect(zoneMask(zones, t.c[0] + x * c - z * s, t.c[1] + x * s + z * c), t.key).toBe(0);
    }
    setStreetLit(zones);
    expect(floodUniforms.uFloodStreetA.value[1].x).toBe(sites[1].c[0]);
    expect(floodUniforms.uFloodStreetB.value[0].x).toBeCloseTo(sites[0].w / 2 + 1);
    setStreetLit([]);
    expect(floodUniforms.uFloodStreetB.value.every((b) => b.x === 0)).toBe(true);
    const m = new THREE.MeshStandardMaterial(); applyFloodlight(m, 'landmarks');
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    expect(sh.vertexShader).toContain('vFloodStreet = max(');
    expect(sh.fragmentShader).toContain('streetGlow(vFloodY), vFloodStreet)');
    expect(sh.fragmentShader).toContain('vFloodGable * gableLight(');
  });

  it('nabídne nejbližší hranu zóny a dočasnou barvu plynule obnoví', () => {
    const zone: FloodZone = { name: 'věž', x: 100, z: 50, angle: 0, hx: 10, hz: 4 };
    expect(nearestFloodZonePoint(zone, 120, 50)).toEqual({ x: 110, z: 50 });
    expect(nearestFloodZonePoint(zone, 100, 50)).toEqual({ x: 100, z: 54 });
    expect(setFloodlightColorEffect(zone, 100, 10)).toBe(true);
    expect(floodlightEffectRemaining(100)).toBe(10);
    expect(setFloodlightColorEffect(zone, 101, 10)).toBe(false);
    updateFloodlightEffect(101.2);
    expect(floodUniforms.uFloodHackOn.value).toBeCloseTo(0.5, 1);
    updateFloodlightEffect(108.8);
    expect(floodUniforms.uFloodHackOn.value).toBeCloseTo(0.5, 1);
    expect(floodlightEffectRemaining(108.8)).toBeCloseTo(1.2);
    updateFloodlightEffect(110);
    expect(floodUniforms.uFloodHackOn.value).toBe(0);
  });

  it('Ultra: Hrad po půlnoci zhasne, ostatní památky svítí dál a po snímku je vše zpět', () => {
    const inside = FLOODLIT.filter((q) => zoneMask([CASTLE_AREA], q.x, q.z) === 1).map((q) => q.name);
    expect(inside).toHaveLength(9);
    expect(inside).toContain('Pražský hrad: Lobkowiczký palác');
    expect(inside).toContain('Pražský hrad: Černá věž');
    expect(inside.every((n) => /hrad|Víta|Jiří/.test(n))).toBe(true);
    expect([18, 23.9, 0, 5].map((h) => castleLit(h, 6, 15))).toEqual([true, true, false, false]);
    // Nový rok: svítí dál do 2:00, jindy beze změny
    expect(castleLit(23 + 59 / 60, 12, 31)).toBe(true);
    expect([1 / 60, 1 + 59 / 60, 2].map((h) => castleLit(h, 1, 1))).toEqual([true, true, false]);
    expect(castleLit(1 / 60, 1, 2)).toBe(false);
    const half = floodUniforms.uFloodB.value, before = half.map((b) => b.x);
    const evening = ultraFlood(22, 6, 15);
    expect(half.map((b) => b.x)).toEqual(before);
    expect(floodUniforms.uFloodUltra.value.x).toBeGreaterThan(0);
    evening();
    const night = ultraFlood(1, 6, 15);
    expect(half.filter((b) => b.x === 0)).toHaveLength(9);
    night();
    expect(half.map((b) => b.x)).toEqual(before);
    expect(floodUniforms.uFloodUltra.value.toArray()).toEqual([0, 0]);
  });

  it('stín římsy omezuje jen reflektory paláce a Černé věže, nikoli překrývající se zóny', () => {
    const m = new THREE.MeshStandardMaterial(); applyFloodlight(m, 'buildings');
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    const [, a, b] = /if \(i == (\d+) \|\| i == (\d+)\) zone \*= belowCornice;/.exec(sh.vertexShader)!;
    const zones = FLOODLIT.filter(z => z.name !== 'sv. Mikuláš (Staré Město)');
    expect([zones[+a].name, zones[+b].name]).toEqual(['Pražský hrad: Lobkowiczký palác', 'Pražský hrad: Černá věž']);
    expect(sh.vertexShader).toContain('m = max(m, zone);');
  });

  it('ohradní zeď od Černé věže až k bráně nedostane reflektor paláce', () => {
    for (const mode of ['buildings', 'blocks'] as const) {
      const m = new THREE.MeshStandardMaterial(); applyFloodlight(m, mode);
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
      m.onBeforeCompile(sh as never, null as never);
      const gate = new Function('u', 'v', mode === 'buildings' ? 'vHackWorld' : 'vLodP', 'return ' + /bool gate = (.*);/.exec(sh.fragmentShader)![1]);
      const checkEdge = (a: readonly number[], b: readonly number[], y: number, masked: boolean) => {
        let errors = 0;
        for (let i = 0; i <= 10000; i++) {
          const t = i / 10000;
          if (gate(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, { y }) !== masked) errors++;
        }
        expect(errors, mode).toBe(0);
      };
      // Půdorysy se v napojení překrývají. Zeď včetně korunní desky zůstane ve stínu, věž nad ní svítí.
      checkEdge(EAST_RING[3], EAST_RING[2], EAST.top, true);
      checkEdge(EAST_RING[3], EAST_RING[2], EAST.top + 0.08, true);
      checkEdge(TOWER_RING[1], TOWER_RING[2], 70, false);
      expect(gate(365, 3, { y: EAST.top })).toBe(false);
    }
  });

  it('Ultra: podrobné průčelí Hradu leží celé v zóně, která po půlnoci zhasne, Staroměstská mostecká věž mimo ni', () => {
    const lit: string[] = [];
    for (const [id, part] of PALACE_PARTS) {
      if (id === FOREWALL || id === EAST_GATE) continue;
      const { walls, slopes } = part();
      for (const [u, v] of [...walls.flatMap((w) => w.p), ...slopes.flatMap((q) => [...q.eave, ...q.ridge])]) {
        const [x, z] = toWorld(u, v), on = 1 - zoneMask([CASTLE_AREA], x, z);
        if (on > 0) lit.push(`${id}: ${u}, ${v} (${on.toFixed(2)})`);
      }
    }
    expect(lit).toEqual([]);
    expect(zoneMask([CASTLE_AREA], ...toLocal(50.08626, 14.41352))).toBe(0);
  });

  it('za soumraku svítí reflektory v Ultra slaběji a průčelí vrací světlo na zem; v noci beze změny', () => {
    const night = floodUniforms.uFloodNight, keep = night.value, fill = new THREE.Color(), zone = FLOODLIT[1];
    night.value = 0.96;
    const dusk = ultraFlood(16, 6, 15, 1);
    expect(night.value).toBeLessThan(0.5);
    expect(floodFill(zone.x, zone.z, 1, fill).r).toBeGreaterThan(0.1);
    dusk();
    expect(night.value).toBe(0.96);
    const late = ultraFlood(22, 6, 15, 0);
    expect(night.value).toBe(0.96);
    late();
    expect(floodFill(zone.x, zone.z, 0, fill).r).toBe(0);
    expect(floodFill(5000, 5000, 1, fill).r).toBe(0);
    night.value = keep;
  });

  it('zóny z OSM leží v herní oblasti a mají rozumnou velikost', () => {
    const [x0, z0] = toLocal(BBOX.north, BBOX.west), [x1, z1] = toLocal(BBOX.south, BBOX.east);
    expect(FLOODLIT.length).toBeGreaterThanOrEqual(20);
    for (const q of FLOODLIT) {
      expect(q.x).toBeGreaterThan(x0); expect(q.x).toBeLessThan(x1);
      expect(q.z).toBeGreaterThan(z0); expect(q.z).toBeLessThan(z1);
      expect(Math.min(q.hx, q.hz)).toBeGreaterThan(5);
      expect(Math.max(q.hx, q.hz)).toBeLessThan(200);
    }
    // Týnský chrám (věže stojí u západního průčelí, ~ 50.08755 N, 14.42240 E)
    const [tx, tz] = toLocal(50.08755, 14.4224);
    expect(zoneMask(FLOODLIT.filter((q) => q.name === 'Týnský chrám'), tx, tz)).toBe(1);
  });

  it('sochy na mostě chytí lucernu ze strany a zespodu, vršek zůstane tmavší', () => {
    const toward = { x: 1, z: 0 };
    const side = statueLampGain({ x: 1, y: 0, z: 0 }, toward);
    const away = statueLampGain({ x: -1, y: 0, z: 0 }, toward);
    const under = statueLampGain({ x: 0, y: -1, z: 0 }, toward);
    const crown = statueLampGain({ x: 0, y: 1, z: 0 }, toward);
    expect(side).toBeGreaterThan(away);
    expect(under).toBeGreaterThan(crown);
    expect(crown).toBeGreaterThan(0.04);
    expect(crown).toBeLessThan(away);
    expect(side).toBeLessThan(1);
    expect(STATUE_LAMP.gain).toBeGreaterThan(1);
    expect(STATUE_LAMP.floor).toBeGreaterThan(0.1);
    const m = new THREE.MeshStandardMaterial(); applyFloodlight(m, 'landmarks');
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    expect(sh.vertexShader).toContain('vFloodDim = floodZone(fw.xz, uFloodDimA, uFloodDimB)');
    expect(sh.fragmentShader).toContain('statueLampGlow(diffuseColor.rgb, vFloodN, vFloodP)');
    expect(sh.fragmentShader).toContain('vec3 statueLampGlow(');
    expect(sh.fragmentShader).toMatch(/(^|\n)#define LAMP_FETCH/);
    const day = sh.fragmentShader.split('#if defined(NIGHT_ON) || !defined(NIGHT_VARIANT)').map((part, i) => (i ? part.slice(part.lastIndexOf('#endif') + 6) : part)).join('');
    expect(day).not.toMatch(/statueLamp|lampAt|vFloodDim/);
  });

  it('zóna ztlumení kryje sochy na parapetech, ne místa za krajními sochami (mostecké věže)', () => {
    const line: DeckLine = { pts: [0, 0, 200, 0], heights: [10, 10], hw: 5 };
    const st = (id: number, x: number, z: number): CharlesStatue => ({ id, name: `s${id}`, lat: x, lon: z, kind: 'saint', cast: 'M' });
    const frames = statueFrames([line], [st(1, 20, 5.5), st(2, 100, -5.5), st(3, 180, 5.5)], (a, b) => [a, b]);
    const q = { name: 'most', ...statueZone(frames)! };
    for (const f of frames) expect(zoneMask([q], f.x, f.z)).toBe(1);
    expect(zoneMask([q], 100, 0)).toBe(1);
    expect(zoneMask([q], 5, 0)).toBe(0);
    expect(zoneMask([q], 195, 0)).toBe(0);
  });

  it('Letohrádek bez reflektorů: zóna kryje celý půdorys z OSM a jinou památku nezasáhne', () => {
    const q = siteZone('belvedere')!, dir = new URL('../../public/data/world/', import.meta.url);
    let corners = 0;
    for (const f of readdirSync(dir).filter((n) => n.startsWith('t_'))) {
      const raw = readFileSync(new URL(f, dir));
      for (const b of decodeTile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)).buildings) if (b.id === 251243578) for (let i = 0; i < b.p.length; i += 2) { corners++; expect(zoneMask([q], b.p[i], b.p[i + 1])).toBeGreaterThan(0.99); }
    }
    expect(corners).toBeGreaterThan(3);
    for (const t of TOWERS) if (t.key !== 'belvedere') expect(zoneMask([q], t.c[0], t.c[1]), t.key).toBe(0);
  });

  it('katalog zón: jména jsou vyplněná a jedinečná, zón je 28', () => {
    expect(FLOODLIT).toHaveLength(28);
    const names = FLOODLIT.map(z => z.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name.trim().length).toBeGreaterThan(0);
  });

  it('katalog zón: natočení a rozměry jsou konečné, polorozměry kladné', () => {
    for (const z of FLOODLIT) {
      expect(Number.isFinite(z.angle), z.name).toBe(true);
      expect(z.angle, z.name).toBeGreaterThanOrEqual(-Math.PI);
      expect(z.angle, z.name).toBeLessThanOrEqual(Math.PI);
      expect(z.hx, z.name).toBeGreaterThan(0);
      expect(z.hz, z.name).toBeGreaterThan(0);
      expect(Number.isFinite(z.x) && Number.isFinite(z.z), z.name).toBe(true);
    }
  });
});

it('světlejší omítka běžného modelu zůstane i v noci světlejší než stěna', () => {
  let last = 0;
  for (let l = 0.02; l <= 1; l += 0.02) { const g = plasterGlow(l); expect(g).toBeGreaterThan(last); last = g; }
  // pilastry Klementina proti stěně; bílá omítka se přitom nepřepálí
  const light = (c: string): number => { const { r, g, b } = new THREE.Color(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  expect(plasterGlow(light('#eedcba')) / plasterGlow(light('#ddc096'))).toBeGreaterThan(1.08);
  expect(plasterGlow(light('#ece7db'))).toBeLessThan(0.42);
});

it('v noci zešedne jen modrá mříž, bronz hyder na Čechově mostě si barvu drží', () => {
  const source = readFileSync('src/world/ultra/landmarks/cech.ts', 'utf8'), shade = source.match(/\bSHADE = (0\.\d+)/)?.[1];
  expect(shade).toBeDefined();
  expect(Math.abs(Number(shade) - FENCE_SHADE)).toBeGreaterThan(0.02);
  expect(readFileSync('src/world/ultra/landmarks/stone.ts', 'utf8')).toMatch(/if \(abs\(vKind\.z - \$\{FENCE_SHADE\.toFixed\(2\)\}\) < 0\.004\) diffuseColor\.rgb = nightPaint/);
});
