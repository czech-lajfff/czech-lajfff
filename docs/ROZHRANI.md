# Rozhraní hry

Jednotný styl všech obrazovek (#1348): HUD, mapa, telefon, nabídky, dialogy a načítání.

## Zvolený směr

Nad skutečným snímkem hry vznikly tři směry, každý ve dne i v noci:

| Směr | Proč ano | Proč ne |
|---|---|---|
| A – smaltové tabulky | nejvíc připomíná pražské ulice | mnoho sytých neprůhledných ploch, které se ve dne perou se scénou |
| B – staropražský tisk | osobitý | velké světlé plochy v noci svítí a působí historicky, hra je ze současnosti |
| **C – klidné město** | čitelný ve dne, v noci nesvítí, scéna zůstává hlavní | |

Směr C používá tmavé inkoustové plochy, papírově bílý text a jediné zvýraznění v barvě pouličních lamp. Smaltová červeň zbyla jen na uliční tabulce, protože tam v Praze opravdu je. Písmo Signika (OFL) vzniklo pro orientační systémy, je čitelné v malé velikosti a má celou českou diakritiku.

## Pravidla

- Barvy, zaoblení, stíny a trvání přechodů jsou jen v `src/ui/theme.css`. Nová obrazovka bere proměnné odtud a barvu natvrdo nepíše.
- `rem` roste s oknem (1280×720 = 16 px, 1920×1080 = 20 px) a s volbou Větší písmo; velikosti proto piš v `rem`.
- Na plochách není rozmazané pozadí (`backdrop-filter`), stálo by čas každého snímku.
- Ikony kreslí `src/ui/icons.ts` jako SVG v barvě textu. Emoji v textech a datech zůstávají; při zobrazení je `setIconText` a `iconizeDom` nahradí ikonou, aby hra vypadala stejně na všech systémech.
- HUD ukazuje jen to, co je právě potřeba. O viditelnosti rozhoduje čistá logika `src/ui/hudGlance.ts`, `HudContext.ts` ji zavolá čtyřikrát za sekundu. DOM se mění jen při změně hodnoty. Volba „Všechny údaje stále“ vrátí všechno.
- V okně na počítači užším než 700 px má HUD rozložení telefonu na výšku (mapa vpravo nahoře, údaje pod ní) a nápověda kláves se schová; ovládání zůstává v nabídce pauzy. Do 400 px zůstane při hlášce o načítání jen nejnovější oznámení a z údajů peníze, aby nezakryly postavu.
- Ve výzvě E/F drží klávesa se začátkem svého textu. Když se nabídky nevejdou vedle sebe, stojí pod sebou zarovnané vlevo.
- Texty na plochách drží kontrast AA, dotyková tlačítka mají aspoň 44 px a přechody respektují omezený pohyb.

## Snímky a kontroly

`tests/dev/hud-shots.mjs` vyfotí HUD ve všech podobách, ve dne i v noci, česky i anglicky, na počítači i telefonu. Skript běží i proti starší verzi, takže slouží ke srovnání před a po.

Vlevo hra před změnou, vpravo po ní (softwarové vykreslení, střední kvalita). Auto vybírá skript podle provozu, proto se jeho místo liší.

- HUD ve dne, 1280×720
- HUD v noci, 1280×720
- HUD na 1920×1080
- HUD na telefonu

## Číslo FPS a panel „Výkon a kvalita“

- Číslo (`#hud-fps`, `src/ui/FpsMeter.ts`) je tlumený text v ploše hodin, mění se nejvýš dvakrát za sekundu. Kolísání
  značí tečkované, pomalý běh plné podtržení, barva jen doplňuje. S fotoaparátem a ve fotostudiu je skryté, vypíná se
  v nastavení. Automatický prohlížeč ho ukáže jen s `?fps=1`, lidem ho pro natáčení skryje `?fps=0`.
- Panel otevře klepnutí nebo kliknutí na číslo, klávesa L a položka v pauze. Při zamčené myši patří klik obrazu, proto L.
- Panel a výzva `#perf-prompt` nejsou nikdy vidět zároveň.
- Ovladač na velké mapě: na plátně křížek posouvá a A vybírá cíl, LB/RB přibližují, Y přejde na další tlačítko, B zavře. Nativní dialogy se zavírají i na `keydown` Escape, protože B a Start ovladače `cancel` nevyvolají.
- Jedna akce má na dotyku jeden nápis: výstup z auta nese ikona tlačítka F (popisek pro čtečku), žádná druhá výzva „Vystoupit“. Rady k vozidlu (`vehicle-hint`) zmizí hned při vystoupení i přesednutí, v telefonu zůstanou v historii.
- S klávesnicí v okně 600–1100 px stojí přístroje letadla vystředěné ve volném místě vpravo od minimapy, aby ji nezakryly.
- Telefon má pevné zóny (`hud.css`): nahoře stav a tlačítka, vlevo zpráva a navigace, vpravo údaje a mapa, dole jen ovládání. Když je málo místa, ustoupí nejdřív datum, pak proužky a počasí, podrobnosti navigace a nakonec cíl, který na chvíli nahradí oznámení nebo dlouhá nabídka. Trvalá nabídka (vystoupit, zrušit) stojí nad cílem, linka MHD zůstává vidět vždy a pátrání a triky mají na šířku přednost před navigací. Na výšku začínají údaje pod cílem a oznámení pod údaji podle změřené výšky textu.
- Zóny hlídá `tests/dev/inspector-touch.mjs` (80 stavů při chůzi, i pátrání, triky, linka MHD a cíl mimo silnice, s oznámením i bez něj, včetně páčky a okrajů displeje) a `tests/dev/touch-buttons.mjs`.
- Na telefonu na výšku stojí horní tlačítka vpravo vedle hodin; peníze, energie a pátrání jsou pod minimapou.
- V malém okně (do 600 px šířky nebo 500 px výšky) si oznámení hledá volné místo mimo ceduli ulice, minimapu, přístroje a ovládání (`src/ui/touchNotices.ts`). Na dotyku je jedno po druhém, s klávesnicí se delší než dva řádky ukáže samo a celé (text se nezkracuje, podle místa v užším nebo širším pruhu), dvě jen krátká, která se vejdou; kam se celé nevejde, čeká; v letadle do 700 px výšky jedno. Doba zobrazení roste s délkou textu, naléhavá (chyba, pátrání, stav za letu) jdou ve frontě napřed a žádné se neschovává ani neořízne. Překryv měří `tests/dev/notice-overlap.mjs`.
- V letadle na výšku zabírají spodek tlačítka a přístroje: cíl (jen jméno) a údaje stojí vlevo od minimapy a do 700 px výšky se peníze, jízdenka a energie skryjí (tečky pátrání zůstanou). Překryv hlídá `tests/e2e/touch.mjs` na 320 × 568 a 390 × 844.
- Kontroly a snímky: `node tests/dev/fps-meter.mjs <složka> [ovladani,pc,telefon,uzky,sirka,pojistka]`.

## Mapa

- Podklad má jednu barevnou řadu ve dne i v noci. Silnice, zeleň a voda jsou tlumené, cíl, trasa a hráč jsou nejvýraznější.
- `src/ui/mapLabels.ts` vybírá názvy, které se vejdou: uhýbají cíli, hráči i značkám služeb a nikdy se nepřekrývají. Názvy se kreslí až po značkách.
- Na nízké obrazovce telefonu je atribuce zkrácená na OpenStreetMap a odkaz na všechny zdroje.
- Na monitoru 4K potřebuje výřez přes 100 dlaždic. Paměť v `src/ui/MapTiles.ts` se po dobu otevření mapy zvětší a viditelnou dlaždici nikdy nevyhodí, po zavření se zmenší zpět.
- Snímky před a po pořizuje `tests/dev/map-shots.mjs`: den, noc, 1920×1080, telefon.

## Telefon

- Na obrazovce aplikace je jedno plné tlačítko pro další krok, vedlejší kroky jsou odkazové řádky `.phone-links` pod ním.
- Domovská obrazovka ukazuje čas, počasí, peněženku a poslední oznámení. Aplikace jsou rozdělené do skupin, čtyři nejčastější drží v liště dole.
- Na nízké dotykové obrazovce je telefon na šířku a lišta je nahoře. Hodiny HUD i stav načítání se pod ním skryjí. Oznámení je tam jen jedno, aby byla první řada aplikací vidět bez posunu (před a po).
- Otevřená domovská obrazovka přepisuje zůstatek, počasí a oznámení na místě (`Phone.syncHome`), jen při změně; fokus i posun zůstanou.
- Historie oznámení se skládá až při zobrazení. `t()` a formátovací funkce si pamatují poslední výsledky (`src/i18n/recall.ts`), takže `notify()` dál dostává hotový text.
- Vysvětlivky mapy kreslí `mapLegend.ts` stejnou funkcí jako mapu; písmeno M má jen metro, muzeum je průčelí se sloupy (snímek).
- Údaje vpravo nahoře se na telefonu zalomí vedle tlačítek (snímek); hlídá to scéna `plny` v `tests/dev/hud-shots.mjs`.
- Snímky před a po pořizuje `tests/dev/phone-shots.mjs`: den, noc, 1920×1080, dotyková obrazovka.

## Nabídka, pauza a nastavení

- Dostupné režimy jsou v jedné řadě a vždy na očích. Připravované se rozbalí tlačítkem „Připravované režimy“, takže se nabídka vejde do 1280 × 720 bez posouvání. Panel drží kontrast sám, bez rozostření plátna.
- Nastavení má vlevo rozcestník oddílů, který jen posouvá společný seznam; pořadí pro klávesnici a čtečky zůstává jedno.
- Kvalitu vybírají jen čtyři náhledy, doporučená úroveň je označená. Efekty Ultra, stíny, střechy a posuvníky jsou pod tlačítkem „Podrobné nastavení grafiky“; po ruční změně to nabídka napíše pod náhledy. Hledání nahoře prochází celé podrobné nastavení bez ohledu na diakritiku a při změně jednoho prvku se seznam nepřekreslí.
- U každé volby grafiky je náročnost (malá, střední, velká, odhad v `graphicsParts.ts`).
- Na telefonu má patička nastavení jeden řádek: Zavřít a Další, které otevře Výchozí hodnoty a Božský režim.
- Náhledy kvality jsou skutečné snímky simulace z jednoho místa. Po větší změně grafiky je obnoví `node tests/dev/quality-previews.mjs src/ui/previews`.
- Snímky před a po pořizuje `tests/dev/menu-shots.mjs`: den, noc, 1920×1080, telefon.

### Hlášení chyby

- Tlačítko „Nahlásit chybu“ je v pauze a na obrazovce pádu. Otevře náhled celého hlášení; souhlas je součástí tlačítek „Souhlasím a zkopírovat“ a „Souhlasím a stáhnout“, takže stačí dvě klepnutí. Nic se neodesílá.
- Text skládá `src/core/diagnostics.ts`: verze a commit (hlavička `build`, kterou do stránky vkládá `vite.config.ts`), prohlížeč, grafická karta, kvalita, snímky před pauzou nebo pádem a posledních 20 chyb.
- Zprávy chyb se čistí už při zápisu: bez adres, e-mailů, úryvků uložených dat a dvojic čísel, které by prozradily místo.
- Kontrola a snímky: `tests/dev/report-bug.mjs`.

## Dialogy, odměny a vzhled postavy

- Dialog je dole uprostřed, aby bylo vidět město a postava. Volby jsou klidné řádky s číslem klávesy, zlatá zůstává jen hlavnímu tlačítku.
- Na nízké dotykové obrazovce jsou volby ve dvou sloupcích, takže se nemusí posouvat.
- Oznámení jsou na počítači u levého okraje pod hodinami, na dotyku vedle minimapy. Vidět jsou nejvýš dvě, na telefonu jedno, další čekají ve frontě (`noticeQueue.ts`); potíže jdou napřed a stejný text se neopakuje. Čekají-li další, zůstane oznámení jen po dobu čtení.
- Změna peněz se ukáže u zůstatku a sama zmizí. Výzva ke snížení kvality má na telefonu přednost před průvodcem.
- Při focení na telefonu na výšku je z karty průvodce jen řádek u levého okraje a hlášky jdou pod něj, střed rámečku zůstává volný. Klepnutí pokyn rozbalí.
- Při focení na dotyku zůstává jen joystick v pozadí, spoušť vpravo dole a zavření nahoře; po zavření se tlačítka vrátí.
- Editor postavy (`LookMenu.ts`, náhled `LookPreview.ts`, styl `look.css`) má záložky Postava, Obličej, Vlasy, Oblečení a Doplňky. Volby jsou tlačítka s `data-k` a `data-v`, barvy vzorky s popisem pro čtečku. Kamera sama přejede na měněnou část, náhled jde otáčet a přibližovat.
- Výšku a rysy mění posuvníky (`player/playerTraits.ts`) v mezích, které model unese; postava se převlékne po krátké pauze a tažení je jeden krok zpět. Rysy jsou vidět jen v Ultra, výška všude.
- Pět sad oblečení (`player/outfits.ts`) je v nastavení vedle vzhledu a mění jen oblečení, ne postavu. Neuložená sada nabídne hotové oblečení. Skříň v bytě a na pokoji otevře editor rovnou na záložce Oblečení.
- Kombinace, které k sobě nejdou, editor nenabídne (`player/playerWear.ts`). Vrátit, znovu a původní podobu drží `player/lookHistory.ts`. Zavřený náhled nekreslí a vrátí paměť grafické karty; kontrola a snímky `tests/dev/look-editor.mjs`.
- Snímky před a po pořizuje `tests/dev/dialog-shots.mjs`: den, noc, 1920×1080, telefon.
