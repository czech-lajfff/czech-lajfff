# Czech LajFFF

[English](README.md) · **Česky**

[![Kód: MIT](https://img.shields.io/badge/k%C3%B3d-MIT-blue.svg)](LICENSE)

Virtuální simulace Česka. Začínáme Prahou.
Projdi se, jeď autem nebo tramvají skutečným městem přímo v prohlížeči.

**[Vyzkoušet ranou alfu](https://app.czech-lajfff.rhiz3k.dev)** · [Web](https://czech-lajfff.rhiz3k.dev) · [Video](https://youtu.be/mFDPo3Wb6Q0)

![Pražský hrad a Karlův most za soumraku, lampy se odrážejí ve Vltavě. Kvalita Ultra.](docs/screenshots/readme-hrad-karluv-most.jpg)

## Stav

**Raná alfa, nekomerční hobby projekt jednoho člověka.** Věci se rozbíjejí, mění a mizí bez upozornění a uložený postup může přestat fungovat. Podrobná oblast má 129 km², asi 26 % plochy Prahy, okolí je zjednodušené. Viz [řešení potíží](web/dokumentace/cs/postupy/reseni-potizi.md) a [co je přesné a co zjednodušené](web/dokumentace/cs/data/presnost.md).

## Co umí

- **Skutečná mapa:** ulice, domy a terén vytvořené z otevřených dat.
- **Památky:** vlastní modely historických míst, třeba Karlova mostu a orloje.
- **MHD:** tramvaje, autobusy, trolejbusy, vlaky, přívozy a metro podle zveřejněných pražských jízdních řádů. Moderní tramvaje v simulaci používají jeden obecný model.
- **Skutečný čas a počasí:** aktuální pražský čas, roční období, Slunce, Měsíc i počasí.
- **Pohyb po městě:** pěšky, na kole, autem, lodí nebo malým letadlem.
- **Život města:** obchody, muzea, práce, sporty a události podle kalendáře.
- **Dva jazyky:** čeština a angličtina.

## Rychlý start

Potřebuješ Git, Node.js 22.13+ (řada 22), 24 nebo 26+ s npm a prohlížeč s WebGL 2 (Chrome, Edge, Firefox nebo Safari). Mapová data jsou součástí repozitáře.

```bash
git clone https://github.com/czech-lajfff/czech-lajfff.git
cd czech-lajfff
npm ci
npm run dev
```

Nech terminál otevřený a v prohlížeči přejdi na adresu, kterou Vite vypíše u **Local**. Obvykle je to <http://localhost:5173>. Pokud je port obsazený, může Vite vybrat jiný. Server zastavíš v terminálu klávesami Ctrl+C.

Před odesláním změny spusť ve složce projektu `npm run verify`. Příkaz zkontroluje typy, jednou spustí jednotkové testy a sestaví simulaci do složky `dist/`. Celá sada testů může trvat několik minut. Kontrola typů a sestavení potřebují asi 3 GB volné paměti.

Samotné testy spustíš příkazem `npm test`. Pro kontrolu typů a sestavení bez testů použij `npm run build`. Po úspěšném sestavení spusť `npm run preview` a otevři adresu uvedenou u **Local**.

## Dokumentace

- [Příručka pro uživatele i vývojáře](web/dokumentace/cs/index.md)
- [Struktura kódu](web/dokumentace/cs/prispevatele/struktura-kodu.md)
- [Místa a aktivity](docs/ATTRACTIONS.md)
- [Přestavba mapových dat](docs/WORLD-PIPELINE.md) (surové podklady v repozitáři nejsou)

## Jak přispět

[Issues](https://github.com/czech-lajfff/czech-lajfff/issues) vítáme česky i anglicky. Pull requesty přijímáme jen po domluvě v issue, viz [CONTRIBUTING.md](CONTRIBUTING.md) a [pravidla pro AI](AI_POLICY.md). Vyvíjí se v samostatném soukromém repozitáři a sem se vývoj přenáší asi jednou denně; sloučené pull requesty do něj týž den převedeme. O všechno se ve volném čase stará jeden člověk, odpověď proto může trvat déle nebo nepřijít. Zranitelnosti hlas soukromě podle [SECURITY.md](SECURITY.md).

## Cesta k vydání

| Verze | Cíl |
| --- | --- |
| Alfa | grafika, fyzika, načítání a rozhraní |
| Beta | celá Praha, první verze k vyzkoušení na webu |
| 1.0 | první plné vydání |
| 2.0 a 3.0 | společná návštěva, potom trvalý sdílený svět |
| 4.0 | celé Česko |
| 5.0 | virtuální realita |

Plány se mohou změnit.

## Licence a data

- **Jen kód:** [MIT](LICENSE). Na data a převzatý obsah se licence MIT **nevztahuje**, každý zdroj má svou.
- **Mapa:** © [přispěvatelé OpenStreetMap](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Odvozené databáze jsou ve složce [public/data](public/data) pod stejnou licencí.
- **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.cs), upraveno:** jízdní řády PID © ROPID, terén a zahrady © ČÚZK, 3D budovy © IPR Praha, krajinný pokryv © ESA WorldCover 2021 (obsahuje upravená data Copernicus Sentinel (2021) zpracovaná konsorciem ESA WorldCover), počasí [Open-Meteo](https://open-meteo.com/).
- Soubor `terrain.bin` je dostupný celý také pod [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) ([© přispěvatelé OpenStreetMap, ODbL](https://www.openstreetmap.org/copyright)).
- **Terén v okolí:** Copernicus GLO-30 DEM © DLR e.V. 2010–2014 a © Airbus Defence and Space GmbH 2014–2018, poskytuje program Copernicus, Evropská unie a ESA; všechna práva vyhrazena.
- **Vše ostatní:** [zdroje dat](public/data/LICENSE-DATA.md) a [knihovny třetích stran](public/THIRD_PARTY_LICENSES.md).

Nezávislý projekt. Není oficiálním projektem hlavního města Prahy, PID, DPP, IPR Praha, Škoda Group ani jiných výrobců vozidel a není s nimi ani s jinou institucí spojený.

**Pro držitele práv:** pokud ti patří práva k něčemu v projektu a vadí ti to, napiš a upravíme to nebo odstraníme. Založ [issue](https://github.com/czech-lajfff/czech-lajfff/issues), nebo soukromě použij *Security → Report a vulnerability*.

## Vznik s AI

Většina kódu a modelů vzniká s nástroji AI pod vedením a kontrolou člověka. Pokud k některé části práva nevznikla, lze ji užít volně.

## Autor

[Rhiz3K](https://rhiz3k.dev)
