/** Tlačítka se spouštějí i po návratu z boot(). Do dokončení obnovy musí zůstat dostupná obrazovka s novým pokusem. */
export async function finishStart(game: { abortStart(): void }, start: () => Promise<void>,
  loading: { remove(): void }, failed: (error: unknown) => void): Promise<void> {
  try {
    await start();
    loading.remove();
  } catch (error) {
    game.abortStart();
    failed(error);
  }
}
