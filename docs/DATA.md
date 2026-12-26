# Kompatibilita a mezipaměť dat světa

Při startu se porovnává `world/index.json.version` s verzí kanonického binárního formátu kodeku (`FORMAT_VERSION`, dnes 1; soubory světa na disku jsou obalené v2, viz níže). Při nesouladu hra oznámí nové načtení indexu a zopakuje požadavek jednou bez použití uložené odpovědi. Pokud verze ani pak nesedí, ukáže obě verze a nestahuje dlaždice. Toto číslo určuje kompatibilitu formátu, nikoli datum snímku Prahy.

## Formát a velikost dat (22. 12. 2026)

Soubory světa (`world/t_*.bin`, `base.bin`, `lod.bin`, `overview.bin`) se ukládají v komprimovaném formátu v2 s magic `PLWT`/`PLWB`/`PLWL`/`PLWO`: hlavička 12 B (magic, verze 2, příznaky v1, délka v1) a za ní zlib (RFC 1950) se sloupcovým přepisem. `unpackWorld`/`unpackWorldSync` (`src/data/worldPack.mjs`, reexport `src/data/worldCodec.mjs`) vrací bajtově shodný kanonický formát v1; nad ním se počítají otisky (`osmSha`, `worldHash`) a čtou ho dál dekodéry. `FORMAT_VERSION` i `world/index.json.version` zůstávají 1 kvůli kompatibilitě kanonického formátu, zatímco `WORLD_PACKED_VERSION = 2` označuje obal na disku. Dekodér čte obě verze, `encode*` ve výchozím stavu zapisuje v2 (v1 s `{ compress: false }`). Terén (`terrain.bin`, `region/terrain.bin`) má samostatný formát PLTR v2 (36B hlavička, 2D prediktor + ZigZag + zlib) a rozbaluje se také na kanonický v1.

Silniční graf `roads.bin` je v obalu PLRG v5 (`src/data/roadPack.mjs`): hlavička 12 B (magic, verze 5, způsob, délka po rozbalení) a za ní zlib se sloupci, hrany seřazené po cestách tak, jak na sebe navazují. Zapisuje ho `writeRoads` (`tools/lib/road-files.mjs`) přes `packRoads`, který výsledek vždy rozbalí a porovná; graf s jiným pořadím hran uloží jen přes zlib. Po rozbalení vzniknou bajtově shodná data v1–v4 z `src/data/roadCodec.mjs`, nad kterými se počítá i `graphSha256` v `src/data/marathonRoute.json`. V prohlížeči rozbaluje `fetchRoads` (`src/roads/roadTimeout.ts`) ve workeru, v Node přímo `decodeRoads`; obě cesty čtou i nezabalený soubor.

`public/data` má k 23. 12. 2026 celkem 23 763 771 B (23,76 MB): `world/` 8 090 127 B (z toho 575 dlaždic `t_*.bin` 6 063 946 B, `lod.bin` 1 035 457 B, `overview.bin` 894 941 B, `base.bin` 68 609 B, `index.json` 27 079 B a `pipeline.json` 95 B), `region/` 4 177 955 B, `ipr-3d/` 4 523 340 B, `audio/` 3 523 037 B, `roads.bin` 1 392 052 B, `terrain.bin` 557 901 B, `transit.json` 1 356 397 B a ostatní soubory 142 962 B. Podrobný rozpis je v [README.md](../README.md) a PLAN.md; strop 100 MB hlídá `tests/unit/data.test.ts`.

Pro nasazení #223 je připravená proměnná **při sestavení** `VITE_DATA_FINGERPRINT` (např. hexadecimální hash obsahu dat). Bez ní jsou soubory nadále pod `data/`. S otiskem musí nasazení nejprve zveřejnit **celý** strom dat v `data/<otisk>/`, teprve poté vydat kód se stejnou hodnotou. Obsah vydaného adresáře se nesmí měnit; předchozí otisky mají zůstat dostupné pro otevřené hry. Výpočet otisku, publikování a pravidla HTTP cache nejsou součástí této změny.

## Surová data: manifest a záloha (#221)

Na hostiteli se skutečným `data-raw/` spusť z kořene repozitáře:

```sh
node tools/data-manifest.mjs write
node tools/data-manifest.mjs check
```

Manifest `tools/data/data-raw.manifest.json` obsahuje relativní cesty, velikosti v bajtech, SHA-256 a doložitelný původ (zdroj a licenci podle konvencí v `fetch-*.mjs` a [licencí dat](../public/data/LICENSE-DATA.md)). Souborům mimo známé konvence zapíše `null` místo vymyšleného zdroje a licence. Před schválením nového snímku zkontroluj i takové položky (např. ruční export nebo nedokončené stažení). Symbolické odkazy a zvláštní soubory nejsou povoleny. Manifest se zapisuje mimo surová data a nezávisí na okamžiku spuštění.

`fetched` je převzaté datum z `*-meta.json` nebo z `region/worldcover.json`, je-li tam uvedeno (`dateBasis: "metadata"`). U sloučeného OSM je to datum sestavení výstupu, který mohl použít starší dílčí cache; není to datum databáze OSM. Bez metadat u rozpoznaných výstupů stahovacích skriptů slouží UTC den poslední úpravy souboru jen jako odhad (`dateBasis: "mtime"`); kopie bez zachování časů ho může změnit. Datum ručně staženého GTFS z časů v ZIPu neodvozujeme: je-li doložené, ulož ho do `data-raw/gtfs-meta.json` jako `{"fetched":"YYYY-MM-DD"}` (skutečný den stažení v UTC, ne první den platnosti feedu). Jinak zůstane `null`.

Kontrola nic nepřepisuje, porovnává seznam, velikost a obsah souborů (ne časy souborů). Přepínač `--check-manifest` podporují `build-world.mjs`, `build-terrain.mjs`, `build-transit.mjs`, `build-roads.mjs`, `build-region.mjs` a `build-tram-supports.mjs`; spouští se z kořene repozitáře. Kontroluje se celý strom `data-raw/` (u `build-region` případně `--raw=`); verzované katalogy z `tools/data/` a dříve sestavená herní data v ní nejsou. Chceš-li ověřit vlastní náhrady surových vstupů, ulož je do kontrolovaného stromu. Sestavení bez přepínače se nemění. Manifest mohou po úspěšném běhu přepsat vybrané stahovací skripty (`fetch-osm.mjs`, `fetch-osm-green.mjs`, `fetch-osm-nodes.mjs`, `fetch-osm-street.mjs`, `fetch-osm-water.mjs`, `fetch-dem.mjs` a `fetch-region.mjs`) přepínačem `--write-manifest`, např. `npm run data:osm -- --write-manifest`. Používej ho jen při vědomém přijetí **celého** nového snímku, ne při opravě nečekané neshody. Během zápisu, kontroly a zálohování zastav stahování a jiné zápisy do surových dat.

### Záloha a zkouška obnovy

Pořiď první zálohu hned a novou po každé schválené aktualizaci vstupů. Uchovávej nejméně poslední dvě ověřené verze na samostatném zálohovacím disku mimo hostitele (např. odpojitelný disk, po kopii odpojit). Nezálohuj jen do jiného adresáře na stejném disku. Archiv ani surová data nepatří do Gitu. U archivu uchovej manifest a revizi pipeline. Alespoň čtvrtletně a po první záloze vyzkoušej obnovu.

V kořeni repozitáře nastav `BACKUP_ROOT` na existující přípojný bod zálohovacího disku. Při běžné záloze používej už schválený manifest; `write` spusť jen při prvotním založení nebo po vědomé aktualizaci.

```sh
BACKUP_ROOT=/mnt/prague-backup  # nahraď skutečnou cestou
(
  set -eu
  mountpoint -q "$BACKUP_ROOT"
  git diff --quiet HEAD -- tools package.json package-lock.json
  test -z "$(git ls-files --others --exclude-standard -- tools)"
  node tools/data-manifest.mjs check
  backup_dir=$(mktemp -d "$BACKUP_ROOT/prague-data-$(date -u +%F)-XXXXXX")
  tar -czf "$backup_dir/data-raw.tar.gz" data-raw tools/data/data-raw.manifest.json
  git rev-parse HEAD > "$backup_dir/revision.txt"
  cp tools/data/data-raw.manifest.json "$backup_dir/manifest.json"
  cd "$backup_dir"
  sha256sum data-raw.tar.gz revision.txt manifest.json > SHA256SUMS
  sha256sum -c SHA256SUMS
  printf 'Záloha: %s\n' "$backup_dir"
)
```

Pokud první dvě kontroly Gitu zastaví příkaz, nejdřív ověř změny nástrojů a závislostí. Samotné SHA v takovém případě nepopisuje použitou pipeline. Zapiš datum, SHA revize a výstup `sha256sum "$backup_dir/SHA256SUMS"` do provozního záznamu mimo zálohovací disk. Proměnnou `backup_dir` nastav podle vypsané cesty, protože blok běží v podshellu.

Po odpojení a opětovném připojení disku ověř kontrolní součet souboru `SHA256SUMS` proti záznamu. Pro zkoušku použij čistou kopii repozitáře na uložené revizi a prázdný dočasný adresář. U starších záloh bez samostatného `manifest.json` použij ke srovnání původní schválený manifest.

```sh
backup_dir=/mnt/prague-backup/prague-data-YYYY-MM-DD-XXXXXX
(
  set -eu
  (cd "$backup_dir" && sha256sum -c SHA256SUMS)
  test "$(git rev-parse HEAD)" = "$(cat "$backup_dir/revision.txt")"
  restore_dir=$(mktemp -d)
  tar -xzf "$backup_dir/data-raw.tar.gz" -C "$restore_dir"
  cmp "$backup_dir/manifest.json" "$restore_dir/tools/data/data-raw.manifest.json"
  node tools/data-manifest.mjs check --raw="$restore_dir/data-raw" \
    --manifest="$restore_dir/tools/data/data-raw.manifest.json"
  printf 'Ověřená obnova: %s\n' "$restore_dir"
)
```

Úspěšná zkouška musí vypsat shodu součtů, počet souborů podle manifestu a cestu k ověřené obnově. Zapiš je k revizi. Při jakékoli neshodě ponech původní data i zálohu beze změny, ulož výpis chyby a vyzkoušej předchozí ověřený snímek. Nový manifest by neshodu zakryl.

Teprve při shodě odlož starý `data-raw/` i manifest a nahraď je ověřenou dvojicí. Opět spusť `check` v kořeni. Při reprodukci sestavuj na revizi uložené v `revision.txt`.

Nové stažení je nouzová alternativa, ne záloha. Pro OSM zkus [historický dotaz Overpass `[date:"…"]`](https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL#Date) na serveru s archivními daty; potřebuješ skutečný čas snímku, stejný výřez i dotazy. Nepoužívej stávající cache a u sloučených dotazů počítej s tím, že jednotlivé dlaždice mohly vzniknout v různé dny. U [denního feedu PID](https://pid.cz/o-systemu/opendata/) zkus najít konkrétní ZIP v [archivu Transitland](https://www.transit.land/data/feeds/f-u2f-pra%C5%BEsk%C3%A1integrovan%C3%ADdoprava) nebo si ho vyžádat od PID; pouhé `--date=` vybere den služby, ne verzi feedu. Pro ČÚZK potřebuješ stejnou edici DMR 5G i parametry exportu; aktuální [ImageServer](https://geoportal.gov.cz/php/micka/record/basic/CZ-CUZK-AGS-DMR5G) nezaručuje stejný historický export. U každého zdroje ověř výsledek starým manifestem; i shodný stav u poskytovatele může dát jiné bajty nebo jiná metadata. Neshodu eviduj jako nový snímek, ne jako úspěšnou obnovu.
