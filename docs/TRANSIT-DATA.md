# Datové soubory MHD (#221)

`node tools/build-transit.mjs` zapisuje tři samostatné soubory, viz [licence dat](../public/data/LICENSE-DATA.md):

- **`transit.json`**: jen PID GTFS, včetně odjezdových tabulí a vstupů metra typu 2.
- **`transit-osm.json`**: `rail` podle ID linky a směru (tunely a uzly posunů), `metro` podle ID stanice (náhrada, nikdy souběh se vstupy GTFS) a `ferries` podle ID linky (geometrie přívozu, který není ve feedu, bez názvů přístavišť).
- **`transit-ferries.json`**: sezónní přívozový rozpis z dokumentace PID, včetně názvů přístavišť pro linky mimo feed; oddělený od GTFS i od poloh z OSM. Vstupní `ferries.json` a `ferry-piers.json` spojuje pořadí přístavišť na lince. Volba `--ferry-piers` umožní použít jiný soubor poloh než výchozí sousední soubor rozpisu.

Hra spojí odpovídající verze feedu a dny služby jen v paměti. Při chybě čtení nebo formátu OSM doplňku má vlak výchozí pevný posun a žádné doplňkové tunelové rozsahy; metro má jen vstupy GTFS. Syntetická přívozová linka vyžaduje rozpis i geometrii; linky z GTFS fungují nezávisle.

## Přestavba bez přepsání vydaných dat

Použij původní PID GTFS **20261130–20261213** (ne nově stažený feed) a stejný výstup `build-world`, jaký se má publikovat. Výchozí `--world` je `<out>/world`; samostatným argumentem lze použít existující dlaždice a `base.bin`.

```sh
out=$(mktemp -d)
node tools/build-transit.mjs --date=20261202 --gtfs=data-raw/gtfs --world=public/data/world --out="$out"
for file in transit.json transit-osm.json transit-ferries.json; do
  cmp "$out/$file" "public/data/$file" || exit 1
done
```

Na stroji bez GTFS lze původní smíšený export převést příkazem
`node tools/split-transit.mjs cesta/transit.json cesta/world/base.bin výstup`.
Vstupy metra v původním exportu neměly příznak zdroje: převod považuje za náhradu jen úplnou shodu seznamu se vstupy přiřazenými ze stejného OSM snímku. Ve vydaném exportu je **43 stanic**, všechny vstupy z GTFS; z OSM je **60** variant s posuny a **46** variant s tunelovými rozsahy. Původní převáděný export ještě používá staré české řazení, proto jej převod na disku seřadí stejným deterministickým způsobem jako aktuální generátor; hra zachová dosavadní české a číselné pořadí.
