# Letní povrch na Karlově náměstí a v Ječné

## Co ukázaly snímky

Vybrané body leží 279 m od sebe ve stejné části Nového Města. Herní terén má v obou bodech podobnou výšku, 23,31 a 29,41 m nad herní nulou. Bod v parku leží v jižní části Karlova náměstí, bod v Ječné je na severní straně ulice. Rostliny a povrchy jsme porovnali ze dvou pevných kamer.

| Místo (WGS 84, šířka, délka) | NDVI 25. 6. 2019 | LST 26. 6. 2019 | NDVI 27. 6. 2020 | LST 28. 6. 2020 | Herní scéna |
| --- | ---: | ---: | ---: | ---: | --- |
| Park, Karlovo náměstí (50.075300, 14.419390) | 0,87 | 32,6 °C | 0,69 | 29,0 °C | Trávník, stromy v okolí, pěší cesty |
| Ječná (50.075635, 14.423260) | 0,14 | 35,6 °C | 0,00 | 31,6 °C | Zpevněný chodník, vozovka a kolejový pás mezi souvislými fasádami |
| Ječná − park | −0,73 | +3,0 °C | −0,68 | +2,6 °C | Stejná herní teplota vzduchu |

Hodnoty odečteny 11. 12. 2026 z [veřejné mapové služby IPR](https://gp-dc.iprpraha.cz/arcgis/rest/services/app_ndvi/HVI_a_NDVI_a_povrchova_teplota_2019_a_2020_v2/MapServer), metodou `identify` v EPSG:4326, s nulovou tolerancí a vrstvami 2, 13, 7 a 15 v pořadí tabulky. Dotaz používá `geometry=lon,lat`, `mapExtent=14.414,50.070,14.428,50.080` a `imageDisplay=900,900,96`. Rozdíly jsou zaokrouhlené z původních hodnot. NDVI je bezrozměrný index vegetace. LST vyjadřuje teplotu povrchu při přeletu. Buňka LST může zahrnout střechy, chodníky, vozovku i část zeleně. Dvojice snímků vždy pochází ze dvou sousedních dnů. [Metodika Geoportálu Praha](https://geoportalpraha.cz/data-a-sluzby/clanky-a-projekty/satelitni-snimky) · [Pásma a nativní rozlišení Landsatu, USGS](https://www.usgs.gov/faqs/what-are-band-designations-landsat-satellites).

Obě dvojice dávají stejné pořadí zeleně a letní teploty povrchu. Herní trávník, stromy a zpevněná ulice tomuto rozdílu odpovídají. Z rozlišení snímků nelze spolehlivě určit jednotlivé stromy, průběh stínu od fasád nebo vztah mezi LST a teplotou vzduchu v úrovni chodce. Pro doplnění vegetace by byl potřeba podrobnější podklad pro konkrétní místo a rok.

## Podklady a atribuce

| Podklad | Vydavatel a atribuce | Datum, pokrytí a rozlišení | Licence a použití |
| --- | --- | --- | --- |
| [Vegetační index a povrchová teplota, NDVI](https://map.iprpraha.cz/ndvi-teplota/) | IPR Praha, družicová data Copernicus Sentinel | 25. 6. 2019 a 27. 6. 2020, Praha a nejbližší okolí ve výřezu služby, buňka 10 × 10 m | CC BY 4.0 podle [pravidel hl. m. Prahy](https://geoportalpraha.cz/backend/getdokument/1) (část I, bod 8), datový podklad © IPR Praha. Dva bodové odečty na snímek pro referenční srovnání. |
| [Vegetační index a povrchová teplota, LST](https://map.iprpraha.cz/ndvi-teplota/) | IPR Praha, Landsat NASA/USGS | 26. 6. 2019 a 28. 6. 2020, Praha a nejbližší okolí ve výřezu služby, výstupní rastr 30 × 30 m. Tepelné pásmo Landsatu 8 má nativně 100 m. | CC BY 4.0 podle [pravidel hl. m. Prahy](https://geoportalpraha.cz/backend/getdokument/1) (část I, bod 8), datový podklad © IPR Praha. Dva bodové odečty na snímek pro referenční srovnání. |
| [Atlas životního prostředí, Vegetační mapa](https://geoportalpraha.cz/data-a-sluzby/clanky-a-projekty/atlas-zp/atlas-zp-odpady) | IPR Praha, MHMP OCP | Praha, mapování 1994–2005, plošné kategorie porostu a zastoupení dřevin | Otevřený export konkrétní vrstvy se nepodařilo doložit. Kontext pro rozlišení typů zeleně. |
| [Horko v Praze](https://storymaps.arcgis.com/stories/af6df864c1844475a718b2296e4fab81) | IPR Praha, Landsat NASA/USGS pro LST, IPR Praha pro simulaci PALM | Storymapa vydaná 23. 9. 2026. LST v horkých letních dnech 2023, 30 × 30 m v Praze. PALM v širším centru, síť 10 × 10 m po 10 min. | Licence pro export konkrétních výstupů se v metadatech storymapy neuvádí. Metodický kontext. PALM odhaduje povrch a vzduch odděleně, LST z družice pokrývá pouze povrch. |
| [Praha udržitelná](https://gp-dc.iprpraha.cz/portal/apps/storymaps/stories/62f372ce1c83415cbbe0af2b6913b319) | IPR Praha, Lukáš Kopp (SRM/KAM) | ÚAP 2024, zveřejněno v březnu 2025, revize položky 26. 6. 2025. Ukazatele za Prahu, bez rozlišení pilotních ulic. | V metadatech položky licence chybí. Přehled strategie a ukazatelů, bez přenosu čísel do pilotu. |

Zdroje IPR slouží ke srovnání. [Metadata NDVI a LST](https://gp-dc.iprpraha.cz/portal/sharing/rest/content/items/c7a1d3fe93aa452d93b403736985fd67?f=json) · [Oznámení Horka v Praze](https://iprpraha.cz/page/4534).

Ve hře se distribuuje vlastní slovní pravidlo a dva kontrolní body v herních souřadnicích. Rastr ani jiná mapová vrstva IPR se nestahují za běhu a součástí srovnávacího JPG jsou pouze herní záběry. [Podmínky mapových služeb Geoportálu Praha](https://geoportalpraha.cz/data-a-sluzby/mapove-sluzby).

## Odhad ve hře

U obou míst se pěšímu hráči při teplém letním počasí ukáže slovní odhad povrchu. Platí do 15 m od srovnávaných bodů. Hra kontroluje červen až srpen v pražském kalendáři, teplotu vzduchu od 25 °C, výšku Slunce od 30°, nízkou oblačnost a suchý povrch bez sněhu. Prahy jsou pravidla zobrazení. Převod LST na teplotu vzduchu ani výpočet tepelné zátěže člověka se nepoužívají.

Teploměr stále ukazuje vzduch podle stávajícího počasí. V Real Life Mode se odhad řídí skutečným pražským kalendářem a aktuálními hodnotami, které tento režim poskytuje. Odhad funguje i v klimatickém režimu bez sítě. Vegetace, materiály a hodiny nemají kvůli odhadu vlastní simulaci.

## Stejné kamery před změnou a po ní



`tests/dev/summer-heat.mjs` používá `fixed-views.mjs`, 26. června a 26. prosince 2026 ve 14:00, jasné počasí a stejných 29 °C vzduchu v obou obdobích. V zimě musí popisek zmizet na obou místech i s tímto záměrně teplým vstupem. Výchozí verzi snímá tentýž skript s `--reference`.

Chromium 141 / Mesa llvmpipe, 1280 × 720, kvalita medium, hlavní průchod. Při přesném odečtu byly skryté pohyblivé skupiny postav, vozidel a ptáků, na snímcích zůstávají. Hlavní průchod s nimi měl nejvýš 72 draw callů a přibližně 306 tisíc trojúhelníků. Odhad přidává pouze text v DOM. Rozptyl mezi opakovanými odečty geometrie u stejných kamer byl v desítkách trojúhelníků.

| Kamera | Draw cally main → pilot | Trojúhelníky main → pilot |
| --- | ---: | ---: |
| Karlovo náměstí, červen | 48 → 48 | 281 427 → 281 331 |
| Ječná, červen | 54 → 54 | 219 200 → 219 152 |
| Karlovo náměstí, prosinec | 48 → 48 | 281 379 → 281 307 |
| Ječná, prosinec | 54 → 54 | 218 504 → 218 456 |

`npm run verify` dokončil kontrolu typů, 1 598 testů a sestavení. `npm run verify:browser -- summer-heat season-rollover --port=5196` prošel na Mese. Výchozí záběry jsou z `56444c23` na portu 5197.
