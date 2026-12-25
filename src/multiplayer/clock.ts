// Srovnání hodin se serverem společné procházky (#1226). Simulace ukazuje skutečný pražský čas podle počítače; server
// opraví jen počítač, který ho má špatně, aby všichni viděli stejnou denní dobu a jízdní řád. Čistá logika.

/** menší rozdíl nikdo nepozná a odhad je zatížený cestou po síti (ms) */
export const TOLERANCE_MS = 2000;
const SAMPLES = 8, ENOUGH = 3;

export class ServerClock {
  private readonly samples: { rtt: number; offset: number }[] = [];
  /** oprava, která platí (ms): kolik přičíst k hodinám počítače */
  skew = 0;

  /** `rtt` = odezva (ms), `server` = čas serveru v odpovědi, `local` = hodiny počítače při příjmu; vrátí platnou opravu */
  add(rtt: number, server: number, local: number): number {
    if (![rtt, server, local].every(Number.isFinite) || rtt < 0) return this.skew;
    this.samples.push({ rtt, offset: server + rtt / 2 - local });
    if (this.samples.length > SAMPLES) this.samples.shift();
    if (this.samples.length < ENOUGH) return this.skew;
    // nejrychlejší odpověď má nejmenší chybu
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
    const wanted = Math.abs(best) < TOLERANCE_MS ? 0 : Math.round(best);
    // oprava se nemění kvůli kolísání odhadu; po ručním srovnání hodin počítače se rozdíl projeví celý
    if (Math.abs(wanted - this.skew) > TOLERANCE_MS / 2) this.skew = wanted;
    return this.skew;
  }
}
