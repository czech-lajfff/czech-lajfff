// Pohyb na stránce: smyčky se stáhnou až po načtení, hraje jen ta nejvíc na očích.
(() => {
  const root = document.documentElement, tl = document.querySelector('.pohyb'), videa = [...document.querySelectorAll('video[data-sirka]')];
  const cti = () => { try { return localStorage.getItem('pohyb'); } catch { return null; } };
  const site = navigator.connection, m = (q) => matchMedia(q);
  const omezeny = m('(prefers-reduced-motion: reduce)'), uspora = m('(prefers-reduced-data: reduce)'), vyska = m('(orientation: portrait)'), uzko = m('(max-width: 800px)');
  const vychozi = () => !(omezeny.matches || uspora.matches || site?.saveData || /2g|3g/.test(site?.effectiveType ?? ''));
  const volba = () => { const v = cti(); return v ? v === 'ano' : vychozi(); };
  let pohyb = volba(), nacteno = document.readyState === 'complete';
  const videt = new Map(), zalohy = new Map();
  const TYPY = { av1: 'video/mp4; codecs="av01.0.08M.10"', h264: 'video/mp4; codecs="avc1.640028"' };

  function zdroj(v) {
    const n = vyska.matches && v.dataset.vyska ? v.dataset.vyska : (uzko.matches && v.dataset.uzke) || v.dataset.sirka;
    if (v.dataset.ma === n) return;
    v.dataset.ma = n;
    v.classList.remove('hraje');
    prerus(v); URL.revokeObjectURL(zalohy.get(v)?.url); zalohy.delete(v); v.removeAttribute('src');
    v.innerHTML = Object.entries(TYPY).map(([k, typ]) => `<source src="/video/${n}-${k}.mp4" type='${typ}'>`).join('');
    v.load();
  }
  /** Safari nemusí přehrát video ze serveru, který neumí Range. Když zdroje selžou, video se jednou stáhne celé a hraje z paměti; když selže i to, zůstane obrázek. Stahuje jen video, které srovnej() právě vybralo. */
  async function zaloha(v) {
    const z = zalohy.get(v), n = v.dataset.ma, k = ['h264', 'av1'].find((x) => v.canPlayType(TYPY[x]));
    if (!z || z.konec || z.url || z.stahuje || !k) return;
    const s = z.stahuje = new AbortController();
    try {
      const o = await fetch(`/video/${n}-${k}.mp4`, { signal: s.signal });
      if (!o.ok) throw new Error(o.status);
      const data = await o.blob();
      if (z.stahuje !== s) return; // mezitím přerušeno
      z.stahuje = null; z.url = URL.createObjectURL(data);
      v.replaceChildren(); v.src = z.url;
      srovnej();
    } catch { if (z.stahuje === s) { z.stahuje = null; z.konec = true; } }
  }
  function prerus(v) {
    const z = zalohy.get(v), s = z?.stahuje;
    if (s) { z.stahuje = null; s.abort(); }
  }
  function selhalo(v) {
    v.classList.remove('hraje');
    const z = zalohy.get(v);
    if (!z) zalohy.set(v, {}); else if (z.url) z.konec = true;
    srovnej();
  }
  const aktivni = (v) => { const st = v.closest('.stav'); return !st || document.querySelector('input[name=doba]:checked')?.value === st.dataset.doba; };
  function srovnej() {
    root.classList.toggle('klid', !pohyb);
    if (tl) { tl.hidden = false; tl.textContent = pohyb ? tl.dataset.zastavit : tl.dataset.spustit; }
    const hraje = pohyb && nacteno && !document.hidden
      ? videa.filter((v) => aktivni(v) && (videt.get(v) ?? 0) > 0.25).sort((a, b) => videt.get(b) - videt.get(a))[0] : null;
    for (const v of videa) {
      if (v === hraje) { zdroj(v); zaloha(v); if (!v.ended) v.play().catch(() => {}); } else { prerus(v); if (!v.paused) v.pause(); }
    }
  }
  for (const v of videa) { v.muted = true; v.addEventListener('playing', () => v.classList.add('hraje'));
    // Chyba zdroje nebublá, proto zachytávání. Rozhoduje chyba samotného videa nebo posledního zdroje, který prohlížeč umí (ostatní přeskočí i bez události).
    v.addEventListener('error', (e) => {
      const zdroje = [...v.children].filter((x) => v.canPlayType(x.type));
      if (e.target === v ? v.error : e.target === zdroje.at(-1)) selhalo(v);
    }, true);
  }
  const io = new IntersectionObserver((zs) => { for (const z of zs) {
      videt.set(z.target, z.intersectionRatio);
      if (!z.isIntersecting && z.target.ended) z.target.currentTime = 0; // po návratu se přehraje znovu
    }
    srovnej(); }, { threshold: [0, 0.26, 0.5, 0.75, 1] });
  videa.forEach((v) => io.observe(v));
  tl?.addEventListener('click', () => { pohyb = !pohyb; try { localStorage.setItem('pohyb', pohyb ? 'ano' : 'ne'); } catch { /* volba platí jen do zavření */ } srovnej(); });
  document.querySelectorAll('input[name=doba]').forEach((i) => i.addEventListener('change', srovnej));
  for (const q of [omezeny, uspora]) q.addEventListener('change', () => { pohyb = volba(); srovnej(); });
  vyska.addEventListener('change', srovnej);
  uzko.addEventListener('change', srovnej);
  document.addEventListener('visibilitychange', srovnej);
  addEventListener('load', () => { nacteno = true; srovnej(); });
  srovnej();

  // Nabídka dokumentace je na širokém displeji rozbalená.
  const nab = document.querySelector('.dokumentace details');
  if (nab && innerWidth > 800) nab.open = true;

  // Video teaseru: s YouTube se prohlížeč spojí až po kliknutí.
  const y = document.querySelector('[data-youtube]');
  y?.querySelector('a').addEventListener('click', (e) => {
    // bez skriptu je to obyčejný odkaz na YouTube; do nového panelu ho otevře prohlížeč sám
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(y.dataset.youtube)}?autoplay=1`;
    f.allow = 'autoplay; fullscreen; encrypted-media'; f.title = y.querySelector('h2').textContent;
    y.querySelector('.ramecek').replaceChildren(f); f.focus();
  });
})();
