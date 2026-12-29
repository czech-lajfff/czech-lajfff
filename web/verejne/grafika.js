for (const section of document.querySelectorAll('.grafika section')) {
  const panel = section.querySelector('.volby');
  const box = section.querySelector('.zabery');
  const images = [...box.querySelectorAll('figure')];
  const selectors = [...panel.querySelectorAll('select')];
  const all = panel.querySelector('input');
  const slider = box.querySelector('input');
  function split() {
    box.style.setProperty('--podil', slider.value + '%');
    slider.setAttribute('aria-valuetext', selectors.map((s, i) =>
      s.selectedOptions[0].text + ' ' + (i ? 100 - slider.value : slider.value) + '%').join(', '));
  }
  function update() {
    const pair = selectors.map(s => Number(s.value));
    selectors.forEach((s, i) => {
      s.disabled = all.checked;
      for (const option of s.options) option.disabled = Number(option.value) === pair[1 - i];
    });
    slider.hidden = all.checked;
    box.classList.toggle('dvojice', !all.checked);
    images.forEach((figure, i) => {
      figure.hidden = !all.checked && !pair.includes(i);
      figure.querySelector('a').tabIndex = all.checked ? 0 : -1;
      figure.classList.toggle('vlevo', i === pair[0]);
    });
    split();
  }
  panel.addEventListener('change', update);
  slider.addEventListener('input', split);
  update();
  panel.hidden = false;
}

const detail = document.querySelector('.grafika dialog');
if (detail?.showModal) {
  const full = detail.querySelector('img');
  detail.addEventListener('close', () => full.removeAttribute('src'));
  for (const link of document.querySelectorAll('.zabery a')) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      detail.querySelector('strong').textContent = link.querySelector('img').alt;
      full.src = link.href;
      full.parentElement.href = link.href;
      detail.showModal();
    });
  }
}
