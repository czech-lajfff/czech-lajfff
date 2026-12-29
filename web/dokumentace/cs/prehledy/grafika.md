---
titulek: Úrovně grafiky
popis: Co mění jednotlivé úrovně kvality, která se zvolí sama a na jaký počítač se hodí.
druh: přehled
adresa: grafika
overeno: 2026-12-28
---

# Úrovně grafiky

Kvalitu změníš v **Esc → Nastavení → Grafika**. Vybíráš ze čtyř náhledů stejného místa. Změna se projeví hned, bez obnovení stránky.

Srovnání grafiky



## Která je pro tebe

| Úroveň | Pro jaký počítač |
|---|---|
| Nízká | starší nebo slabý počítač, telefon a tablet |
| Střední | běžný notebook s grafikou v procesoru |
| Vysoká | počítač se samostatnou grafickou kartou |
| Ultra | výkonná samostatná grafická karta |

Střední úroveň ladíme tak, aby na grafice Intel UHD 630 v rozlišení 1280 × 720 dosahovala 60 snímků za sekundu. Na větším displeji potřebuješ silnější grafiku. Přesné nejnižší nároky zatím nemáme změřené, stejně jako nároky úrovně Ultra.

## Co úrovně nastavují

<!-- tabulka:kvalita -->
| Položka | Nízká | Střední | Vysoká | Ultra |
| --- | --- | --- | --- | --- |
| Stíny | ne | ano | ano | ano |
| Rozlišení stínů | – | 1024 × 1024 | 2048 × 2048 | 4096 × 4096 |
| Detail střech | Nízký | Střední | Vysoký | Vysoký |
| Rozlišení (max. pixel ratio) | 1× | 1× | 1,5× | 1,5× |
| Dohled | 1,0 km | 1,4 km | 1,8 km | 2,2 km |
| Hustota stromů | 40 % | 75 % | 100 % | 100 % |
| Hustota chodců | 35 % | 70 % | 100 % | 100 % |
| Efekty Ultra | ne | ne | ne | ano |
<!-- /tabulka -->

- **Rozlišení (max. pixel ratio)** je horní mez. Hodnota nad 1× se projeví jen na displejích s jemnějším obrazem, například na Macu nebo telefonu.
- **Dohled** říká, jak daleko se kreslí budovy ve větším detailu. Podle něj se řídí i stromy a drobnosti v ulicích.
- **Detail střech** přepíná mezi přesnými střechami z městského 3D modelu a jednoduššími z mapy.

## Co přidává Ultra

Ultra kromě vyšších čísel stáhne i podrobnější podklady: památky, auta a vozy MHD, stromy, hladinu Vltavy, postavy, vybavení ulic a některé interiéry. Přidá jemnější stíny, odlesky, záři světel a za sněžení husté vločky. Než se vše stáhne, vidíš běžnou podobu města.

- **Lidé** mají různé tváře, někteří nosí brýle nebo vousy.
- **Ve sněhu a v blátě** zůstávají stopy bot, kol a psích tlapek. Hlavní ulice vyjezdí auta až na asfalt, boční zůstanou bílé. Na mostech stopy zatím nejsou.
- **Metro** projíždí tmavým tunelem, ve skle se odráží vagon a v každém vlaku sedí jiní lidé.

Podrobný vzhled vypneš a zapneš i samostatně položkou **Efekty Ultra**.

## Režim Auto (30 FPS) a Automatické rozlišení

- **Auto (30 FPS):** Snaží se držet aspoň 30 snímků za sekundu: když nestíhá, ubírá detaily, a když má rezervu, vrací je. Zvolená úroveň se tím nemění. Na slabším zařízení použije úspornější základ bez nejnáročnějších prvků Ultra. Zapneš ho v nastavení i v panelu **Výkon a kvalita** (**L** nebo číslo FPS u hodin).
- **Automatické rozlišení:** Když grafika nestíhá cílové tempo, rozlišení může dočasně klesnout až na 60 %. Neplatí při zapnutém režimu Auto (30 FPS), který si rozlišení řídí sám.

## Jak se úroveň doporučuje a volí

Při prvním spuštění si vybereš mezi **Výkon** (zapne **Auto (30 FPS)** nad doporučenou úrovní, nejvýš Vysoká), **Vysoká** a **Ultra**, nebo můžeš zkusit průlet tlačítkem **Vyzkoušet (30 s)**. Dokud nevybereš, je předvolený **Výkon**.

Doporučená úroveň se odhadne podle toho, co o tvém počítači prohlížeč prozradí. Pravidla platí odshora, první splněné rozhodne:

| Co prohlížeč hlásí | Zvolená úroveň |
|---|---|
| kreslení procesorem místo grafické karty | Nízká |
| dotykové zařízení nebo mobilní grafický čip | Nízká |
| nejvýš 2 GB paměti nebo 2 jádra procesoru | Nízká |
| rozpoznaná výkonná karta; pokud prohlížeč hlásí i paměť a jádra, nejméně 8 GB a 6 jader | Ultra |
| Safari na Macu, jiná grafika Intel nebo Radeon v procesoru | Střední |
| nejvýš 4 GB paměti | Střední |
| cokoli jiného | Vysoká |

Za výkonnou se považuje například GeForce RTX, GeForce GTX 1660, Radeon RX 6600 nebo Intel Arc A750.

Odhad se může splést, proto ho klidně změň:

- **Firefox** název karty zaokrouhluje, takže Ultra sám nezvolí.
- **Safari na Macu** neprozradí, jaký čip v počítači je. Každý Mac proto dostane úroveň Střední, i když zvládne víc.

Úroveň vybraná pro tvůj počítač má u náhledu poznámku **Doporučeno pro toto zařízení**. Zvolenou úroveň simulace běžně sama nemění: při opakovaném zpomalení nabídne nižší, a pokud předchozí spuštění spadlo nebo přišlo o grafiku, může příště přejít na nižší úroveň a nabídnout návrat.

## Vlastní nastavení

Jednotlivé položky jsou pod tlačítkem **Podrobné nastavení grafiky**. Když některou změníš, žádný náhled už nebude vybraný a nastavení se označí jako vlastní. Zpátky se vrátíš výběrem některé úrovně nebo tlačítkem **Výchozí hodnoty**, které ale vrátí i ostatní nastavení. Jazyk a vzhled postavy zůstanou.

Když potřebuješ ulevit slabší grafice, zkoušej postupně:

1. vypnout **Stíny**,
2. snížit **Rozlišení (max. pixel ratio)**, i pod 1×,
3. zkrátit **Dohled**.
