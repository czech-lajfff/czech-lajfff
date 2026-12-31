let active;
for (const card of document.querySelectorAll('[data-model]')) {
  const host = card.querySelector('figure'), status = card.querySelector('[role=status]');
  const buttons = card.querySelectorAll('button');
  for (const button of buttons) button.addEventListener('click', async () => {
    const toggle = active?.button === button;
    active?.reset();
    if (toggle) return;
    const controller = new AbortController();
    const current = active = { button, reset };
    function reset() {
      if (active !== current) return;
      active = null;
      controller.abort();
      button.setAttribute('aria-pressed', 'false');
      for (const b of buttons) b.disabled = false;
      status.textContent = '';
    }
    function failed() {
      if (active !== current) return;
      reset();
      status.textContent = card.dataset.error;
    }
    for (const b of buttons) b.disabled = true;
    status.textContent = card.dataset.loading;
    try {
      const { show } = await import('./viewer.js');
      if (active !== current) return;
      await show(host, button.dataset.src, failed, controller.signal);
      if (active !== current) return;
      button.setAttribute('aria-pressed', 'true');
      status.textContent = card.dataset.help;
      for (const b of buttons) b.disabled = false;
    } catch { failed(); }
  });
}

const areas = document.querySelector('#oblasti');
const select = areas.querySelector('select');
function filterCards() {
  active?.reset();
  for (const card of document.querySelectorAll('[data-area]')) {
    card.hidden = !!select.value && select.value !== card.dataset.area;
  }
}
const statues = document.querySelector('#sochy');
function showStatues() {
  if (statues.hidden) {
    select.value = '';
    filterCards();
  }
  statues.open = true;
}
document.querySelector('a[href="#sochy"]').addEventListener('click', showStatues);
statues.addEventListener("toggle", e => {
  if (!e.target.open && active?.button.closest(".sochy")) active.reset();
});
select.addEventListener('change', filterCards);
areas.hidden = false;
filterCards();
if (location.hash === '#sochy') showStatues();
