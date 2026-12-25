# Štefánikův most · jedna niveleta pro horní úroveň

Část #550, navazuje na zaměření #587. Stav k 12. 12. 2026, výchozí hra `098d095e`.

**Zatím nezapojeno.** Jeden kandidát IPR `1000523`, žádný nově převzatý objekt. V inventuře most dál zbývá. [Modul](../src/world/stefanikProfile.ts) nemá závislost na souborech IPR3. V dočasné kopii obě auta překonala obě čela, prošli pěší, projely tramvaje včetně odbočení, auta dole a člun. **Samotná změna výšky v Bridges ale nestačí**: v severní křižovatce musí stejnou výšku číst také trolej nad pokračováním kolejí bez příznaku mostu. Zbývá i kresba předmostí a ověření konstrukce.

## Co je změřeno a co navrženo

Souřadnice jako v #587: s od (427,7; −611,3) směrem k (390; −859,8), u kladné na východ, vše v metrech. Kóty jsou Bpv, až výsledek pro hru je relativní k `terrain.waterLevelAsl` (185,10 m). Návrh neodvozuje výšku pojezdu od hladiny ani od horní obálky pláště IPR.

| s | DI západ / východ | DI kolej západ / východ | Návrh společné výšky |
|---:|---|---|---:|
| 0 | 192,34 / 192,52 | 192,46 / 192,47 | 192,45 |
| 47 | 193,54 / 193,67 | 193,74 / 193,75 | 193,65 |
| 76 | 194,28 / 194,26 | 194,41 / 194,40 | 194,35 |
| 143 | 195,32 / 195,31 | 195,42 / 195,42 | 195,35 |
| 210 | 196,09 / 196,07 | 196,18 / 196,18 | 196,10 |
| 244 | 196,45 / 196,45 | 196,58 / 196,58 | 196,50 |
| 252 | 196,52 / 196,57 | — | 196,55 |
| 268 | 196,53 / 196,65 | — | 196,65 |
| 278 | 197,15 / 196,68 | — | 196,91 |

- **Kontrola chodníků, ne výška chůze z měření.** Hrany dopravních ploch ZPS `100021910743` (s 47,12; u −8,93; 193,58), `100021954287` (147,49; +9,44; 195,32) a `100021916830` (260,5; −15; 196,70) jsou blízko kótám návrhu. Neurčují přesně korunu obrubníku. Jedna rovina pro chodce, kola aut a koleje je herní kompromis; nepřidávat do ní znovu 0,15 m z obecného profilu.
- **Nejisté větvení.** Vybrané osy kolejí končí v s 244,75 a 246,44. Pomlčka neznamená nulovou výšku. V s 278 se silniční osy liší o 47 cm. Pokračování do křižovatky a boční odbočky jsou návrh, nikoli zaměřený tvar výhybek. Dolní DI `1000414312476` má uprostřed přibližně 191,1 m, o patro níže; do horního průměru nepatří. Dolní DMR se neopravuje.
- **Návrhové parametry.** `stefanikPlan.knots` jsou ručně zvolené kompromisy mezi osami, mezi nimi lineární interpolace (do 2,6 % před přimícháním terénu). Půlšířka 12,5 m pokrývá chodníky, v s 244–260 se rozšíří na 20 m. Boční ramena mají s ≥ 260 a r = s − 0,14u ≥ 262, aby nesledovala spodní nábřeží. Nejde o půdorys stavby. Krátká východní podesta ke schodišti u s 248 mimo společný pás a schody samy vyžadují zvláštní řešení.
- **Přechody na terén jsou pouze návrh.** Váha profilu stoupá v s −24 až −8 a klesá v r 280–284 i při |u| 22–90 (součin hladkých přechodů 3t² − 2t³). Na koncích zbývá původní terén, za hranicí vrací modul `null`. Neplatí to pro hranu nad podjezdem, tam deska musí zůstat nahoře. Sklon na styku už řídí také DMR: poslední metry k Letenskému tunelu mají i přes 30 %, **nejde o věrný portál**. Za profilem nelze dál prohlašovat shodu s DI. U východní krajní koleje `30079447` v bočním přechodu může terén přečnívat asi o 5 cm.

### Kontrola odchylek

JVF: pro uvedená `atr:ID` vybrat trojice z `gml:posList`, EPSG:5514 → [místní souřadnice](../tools/ipr-3d/projection.mjs) → `stefanikAxis.station/lateral`. V pomocném výpočtu zaokrouhlení s, u na cm. Každý celý metr s mezi uvedenými mezemi včetně protnout s příslušnou lomenou čárou, lineárně interpolovat u a Bpv mezi sousedními vrcholy. Ve **stejném XY** měřit absolutní rozdíl proti `(bridges.deckAt(x,z) ?? terrain.heightAt(x,z)) + terrain.waterLevelAsl`. A = původní hra, B = zkušební zapojení. Výběr navazuje na přímé směry, nikoli na všechna ramena. Nejde o nezávislou validaci — tytéž osy sloužily k návrhu.

| Osa DI, od jihu | s | n | A průměr / max. (m) | B průměr / max. (m) |
|---|---:|---:|---:|---:|
| Západ `1000414275319 / 1000414274760` | −24–252 | 277 | 3,239 / 7,189 | 0,059 / 0,113 |
| Východ `1000414275181 / 1000414274983` | −24–252 | 277 | 2,733 / 6,948 | 0,056 / 0,126 |
| Kolej `1000428539325` | −24–244 | 269 | 2,866 / 4,825 | 0,075 / 0,172 |
| Kolej `1000428539965 / 1000428539485` | −24–246 | 271 | 2,770 / 4,953 | 0,076 / 0,191 |
| Západ `1000414312070 / 1000414311245 / 1000414310886` | 253–278 | 26 | 4,755 / 7,040 | 0,098 / 0,236 |
| Východ `1000414274983` | 253–254 | 2 | 6,887 / 6,907 | 0,019 / 0,021 |
| Východ `1000414312480 / 1000414311842` | 255–279 | 25 | 5,164 / 6,826 | 0,079 / 0,238 |
| Styk s DMR, západ `1000414311174` | 279–284 | 6 | 0,906 / 1,776 | 0,289 / 0,488 |
| Styk s DMR, východ `1000414310962` | 280–284 | 5 | 1,029 / 1,591 | 0,298 / 0,481 |

[Prohlížečový test](../tests/dev/stefanik-profile.mjs) bez stažených archivů má menší sadu 20 kontrol do s 278: maximum 7,187 → 0,240 m. Pro s −28 až 286, krok 0,25 m, bez nápovědy patra, jsou největší změny povrchu v u = −10 / −6 / −1,5 / +1,5 / +6 / +10 m na A **2,247 / 4,889 / 1,261 / 1,120 / 2,158 / 2,152 m**, na B **0,083 / 0,076 / 0,077 / 0,079 / 0,080 / 0,080 m**. Maximum B je už na přechodu k terénu, ne uprostřed mostu.

## Jízdy a chůze

Chromium 141.0.7390.37 a Firefox 142.0.1 postupně, Xvfb a Mesa llvmpipe, 1280 × 720, medium, 15. 6. 2026 ve 13 h, jasno. Po načtení okolí v jednom volání stránky po 0,05 s, virtuální plyn do 8 m/s, řízení podle bodu 4 m před vozidlem, bez větru a s plnou přilnavostí. `VehicleManager.drive`, `Player.update` a `Transit.update` řeší skutečný pohyb. Nejde o živý provoz; auto se po startu neposouvá ani neotáčí ručně. Testované stopy jsou aproximace os, ne navigace křižovatkou. Čísla jsou maxima za krok v metrech, u nedokončených tras pouze do zastavení nebo pádu.

| Trasa | A | B |
|---|---|---|
| Auto na sever s −28 → 286 | Stojí po 296,51 m, povrch 2,161 | Dojelo, povrch i auto 0,133 |
| Auto na jih s 286 → −28 | Pod deskou, nedojelo, povrch 1,220 | Dojelo, povrch i auto 0,097 |
| Zvlášť jižní sjezd s 70 → −28 | Povrch 4,864, auto 3,075 | Povrch 0,019, auto 0,019 |
| Pěšky západ na jih / východ na sever | Západ nedokončen, povrch 5,749 / 2,148 | Oba přes obě čela, povrch 0,040 / 0,038 |
| Dolní silnice s ≈ 29 / 260, napříč | Jih 0,011, sever přeskakuje na desku, 0,704 | Oba průjezdy dole, povrch 0,011 / 0,023 |
| Tramvaje 6 a 15, oba směry | Největší krok v ose GTFS 1,546, model 1,546 | Čtyři průjezdy, osa 0,077, model 0,082 |

Tramvaje jedou od 190 m před průmětem středu mostu do 190 m za něj plus délka soupravy. Sledujeme vedoucí díl. Při pouhé náhradě `deckAt` výška na trase GTFS souhlasí, ale `TramOverhead.align` přitahuje model k původní troleji: krok až 1,551 m. I při stavbě nové desky před načtením trolejí zůstával na odbočkách skok kolem 1,5 m, protože koleje bez `bridge` používaly DMR. Po zahrnutí horních pokračování v B se model po přitažení lišil od povrchu v jeho vlastním XY nejvýše o 0,059 m.

**Člun.** Přibližná osa DI `1000284630593` (2D, průchod s ≈ 147,85), oba směry u ±20 m, průjezd 39,63 / 39,81 m. Nezávisle 161 svislic po 0,25 m, nejnižší zásah do plné geometrie včetně původních pilířů nad místní hladinou: A 5,25 m (95 zásahů), B 8,91 m (101). Boční rezerva k nejbližší kolizní hraně po odečtu 1,8 m zůstává **jen 0,10 m na vzorkované ose**, nikoli garantovaná šířka kanálu. Jde o kontrolu hry; pohyb člunu sám světlou výšku netestuje. B má rovnou spodní plochu ve vzdálenosti 1,4 m od pojezdu, nikoli klenby IPR.

## Zkušební zapojení a doporučený postup

1. **Jednou v konstruktoru Bridges** vytvořit `const profile = stefanikProfile(terrain)`. Pro zápis vrcholů desky i dotaz `deckAt` použít `profile.deckAt(x,z)`. Při `null` pokračovat běžným hledáním. Přes `stefanikAxis.point(s,u)` vytvořit příčné řady na zlomech `stefanikPlan.knots`, při rozšíření a na obou přechodech. Severní okraj je šikmý: s = 284 + 0,14u, nikoli pevný konec v posledním uzlu silnice. Na přechodech vzorkovat hustěji a před nasazením ověřit i chybu mezi trojúhelníky a výpočtem.
2. **Bez dvojí desky.** V okně mostu vybrat oba pojmenované směry, souběžné chodníky, průchody a koleje podle seznamu #587, včetně tramvajových větví `475364624–475364627`. Zachovat průběh OSM a `named`, ale neposílat tyto úseky znovu do `addSeg` s půlkruhovými přesahy, `segmentBox` ani vnitřních parapetů. Pásy asfaltu a kolejnic výškově vzorkovat podle společné plochy, přidat jen vykreslovací odstupy. V pokusu se deska i plochý spodek přidaly do stávající dávky; obecné pilíře zůstaly v původním XY se zvednutým vrškem a stejným obrysem kolize. **Nemíchat** s patkami ZPS, uzávěry nebo nejistými klenbami IPR. Např. v s 210 by mezi DI a klenbou zůstalo jen přibližně 0,53 m.
3. **Zachovat spodní patro.** Neměnit `terrain.heightAt`, vodu ani mez +1,2 m v `Collision.groundAt`. Trasa dole vstupuje z prostoru mimo horní půdorys a nese si předchozí y. Výchozí +∞ při kontrole křížení pod deskou naopak vybere horní patro. V řezech s = 28,7 − 0,115u a 259,8 + 0,11u od u −12 do +12 po 0,25 m vychází nejnižší zásah do geometrie vůči hernímu terénu na A −0,02 / −1,07 m (96 / 97 zásahů z 97, některé části zasahují do terénu), na B +4,29 / +5,22 m (oba řezy 97 z 97). To není certifikovaná světlost.
4. **Navazující tratě.** V pokusu také `TramOverhead.height` použila tutéž horní plochu před rozlišením podle `bridge`. Pro integraci omezit na potvrzené horní větve včetně pat příslušných sloupů. Vykreslení silnic a pásů kolejí bez `bridge` ve workeru musí následovat stejný výběr patra, nikoliv přemístit přes horní desku spodní OSM `141493831` a `106516483`. To ještě hotové není. Zkontrolovat výšku provozu, značení, lamp i přechodů mezi dlaždicemi, okraje náspu a schodiště.
5. **Výpadek.** Prototyp nepotřebuje žádné nové HTTP požadavky. Test vrací 503 na všechny žádosti o `ipr-3d/`, ověřuje, že skutečně nastaly, a požaduje stejný číselný výsledek jízd i řezů jako s dostupnými soubory. V obou prohlížečích shoda. Jde o výpadek dnešního doplňku (včetně Hlávkova mostu), ne o načtení nebo ztrátu hypotetické dlaždice Štefánikova mostu.

## Obraz a rozpočet pokusu

Čtyři stejné kamery A/B v obou prohlížečích, pevné oko (x, y, z) → směr na (x, z), sklon v radiánech podle [shootViews](../tests/dev/lib/fixed-views.mjs). Stejné nastavení jako u jízd. Čísla jsou volání / tisíce trojúhelníků hlavního průchodu, včetně pohyblivých objektů.

| Pohled | Kamera | Chromium A → B | Firefox A → B |
|---|---|---|---|
| Jih | (432; 9,3; −604) → (400; −795), 0,03 | 56/209 → 57/211 | 70/212 → 68/211 |
| Sever | (384; 16,3; −901) → (409; −750), 0,15 | 54/319 → 54/319 | 66/315 → 67/317 |
| Řeka | (311; 4,5; −753) → (416; −742), 0,02 | 52/235 → 52/236 | 65/235 → 63/236 |
| Podjezd | (357; 6,6; −863) → (425; −874), 0,01 | 56/221 → 55/221 | 64/221 → 60/220 |

Na B zmizely vnitřní parapety, nad řekou je vyšší průhled a severní podjezd odděluje obě patra. **Obraz ještě není přijatelný:** světlá plocha na čelech překrývá pokračování asfaltu i kolejového pásu a část značek, zespodu chybějí dokončené okraje a původní podpěry jsou stále příliš husté.

[draw-breakdown](../tests/dev/draw-breakdown.mjs) s dočasnou pevnou kamerou (406; 13; −750) → (390; 10; −855), `--fixed --date=2026-06-15 --hour=13`: hlavní průchod Chromium 38/181 678 → 39/183 204, Firefox 38/181 556 → 39/183 178. V obou případech jedno volání navíc patří hráči, který se s deskou dostal do záběru. Samotné mosty 1/8,0 tis. → 1/8,8 tis., ve stínu 1/2,7 tis. → 1/3,5 tis. Celkem ve stínu 8 volání v obou verzích. Zkouška nezměnila velikost herních dlaždic. V tomto PR se modul do hry neimportuje. Doba snímku na UHD 630 neměřena.

[budget.mjs](../tests/e2e/budget.mjs) na B podle pravidel výchozí revize: **11/11 v obou prohlížečích**, bez chyb v konzoli. Samostatná maxima přes všechny body (ne nutně stejný snímek):

| Prohlížeč | Hlavní volání | Trojúhelníky | Stínová volání | Stínové trojúhelníky |
|---|---:|---:|---:|---:|
| Chromium | 78 | 376 104 | 25 | 94 095 |
| Firefox | 119 | 373 003 | 41 | 95 157 |

## Reprodukce

Z kořene projektu s nainstalovanými závislostmi, pro prohlížeče proti vývojovému serveru (případně nastavit `GAME_URL`):

```sh
npx vitest run tests/unit/stefanikProfile.test.ts tests/unit/ipr-stefanik.test.mjs
npm run verify
for engine in chromium firefox; do
  PW_GL=mesa PW_BROWSER=$engine xvfb-run -a -s '-screen 0 1400x900x24' node tests/dev/stefanik-profile.mjs || exit 1
done
```

Výchozí běh změří skutečnou hru, pak v oddělených stránkách dosadí do instance mostů jen výškový dotaz (s IPR a bez něj). Nezasahuje do kódu na disku. Geometrie, stěny a dříve sestavená trolej jsou v tomto režimu původní; `meshGap` a `meshStep` jsou diagnostika, nikoli důkaz opravy. Průjezdy a výšky na trase se kontrolují už zde. V dočasné kopii B stejný skript s **`--integrace`** nic nepřepisuje a vyžaduje navíc i plynulý model pod trolejí a prostor pod novou geometrií. Tento přepínač na dnešním main nemá projít.

## Vstupy

[Veřejný výdej IS DMVS ČÚZK](https://dmvs.cuzk.gov.cz/portal/vydej-dat/verejne-datove-sady), DTM hl. m. Prahy, stavová data 30. 11. 2026, kontrola 12. 12. 2026. **Datový podklad © IPR Praha.** [Poskytování pražských dat](https://portal.dtm-praha-sck.cz/poskytovani-dat/zpusoby-poskytovani-prazskych-dat-dtm), [obecné podmínky otevřených dat](https://geoportalpraha.cz/data-a-sluzby/otevrena-data) [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Samostatná doložka konkrétních výdejů nepotvrzena, stejně jako v [metodice](IPR-3D-IMPORT.md#část-c--hlávkův-most). Jen jednotlivé kontrolní kóty a vlastní návrh; žádné výdejní archivy ani vektorové vrstvy v repozitáři. Při jiném otisku kontrolu opakovat.

SHA-256 `VS_CZ010_MOMC_<kód>_20261130_<obsah>.jvf.zip`:

| MČ | Obsah | Otisk |
|---|---|---|
| 500054 | DI | `d175c825932993ecde46edc779b932cd7449ab3450eb63b1342681c290a9b4e5` |
| 500054 | ZPS_KR | `ea81e0309972c40cc835c5d9e531267ef94fb3b3e21449fce4db994a23f7e776` |
| 500186 | DI | `2e96ab691ea79115b1c1a2e470333c05f425e29d7296d2d796c04adb4e01e01d` |
| 500186 | ZPS_KR | `0efddf31cda528ce8763e7d87a66972baab0fc196fedc7daa1f3383d99027d1d` |

[Herní zdroje a licence](../public/data/LICENSE-DATA.md): `world/base.bin`, `terrain.bin`, `river.json` mají shodné SHA-256 jako v #587, odtud je i srovnání s pláštěm IPR (Mosty 3D, revize 10. 3. 2020, CC BY 4.0, datový podklad © IPR Praha). OSM © přispěvatelé OpenStreetMap, 1. 12. 2026, ODbL 1.0; `world/t_0_-2.bin` `af34d316389be6933ff496fcfbb510ac0ab1c55c15cbf86ff8440e6cf55942c5`. DMR 5G © ČÚZK, CC BY 4.0. PID GTFS © ROPID / Pražská integrovaná doprava, den služby 2. 12. 2026, CC BY 4.0; `transit.json` `4828d3d425dac0c16a12fb0106c6b765df3a24cf986c4af0c86def5cbc95ba05`.
