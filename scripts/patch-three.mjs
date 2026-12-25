// Lokální opravy WebGL backendu připnutého three r180. Používáme ESM sestavení (Vite dev i build).
// Při aktualizaci three zkontrolovat proti upstreamu; jiný tvar zdroje nesmí projít potichu.
import { readFileSync, writeFileSync } from 'node:fs';
const path = new URL('../node_modules/three/build/three.module.js', import.meta.url);
let code = readFileSync(path, 'utf8');
const original = code;
for (const [from, to] of [
  // Obě větve mají v three plnohodnotnou náhradu: dostupnost se zjišťuje has(), ne get().
  ["if ( ! extensions.get( 'WEBGL_multi_draw' ) )", "if ( ! extensions.has( 'WEBGL_multi_draw' ) )"],
  ["if ( extensions.get( 'KHR_parallel_shader_compile' ) !== null )", "if ( extensions.has( 'KHR_parallel_shader_compile' ) )"],
]) {
  if (code.includes(to) && !code.includes(from)) continue; // opakovaný npm install
  if (code.split(from).length !== 2) throw new Error('Změnil se WebGL backend three; zkontroluj opravu: ' + from);
  code = code.replace(from, to);
}
if (code !== original) writeFileSync(path, code);
