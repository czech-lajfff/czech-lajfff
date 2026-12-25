// Nezveřejněná adresa nemá vést návštěvníka na 404.
export const links = {
  repo: import.meta.env.VITE_REPO_URL as string | undefined,
  /** kam vede formulář s výsledkem benchmarku; po zveřejnění repozitáře stačí změnit proměnnou sestavení */
  report: (import.meta.env.VITE_REPORT_REPO_URL ?? import.meta.env.VITE_REPO_URL ?? 'https://github.com/czech-lajfff/czech-lajfff') as string,
  /** repozitář je soukromý, dokud sestavení nenastaví veřejnou adresu; u formuláře je pak věta, že je jen pro členy projektu */
  reportPrivate: !(import.meta.env.VITE_REPORT_REPO_URL ?? import.meta.env.VITE_REPO_URL),
  site: import.meta.env.VITE_SITE_URL as string | undefined,
};
