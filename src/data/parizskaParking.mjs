// Po přestavbě mají tyto dva jednosměrné úseky vlastní jízdní pás a samostatně mapované chodníky.
export const PARIZSKA_CARRIAGE = 3.8;
/** šířka od obrubníku k obrubníku i se stáním (m); silniční graf má u těchto cest jen jízdní pás */
export const PARIZSKA_KERBS = new Map([[4353653, 10.8], [4353797, 12]]);
/** kde končí vozovka: `w` = šířka cesty `id` v silničním grafu */
export const kerbToKerb = (id, w) => Math.max(w, PARIZSKA_KERBS.get(id) ?? 0);
