/**
 * Obnovení stránky po selhání. Obsluha v index.html před ním znovu stáhne přednačtené moduly: WebKit si neúspěšné
 * přednačtení pamatuje i přes obnovení (#1797). Bez ní (testy, jiná stránka) se obnoví rovnou.
 */
type PrepareReload = () => boolean;

export async function reloadPage(prepare?: PrepareReload): Promise<boolean> {
  const repair = (globalThis as {
    simulationReload?: (prepare?: PrepareReload) => Promise<boolean>;
  }).simulationReload;
  try {
    if (repair) return await repair(prepare);
    if (prepare && !prepare()) return false;
    location.reload();
    return true;
  } catch {
    return false;
  }
}
