import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES } from '../../src/people/archetypes';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { ultraOutfit } from '../../src/people/ultra/ultraLook';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { Avatar } from '../../src/player/Avatar';
import { avatarOpts } from '../../src/player/Player';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { DEFAULT_LOOK, sanitizeLook } from '../../src/player/playerLook';

/** uložené vzhledy z doby před editorem i z něj a postavy, které z nich vznikaly v 7490bac22 */
interface Saved { raw: unknown; look: object; arch: number; palette: number[]; scale: number; wear: object; face: object; outfit: object }
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Saved[];
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));

afterEach(() => { setUltraPeople(false); vi.restoreAllMocks(); });

describe('uložené vzhledy', () => {
  const all = read(process.env.SAVED_LOOKS ?? 'tests/fixtures/saved-looks.json');

  it('dají stejnou postavu jako dřív', () => {
    all.forEach((s, i) => {
      const look = sanitizeLook(s.raw), o = avatarOpts(look), { wear, face } = o.detail!;
      expect(plain({ look, arch: o.arch, palette: o.palette, scale: o.scale, wear, face, outfit: ultraOutfit(o.arch!, o.hairStyle!, o.palette as number[], false, wear) }), `vzhled ${i}`)
        // délka vlasů přibyla později: dřív je hráč měl vždy dlouhé
        .toEqual(plain({ look: s.look, arch: s.arch, palette: s.palette, scale: s.scale, wear: s.wear, face: { ...s.face, hairLength: 1 }, outfit: s.outfit }));
    });
  });

  preparedTest('náhled v editoru a postava ve městě se skládají ze stejného zadání', 3, async function* () {
    setUltraPeople(true);
    const asked: unknown[] = [];
    vi.spyOn(UltraFigure, 'create').mockImplementation(async (look, _bones, palette, dims) => { asked.push(plain({ look, palette, dims })); return null; });
    const next = async (n: number) => { await vi.waitFor(() => expect(asked).toHaveLength(n)); };
    const saved = read('tests/fixtures/saved-looks.json'), quarter = Math.ceil(saved.length / 4);
    for (const [i, s] of saved.entries()) {
      if (i && i % quarter === 0) yield;
      asked.length = 0;
      const opts = avatarOpts(sanitizeLook(s.raw));
      const preview = new Avatar(opts);
      await next(1);
      // hráč ve městě se jen převlékne z výchozí podoby
      const city = new Avatar(avatarOpts(DEFAULT_LOOK));
      await next(2);
      city.setLook(opts);
      await next(3);
      expect(asked[2]).toEqual(asked[0]);
      preview.dispose(); city.dispose();
    }
  });

  preparedTest('dlouhé vlasy hráče sahají v Ultra stejně nízko jako dřív', 1, async function* () {
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra/'))}`)).buffer, ''); });
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => new THREE.Texture());
    const o = avatarOpts(sanitizeLook(read('tests/fixtures/saved-looks.json')[1].raw)), dims = bodyDims(ARCHETYPES[o.arch!].body);
    const low = async (hairLength: number) => {
      const figure = (await UltraFigure.create({ arch: o.arch!, hair: 'long', palette: o.palette as number[], swim: false, wear: o.detail!.wear, face: { ...o.detail!.face!, hairLength } }, makeBones(dims), (o.palette as number[]).map((h) => new THREE.Color(h)), dims, () => true))!;
      const g = (figure as unknown as { meshes: THREE.Mesh[] }).meshes.find((m) => m.name === 'ultra-hair-long')!.geometry, p = g.getAttribute('position');
      let y = Infinity;
      for (const i of new Set<number>(g.getIndex()!.array)) y = Math.min(y, p.getY(i));
      figure.dispose();
      return y;
    };
    const mine = await low(o.detail!.face!.hairLength!), source = (await loadUltraBody('woman')).parts.get('hair-long')!.geometry.getAttribute('position');
    yield;
    let was = Infinity;
    for (let i = 0; i < source.count; i++) was = Math.min(was, source.getY(i));
    expect(Math.abs(mine - was)).toBeLessThan(0.02);
    expect(await low(0)).toBeGreaterThan(mine + 0.1);
  });
});
