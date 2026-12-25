/** Čistá logika nabídky: odkazy v rozích a pohyb fokusu v mřížce karet. */
export type TitleFooterLink =
  | { key: 'repo'; href: string }
  | { key: 'site'; href: string };

/** Adresy pro odkazy v rozích; bez platné http(s) adresy se odkaz nezobrazí. */
export function titleFooterLinks(links: { repo?: string; site?: string }, pageHref: string): TitleFooterLink[] {
  const page = new URL(pageHref);
  const out: TitleFooterLink[] = [];
  for (const key of ['repo', 'site'] as const) {
    const raw = links[key];
    if (!raw) continue;
    let url: URL;
    try { url = new URL(raw, pageHref); } catch { continue; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    if (key === 'site' && url.origin === page.origin && url.pathname === page.pathname) url.pathname = '/about';
    out.push({ key, href: url.href });
  }
  return out;
}

/** Index karty po stisku šipky/Home/End; `null` znamená klávesu nechat ostatním ovládacím prvkům. */
export function titleGridIndex(current: number, key: string, count: number, columns: number): number | null {
  if (count <= 0) return null;
  const cols = Math.max(1, Math.floor(columns));
  const index = Math.max(0, Math.min(count - 1, Math.floor(current)));
  switch (key) {
    case 'ArrowLeft': return Math.max(0, index - 1);
    case 'ArrowRight': return Math.min(count - 1, index + 1);
    case 'ArrowUp': return index - cols >= 0 ? index - cols : index;
    case 'ArrowDown': return index + cols < count ? index + cols : index;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}
