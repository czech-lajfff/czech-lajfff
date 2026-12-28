// Výjimka ve snímku: three.js by po ní smyčku už nenaplánoval a obraz by zamrzl bez hlášky. Ojedinělou chybu hra
// přeskočí, opakovanou v řadě (MAX_FAILED_FRAMES) ohlásí jako pád.
export const MAX_FAILED_FRAMES = 30;

export class FrameGuard {
  private failed = 0;
  /** provede snímek; 'crash' = selhal MAX_FAILED_FRAMES-krát po sobě */
  run(frame: () => void, log: (e: unknown) => void): 'ok' | 'skipped' | 'crash' {
    try {
      frame();
      this.failed = 0;
      return 'ok';
    } catch (e) {
      // stejná chyba v každém snímku: zapsat jen první
      if (this.failed++ === 0) log(e);
      return this.failed >= MAX_FAILED_FRAMES ? 'crash' : 'skipped';
    }
  }
}

/** Ztráta kontextu přijde jako událost až po `loseContext`. Do té doby snímky hází a bez této volby by pád vypadal jako chyba kódu. */
export function crashKind(contextLost: boolean): 'gpu' | 'error' {
  return contextLost ? 'gpu' : 'error';
}
