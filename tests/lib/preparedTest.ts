import { beforeEach, describe, it } from 'vitest';
import { nextTurn } from './nextTurn';

/** Každé yield ukončí jednu přípravu s vlastní pětisekundovou mezí.
 * `limit` je mez jednoho kroku, delší jen pro nedělitelné spuštění nástroje.
 * Po chybě nebo vypršení meze se další kroky nespustí a test selže.
 * Při opakování se celý stav vytvoří znovu, včetně případných asynchronních vstupů. */
export function preparedTest(name: string, steps: number, run: () => Generator<void, void> | AsyncGenerator<void, void>, limit = 5000) {
  describe(name, () => {
    let current: ReturnType<typeof run>;
    beforeEach(({ onTestFinished }) => {
      current = run();
      // Úklid vrácený z beforeEach by Vitest po vypršení meze některého kroku nespustil.
      onTestFinished(async () => { await current.return(); }, limit);
    }, limit);
    for (let i = 0; i < steps; i++) beforeEach(async () => {
      await nextTurn(); // kroky dohromady smí trvat i přes minutu
      if ((await current.next()).done) throw new Error(`Chybí krok přípravy ${i + 1}`);
    }, limit);
    it('výsledek', async () => {
      if (!(await current.next()).done) throw new Error('Zbývá neprovedený krok');
    }, limit);
  });
}
