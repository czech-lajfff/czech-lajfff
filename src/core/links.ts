/** Docker může předat i prázdné řetězce. */
export function projectLinks(siteUrl?: string, repoUrl?: string, reportUrl?: string) {
  const repo = repoUrl?.trim() || 'https://github.com/czech-lajfff/czech-lajfff';
  const report = reportUrl?.trim() || repo;
  return {
    repo,
    report,
    bug: report.replace(/\/+$/, '') + '/issues/new?template=1-chyba.yml',
    site: siteUrl?.trim() || 'https://czech-lajfff.rhiz3k.dev/',
  };
}

export const links = projectLinks(import.meta.env.VITE_SITE_URL, import.meta.env.VITE_REPO_URL, import.meta.env.VITE_REPORT_REPO_URL);
