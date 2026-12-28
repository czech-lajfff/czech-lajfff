// Lokální úpravy WebGL backendu připnutého three. Používáme ESM sestavení (Vite dev i build).
// Úpravy jsou ověřené jen proti verzi `THREE_VERSION`: po aktualizaci three je zkontrolovat proti upstreamu a teprve pak ji zvednout.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const THREE_VERSION = '0.188.0';

/** Obě větve mají v three plnohodnotnou náhradu: dostupnost se zjišťuje has(), ne get(). */
export const EXTENSION_PATCHES = [
  ["if ( ! extensions.get( 'WEBGL_multi_draw' ) )", "if ( ! extensions.has( 'WEBGL_multi_draw' ) )"],
  ["if ( extensions.get( 'KHR_parallel_shader_compile' ) !== null )", "if ( extensions.has( 'KHR_parallel_shader_compile' ) )"],
];

/**
 * three drží texturu morfů u geometrie, i když `morphAttributes` sdílí víc geometrií. Varianty kůže postav Ultra je mají společné
 * a každá si tak držela vlastní kopii (14 517 vrcholů × 4 morfy, 0,93 MB na kartě i v JS). Obsah textury závisí jen na těch
 * atributech, proto se klíčuje jimi. Geometrie s morfy normál nebo barev zůstávají po svém.
 */
export const MORPH_PATCHES = [
  ['let entry = morphTextures.get( geometry );', `const morphKey = geometry.morphAttributes.normal || geometry.morphAttributes.color ? geometry : geometry.morphAttributes.position || geometry;
		let entry = morphTextures.get( morphKey );`],
  ['morphTextures.set( geometry, entry );', 'morphTextures.set( morphKey, entry );'],
  ['morphTextures.delete( geometry );', 'morphTextures.delete( morphKey );'],
];

/** Poloviční čísla bez Float16Array leží v `HalfArray` (src/world/halfArray.ts); three by je jinak nahrál jako celá. */
export const HALF_PATCHES = [
  [`type = gl.HALF_FLOAT;

		} else if ( array instanceof Uint16Array ) {`, `type = gl.HALF_FLOAT;

		} else if ( array.isHalfArray ) {

			type = gl.HALF_FLOAT; // HalfArray

		} else if ( array instanceof Uint16Array ) {`],
];

/** provede úpravy; už upravený zdroj nechá, neznámou verzi nebo jiný tvar zdroje nepustí potichu */
export function patchThree(code, version, patches = [...EXTENSION_PATCHES, ...MORPH_PATCHES, ...HALF_PATCHES]) {
  if (version !== THREE_VERSION) throw new Error(`Úpravy three jsou ověřené pro ${THREE_VERSION}, nainstalovaná je ${version}: zkontroluj scripts/patch-three.mjs.`);
  for (const [from, to] of patches) {
    if (code.includes(to) && !code.includes(from)) continue; // opakovaný npm install
    if (code.split(from).length !== 2) throw new Error('Změnil se WebGL backend three; zkontroluj úpravu: ' + from);
    code = code.replace(from, () => to);
  }
  return code;
}

// cesta se srovná po rozbalení odkazů: jinak by se úprava přes symbolický odkaz potichu neprovedla
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const file = (name) => new URL(`../node_modules/three/${name}`, import.meta.url);
  const original = readFileSync(file('build/three.module.js'), 'utf8');
  const code = patchThree(original, JSON.parse(readFileSync(file('package.json'), 'utf8')).version);
  if (code !== original) writeFileSync(file('build/three.module.js'), code);
}
