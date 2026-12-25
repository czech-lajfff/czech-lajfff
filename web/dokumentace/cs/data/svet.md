---
titulek: Jak funguje svět
popis: Jak se město načítá po dlaždicích, proč se mění podrobnost a jak je udělaný terén a Vltava.
druh: vysvětlení
adresa: jak-funguje-svet
overeno: 2026-12-23
---

# Jak funguje svět

Celé město by se najednou do paměti prohlížeče vešlo jen těžko a grafická karta by ho nestihla kreslit. Simulace proto drží podrobně jen tvoje okolí a zbytek ukazuje jednodušeji.

## Dlaždice

Mapa je rozdělená na 575 čtverců se stranou 500 metrů. Každý obsahuje domy, ulice, zeleň a mobiliář svého místa.

- Dlaždice do vzdálenosti asi 850 metrů se načítají.
- Dlaždice dál než 1 200 metrů se z paměti uvolňují. Mezera mezi oběma čísly brání tomu, aby se na hranici načítaly pořád dokola.
- Zpracování běží ve vlákně na pozadí, aby se obraz nezasekával.

Když se dlaždice nestáhne, simulace to zkouší znovu, nejdřív po dvou sekundách, potom s delší přestávkou až do jedné minuty. Po třetím neúspěchu nechá místo prázdné a zkouší to dál. Prázdný kus města tedy obvykle znamená potíž s připojením.

## Podrobnost podle vzdálenosti

Věci v dálce zabírají na obrazovce pár bodů, a proto mají jednodušší tvar. Přibližné hranice ve střední úrovni grafiky:

| Co | Kdy se zjednoduší |
|---|---|
| Domy | za hranicí načtených dlaždic hrubší tvar, od 2,2 km ještě hrubší, od 4,5 km zůstanou jen velké |
| Stromy | postupně od 70, 200 a 700 metrů |
| Památky | od 350 metrů a znovu od 1 kilometru |
| Mosty | od 450 metrů bez podrobného zábradlí |
| Vozy MHD | od 140 metrů |

S vyšším dohledem se hranice posouvají dál, s nižším blíž. Co která úroveň mění, ukazuje stránka [Úrovně grafiky](../prehledy/grafika.md).

## Terén

Výšky pocházejí z výškopisu ČÚZK a jsou uložené po 10 metrech. Kolem tebe je síť nejhustší a každý další prstenec má dvakrát větší krok. Když se pohybuješ, prstence se posouvají s tebou.

Za hranicí podrobné oblasti navazuje hrubší krajina ze satelitních dat. Načte se, až když je potřeba: při pohledu z výšky, v letadle nebo mimo město.

## Vltava

Řeka nemá všude stejnou hladinu, protože ji dělí jezy. Simulace má pět úseků a každý leží ve vlastní výšce, kterou jsme změřili z výškopisu.

| Úsek | Hladina |
|---|---|
| nad Šítkovským jezem | 187,55 m n. m. |
| mezi Šítkovským a Staroměstským jezem | 186,25 m n. m. |
| mezi Staroměstským a Helmovským jezem | 185,10 m n. m. |
| mezi Helmovským jezem a Trojou | 180,70 m n. m. |
| pod jezem v Troji | 175,65 m n. m. |

Hladina se během roku nemění. Pod Trojou je řeka zjednodušená na jednu výšku, takže schod na trojském jezu je vyšší než ve skutečnosti.

## Co z toho plyne

- Při rychlém letu se podrobnosti pod tebou doplňují postupně.
- Když se obraz seká, zkus nejdřív kratší dohled. Ubude tím domů i stromů v dálce.
- Tvar města je tak dobrý jako data, ze kterých vznikl. Kde jsou odhady, popisuje [Co je přesné a co zjednodušené](presnost.md).
