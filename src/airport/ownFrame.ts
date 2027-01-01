/**
 * Spustí `work` v samostatném snímku a vrátí se až v dalším, takže těžká práce za ním do téhož snímku nepadne.
 * Skrytá karta snímky nekreslí: po `fallbackMs` se pokračuje i bez nich.
 */
export async function inOwnFrame(work: () => void, fallbackMs = 250): Promise<void> {
  const frame = () => new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, fallbackMs);
    requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
  });
  await frame();
  work();
  await frame();
}
