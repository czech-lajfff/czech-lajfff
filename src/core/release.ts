/** Značka vydání z pole `release` v package.json, stejná jako u vydání na GitHubu; neplatná hodnota = žádná značka. */
export const releaseTag = (value: unknown): string =>
  typeof value === 'string' && /^(?:(?:alpha|beta)-\d{4}-\d{2}-\d{2}(?:-\d+)?|v\d+\.\d+\.\d+)$/.test(value) ? value : '';
