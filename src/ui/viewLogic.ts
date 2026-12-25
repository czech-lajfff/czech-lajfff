/** obrazovky telefonu bez vedlejších účinků: po přepnutí jazyka se dají překreslit znovu */
const VIEWS = new Set(['tickets', 'photos', 'taxi', 'wallet', 'weather', 'help', 'credits', 'reset', 'notices']);

export const canRefreshView = (action: string): boolean => VIEWS.has(action);

/** Index číslované volby; poslední tlačítko vždy zavírá a není číslované. */
export function dialogChoice(code: string, count: number): number | null {
  const match = /^Digit([1-9])$/.exec(code);
  return match && Number(match[1]) < count ? Number(match[1]) - 1 : null;
}
