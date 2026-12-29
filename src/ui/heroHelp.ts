/** Na dotyku zakrývá delší návod Pérákova panelu postavu: po prvním skoku nebo po chvíli zmizí, klepnutí ho vrátí. */
export const HERO_HELP_MS = 10_000;

export class HeroHelp {
  private until: number | null = null;
  private charged = false;
  private shown = true;

  /** Volá se každý snímek; vrací, jestli je návod vidět. */
  update(now: number, percent: number, gliding: boolean): boolean {
    this.until ??= now + HERO_HELP_MS;
    const jumped = gliding || (this.charged && percent === 0);
    this.charged = percent > 0;
    if (jumped || now >= this.until) this.shown = false;
    return this.shown;
  }

  /** Klepnutí na panel. */
  reveal(now: number): void {
    this.shown = true;
    this.until = now + HERO_HELP_MS;
  }
}
