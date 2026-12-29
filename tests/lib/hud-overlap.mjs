/** Dvojice ploch, které se překrývají o víc než `slack` px v obou směrech. */
export function overlapping(boxes, slack = 1) {
  const pairs = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > slack && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > slack) pairs.push(`${a.name} × ${b.name}`);
  }
  return pairs;
}

/**
 * Překryvy všech právě viditelných panelů: přímé děti #hud (i budoucí), obsah společných sloupců, stav načítání a
 * dotyková tlačítka, se `stick` i páčka. Panel mimo displej hlásí jako „× displej“. Zaměřovač a text jen pro odečítač obrazovky se nepočítají.
 */
export async function hudOverlaps(page, { stick = false } = {}) {
  const boxes = await page.evaluate(stick => {
    const groups = '#hud-top-left, #hud-top-right, #hud-notify, #hud-captions';
    const panels = [...document.querySelectorAll('#hud > *')].flatMap(e => e.matches(groups + ', body:not(.touch) #mini-frame') ? [...e.children] : [e])
      .filter(e => !e.matches('#hud-crosshair, #hud-captions-live'));
    panels.push(...document.querySelectorAll(`body.touch #hud-place, #stream-status, #touch button${stick ? ', .touch-stick-base' : ''}`));
    return panels.filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && (e.textContent.trim() || e.matches('canvas, .touch-stick-base') || e.querySelector('canvas, svg')))
      .map(e => { const b = e.getBoundingClientRect(); return { name: e.id || e.dataset.touch || e.className || e.textContent.trim().slice(0, 30), left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })
      .filter(b => b.right - b.left > 2 && b.bottom - b.top > 2);
  }, stick);
  const { width, height } = page.viewportSize();
  const outside = stick ? boxes.filter(b => b.left < -1 || b.top < -1 || b.right > width + 1 || b.bottom > height + 1).map(b => `${b.name} × displej`) : [];
  // Na telefonu je tabulka součástí spodního lemu minimapy (rozsah hlídá minimap-zoom).
  return [...overlapping(boxes).filter(pair => pair !== 'mini-frame × hud-place'), ...outside];
}

/** Nabídky E a F, u kterých klávesa nestojí na řádku se začátkem svého textu, zalomený text sahá pod klávesu, nebo které pod sebou nejsou zarovnané vlevo s mezerou 4–6 px. */
export function brokenOffers(page) {
  return page.evaluate(() => {
    const offers = [...document.querySelectorAll('#hud-prompt.show .offer')], left = offers[0]?.getBoundingClientRect().left;
    return offers.filter((offer, i) => {
      const key = offer.firstElementChild, range = document.createRange(), box = offer.getBoundingClientRect();
      if (!key) return false;
      range.setStartAfter(key); range.setEndAfter(offer.lastChild);
      const k = key.getBoundingClientRect(), text = [...range.getClientRects()].find(r => r.width > 6);
      const apart = !text || text.top > k.bottom - 4 || text.bottom < k.top + 4;
      const below = i > 0 && box.top > offers[i - 1].getBoundingClientRect().top + 4;
      const gap = below && key.matches('kbd') && offers[i - 1].firstElementChild?.matches('kbd') ? box.top - offers[i - 1].getBoundingClientRect().bottom : 5;
      // zalomený text začíná pod textem, ne pod klávesou
      const hanging = [...range.getClientRects()].some(r => r.width > 6 && r.top > k.bottom - 4 && r.left < k.right);
      return apart || hanging || gap < 4 || gap > 6 || (below && Math.abs(box.left - left) > 1);
    }).map(offer => `rozdělená nabídka: ${offer.textContent.trim()}`);
  });
}
