---
titulek: Řešení potíží
popis: Co dělat, když se simulace nespustí, trhá se, mlčí nebo hlásí problém s uložením.
druh: postup
adresa: reseni-potizi
overeno: 2026-12-28
---

# Řešení potíží

Najdi, co vidíš, a projdi kroky odshora. Než začneš mazat data prohlížeče, přečti si, [co tím ztratíš](ukladani.md#kde-jsou-data).

## Simulace se nespustí

### WebGL 2 není k dispozici

Prohlížeč neumožnil kreslit přes WebGL 2.

1. V nastavení prohlížeče zapni hardwarovou akceleraci a prohlížeč restartuj.
2. Zkus aktuální Chrome, Edge, Firefox nebo Safari na počítači.
3. Aktualizuj ovladač grafické karty.

### Načítání skončilo chybou

Pod ukazatelem zůstal text, který začíná „Chyba při načítání“. Nestáhl se některý soubor s mapou nebo kód simulace.

1. Zkontroluj připojení.
2. Stiskni **Zkusit znovu**. Stránka se načte znovu a uložený postup zůstane.

### Verze dat města neodpovídá

Prohlížeč má v mezipaměti starší soubory. Obnov stránku bez mezipaměti: **Ctrl + Shift + R**, na Macu **Cmd + Shift + R**.

## Obraz se trhá

Když se obraz opakovaně zpomaluje, může se objevit nabídka **Snížit kvalitu**. Přijde nejvýš jednou za návštěvu. Pomoci může režim **Auto (30 FPS)** nebo nižší úroveň; obojí přepneš i přes číslo FPS u hodin (**L**, panel **Výkon a kvalita**):

1. Stiskni **Esc** a otevři **Nastavení**.
2. V části **Grafika** klikni na náhled o stupeň nižší kvality.
3. Pokud to nestačí, otevři **Podrobné nastavení grafiky**, vypni **Stíny** a zkrať **Dohled**.

Hlásí stránka „Grafiku vykresluje procesor“? Potom prohlížeč nepoužívá grafickou kartu. Zapni hardwarovou akceleraci, jinak nepomůže ani nízká kvalita.



Co která úroveň mění, je v přehledu [Úrovně grafiky](../prehledy/grafika.md).

## Chybí část města

Hlášení „Část města se nedaří načíst. Zkontroluj připojení, zkoušíme to dál.“ znamená výpadek spojení. Simulace to zkouší dál sama a po obnovení připojení se okolí doplní. Obnovovat stránku nemusíš.

## Není nic slyšet

1. Klikni do obrazu. Prohlížeč povolí zvuk až po kliknutí nebo stisku klávesy.
2. V **Nastavení → Zvuk** ověř, že není zapnuté **Ztlumit zvuk** a že hlasitosti nejsou na nule.
3. Zkontroluj, jestli není ztlumená karta prohlížeče.

Chybí jen hlášení v dopravě nebo hlas navigace? Mluví je hlas z tvého systému nebo prohlížeče. Doinstaluj do systému český hlas, pro navigaci v angličtině anglický. Místo hlášení si můžeš zapnout **Titulky důležitých zvuků**.

## Myš neotáčí pohledem

1. Klikni do obrazu, aby prohlížeč kurzor uzamkl.
2. Když to nejde, otáčej pohledem tažením se stisknutým levým tlačítkem.
3. Je pohyb moc rychlý nebo obrácený? Změň **Citlivost myši a dotyku** a **Invertovat osu Y** v nastavení.

## Gamepad nereaguje

Po připojení na něm stiskni libovolné tlačítko. Prohlížeč ho dřív stránce neukáže. Fungují gamepady, které prohlížeč hlásí ve standardním rozložení.

## Počasí nesedí se skutečností

1. V **Nastavení → Počasí** zvol **Skutečné v Praze**.
2. V telefonu otevři **Počasí**. Dole je čas poslední aktualizace, nebo zpráva, že skutečné počasí teď není dostupné.

Bez připojení k Open-Meteo se počasí losuje podle pražského klimatu.

## Něco se pokazilo

Simulace narazila na chybu nebo prohlížeč přišel o grafickou kartu, často po uspání počítače. Zpráva zároveň řekne, jestli se poslední stav uložil. Stiskni **Obnovit stránku**; po pádu z vyšší úrovně může tlačítko místo toho nabídnout pokračování v nižší úrovni (například **Pokračovat ve Vysoké**).

Když se to opakuje, sniž kvalitu a zavři ostatní náročné karty a programy.

Tlačítko **Nahlásit chybu** je na této obrazovce i v pauze (**Esc**). Ukáže celý text hlášení, který si můžeš zkopírovat nebo stáhnout. Obsahuje značku vydání (pokud ji stránka má), verzi a commit simulace, prohlížeč, grafickou kartu, zvolenou kvalitu (v režimu Auto i použité stupně), případné údaje prohlížeče o paměti a procesoru, počet snímků za sekundu, počty kreslení, průběh kroků před problémem a posledních až 20 chyb očištěných od adres, cest, e-mailů a čísel, která by mohla prozradit místo. Při ztrátě grafiky přidá také fázi (a krok načítání), stavovou zprávu WebGL, velikost plátna a měřítko rozlišení, stav karty, stáří posledního snímku, počet úvodních snímků a zda byla použita náhradní úroveň. Tvoje poloha, fotky ani uložený postup v něm nejsou. **Samo se nic neodešle.** Odkaz **Otevřít formulář na GitHubu** (na chybové obrazovce **Vytvořit hlášení na GitHubu**) otevře formulář na GitHubu. Základní údaje z hlášení jsou přímo v adrese odkazu, takže je GitHub dostane už při otevření; texty chyb a stavová zpráva WebGL v ní nejsou. Hlášení se zveřejní pod tvým účtem, až když formulář odešleš.

## Uložení nefunguje

Hlášky o uložení a co s nimi vysvětluje stránka [Ukládání](ukladani.md#kdyz-se-ulozeni-nepodari).
