export const VERSION_CHECK_MS = 15 * 60_000;
export const FAILURE_CHECK_MS = 60_000;

const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{7,40}$/.test(value);

function responseCommit(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const { commit, version } = data as Partial<Record<'commit' | 'version', unknown>>;
  return sha(commit) && typeof version === 'string' && /^[0-9A-Za-z][\w.-]{0,60}$/.test(version) ? commit : null;
}

export class VersionCheck {
  private previous: string | null = null;

  constructor(private readonly clientCommit: string) {}

  private compare(commit: string): string | null | undefined {
    if (!sha(this.clientCommit)) return undefined;
    return commit.startsWith(this.clientCommit) || this.clientCommit.startsWith(commit) ? null : commit;
  }

  /** Selhání zdroje poskytuje druhý signál. Stejná verze ani výpadek stav výzvy nemění. */
  afterFailure(response: unknown): string | undefined {
    const commit = responseCommit(response);
    const changed = commit ? this.compare(commit) : undefined;
    if (changed) this.previous = changed;
    return changed ?? undefined;
  }

  /** undefined = nepotvrzeno, null = server opět nabízí commit otevřené stránky. */
  observe(response: unknown): string | null | undefined {
    const commit = responseCommit(response);
    const confirmed = commit !== null && commit === this.previous;
    this.previous = commit;
    return confirmed ? this.compare(commit) : undefined;
  }
}

/** Ukládání v herní relaci vrací true až po kontrole obsahu aktuálního slotu. */
export async function saveAndReload(
  save: () => boolean,
  reload: (prepare: () => boolean) => Promise<boolean>,
): Promise<'save-failed' | 'reload-failed' | 'reloading'> {
  let saved = false;
  const saveProgress = () => {
    try { saved = save(); }
    catch { saved = false; }
    return saved;
  };
  if (!saveProgress()) return 'save-failed';
  if (await reload(saveProgress)) return 'reloading';
  return saved ? 'reload-failed' : 'save-failed';
}
