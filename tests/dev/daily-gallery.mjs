// Vygeneruje porovnávací galerii z meta.json. Bez závislostí; spusť v cloudu nad kompletními běhy.
// Použití: node tests/dev/daily-gallery.mjs <artifact-root> <RRRR-MM-DD>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pad = (n) => String(n).padStart(2, '0');
const offsetDate = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d + days));
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function buildDailyGallery(rootArg, dateArg) {
  const root = resolve(rootArg);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateArg ?? '')) throw new Error('Datum musí mít tvar RRRR-MM-DD.');
  const runDir = join(root, dateArg);
  const metaPath = join(runDir, 'meta.json');
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const previousDate = offsetDate(dateArg, -1), weekDate = offsetDate(dateArg, -7);
  const sceneDate = /^\d{4}-\d{2}-\d{2}$/.test(meta.sceneDate ?? '') ? meta.sceneDate : dateArg;
  const [sceneYear, sceneMonth, sceneDay] = sceneDate.split('-');
  const sceneDateLabel = `${Number(sceneDay)}. ${Number(sceneMonth)}. ${sceneYear}.`;
  const shots = (meta.shots ?? []).map((s) => {
    const file = String(s.file ?? '');
    if (!/^[\w-]+\.(?:jpg|jpeg|png)$/i.test(file)) return null;
    const current = `screenshots/${file}`;
    return {
      label: String(s.label ?? s.name ?? file),
      file: current,
      calls: Number.isFinite(s.calls) ? s.calls : null,
      triangles: Number.isFinite(s.triangles) ? s.triangles : null,
      previous: existsSync(join(root, previousDate, current)) ? `../${previousDate}/${current}` : null,
      week: existsSync(join(root, weekDate, current)) ? `../${weekDate}/${current}` : null,
    };
  }).filter(Boolean);
  const video = meta.video?.file && /^[\w.-]+\.(?:mp4|webm)$/i.test(meta.video.file) ? meta.video.file : null;
  const chapters = (meta.chapters ?? []).map((c) => {
    const midpoint = String(c.midpoint ?? '');
    return {
      title: String(c.title ?? 'Kapitola'), status: String(c.status ?? 'unknown'),
      midpoint: /^chapter-midpoints\/[\w.-]+\.(?:jpg|jpeg|png)$/i.test(midpoint) ? midpoint : null,
      seconds: Number.isFinite(c.actualSeconds) ? c.actualSeconds : 0,
      frames: Number.isFinite(c.frames) ? c.frames : 0,
    };
  });
  const data = JSON.stringify({
    date: dateArg, previousDate, weekDate, video,
    shots, chapters,
    errors: meta.consoleErrors ?? [],
    failures: meta.failedChapters ?? [],
  }).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Czech LajFFF · denní přehled ${esc(dateArg)}</title>
<style>
:root{color-scheme:dark;font:15px/1.5 system-ui,sans-serif;background:#10171d;color:#eef3f6}*{box-sizing:border-box}body{margin:0}header{padding:24px clamp(16px,4vw,56px);background:#18242d;border-bottom:1px solid #2c3d49}h1{margin:0 0 6px;font-size:clamp(24px,3vw,38px)}p{margin:5px 0;color:#b6c4ce}.meta{display:flex;gap:14px;flex-wrap:wrap;font-size:13px}.toolbar{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px clamp(16px,4vw,56px);background:#10171df2;border-bottom:1px solid #2c3d49}button{border:1px solid #496171;border-radius:8px;background:#1e303b;color:#eef3f6;padding:8px 12px;cursor:pointer}button[aria-pressed=true]{background:#356e85;border-color:#70bbd1}.summary{margin-left:auto;color:#b6c4ce}.video{padding:18px clamp(16px,4vw,56px)}video{display:block;width:min(100%,1100px);max-height:70vh;margin:auto;background:#000;border-radius:12px}.grid{padding:8px clamp(16px,4vw,56px) 48px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,560px),1fr));gap:18px}.tile{min-width:0;background:#18242d;border:1px solid #2c3d49;border-radius:12px;padding:12px}.tile h2{margin:0 0 4px;font-size:18px}.stats{font-size:12px;color:#aab8c2;margin-bottom:8px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}figure{margin:0;min-width:0}figcaption{font-size:12px;color:#b6c4ce;margin-bottom:4px}.picture{position:relative;overflow:hidden;aspect-ratio:16/9;background:#0a1014;border-radius:7px}.picture img{position:absolute;width:100%;height:100%;inset:0;object-fit:contain}.picture .current-overlay{clip-path:inset(0 50% 0 0)}.missing{position:absolute;inset:0;display:grid;place-items:center;padding:16px;text-align:center;color:#97a9b5;background:repeating-linear-gradient(135deg,#15212a,#15212a 12px,#1b2a34 12px,#1b2a34 24px)}input[type=range]{width:100%;accent-color:#70bbd1}.chapter-grid{padding:8px clamp(16px,4vw,56px) 32px;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.chapter-card{background:#18242d;border:1px solid #2c3d49;border-radius:9px;padding:10px}.chapter-card img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#0a1014;border-radius:6px}.chapter-card h3{margin:3px 0;font-size:14px}.errors{margin:0 clamp(16px,4vw,56px) 32px;padding:12px;background:#312222;border:1px solid #784747;border-radius:8px}.errors:empty{display:none}footer{padding:24px clamp(16px,4vw,56px);border-top:1px solid #2c3d49;color:#8ea0ac;font-size:12px}@media(max-width:640px){.pair{grid-template-columns:1fr}.summary{width:100%;margin-left:0}}
</style>
<header><h1>Czech LajFFF · denní přehled</h1><p>${esc(dateArg)} · srovnávací snímky stejné sady kamer</p><div class="meta"><span>Grafika: ${esc(meta.quality ?? 'medium')}</span><span>Commit main: ${esc(meta.commitMain ?? 'neuveden')}</span><span>Verze: ${esc(meta.version ?? 'neuvedena')}</span><span>Video: ${Math.round(meta.video?.durationSeconds ?? 0)} s</span><span>Snímků: ${shots.length}</span></div></header>
${video ? `<section class="video"><video controls preload="metadata"><source src="${esc(video)}" type="${video.endsWith('.mp4') ? 'video/mp4' : 'video/webm'}"></video></section>` : ''}
<section><header><h2>Kontrola kapitol · ${chapters.filter(c => c.midpoint).length} / ${chapters.length} snímků uprostřed</h2><p>Každý úsek má vlastní snímek pro ruční kontrolu obsahu.</p></header><div class="chapter-grid" id="chapter-grid"></div></section>
<div class="toolbar"><strong>Porovnat s:</strong><button data-mode="previous" aria-pressed="true">Předchozí den · ${esc(previousDate)}</button><button data-mode="week" aria-pressed="false">Před 7 dny · ${esc(weekDate)}</button><span class="summary" id="summary"></span></div>
<main class="grid" id="grid"></main><div class="errors" id="errors"></div>
<footer>Počasí: jasno. Záběry: poledne a noc, medium, datum scény ${esc(sceneDateLabel)}. Posuvníkem změňte podíl aktuálního a referenčního snímku.</footer>
<script type="module">
const data=${data};let mode='previous';const grid=document.querySelector('#grid');
function render(){document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));const date=mode==='previous'?data.previousDate:data.weekDate;const key=mode;document.querySelector('#summary').textContent=data.shots.filter(s=>s[key]).length+' / '+data.shots.length+' referenčních snímků nalezeno';grid.replaceChildren();for(const shot of data.shots){const tile=document.createElement('article');tile.className='tile';const h=document.createElement('h2');h.textContent=shot.label;tile.append(h);const stat=document.createElement('div');stat.className='stats';stat.textContent=(shot.calls===null?'':shot.calls+' draw callů · ')+(shot.triangles===null?'':shot.triangles.toLocaleString('cs-CZ')+' trojúhelníků');tile.append(stat);const pair=document.createElement('div');pair.className='pair';const currentFig=document.createElement('figure');const cap1=document.createElement('figcaption');cap1.textContent='Aktuální · '+data.date;const currentPic=document.createElement('div');currentPic.className='picture';const currentImg=document.createElement('img');currentImg.src=shot.file;currentImg.alt='Aktuální snímek '+shot.label;currentPic.append(currentImg);currentFig.append(cap1,currentPic);const compareFig=document.createElement('figure');const cap2=document.createElement('figcaption');cap2.textContent='Posuvné srovnání · '+date;const compare=document.createElement('div');compare.className='picture';const ref=shot[key];if(ref){const refImg=document.createElement('img');refImg.src=ref;refImg.alt='Referenční snímek '+shot.label;compare.append(refImg);const overlay=document.createElement('img');overlay.className='current-overlay';overlay.src=shot.file;overlay.alt='Aktuální vrstva';compare.append(overlay);const range=document.createElement('input');range.type='range';range.min='0';range.max='100';range.value='50';range.setAttribute('aria-label','Poměr aktuálního snímku');range.oninput=()=>overlay.style.clipPath='inset(0 '+(100-range.value)+'% 0 0)';compareFig.append(cap2,compare,range);}else{const missing=document.createElement('div');missing.className='missing';missing.textContent='Pro '+date+' zatím není uložen referenční snímek.';compare.append(missing);compareFig.append(cap2,compare);}pair.append(currentFig,compareFig);tile.append(pair);grid.append(tile);}}
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;render()}));render();const cg=document.querySelector('#chapter-grid');for(const c of data.chapters){const card=document.createElement('article');card.className='chapter-card';const h=document.createElement('h3');h.textContent=c.title+' · '+c.status;card.append(h);const m=document.createElement('div');m.className='stats';m.textContent=c.seconds.toFixed(1)+' s · '+c.frames+' snímků';card.append(m);if(c.midpoint){const img=document.createElement('img');img.src=c.midpoint;img.alt='Polovina kapitoly '+c.title;card.append(img);}cg.append(card);}const e=document.querySelector('#errors');if(data.errors.length||data.failures.length){e.textContent='Chyby konzole: '+(data.errors.length?data.errors.join(' · '):'žádné')+'; selhané kapitoly: '+(data.failures.length?data.failures.join(', '):'žádné');}
</script></html>`;
  const indexPath = join(runDir, 'index.html');
  writeFileSync(indexPath, html);
  return indexPath;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? process.env.DAILY_ROOT;
  const date = process.argv[3] ?? process.env.DAILY_DATE;
  if (!root || !date) throw new Error('Použití: node tests/dev/daily-gallery.mjs <artifact-root> <RRRR-MM-DD>');
  console.log(buildDailyGallery(root, date));
}
