import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { headersFile, isReleased } from '../../tools/cloudflare-release.mjs';
import { securityHeaders } from '../../tools/lib/security-headers.mjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url));

it('manifest a ikony zůstanou v adresáři aplikace mimo verzovaná data města', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  // Standardní záloha fullscreen je standalone.
  expect(manifest).toMatchObject({ name: 'Czech LajFFF', display: 'fullscreen', orientation: 'landscape' });
  const base = 'https://example.org/simulace/';
  const url = base + 'manifest.webmanifest';
  for (const key of ['start_url', 'scope', 'id']) expect(new URL(manifest[key], url).href).toBe(base);
  expect(isReleased('manifest.webmanifest')).toBe(true);
  expect(headersFile(securityHeaders(), [])).toContain("manifest-src 'self';");
  const html = read('index.html').toString();
  expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
  expect(html).toContain('rel="apple-touch-icon" href="/icons/apple-touch-icon.png"');
  for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable'], [180, 'apple']]) {
    const icon = purpose === 'apple' ? { src: './icons/apple-touch-icon.png' }
      : manifest.icons.find(i => i.sizes === `${size}x${size}` && (i.purpose ?? 'any') === purpose);
    const href = new URL(icon.src, url).href;
    expect(href.startsWith(base + 'icons/')).toBe(true);
    const path = href.slice(base.length);
    expect(isReleased(path)).toBe(true);
    const png = read('public/' + path);
    expect(png.toString('ascii', 1, 4)).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
  }
});
