---
titulek: Jak funguje doprava
popis: Odkud se berou linky MHD, podle čeho jezdí auta a co na semaforech neodpovídá skutečnosti.
druh: vysvětlení
adresa: jak-funguje-doprava
overeno: 2026-12-23
---

# Jak funguje doprava

Tramvaje jezdí po skutečných trasách, auta po skutečných ulicích. Kolik jich potkáš a kdy přesně přijedou, si ale simulace určuje sama. Tady je, kde vede hranice. Moderní tramvaje mají v simulaci jeden obecný model. Jízdní řád určuje trasu a časy, typ skutečného vozu k jednotlivým spojům nepřiřazuje.

## Městská doprava

Linky pocházejí z jízdních řádů Pražské integrované dopravy (PID) pro středu 2. prosince 2026. V podrobné oblasti jich je 233:

| Druh | Počet linek |
|---|---|
| autobusy | 157 |
| tramvaje | 36 |
| vlaky | 30 |
| trolejbusy | 4 |
| metro | 3 |
| přívozy | 2 |
| lanovka | 1 |

### Podle intervalu, ne podle minut

Z jízdního řádu si simulace bere trasu, zastávky, provozní dobu a obvyklý interval. Vozy pak po trase rozmístí tak, aby jich zhruba odpovídal počet. Kvůli výkonu jich je méně než ve skutečnosti, hlavně autobusů.

Proto neplatí, že tramvaj přijede přesně v 8:12 jako na zastávkové tabuli venku. Podle skutečných odjezdů jezdí historická linka 41.

### Noc, svátky a sezóna

- Metro jezdí od 4:40 do 0:24. Na Nový rok 2027 je provoz delší.
- Noční tramvaje jezdí po 30 minutách, v noci na sobotu a na neděli po 20.
- Přívozy mají vlastní sezónu a o svátcích jezdí podle víkendového řádu.
- Výluky, zpoždění ani změny po 2. prosinci v simulaci nejsou.

Jak nastoupit a co stojí jízdenka, popisuje [Jak jet MHD](../postupy/mhd.md).

## Auta

Silniční síť je z OpenStreetMap, včetně jednosměrek, rychlostí a počtu pruhů, pokud je mapa zná. Auta samotná skutečným vozům neodpovídají.

Objevují se 70 až 360 metrů od tebe a mizí za 430 metry. Najednou jich jezdí nejvýš 18, 32 nebo 44 podle úrovně grafiky. V noci je dál vidět provoz jen jako světla.

### Kolik jich jezdí

| Kdy | Provoz proti špičce |
|---|---|
| kolem 7:30 a 16:30 | nejsilnější |
| v poledne | asi 70 % |
| hluboko v noci | asi 12 % |

Za deště je aut víc, za sněhu a mlhy méně. Jsou to naše odhady, ne sčítání dopravy.

### Jak řidiči jezdí

Každý řidič sleduje auto před sebou a drží odstup podle rychlosti. Dává přednost na křižovatkách, řadí se do pruhů, pouští chodce a uvolňuje cestu záchranářům se zapnutým majákem a sirénou. Do křižovatky se semafory vjede, jen když z ní může zase vyjet.

Překážku na silnici, například místo zásahu, auta objedou. Když je ulice zavřená, otočí se nebo jedou jinudy. Občas se přesto zaseknou nebo se vozy prolnou, hlavně v centru.

## Semafory

Poloha semaforů je z mapy. Jejich časování ale veřejně dostupné nemáme, proto všechny křižovatky používají stejný jednoduchý plán: 17 sekund zelená, 3 sekundy žlutá a 2 sekundy červená pro všechny. Potom se směry vystřídají. Celý cyklus trvá 44 sekund.

Tramvaje se řídí stejným plánem jako auta v jejich směru. Vlastní pražské návěsti s předností v něm nejsou. Dokud tramvaj křižovatku neopustí, auta z příčného směru počkají.

Značky, lampy a další vybavení ulic umisťujeme tak, aby nestály v průjezdu tramvaje. Kde by překážely, posunuli jsme je na kraj nebo vynechali, takže jejich místo nemusí přesně odpovídat skutečnosti.

## Co z toho plyne

Podle simulace poznáš, kudy linka vede a kde staví. Neplánuj podle ní ale skutečnou cestu ani dobu jízdy autem. Další zjednodušení shrnuje [Co je přesné a co zjednodušené](presnost.md).
