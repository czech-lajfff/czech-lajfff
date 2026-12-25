// Anonymní ověření až po nasazení hry, bez přihlášení a cookies.
// Použití: node tests/offline/license-public.mjs https://<host>/<base>/
// Ověří, že data/LICENSE-DATA.md je veřejně dostupný a že jeho relativní odkazy na vydané
// soubory odvozené databáze (včetně manifestu world/index.json) vrací 200 a neprázdný obsah.
import assert from 'node:assert/strict';

const rawBase = process.argv[2];
if (!rawBase) throw new Error('Použití: node tests/offline/license-public.mjs https://<host>/<base>/');
const base = new URL(rawBase.endsWith('/') ? rawBase : rawBase + '/');

const get = async (url) => {
  const res = await fetch(url, { redirect: 'follow', credentials: 'omit' });
  assert.equal(res.status, 200, `${url.href}: HTTP ${res.status}`);
  return res;
};

const licenseUrl = new URL('data/LICENSE-DATA.md', base);
const licenseRes = await get(licenseUrl);
const license = await licenseRes.text();
const section = license.split('## Stažení odvozené databáze')[1]?.split(/\n## /)[0] ?? '';
const links = [...section.matchAll(/\]\((\.\/[^)#?]+)\)/g)].map(([, href]) => href);
assert.ok(links.length > 5, `LICENSE-DATA.md nemá dost odkazů ke stažení (${links.length}).`);
for (const required of ['./world/index.json', './world/base.bin', './world/lod.bin', './roads.bin']) {
  assert.ok(links.includes(required), `Chybí odkaz ${required} v LICENSE-DATA.md.`);
}
const manifestUrl = new URL('./world/index.json', licenseUrl);
const manifest = await (await get(manifestUrl)).json();
assert.ok(Array.isArray(manifest.list) && manifest.list.length > 0, 'world/index.json nemá seznam dlaždic.');
for (const href of links) {
  const url = new URL(href, licenseUrl);
  const res = await get(url);
  const bytes = await res.arrayBuffer();
  assert.ok(bytes.byteLength > 0, `${url.href}: prázdný soubor`);
}
console.log(`Anonymní stažení licence a ${links.length} odkazovaných souborů prošlo: ${licenseUrl.href}`);
