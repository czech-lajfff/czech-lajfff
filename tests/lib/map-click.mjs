// Skutečný klik v souřadnicích zmenšeného plátna odpovídá dotyku a pointerup.
export async function clickMapPoint(page, [x, z]) {
  const point = await page.evaluate(([x, z]) => {
    const m = window.game.maps;
    const c = document.querySelector('#bigmap-canvas'), r = c.getBoundingClientRect();
    const scale = m.scaleBig();
    return {
      x: r.left + (c.width / 2 + (x - m.pan.x) * scale) * r.width / c.width,
      y: r.top + (c.height / 2 + (z - m.pan.z) * scale) * r.height / c.height,
    };
  }, [x, z]);
  await page.mouse.click(point.x, point.y);
}
