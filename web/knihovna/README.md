# Pražské památky v GLB

Z kořene čistého checkoutu nainstaluj obě sady závislostí. Vite, vite-node a three jsou v kořeni, markdown-it ve webu.

```sh
npm ci
npm ci --prefix web
node web/sestavit.mjs
```

Stejný krok při nasazení spouští Node z adresáře web. Sestavení po vyčištění výstupu vygeneruje modely, licence a prohlížeč do `web/vystup/modely/`. Nepotřebuje prohlížeč, síť ani data mimo checkout. GLB se do gitu neukládají. Samostatný export spustí `npx vite-node --config tools/knihovna/historical.mjs tools/knihovna/export.mjs`. Proměnná `MODEL_DIR` přesměruje jeho výstup.

Každý model má místní počátek, Y nahoru a rozměry v metrech. Kladné X po natočení odpovídá místní ose stavby. V uživatelských datech kořenového uzlu jsou souřadnice WGS84 a rotationYRadians pro převod do soustavy simulace (+X východ, +Z jih). U věží s branou je výška vztažená k dlažbě, u vodárenské věže k hladině. Základ Šítkovské věže sahá pod vodu. Podlahu mezi prahy Staroměstské věže doplňuje pouze export. GLB zachovává geometrii Ultra, zjednodušené vzdálené figury, barvy a zastínění vrcholů. Procedurální zdivo, odlesky a noční osvětlení shaderu se nepřenášejí. Formát je nekomprimovaný glTF 2.0.

## Kontrola změny

Export znovu načte obě úrovně, zkontroluje čísla, indexy, obálku, počet trojúhelníků a metadata. Po zápisu manifestu skončí chybou při rozdílu proti verzovanému seznamu. Ověř důvod rozdílu a nové soubory v oddělené pracovní kopii. Před zařazením změny vyžaduje každý pár kontrolu práv, náhledu i obou GLB proti simulaci. Zdrojové údaje a licence se skládají v `rights.mjs`. U vlastních úprav platí MIT, u dat IPR CC BY 4.0. Polohu a orientaci z OSM připisujeme přispěvatelům pod ODbL. Distribuujeme samostatná vizuální díla bez databáze obrysů. Při změně rozsahu dat zopakuj [posouzení odvozeného díla](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline).

V cloudu po sestavení webu použij oficiální [validátor Khronos](https://github.com/KhronosGroup/glTF-Validator) mimo projekt. Kontrola vypíše i varování. Před vydáním musí být vysvětlena a chyby odstraněny.

```sh
validator=$(mktemp -d)
npm install --prefix "$validator" --ignore-scripts gltf-validator@2.0.0-dev.3.10
node tools/knihovna/validate.mjs "$validator"
PW_GL=swiftshader node tools/knihovna/browser.mjs
```

Snímky najdeš v `test-results/knihovna/`. Volba `--preview` pořídí i zdrojové WebP pro náhledy. Pro srovnání v simulaci slouží `tests/dev/landmark-ultra-shots.mjs` s kamerami `vez-namesti,sitkov-nabrezi,prasna-namesti` a volbou `--states=den`. Pro průčelí Týnského chrámu a kostel sv. Mikuláše slouží kamery `tyn-namesti,mikulas-namesti`. Test webu kontroluje hranici 18 000 souborů a [limit 25 MiB na soubor](https://developers.cloudflare.com/workers/platform/limits/). Podpora odkazu přímo na místo v simulaci čeká na rozšíření aplikace.

## Rozšířená sada pro 1. ledna 2027

**Nezveřejňovat před 1. lednem 2027**, ani na veřejném zkušebním webu.
Černínský palác zahrnuje zjednodušená kancelářská křídla [Pavla Janáka](https://mzv.gov.cz/jnp/cz/o_ministerstvu/budovy_architektura/virtualni_prochazka_palacem/sal15.html),
který [zemřel roku 1956](https://www.archiweb.cz/n/domaci/pred-60-lety-zemrel-architekt-pavel-janak).

Galerie obsahuje 37 památek a 29 soch z Karlova mostu, celkem 66 modelů a 132 souborů GLB.
Podrobné verze mají dohromady 270 036 920 bajtů a 7 955 360 trojúhelníků,
lehké verze 67 740 700 bajtů a 2 188 253 trojúhelníků. Celkem jde o 337 777 620 bajtů.

Při exportu vynechává konfigurace `tools/knihovna/historical.mjs` vstupní pavilon Schwarzenberského
paláce, oba světlíky, ateliér a zadní mansardu Rudolfina, nástavby a východní přístavek Stavovského divadla,
prosklené nástavby Fantovy budovy a vikýře jižního přístavku Staronové synagogy.
Sochy jsou vlastní modely podle historických děl. Rozmístění odpovídá i dnešnímu stavu.

Pět původních modelů zachovává binární podobu. Další dvojice z katalogu používají
[KHR_mesh_quantization](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_mesh_quantization)
pouze pro normály. Souřadnice zůstávají ve float32. Soubory nepoužívají Draco ani Meshopt.
Při slučování vrcholů zůstávají oddělené různé normály a barvy. Lehká verze sloupu Nejsvětější
Trojice používá druhou úroveň z `trinityShape`. U katedrály doplňuje podkladové
stěny a střechy `castleTriangles` ze stejných částí IPR a OSM jako v simulaci. Katedrála má
spodní hranu u paty věží. Bruncvíkův sloup sahá pod hladinu.

Limity jsou 400 000 000 bajtů celkem, 24 MiB na podrobnou verzi a 8 000 000 bajtů
na lehkou. Lehká verze má nejvýše 160 000 trojúhelníků kromě schválené věže s orlojem
(177 298). Pomocný export `npx vite-node --config tools/knihovna/historical.mjs tools/knihovna/export.mjs --candidates`
zapisuje do `test-results/knihovna/kandidati`. Pro výběr použij například
`CANDIDATES=hradKatedrala,schwarzenberg`. Tyto pracovní modely nejsou určené k vydání.
