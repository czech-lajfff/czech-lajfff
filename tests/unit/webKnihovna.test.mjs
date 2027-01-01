import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gallery } from '../../web/knihovna/gallery.mjs';
import { catalog } from '../../web/knihovna/catalog.mjs';
import { rights } from '../../web/knihovna/rights.mjs';
import { zakazaneSlovo } from '../../web/sablona.mjs';
import cs from '../../web/texty/cs.mjs';
import en from '../../web/texty/en.mjs';

it('obě galerie nabízejí bez WebGL jen ověřené dvojice s náhledem a licencí', () => {
  const s = JSON.parse(readFileSync('web/nastaveni.json'));
  const files = JSON.parse(readFileSync('web/knihovna/manifest.json'));
  expect(Object.keys(files)).toHaveLength(132);
  expect(Object.keys(catalog).filter(k => k.startsWith('charles-'))).toHaveLength(29);
  for (const key of ['strahovMonastery', 'klausSynagogue', 'jewishTownHall', 'hradCernaVez', 'stGeorge']) {
    expect(catalog).not.toHaveProperty(key);
    expect(files[key + '/near.glb']).toBeUndefined();
    expect(files[key + '/far.glb']).toBeUndefined();
  }
  expect(Object.values(files).reduce((sum, f) => sum + f.bytes, 0)).toBeLessThanOrEqual(400_000_000);
  for (const [key, record] of Object.entries(catalog)) {
    expect(files[key + '/near.glb']).toBeDefined();
    expect(files[key + '/far.glb']).toBeDefined();
    expect(record.history.length).toBeGreaterThan(0);
    for (const source of record.history) expect(new URL(source).protocol).toBe('https:');
    expect(rights(key).charCodeAt(0)).toBe(0xfeff);
    expect(rights(key)).toContain(record.author);
    if (record.map) expect(rights(key)).toContain('IPR Praha');
    expect(rights(key)).toContain('KHR_mesh_quantization');
  }
  const pages = new Map();
  const urls = gallery({ s, texty: { cs, en }, verze: 'test', verzeModelu: 'test', files, zapis: (url, html) => pages.set(url, html) });
  for (const [url, html] of pages) {
    expect(html).toContain(url === urls.cs ? urls.en : urls.cs);
    expect(zakazaneSlovo(html)).toBeNull();
    expect(html).not.toContain('viewer.js');
    expect(html).toMatch(/<footer[\s\S]+(?:Zjednodušené půdorysy|Simplified footprints)[\s\S]+OpenStreetMap[\s\S]+ODbL/);
    expect(html.match(/loading="lazy"/g)).toHaveLength(Object.keys(files).length / 2);
    expect(html).toContain('<details class="sochy"');
    expect(html).toContain('id="oblasti"');
    expect(html).toContain(url === urls.cs ? '66 modelů · 37 památek' : '66 models · 37 landmarks');
    expect(html).toContain('href="#sochy"');
    expect(html).toContain(url === urls.cs ? 'Vše (37)' : 'All (37)');
    expect(html).not.toMatch(url === urls.cs ? /th c\.|after 1720/ : /stol\.|po 1720|kolem 1700/);
    expect([...html.matchAll(/data-model="([^"]+)"/g)].slice(0, 3).map(m => m[1]))
      .toEqual(['hradKatedrala', 'charlesBridge', 'townHall']);
    expect(html.match(/ download="/g)).toHaveLength(Object.keys(files).length);
    for (const [path, { bytes, triangles }] of Object.entries(files)) {
      const [key] = path.split('/');
      expect(html).toContain(`href="/modely/${path}"`);
      expect(html).toContain(`href="/modely/${key}/LICENSE.txt"`);
      expect(readFileSync(`web/knihovna/${key}.webp`).toString('ascii', 8, 12)).toBe('WEBP');
      expect(rights(key)).toMatch(/OpenStreetMap[\s\S]+ODbL[\s\S]+MIT License/);
      if (['oldTownBridge', 'sitkovWater', 'powder'].includes(key)) expect(rights(key)).toContain('IPR Praha');
      expect(bytes).toBeLessThanOrEqual(path.endsWith('/far.glb') ? 8_000_000 : 24 * 1024 ** 2);
      expect(files[key + '/far.glb'].triangles).toBeLessThan(files[key + '/near.glb'].triangles);
      expect(files[key + '/far.glb'].triangles).toBeLessThanOrEqual(key === 'townHall' ? 177298 : 160000);
      expect(triangles).toBeGreaterThan(0);
    }
  }
  expect(pages.size).toBe(2);
});
