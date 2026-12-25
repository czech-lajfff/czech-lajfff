# Strahovský tunel a Mrázovka: vydání v silničním grafu

Obě stavby jsou v distribuovaném `public/data/roads.bin`. Hra je vykresluje jako průjezdné podzemní úrovně: vozidla AI používají stejný graf jako navigace, každá trouba zůstává jednosměrná, kolize a kamera sledují podlahu daného tubusu a minimapa podzemní úseky čárkuje. Nejde o odbočky na Radlickou ani obslužné komunikace.

Historické srovnání prototypu s tehdejším mainem. Pevné pohledy jsou definované v `tests/dev/ring-views.mjs`: z Mozartova mostu k Mrázovce, opačně ke Strahovskému tunelu a z vnitřku Mrázovky. Noc se sněhem používá tentýž skript s `--noc-a-snih`. Aktuální kontrolní snímky před vydáním a po něm jsou uložené mimo repozitář.

## Ověřené skutečnosti a rozsah modelu

- [TSK Praha](https://www.tsk-praha.cz/nase-cinnosti/tunely/) uvádí délku Strahovského tunelu **2 042 m** a Mrázovky **1 300 m**. [Česká tunelářská asociace ITA-AITES](https://www.ita-aites.cz/cz/podzemni_stavby/automobilovy-tunel-strahov.html) popisuje Strahovský tunel jako dvě dvoupruhové trouby, uvádí 2 000 m, sklon 3,2 % a maximální hloubku nivelety pod terénem 88,6 m. Zdroje délky Strahovského tunelu se tedy liší; nepoužíváme je jako délku herního grafu.
- Jízdní osa, směrovost, uzly, pruhy a rychlost vycházejí z původních OSM cest [Strahovského tunelu](https://www.openstreetmap.org/way/4700781), [Mrázovky](https://www.openstreetmap.org/way/792303863) a jejich pokračování v [historickém výřezu OSM](../../tests/fixtures/tunnels/okruh.json). Všechny přidané hlavní úseky zachovávají OSM limit 70 km/h; oddělené směry nepřekrýváme do obousměrné hrany.
- OSM staničení v souboru je délka lomené čáry v lokální projekci, ne stavební délka TSK. Po řetězení cest činí přibližně **1 999 / 1 992 m** pro Strahovský a **1 302 / 1 262 m** pro Mrázovku.
- DMR 5G má u ústí hodnoty povrchu přibližně 94/93 m a 28/27 m (Strahovský), 21/18 m (Mrázovka). Osa i napojení zůstávají na OSM uzlech; modelovaná podlaha přechází do povrchu v ústí. Na Strahově je největší rozdíl DMR − modelová podlaha 88,1/88,6 m. ITA-AITES uvádí 88,6 m jako maximální hloubku nivelety pod terénem, ale povrch a staničení nejsou ztotožněné, proto nejde o zaměření ani přímou kalibraci. DMR je holý terén, nikoli zaměření vozovky. U Mrázovky by spojnice portálů na jižním předpolí vystoupila až zhruba 2 m nad DMR; model proto poklesne přibližně 12 m pod sečnu v bodě asi 260 m od jižního portálu. Jde o výslovně modelovou korekci, nikoli projektovou niveletu.
- OSM portálový uzel zůstává napojením vozovek. Viditelné čelo se modeluje až v prvním úseku, kde DMR dává nad klenbou 0,8 m krytí; mezi ním a OSM uzlem zůstává otevřený, bočně opřený nájezd. Zářez končí u čela; od něj dál se země nekreslí jako otvor. Jde o herní polohu odvozenou z DMR, ne o nové geodetické zaměření. Stejnou modelovanou niveletu používá kolize, AI i mesh a přidání portálových profilů nepřidává uzly ani nemění indexy hran. Mostní zábradlí a povrchová mostovka, které by překrývaly otevřenou část vozovky, filtruje samostatná maska mostních dílů; DMR zářez zůstává úzký a končí u čela, přičemž povrch mimo otevřené předpolí se zachová. Obezdívka, klenba a opěrná křídla sdílejí jeden indexovaný mesh na pojmenovanou stavbu. Uvnitř se nevykreslují povrchová vozidla stejné půdorysné polohy, srážky jsou skryté, vítr a adheze potlačené a zvuk motoru získává krátký dozvuk. Tyto efekty se řídí obecně aktivním tubusem, ne ID konkrétního tunelu.

## Opakovatelná pipeline

Z kořene repozitáře spusťte:

```sh
npm run data:strahov-mrazovka
```

Skript `tools/build-strahov-mrazovka.mjs` offline znovu sestaví kandidáta z OSM výřezu a aktuálního `terrain.bin`, potom do stávajícího `roads.bin` připojí pouze jeho podzemní hrany. Výšky z DMR 5G zapíše odděleně do `roads-levels.json` (CC BY 4.0), do grafu z OSM nepatří. Společný nástroj `tools/patch-tunnels.mjs` ověří přesné ID OSM cest, směrová napojení a souřadnice; všechny původní hrany i uzly ponechá na stejných indexech a nové hrany přidá na konec. Letenský tunel se připojuje dřív samostatným skriptem `tools/patch-letna.mjs`; jeho ústí, výřez a zásyp (`letnaPortal.ts`, `letnaCuts`) zůstávají beze změny a úprava nivelety podle krytí se na něj nevztahuje. Změněný nebo jen částečně přítomný tubus build odmítne. Opakované spuštění nad již vydanými daty je beze změny. Pipeline nic nestahuje.

Výřez `tests/fixtures/tunnels/okruh.json` obsahuje OSM geometrii a její tagy, © přispěvatelé OpenStreetMap, [ODbL 1.0](https://www.openstreetmap.org/copyright). Výškový podklad `public/data/terrain.bin` pochází z ČÚZK DMR 5G, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). TSK a ITA-AITES jsou použity jako zdroje faktických údajů, jejich obsah se nekopíruje do herních dat. Fotografie od smíchovského portálu [Mrázovka od Strahovského tunelu](https://commons.wikimedia.org/wiki/File:Mr%C3%A1zovka_od_Strahovsk%C3%A9ho_tunelu.jpg) je od Li-sunga, 3. 10. 2005, [CC BY 2.5](https://creativecommons.org/licenses/by/2.5/); hra fotografii nepoužívá.

## Herní a výkonová kontrola

`tests/dev/strahov-mrazovka.mjs` kontroluje vydaná data v prohlížeči: všechna čtyři OSM pokračování a jejich jednosměrnost, profil a limit, navigaci/ETA, provoz AI bez prosvítání na povrchu a průjezd hráče v každém tubusu. Ze všech deseti portálů ověřuje i průhled pod horizontem z kamery řidiče před nájezdem a svislý DMR paprsek za posunutým čelem. `tests/dev/tunnel-portal-shots.mjs` vytváří denní/noční záběry zepředu a shora. `tests/dev/ring-views.mjs` poskytuje opakovatelné denní a noční pohledy. Strop je jeden viditelný draw call na tunel, žádný mimo ústí nebo aktivní patro a méně než 8 000 trojúhelníků na stavbu.

Povrchové geometrie, světové dlaždice a výšková data se při vydání nepřegenerovávají. Další kroky #205 (zejména Blanka, Těšnovský tunel a sdílení průřezu s metrem) zůstávají samostatné.

### Kontrola čel v prohlížeči

Skript `tests/dev/tunnel-portal-shots.mjs` snímá každý portál ve dne a
v noci. Pohledy z nájezdu jsou 10, 25 a 50 m před čelem ve výškách
2, 5 a 12 m. Pro opakování jednoho místa se použije
`--only=4700781-konec`. Denní záběr z 25 m ve výšce 2 m ukázal
čelo s římsou a svítidla uvnitř tubusu. Z výšky 12 m zůstal vidět
světlý fragment přes pruh a tmavé úlomky mimo výřez. Proto se
kontrolovaly zvlášť spoje obdélníkových výřezů nad nájezdem.
Po překrytí zmizel na stejném záběru světlý fragment přes pruh.
Na následném denním snímku z výšky 12 m i v pohledu shora
zmizely tmavé trojúhelníky vedle čela `4700781-konec`.
Podélné opěrné zdi drží boky otevřeného nájezdu a nahoře navazují
na DMR. U začátku `4700781` z výšky 5 m a vzdálenosti 10 m
referenční geometrie ukázala 809 pixelů průhledu v místech, kde
nevyříznutý DMR zakrývá oblohu. Po překrytí okrajů a slícování
čela s vnitřním obkladem byl stejný záběr bez průhledu. Strahovský
mesh má 3 578 trojúhelníků a Mrázovka 5 186.

První kontrola ve viewportu 640 × 360 odhalila průhled pod
horizontem v 16 zvýšených záběrech u šesti portálů. Největší
plochy měly 4 422 pixelů u `28273612/1`, 1 431 u `792303863/0`
a 424 u `4700781/1`. Výřez teď sleduje podélný profil
vozovky, zachovává terén pod ní a končí uvnitř obrysu opěrných
stěn. Terén i ostatní povrchové silnice používají stejný výřez,
takže cesty nad otevřeným nájezdem netvoří zavěšené pásy.
Po úpravě prošlo všech 110 pohledů v Chromiu bez průhledu pod
horizontem. Herní kontrola prošla i s AI a hráčem ve všech čtyřech
vydaných tubusech. Rozmístění pouličních lamp počká na tunelový
profil. Dvojice snímků u portálu `863265332/0` ukazuje volný
jízdní pruh po odstranění sloupu v otevřeném zářezu.

Volba `--drive=8111350/0` snímá průjezd měřicí kamerou z výšky
očí 1,65 m každých 5 m při rychlosti 10 m/s. Série má 21 záběrů
od 60 m před čelem do 40 m za ním.

Další fotografický podklad pro jižní portál a navazující vozovku
je [Strahovský tunel, z portálu ke Smíchov Gate](https://commons.wikimedia.org/wiki/File:Strahovsk%C3%BD_tunel%2C_z_port%C3%A1lu_ke_Sm%C3%ADchov_Gate.jpg)
od ŠJů, Wikimedia Commons, CC BY-SA 3.0. Fotografie není součástí herních dat.

### Příčné ulice a severní portál Strahova

Zářez končí před okrajem nejbližší příčné hrany přístupné autům.
Pro šikmou ulici se zastavení odvozuje ze šířky obou pásů v půdorysu.
Niveleta tubusu dosáhne potřebného krytí dřív a nad ní zůstane
souvislý silniční povrch. U Dobříšské jde mimo jiné o průjezd
[OSM 1531494939](https://www.openstreetmap.org/way/1531494939) a větev
[OSM 4272671](https://www.openstreetmap.org/way/4272671). U Letenského
tunelu jde o [Nad Štolou](https://www.openstreetmap.org/way/95623567).
V otevřeném zářezu se vynechají pouliční lampy, dopravní značení,
semafory a statická parkovací místa.
Na smíchovském konci Strahova přestane kolize mostovky přesně
na koncích mostních cest [95598759](https://www.openstreetmap.org/way/95598759)
a [120699288](https://www.openstreetmap.org/way/120699288), kde
navazují stoupající povrchové rampy.

[Operační středisko Malovanka](https://www.openstreetmap.org/way/166374983)
stojí ve svahu nad severním portálem. Podle
[popisu zhotovitele](https://noviny.metrostav.cz/03-2026/metrostav-cz-divize-6)
má tři podlaží pod úrovní horního terénu a jedno nad ním. Hra ho proto staví
od svahu nad portálem a nad nejvyšší terén vystupuje o 4,5 m. Dům není
nad vozovkou zářezu, začíná až za krytím trouby. Výška 1 m v OSM a náhradní
odhad 21,6 m v datech se nepoužívají (`fitMalovankaBuilding`).

`tests/dev/tunnel-surface.mjs` hledá povrchové automobilové hrany
v otevřených zářezech a používá skutečné napojení vozovky k rozjezdu
60 m před každým z deseti čel. Příjezd používá běžnou fyziku vozidla
a ověřuje obrys budov, nájezd do správného tubusu i jeho geometrii.

Kontrola dokončila všech deset příjezdů až 20 m za čelo.
Největší odchylka od zadané osy byla 0,215 m. Chromium na Mese
ověřilo i 110 pohledů a jedenáct výkonových stanovišť.
Strahov má 3 558 a Mrázovka 4 860 trojúhelníků, každý po jednom
materiálu. Vnitřní opěrná křídla mezi pásy Malovanky se u volného
konce svažují k vozovce, takže v nájezdu zbývá jen nízký obrubník.
Příjezd i výjezd jsou pod střediskem průjezdné.
