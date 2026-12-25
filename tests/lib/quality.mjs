/** Prohlížeč bez grafické karty začíná v nízké úrovni: před snímkem a měřením ověří, že hra opravdu běží v zadané. */
export async function checkQuality(page, expected) {
  const actual = await page.evaluate(() => window.game.settings.quality);
  if (actual !== expected) throw new Error(`kvalita je ${actual}, čekala se ${expected}`);
}
