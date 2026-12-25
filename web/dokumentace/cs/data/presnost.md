---
titulek: Co je přesné a co zjednodušené
popis: Čemu v simulaci můžeš věřit, co je odhad a co zatím chybí.
druh: vysvětlení
adresa: co-je-presne
overeno: 2026-12-23
---

# Co je přesné a co zjednodušené

Simulace vychází ze skutečných dat, ale není to mapa ani navigace pro skutečnou cestu. Někde data odpovídají skutečnosti, jinde doplňujeme odhad. Tady je poctivý přehled.

## Kolik Prahy je hotovo

Podrobně je zpracovaná oblast kolem centra, od Troje po Dvorecký most. Je to asi 26 % plochy Prahy. Okolí je zjednodušené a slouží hlavně pro výhled a let.

## Přehled podle oblastí

| Oblast | Co odpovídá podkladům | Co je zjednodušené nebo odhad |
|---|---|---|
| Ulice a domy | poloha a půdorys z OpenStreetMap | výška, pokud v mapě chybí; vzhled fasád, oken a dveří |
| Střechy | tvar z dat IPR Praha v částech města; v nízké úrovni grafiky jen v tvém okolí | ostatní střechy podle mapy a odhadu |
| Historické památky | vlastní modely na skutečném místě | drobné detaily a sochy bývají obecné |
| Moderní chráněné stavby a sochy | poloha a obrys budovy z mapy | podoba je záměrně jen obecná, kvůli autorským právům |
| Obchody a podniky | poloha a druh z mapy | skutečné názvy a značky neukazujeme |
| Terén | výškopis ČÚZK na síti po 10 metrech | jemnější nerovnosti; silnice a nábřeží jsou upravené |
| MHD | trasy, zastávky a provozní doby PID uložené k 2. 12. 2026 | intervaly jsou zjednodušené, výluky a zpoždění chybí |
| Auta a semafory | silniční síť, jednosměrky a rychlosti z mapy | množství aut a jejich chování |
| Počasí | aktuální stav pro střed Prahy | je stejné v celém městě; bez připojení se losuje podle klimatu |
| Čas a obloha | pražský čas, poloha Slunce a fáze Měsíce | – |
| Lidé | přibližné složení podle statistik o Praze | počet lidí v ulicích a to, kam jdou |
| Otevírací doby a ceny | ověřené u zveřejněných zdrojů | mohou zestárnout; část programů je smyšlená nebo odhadnutá |

## Proč se domy liší od skutečnosti

OpenStreetMap zná obrys domu a někdy počet pater. Málokdy ale ví, jakou má dům barvu nebo okna. Simulace proto vzhled doplní podle druhu domu, části města a pravidel, která jsme sestavili podle fotografií. Ulice pak působí jako pražská, i když konkrétní dům vypadá jinak.

Vlastní model dostávají jen vybraná místa. U moderních děl by podrobný model mohl zasáhnout do práv autora, proto zůstávají jako obecné budovy.

## Co zatím chybí

- **Tunely:** autem projedeš jen Letenský. Ostatní, například Blanka nebo Strahovský tunel, zatím otevřené nejsou.
- **Interiéry:** dovnitř se dostaneš jen na vybraných místech a sály jsou často zjednodušené.
- **Metro:** mezi stanicemi vidíš krátkou jízdu. V úrovni Ultra mají Hlavní nádraží, Můstek, Muzeum a Florenc halu odpovídajícího typu, obklady a výzdoba jsou ale vlastní. Ostatní stanice mají společnou jednoduchou podobu.

## Když najdeš chybu

Často je příčina přímo v mapě. OpenStreetMap může upravit kdokoli, oprava se ale do simulace dostane až s další přestavbou dat.

Na skutečnou cestu si spojení, otevírací dobu i cenu vždy ověř u provozovatele. Odkud data pocházejí, najdeš v [přehledu zdrojů](zdroje-dat.md).
