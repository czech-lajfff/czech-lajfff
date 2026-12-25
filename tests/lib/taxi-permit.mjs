/** Průkaz řidiče taxi (#198): bez něj v Real life žádná směna ani zakázka nezačne. Volat po každém načtení, dokud není uložený. */
export async function giveTaxiPermit(page) {
  await page.evaluate(() => {
    const g = window.game;
    g.taxi.duty.permitUntil = g.time.abs + 365 * 86400;
  });
}
