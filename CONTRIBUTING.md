# Jak přispívat

Děkujeme za zájem o Czech LajFFF, virtuální simulaci Česka. Psát můžeš **česky nebo anglicky**. Dodržuj [pravidla chování](CODE_OF_CONDUCT.md) a [pravidla pro AI](AI_POLICY.md).

> **English:** this is an early alpha and a hobby project by one person, with no promised response times. Issues are open to everyone, in Czech or English. We take outside pull requests **only after we have agreed on the change in an issue**. Sign every commit with `git commit -s` (DCO 1.1). Code is MIT, your own artwork CC0, data keeps its own licence.

> **Raná alfa a hobby projekt jednoho člověka:** issues může založit každý. Cizí pull requesty zatím bereme **jen po domluvě v issue**, ostatní zavřeme.

## Než začneš

| Chceš | Postup |
| --- | --- |
| Zeptat se, probrat nápad | Issue přes formulář Nápad |
| Nahlásit chybu nebo nepřesnost | Issue přes formulář |
| Nahlásit zranitelnost | Nikdy ne veřejně, viz [SECURITY.md](SECURITY.md) |
| Poslat jakoukoli změnu | Nejdřív issue, PR až po souhlasu správce |

Úkol si vezmi komentářem. Bez známky postupu se po 14 dnech uvolní.

## Pull request

1. Větev z `main` ve své kopii (fork): `oblast/kratky-popis`, například `ui/oprava-mapy`.
2. Jedno téma na PR. Cíl do 400 řádků ručně psaných změn; nad 1 000 řádků se PR rozdělí, pokud se nedohodneš předem. Generovaná data dej do samostatného PR s příkazem, který je vytvořil.
3. Vyplň šablonu: co se mění, proč, jak jsi to ověřil.
4. **Grafika:** snímky před a po ze stejného místa, hodiny, počasí a kvality. U skutečných míst odkaz na podklad, podle kterého je lze ověřit. Cizí fotografie nenahrávej, jen odkaž.
5. **Výkon:** u změny v kreslení uveď počet draw callů a trojúhelníků před a po.
6. **Testy:** logika má unit test, chyba test, který bez opravy selže.
7. Lokálně spusť `npm run verify` (typy, testy a sestavení). Stejné kontroly spustí u PR i CI, sloučit jde jen se zelenou `ci-ok`.
8. Každý commit podepiš podle DCO: `git commit -s`.

PR kontroluje a slučuje správce metodou squash; titulek PR se stane zápisem v historii, piš ho proto srozumitelně a anglicky.

## DCO

Řádek `Signed-off-by` znamená, že souhlasíš s [Developer Certificate of Origin 1.1](https://developercertificate.org/): máš právo příspěvek poskytnout pod licencí projektu. Stačí jméno nebo ustálená přezdívka a platný e-mail; lze použít adresu `noreply` z GitHubu. CLA nevyžadujeme.

Odesláním příspěvku potvrzuješ DCO 1.1 a poskytuješ jej každému pod licencí příslušné části projektu (kód MIT, vlastní obsah CC0, data podle [LICENSE-DATA.md](public/data/LICENSE-DATA.md)). Licenci poskytuješ bezúplatně, celosvětově, na celou dobu trvání majetkových práv, ke všem způsobům užití a včetně úprav. Pokud jsi dílo vytvořil v zaměstnání nebo na objednávku, potvrzuješ, že k tomu máš souhlas. U obsahu vytvořeného s AI uvedeš použitý nástroj.

## Co lze nahrát

| Druh | Podmínka |
| --- | --- |
| Kód | Vlastní nebo slučitelný s MIT, s uvedením původu |
| Modely, textury, zvuky | Vlastní pod CC0, nebo převzaté s ověřitelnou licencí CC0 či CC BY 4.0. Vždy zdroj, autor, licence, datum a odkaz |
| Mapová data | Jen přes skripty v `tools/`, se záznamem v `public/data/LICENSE-DATA.md` |
| Fotografie | Jen vlastní, bez rozpoznatelných lidí, značek aut a polohy v metadatech |

**Nenahrávej:**

- loga, znaky, obchodní značky a názvy provozoven, ani na vozidlech, budovách a oblečení,
- přesné modely konkrétních typů vozidel; karoserie a nátěry navrhuj obecně,
- podrobné modely staveb, soch, oken a uniforem, u nichž ještě neuplynulo 70 let od smrti autora (dílo je volné od 1. ledna po uplynutí této lhůty; v roce 2026 jde o autory zemřelé do roku 1955, v roce 2027 do roku 1956); u více autorů rozhoduje poslední z nich. Takové dílo smí být jen jako obecný objem podle půdorysu a výšky,
- fotografie, skeny a předlohy z interiérů nebo muzeí bez doloženého svolení,
- hudbu, texty písní a cizí obrazy bez uvedeného zdroje a licence,
- obsah z jiných simulací, z komerčních map a jejich 3D pohledů,
- licence s omezením „NC“ nebo „ND“, podobu skutečných osob, osobní údaje, hesla a klíče.

U modelu památky uveď autora původního díla a rok úmrtí. Když si nejsi jistý, zeptej se předem.

## Když ti patří práva

Pokud ti patří práva k něčemu v projektu a vadí ti to, napiš a upravíme to nebo odstraníme. Založ issue „Data a licence“, nebo soukromě použij *Security → Report a vulnerability*. / If you hold rights to something here and object to it, open an issue or report it privately the same way, and we will change or remove it.

Projekt je nekomerční a není oficiálním projektem města Prahy, PID, DPP ani výrobců.

## Co čekat

Je to nekomerční hobby projekt, o který se ve volném čase stará jeden člověk. Odpověď ani její termín neslibujeme a issue nebo PR může zůstat bez reakce. Odmítnutí se týká změny, ne tebe.
