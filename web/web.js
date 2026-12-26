// Pohyb na stránce: smyčky se stáhnou až po načtení, hraje jen ta nejvíc na očích.
(() => {
  const root = document.documentElement, tl = document.querySelector('.pohyb'), videa = [...document.querySelectorAll('video[data-sirka]')];
  const cti = () => { try { return localStorage.getItem('pohyb'); } catch { return null; } };
  const site = navigator.connection, m = (q) => matchMedia(q);
  const omezeny = m('(prefers-reduced-motion: reduce)'), uspora = m('(prefers-reduced-data: reduce)'), vyska = m('(orientation: portrait)');
  const vychozi = () => !(omezeny.matches || uspora.matches || site?.saveData || /2g|3g/.test(site?.effectiveType ?? ''));
  const volba = () => { const v = cti(); return v ? v === 'ano' : vychozi(); };
  let pohyb = volba(), nacteno = document.readyState === 'complete';
  const videt = new Map();

  function zdroj(v) {
    const n = vyska.matches && v.dataset.vyska ? v.dataset.vyska : v.dataset.sirka;
    if (v.dataset.ma === n) return;
    v.dataset.ma = n;
    v.classList.remove('hraje');
    v.innerHTML = `<source src="/video/${n}-av1.mp4" type='video/mp4; codecs="av01.0.08M.10"'><source src="/video/${n}-h264.mp4" type='video/mp4; codecs="avc1.640028"'>`;
    v.load();
  }
  const aktivni = (v) => { const st = v.closest('.stav'); return !st || document.querySelector('input[name=doba]:checked')?.value === st.dataset.doba; };
  function srovnej() {
    root.classList.toggle('klid', !pohyb);
    if (tl) { tl.hidden = false; tl.textContent = pohyb ? tl.dataset.zastavit : tl.dataset.spustit; }
    const hraje = pohyb && nacteno && !document.hidden
      ? videa.filter((v) => aktivni(v) && (videt.get(v) ?? 0) > 0.25).sort((a, b) => videt.get(b) - videt.get(a))[0] : null;
    for (const v of videa) {
      if (v === hraje) { zdroj(v); if (!v.ended) v.play().catch(() => {}); } else if (!v.paused) v.pause();
    }
  }
  for (const v of videa) { v.muted = true; v.addEventListener('playing', () => v.classList.add('hraje')); }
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
  document.addEventListener('visibilitychange', srovnej);
  addEventListener('load', () => { nacteno = true; srovnej(); });
  srovnej();

  // Nabídka dokumentace je na širokém displeji rozbalená.
  const nab = document.querySelector('.dokumentace details');
  if (nab && innerWidth > 800) nab.open = true;

  // Video teaseru: s YouTube se prohlížeč spojí až po kliknutí.
  const y = document.querySelector('[data-youtube]');
  y?.querySelector('button').addEventListener('click', () => {
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(y.dataset.youtube)}?autoplay=1`;
    f.allow = 'autoplay; fullscreen; encrypted-media'; f.title = y.querySelector('h2').textContent;
    y.querySelector('.ramecek').replaceChildren(f); f.focus();
  });
})();
