// Složí snímky do jednoho obrázku s popisky: node tests/dev/people-collage.mjs výstup.png sloupců šířka "popisek=soubor.png" …
import { readFileSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const [out, cols, width, ...items] = process.argv.slice(2);
const cells = items.map((i) => { const k = i.indexOf('='); return `<figure><img src="data:image/png;base64,${readFileSync(i.slice(k + 1)).toString('base64')}"><figcaption>${i.slice(0, k)}</figcaption></figure>`; });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: +width, height: 600 } });
await page.setContent(`<style>body{margin:0;background:#20252b;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:10px;top:8px;font:600 22px sans-serif;color:#fff;text-shadow:0 1px 3px #000}</style>${cells.join('')}`);
await page.screenshot({ path: out, fullPage: true, type: out.endsWith('.jpg') ? 'jpeg' : 'png' });
await browser.close();
