import { preparedTest } from '../lib/preparedTest';
import { beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fitPitch, pitchObstacles, pitchRect } from '../../tools/lib/pitches.mjs';
import { decodeTile, encodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { pitchEquipment, pitchLines, pitchPoint } from '../../src/world/pitchLayout';
import { goalModel, hoopModel, netModel } from '../../src/city/pitchModels';
import type { PitchRec } from '../../src/data/types';

function ring(length: number, width: number, h: number, x = 25, z = -60): number[] {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => {
    const p = pitchPoint({ sport: 'tennis', x, z, h, length, width }, u * width / 2, v * length / 2);
    return [p.x, p.z];
  });
}
const tags = (sport: string) => ({ leisure: 'pitch', sport });

describe('odhad obrysu hřiště', () => {
  it('otočený obdélník zachová dlouhou osu i při obrácení ringu', () => {
    const p = ring(38, 17, 0.63);
    for (const q of [p, p.slice(2).concat(p.slice(0, 2)), p.slice(4).concat(p.slice(0, 4)),
      [p[6], p[7], p[4], p[5], p[2], p[3], p[0], p[1]]]) {
      const r = pitchRect(q)!;
      expect(r.x).toBeCloseTo(25);
      expect(r.z).toBeCloseTo(-60);
      expect(r.h).toBeCloseTo(0.63);
      expect(r.width).toBeCloseTo(17);
      expect(r.length).toBeCloseTo(38);
    }
  });

  it('rozliší vhodný sport, běžný výběh i zmenšené hřiště', () => {
    const multi = ring(30, 17, 1.7);
    expect(fitPitch(tags('soccer;volleyball;basketball'), multi)?.sport).toBe('basketball');
    expect(fitPitch(tags('multi'), multi)).toBeNull();
    expect(fitPitch({ ...tags('multi'), 'sport:basketball': 'yes' }, multi)?.sport).toBe('basketball');
    expect(fitPitch(tags('tennis'), ring(36, 18, 0.1))).toMatchObject({ length: 23.77, width: 10.97 });
    expect(fitPitch(tags('soccer'), ring(30, 16, 0.9))?.length).toBeCloseTo(29.78);
    expect(fitPitch(tags('nohejbal'), ring(14, 10, 0.3))?.sport).toBe('futnet');
  });

  it('nesmyslný obrys, díra, neznámý sport a střecha mají jen povrch', () => {
    expect(fitPitch(tags('soccer'), ring(30, 1, 0))).toBeNull();
    expect(fitPitch(tags('soccer'), ring(140, 80, 0))).toBeNull();
    expect(fitPitch(tags('soccer'), [0, 0, 60, 0, 60, 10, 30, 10, 30, 30, 0, 30])).toBeNull();
    expect(fitPitch(tags('tennis'), ring(30, 15, 0), [ring(2, 1, 0)])).toBeNull();
    expect(fitPitch(tags('skateboard'), ring(30, 15, 0))).toBeNull();
    expect(fitPitch({ ...tags('tennis'), location: 'roof' }, ring(30, 15, 0))).toBeNull();
  });
});

it('rozpozná zasaženou ulici i malou budovu uvnitř obdélníku', () => {
  const pitch = fitPitch(tags('soccer'), ring(50, 25, 0.63))!;
  const coords = (x0: number, z0: number, x1: number, z1: number) =>
    [[x0, z0], [x1, z1]].flatMap(([x, z]) => {
      const t = pitchPoint({ ...pitch, sport: 'soccer' }, x, z);
      return [t.x, t.z];
    });
  const crosses = { p: coords(-20, 1, 18, 1), w: 1.5 };
  const away = { p: coords(-20, 34, 18, 35), w: 1.5 };
  expect(pitchObstacles([crosses], [])(pitch)).toBe(true);
  expect(pitchObstacles([{ ...crosses, bridge: 1 }, away], [])(pitch)).toBe(false);
  expect(pitchObstacles([], [{ p: ring(2, 1, 0.2, 26, -60) }])(pitch)).toBe(true);
  const stadium = { p: ring(65, 40, 0.63), holes: [ring(55, 30, 0.63)] };
  expect(pitchObstacles([], [stadium])(pitch)).toBe(false);
  expect(pitchObstacles([], [{ ...stadium, holes: [ring(45, 30, 0.63)] }])(pitch)).toBe(true);
});

it('čáry a vybavení mají společný rámec, výšky a orientaci', () => {
  const full: PitchRec = { sport: 'soccer', x: 25, z: -45, h: 0.6, length: 105, width: 68 };
  expect(pitchLines(full).arcs[0]?.slice(0, 4)).toEqual([0, 0, 9.15, 9.15]);
  for (const [i, side] of [-1, 1].entries()) {
    const a = pitchEquipment(full)[i];
    expect(a).toMatchObject({ kind: 'goal', width: 7.32, height: 2.44, ...pitchPoint(full, 0, side * 52.5) });
    expect(Math.cos(a.h - full.h)).toBeCloseTo(-side);
  }
  expect(pitchEquipment({ ...full, length: 30, width: 14 })[0]).toMatchObject({ width: 3, height: 2 });
  expect(pitchLines({ ...full, length: 50, width: 25 }).lines).toContainEqual([-4.5, 19, 4.5, 19]);
  expect(pitchLines({ ...full, sport: 'futnet', length: 18, width: 9 }).lines).toContainEqual([-4.5, 6.45, 4.5, 6.45]);
  expect(pitchLines({ ...full, sport: 'futnet', length: 13, width: 9 }).lines).toContainEqual([0, -6.5, 0, 6.5]);
  expect(fitPitch(tags('futsal'), ring(40, 20, 0))).toBeNull();
  const basket: PitchRec = { ...full, sport: 'basketball', length: 28, width: 15 };
  expect(pitchEquipment(basket)[0]).toMatchObject({ kind: 'hoop', reach: 2.225, ...pitchPoint(basket, 0, -14.65) });
  expect(pitchLines(basket).arcs).toContainEqual([0, -12.425, 6.75, 6.75, Math.acos(6.6 / 6.75), Math.PI - Math.acos(6.6 / 6.75)]);
  const tennis: PitchRec = { ...full, sport: 'tennis', length: 23.77, width: 10.97 };
  expect(pitchEquipment(tennis)[0]).toMatchObject({ kind: 'net', width: 12.798, height: 1.07, x: full.x, z: full.z });
  expect(pitchLines(tennis).lines).toContainEqual([0, -6.4, 0, 6.4]);
  expect(pitchLines({ ...full, sport: 'volleyball' }).lines).toHaveLength(7);
  expect(pitchLines({ ...full, sport: 'beachvolleyball' }).lines).toHaveLength(4);
  expect(pitchEquipment({ ...full, sport: 'futnet' })[0]).toMatchObject({ kind: 'net', height: 1.1 });
  for (const m of [goalModel(7.32, 2.44), hoopModel(2.225), netModel(12.798, 1.07, 1.07, 0.3)]) {
    expect(m.verts / 3).toBeLessThan(250);
    expect(m.pos.length).toBe(m.nrm.length);
  }
});

describe.sequential('offline pipeline: stoly, relace, zamítnuté plochy, společný obdélník přes hranici dlaždice', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  let out: string;
  beforeAll(() => {
    out = mkdtempSync(tmpdir() + '/prague-unit-pitch-');
    return () => rmSync(out, { recursive: true, force: true });
  });
  const input = '--pitches=tests/fixtures/pipeline/osm-pitch-world-pitches.json';
  const build = (...args: string[]) => {
    const dir = out + '/world';
    execFileSync(process.execPath, ['tools/build-world.mjs', '--osm=tests/fixtures/pipeline/osm-pitch-world.json',
      `--out=${out}`, '--bbox=50.083,14.411,50.09,14.419', ...args], { cwd: root, stdio: 'pipe' });
    return readdirSync(dir).filter((f) => f.startsWith('t_')).sort().map((f) => readFileSync(dir + '/' + f));
  };
  it('bez doplňku', () => {
    const plain = build().map(decodeTile);
    expect(plain.flatMap((t) => t.areas).some((a) => a.pitch)).toBe(false);
    expect(plain.flatMap((t) => [...t.furn!])).toEqual([]);
  });
  it('odmítne jiné datum', () => {
    writeFileSync(out + '/wrong-date.json', '{"snapshot":"2026-12-02T00:00:00Z","elements":[]}');
    expect(() => build('--pitches=' + out + '/wrong-date.json')).toThrow('snímku 2026-12-01');
  });
  preparedTest('doplněk je opakovatelný a zachová geometrii i vybavení', 1, function* () {
    const first = build(input), tiles = first.map(decodeTile);
    yield;
    expect(build(input)).toEqual(first);
    const areas = tiles.flatMap((t) => t.areas);
    const pieces = areas.filter((p) => p.id === 1001);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].pitch).toEqual(pieces[1].pitch);
    expect(pieces[0].pitch?.h).toBeCloseTo(0.47);
    expect(areas.find((a) => a.id === 1002)?.pitch).toBeUndefined();
    expect(areas.find((a) => a.id === 1004)?.pitch).toBeUndefined();
    expect(new Set(areas.filter((a) => a.id === 4001).map((a) => a.pitch?.x)).size).toBe(2);
    expect(tiles.flatMap((t) => t.buildings).find((b) => b.id === 3001)?.rm).toBe('tile');
    const tables = tiles.flatMap((t) => {
      const f = t.furn!, out: number[] = [];
      for (let i = 0; i < f.length; i += 4) if (FURN_KINDS[f[i + 2]] === 'table_tennis') out.push(f[i]);
      return out;
    });
    expect(tables).toEqual([-435, -441]); // doplněk nesmí přepsat uzel z osm.json; vedle uzlu není druhý stůl
    for (const [i, t] of tiles.entries()) expect(encodeTile(t)).toEqual(new Uint8Array(first[i]));
  });
});

it('stahovač požaduje historický snímek a ukládá stejné bajty bez ohledu na pořadí odpovědi', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const out = mkdtempSync(tmpdir() + '/prague-pitch-fetch-');
  try {
    const mock = out + '/mock.mjs';
    writeFileSync(mock, `
      import assert from 'node:assert/strict';
      import { readFileSync } from 'node:fs';
      globalThis.fetch = async (url, opts) => {
        assert.match(url, /overpass/);
        const query = new URLSearchParams(opts.body).get('data');
        assert.equal(opts.method, 'POST');
        assert.ok(query.includes('[date:"2026-12-01T00:00:00Z"]'));
        assert.ok(query.includes('["sport"="table_tennis"]'));
        const { elements } = JSON.parse(readFileSync('tests/fixtures/pipeline/osm-pitch-world-pitches.json', 'utf8'));
        return { ok: true, json: async () => ({ elements: process.env.REVERSE === '1' ? elements.reverse() : elements }) };
      };
    `);
    for (const n of ['0', '1']) {
      execFileSync(process.execPath, ['--import', mock, 'tools/fetch-osm-pitches.mjs', '--out=' + out + '/' + n],
        { cwd: root, env: { ...process.env, REVERSE: n } });
    }
    const a = readFileSync(out + '/0');
    expect(a).toEqual(readFileSync(out + '/1'));
    expect(JSON.parse(a.toString())).toEqual(JSON.parse(readFileSync(
      root + '/tests/fixtures/pipeline/osm-pitch-world-pitches.json', 'utf8')));
  } finally { rmSync(out, { recursive: true, force: true }); }
});
