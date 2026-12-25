---
titulek: Čas, počasí a roční období
popis: Proč je v simulaci stejně hodin jako v Praze, odkud se bere počasí a co se stane bez připojení.
druh: vysvětlení
adresa: cas-a-pocasi
overeno: 2026-12-23
---

# Čas, počasí a roční období

Když je v Praze večer a prší, prší večer i v simulaci. Hodiny, počasí, obloha i stromy se řídí skutečným dnem.

## Hodiny

Simulace ukazuje pražský čas, i když ji spustíš z jiné části světa. Letní a zimní čas se mění sám. Když počítač uspíš a vrátíš se později, hodiny se srovnají.

Čas běží i po zavření stránky. Jízdenka na 30 minut tedy vyprší za půl hodiny, ať máš simulaci otevřenou, nebo ne.

Vlastní datum a hodinu nastavíš jen v režimu Božský režim.

## Slunce a Měsíc

Poloha Slunce se počítá pro Prahu a daný den, takže sedí východ i západ, délka dne a směr stínů. Měsíc má správnou fázi a místo na obloze. V noci s ním můžeš počítat jako se zdrojem světla: za úplňku je venku světleji.

## Skutečné počasí

Počasí pochází ze služby [Open-Meteo](https://open-meteo.com/). Simulace se ptá na střed Prahy a výsledek používá pro celé město. Prší tedy buď všude, nebo nikde.

- Obnovuje se po 15 minutách, po chybě už po 5.
- Mezi dvěma údaji se obloha, vítr i déšť mění plynule.
- Ulice po začátku deště mokne postupně a potom schne podle teploty, větru a slunce. Sníh taje.
- V úrovni Ultra po tobě ve sněhu i v blátě zůstanou stopy. Zasype je husté sněžení, v blátě je smyje déšť.

### Bez připojení

Poslední údaje zůstávají v prohlížeči a použijí se, dokud nejsou starší než 6 hodin. Potom počasí vzniká losem podle toho, jak v Praze v daném měsíci obvykle bývá. Vychází z dlouhodobých průměrů ČHMÚ za roky 1991–2020. Leden proto bude nejspíš chladný a červenec teplý, ale se skutečným dnem se shodovat nemusí.

Tento způsob si můžeš zvolit i natrvalo: **Nastavení → Počasí → Podle klimatu**. Co se při dotazu na počasí odesílá, popisuje [Soukromí](soukromi.md#kam-se-simulace-pripojuje).

## Roční období

Listnaté stromy a keře se během roku mění po druzích: kdy raší, kvetou, žloutnou a opadají. Lípa se například olistí na přelomu dubna a května a opadá od konce října. Jírovec žloutne už v září. Sousední stromy se liší o několik dní, aby alej nezměnila barvu najednou.

Data jsou průměrná. Skutečné jaro nebo podzim může přijít o týden či dva jindy a simulace to nepozná.

Podle období a teploty se mění i oblečení lidí, provoz zahrádek a sezóna přívozů.
