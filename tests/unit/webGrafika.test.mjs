import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { grafika } from '../../web/grafika.mjs';
import { zakazaneSlovo } from '../../web/sablona.mjs';
import cs from '../../web/texty/cs.mjs';
import en from '../../web/texty/en.mjs';

it('srovnání grafiky nabízí v obou jazycích čtyři popsané snímky i bez skriptu', () => {
  const s = JSON.parse(readFileSync(new URL('../../web/nastaveni.json', import.meta.url), 'utf8'));
  const pages = new Map();
  const urls = grafika({ s, texty: { cs, en }, verze: 'test', zapis: (url, html) => pages.set(url, html) });
  for (const [t, other] of [[cs, en], [en, cs]]) {
    const html = pages.get(urls[t.jazyk]);
    expect(html).toContain(other.grafikaUrl);
    expect(zakazaneSlovo(html)).toBeNull();
    const scenes = html.match(/<section aria-labelledby=[\s\S]*?<\/section>/g);
    expect(scenes).toHaveLength(13);
    expect(scenes[0]).toContain('value="38"');
    expect(html).toContain('<dialog aria-labelledby="popisek">');
    for (const scene of scenes) {
      expect(scene.match(/<a href="\/obrazky\/grafika\/[^"]+\.webp"/g)).toHaveLength(4);
      expect(scene.match(/<figure>/g)).toHaveLength(4);
      expect(scene.match(/<figcaption>[^<]+<\/figcaption>/g)).toHaveLength(4);
      expect(scene.match(/loading="lazy"/g)).toHaveLength(4);
      expect(scene).toContain('<input hidden type="range"');
      for (const q of ['low', 'medium', 'high', 'ultra']) {
        expect(scene).toContain(`-${q}-640.webp 640w`);
        expect(scene).toContain(`-${q}.webp 1280w`);
      }
    }
  }
});
