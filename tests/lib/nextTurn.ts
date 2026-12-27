import { setImmediate } from 'node:timers/promises';

/**
 * Předá řízení smyčce událostí. Vitest hlásí výsledky hlavnímu procesu a na potvrzení čeká 60 s. Synchronní testy na sebe navazují jen
 * mikroúlohami, takže soubor, který v kuse počítá déle, potvrzení nepřečte a běh spadne na `Timeout calling "onTaskUpdate"`,
 * i když všechny testy prošly. Funkce se bere při načtení, falešné časovače testu na ni proto nepůsobí.
 */
const turn = setImmediate;
export const nextTurn = async (): Promise<void> => { await turn(); };
