// Cena podrobné postavy hráče mimo Ultra (?postava=podrobna) proti dnešní jednoduché: trojúhelníky, volání kreslení,
// paměť geometrií a textur na grafické kartě, stahovaná data a doba sestavení. Bez prohlížeče a bez grafiky.
//   npx vite-node tests/dev/detailed-player-cost.ts [složka s people-light]
import { readFileSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { Avatar } from '../../src/player/Avatar';
import { DEFAULT_LOOK, HAIR_STYLES, PLAYER_BODIES, cutsFor, lookArch, lookPalette, type PlayerLook } from '../../src/player/playerLook';

const root = process.argv.slice(2).find((a) => !a.endsWith('.ts')) ?? 'public/people-light';
const used = new Set<string>();
const file = (url: string): string => { const f = `${root}/${url.slice(url.indexOf('people-light/') + 13)}`; used.add(f); return f; };
GLTFLoader.prototype.loadAsync = function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(file(url))).buffer, ''); };

/** rozměry z hlavičky WebP (VP8, VP8L, VP8X) */
function webpSize(f: string): { width: number; height: number } {
  const b = readFileSync(f), kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}
THREE.TextureLoader.prototype.loadAsync = async function (url: string) {
  const t = new THREE.Texture(); t.image = webpSize(file(url)); return t as THREE.Texture<HTMLImageElement>;
};

const MB = 1024 * 1024;
const mb = (n: number) => (n / MB).toFixed(2);

/** bajty na grafické kartě: atributy a index bez opakování a textury morfů (three: RGBA float na vrchol a morf, sdílí je stejný seznam morfů) */
function geometryBytes(meshes: THREE.Mesh[]): { buffers: number; morphs: number } {
  const arrays = new Set<ArrayBufferLike | ArrayBufferView>(), lists = new Set<unknown>();
  let buffers = 0, morphs = 0;
  for (const { geometry: g } of meshes) {
    for (const a of [...Object.values(g.attributes), g.index]) {
      if (!a) continue;
      const array = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data.array : (a as THREE.BufferAttribute).array;
      if (!arrays.has(array)) { arrays.add(array); buffers += array.byteLength; }
    }
    const list = g.morphAttributes.position;
    if (list && !lists.has(list)) { lists.add(list); morphs += g.getAttribute('position').count * list.length * 16; }
  }
  return { buffers, morphs };
}

async function detailed(over: Partial<PlayerLook>) {
  const l = { ...DEFAULT_LOOK, sleeves: 'short' as const, ...over }, a = new Avatar({ arch: lookArch(l) }), palette = lookPalette(l);
  const f = (await UltraFigure.create({ arch: lookArch(l), hair: l.hair === 'shaved' ? 'crop' : l.hair, palette, swim: false, light: true }, a.bones, palette.map((c) => new THREE.Color(c)), a.dims, () => true))!;
  const meshes: THREE.Mesh[] = [], textures = new Set<THREE.Texture>();
  f.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    meshes.push(m);
    for (const material of [m.material].flat()) {
      for (const v of Object.values(material)) if (v instanceof THREE.Texture) textures.add(v);
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      material.onBeforeCompile(shader as never, null as never);
      for (const u of Object.values(shader.uniforms)) if (u?.value instanceof THREE.Texture) textures.add(u.value);
    }
  });
  return { avatar: a, figure: f, meshes, textures };
}

const triangles = (g: THREE.BufferGeometry) => (g.index ?? g.getAttribute('position')).count / 3;
const textureBytes = (set: Set<THREE.Texture>) => [...set].reduce((n, t) => {
  const i = t.image as { width?: number; height?: number } | undefined;
  return n + (i?.width && i.height ? i.width * i.height * 4 * (4 / 3) : 0);
}, 0);

// doba sestavení: první postava v procesu (parsování glb, příprava těla), další s hotovými daty
for (const body of ['man', 'woman']) {
  used.clear();
  const simpleStart = performance.now();
  for (let i = 0; i < 20; i++) new Avatar({ arch: lookArch({ ...DEFAULT_LOOK, body }) }).dispose();
  const simpleMs = (performance.now() - simpleStart) / 20;
  const coldStart = performance.now(), first = await detailed({ body, hair: 'long' }), cold = performance.now() - coldStart;
  const warm: number[] = [];
  for (let i = 0; i < 9; i++) { const t = performance.now(), d = await detailed({ body, hair: 'long' }); warm.push(performance.now() - t); d.figure.dispose(); d.avatar.dispose(); }
  warm.sort((a, b) => a - b);
  const simple = first.avatar.mesh, s = geometryBytes([simple]), d = geometryBytes(first.meshes);
  const download = [...used].reduce((n, f) => n + statSync(f).size, 0);
  console.log(`\n== ${body}, dlouhé vlasy, krátký rukáv ==`);
  console.log(`jednoduchá: ${triangles(simple.geometry)} trojúhelníků, 1 volání, geometrie ${mb(s.buffers)} MB, sestavení ${simpleMs.toFixed(1)} ms`);
  console.log(`podrobná:   ${first.meshes.reduce((n, m) => n + triangles(m.geometry), 0)} trojúhelníků, ${first.meshes.length} volání, geometrie ${mb(d.buffers)} MB + morfy ${mb(d.morphs)} MB, textury ${first.textures.size} = ${mb(textureBytes(first.textures))} MB`);
  console.log(`            stáhne ${mb(download)} MB, sestavení poprvé ${cold.toFixed(0)} ms, s hotovými daty medián ${warm[4].toFixed(1)} ms`);
  first.figure.dispose(); first.avatar.dispose();
}

// co z oblečení hráče zjednodušené sítě vůbec umí
console.log('\n== podoby, u kterých zůstane jednoduchá postava (MissingPart) ==');
const cases: [string, Partial<PlayerLook>][] = [
  ['krátký rukáv', {}], ['dlouhý rukáv', { sleeves: 'long' }], ['bez rukávů', { sleeves: 'none' }], ['holé nohy', { legs: 'bare' }],
  ['výchozí podoba', { sleeves: DEFAULT_LOOK.sleeves }],
  ...HAIR_STYLES.map((hair): [string, Partial<PlayerLook>] => [`účes ${hair}`, { hair }]),
  ...['man', 'woman'].flatMap((body) => cutsFor(body).map((cut): [string, Partial<PlayerLook>] => [`střih ${cut} (${body}), krátký rukáv`, { body, cut }])),
  ...PLAYER_BODIES.map((body): [string, Partial<PlayerLook>] => [`tělo ${body}`, { body }]),
];
for (const [name, over] of cases) {
  try { const d = await detailed(over); d.figure.dispose(); d.avatar.dispose(); console.log(`umí   ${name}`); }
  catch (e) { console.log(`NEUMÍ ${name}: ${(e as Error).message.slice(0, 90)}`); }
}
