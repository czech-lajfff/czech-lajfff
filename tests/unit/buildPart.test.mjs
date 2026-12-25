// Přestavba části světa (tools/build-part.mjs) musí dát totéž co plná stavba: beze změny dat stejné bajty,
// po změně uvnitř části shodu s plnou stavbou nad změněnými daty.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SourceOrder, elementBox, selectPart } from '../../tools/lib/worldPart.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FX = path.join(ROOT, 'tests/fixtures/pipeline'), BBOX = '--bbox=50.085,14.408,50.089,14.418';
const run = (tool, args) => execFileSync(process.execPath, [path.join(ROOT, 'tools', tool), ...args], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
const files = (dir) => Object.fromEntries(readdirSync(path.join(dir, 'world')).filter((f) => f !== 'pipeline.json').sort()
  .map((f) => [f, readFileSync(path.join(dir, 'world', f)).toString('base64')]));

describe('build-part nad fixtures/pipeline', () => {
  let temp, raw, changed, full, fullChanged;
  const buildFull = (from, out) => run('build-world.mjs', [`--osm=${from}/osm.json`, `--addr=${from}/osm-addr.json`, `--out=${out}`, BBOX]);
  const part = (out, ...args) => run('build-part.mjs', [`--out=${out}`, `--world=${full}`, '--surfaces=none', BBOX, ...args]);

  beforeAll(() => {
    temp = mkdtempSync(path.join(tmpdir(), 'cast-test-'));
    [raw, changed, full, fullChanged] = ['raw', 'zmena', 'svet', 'svet-zmena'].map((d) => path.join(temp, d));
    for (const dir of [raw, changed]) for (const f of ['osm.json', 'osm-meta.json', 'osm-green.json', 'osm-street.json', 'osm-fuel.json', 'osm-addr.json'])
      cpSync(path.join(FX, f), path.join(dir, f));
    const osm = JSON.parse(readFileSync(path.join(FX, 'osm.json'), 'utf8'));
    osm.elements = osm.elements.filter((e) => e.id !== 1004);
    osm.elements.find((e) => e.id === 1002).tags.height = '27';
    const at = (x, z) => { const [lat, lon] = toLatLon(x, z); return { lat, lon }; };
    osm.elements.push({ type: 'way', id: 1500, nodes: [1, 2, 3, 4, 1], tags: { landuse: 'forest' },
      geometry: [[-470, 60], [-430, 60], [-430, 110], [-470, 110], [-470, 60]].map((p) => at(...p)) });
    writeFileSync(path.join(changed, 'osm.json'), JSON.stringify(osm));
    buildFull(raw, full); buildFull(changed, fullChanged);
  }, 120_000);
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  const list = () => JSON.parse(readFileSync(path.join(full, 'world/index.json'), 'utf8')).list;

  it('beze změny dat jsou dlaždice i sloučené soubory bajtově stejné', () => {
    const before = files(full), all = list();
    // jedna okrajová dlaždice a ta s nejvíc budovami; všech 575 vydaných ověřuje postup v docs/WORLD-PIPELINE.md
    for (const [tx, tz] of [all[0], all.reduce((a, b) => (b[3] > a[3] ? b : a))]) {
      const out = path.join(temp, `cast-${tx}-${tz}`);
      part(out, `--tiles=${tx},${tz},${tx},${tz}`, `--raw=${raw}`);
      expect(files(out), `${tx},${tz}`).toEqual(before);
    }
    expect(files(full)).toEqual(before); // hotový svět zůstal netknutý
  }, 120_000);

  it('odebraný, změněný a přidaný prvek dají stejný svět jako plná stavba', () => {
    const txs = list().map((t) => t[0]), tzs = list().map((t) => t[1]), out = path.join(temp, 'cast-zmena');
    part(out, `--tiles=${Math.min(...txs)},${Math.min(...tzs)},${Math.max(...txs)},${Math.max(...tzs)}`, `--raw=${changed}`, `--raw-old=${raw}`);
    expect(files(out)).toEqual(files(fullChanged));
    expect(files(out)).not.toEqual(files(full));
  }, 60_000);

  it('odmítne jiná surová data, změnu mimo výběr a zápis do zdroje', () => {
    const [tx, tz] = [-1, 0], out = path.join(temp, 'cast-chyba');
    expect(() => part(out, `--tiles=${tx},${tz},${tx},${tz}`, `--raw=${changed}`)).toThrow(/nevychází dnešní část/);
    expect(() => part(out, '--tiles=-2,0,-2,0', `--raw=${changed}`, `--raw-old=${raw}`)).toThrow(/mimo výběr/);
    expect(() => part(full, `--tiles=${tx},${tz},${tx},${tz}`, `--raw=${raw}`)).toThrow(/jiný adresář/);
    expect(existsSync(out)).toBe(false);
  }, 60_000);
});

describe('výběr prvků části', () => {
  const at = (x, z) => { const [lat, lon] = toLatLon(x, z); return { lat, lon }; };
  const way = (id, tags, ...p) => ({ type: 'way', id, tags, geometry: p.map(([x, z]) => at(x, z)) });
  const empty = { green: [], street: [], addr: [], pitches: [], fuel: [], surfaces: [] };

  it('bere i okolí celé ulice, která do části zasahuje, a les bez bodu uvnitř', () => {
    const osm = [
      way(1, { highway: 'residential' }, [100, 100], [3000, 100]),
      way(2, { building: 'yes' }, [2900, 120], [2920, 120], [2920, 140]), // u vzdáleného konce ulice
      way(3, { building: 'yes' }, [2900, 1500], [2920, 1500], [2920, 1520]),
      way(4, { landuse: 'forest' }, [-9000, -9000], [9000, -9000], [9000, 9000], [-9000, 9000]),
    ];
    const { picked, inside } = selectPart({ ...empty, osm }, [0, 0, 0, 0]);
    expect(picked.osm.map((e) => e.id)).toEqual([1, 2, 4]);
    expect([...inside.get('osm')].map((e) => e.id)).toEqual([1, 4]);
  });

  it('vymění jen záznamy části, uzel se stejným id nevadí, nerozlišitelnou cestu a relaci odmítne', () => {
    const far = [[5000, 5000], [5010, 5010]], near = [[10, 10], [20, 20]];
    const relation = { type: 'relation', id: 9, tags: {}, members: [{ type: 'way', geometry: near.map((p) => at(...p)) }] };
    const osm = [{ type: 'node', id: 5, ...at(5000, 5000) }, relation, way(5, {}, ...near), way(7, {}, ...far), way(9, {}, ...far)];
    const raw = { ...empty, osm }, { inside } = selectPart(raw, [0, 0, 0, 0]);
    const order = new SourceOrder([raw], [inside]);
    const rec = (id, v) => ({ id, v });
    expect(order.merge([rec(5, 'staré'), rec(7, 'staré')], [rec(5, 'nové'), rec(7, 'neúplné')])).toEqual([rec(5, 'nové'), rec(7, 'staré')]);
    expect(() => order.keys([rec(9)])).toThrow(/nejdou rozlišit/);
    expect(() => order.keys([rec(99)])).toThrow(/jiného snímku/);
  });

  it('prvek bez geometrie nemá obal', () => expect(elementBox({ type: 'way', id: 1 })).toBeNull());
});
