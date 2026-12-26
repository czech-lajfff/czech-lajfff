---
titulek: Jak přispět
popis: Pravidla pro příspěvky, licence MIT, prohlášení DCO a co se dá do projektu přidat.
druh: postup
adresa: jak-prispet
overeno: 2026-12-26
---

# Jak přispět

> Zdrojový kód je na [GitHubu](https://github.com/czech-lajfff/czech-lajfff). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.

Závazný je text pravidel v repozitáři. Tady je jejich stručná podoba.

## Co je rozhodnuté

- **Kód je pod licencí MIT** a zůstane pod ní. Smíš ho používat, měnit i šířit, když zachováš text licence a jméno autora.
- **Data a převzatý obsah mají vlastní licence.** Vysvětluje je stránka [Zdroje dat a licence](../data/zdroje-dat.md).
- **Stačí prohlášení DCO.** Smlouvu CLA podepisovat nebudeš a práva ke svému kódu nikomu nepřevádíš.

## Co je DCO

[Developer Certificate of Origin](https://developercertificate.org/) je krátké prohlášení, že máš právo příspěvek poskytnout pod licencí projektu. Potvrdíš ho řádkem `Signed-off-by` v každém commitu. Git ho doplní sám:

```bash
git commit -s
```

Řádek obsahuje jméno nebo přezdívku a e-mail z nastavení Gitu a zůstane veřejně v historii. Když nechceš zveřejnit vlastní adresu, nastav si předem adresu `noreply`, kterou nabízí GitHub.

Pokud kód píšeš v zaměstnání nebo na objednávku, ověř si nejdřív, že ho smíš poskytnout.

## Jak změna probíhá

1. Každou změnu nejdřív domluv v issue. Pull request bez domluvy zavřeme.
2. V jedné změně řeš jedno téma a napiš, co se mění, proč a čím je to ověřené.
3. Spusť [kontroly](testy.md).
4. U změny vzhledu přilož snímky před úpravou a po ní ze stejného místa.
5. Změnu si před přijetím přečte člověk, který projekt spravuje.
6. Přijatou změnu sloučíme ve veřejném repozitáři a týž den ji přeneseme do vývoje. Ten běží v samostatném soukromém repozitáři a do veřejného se dostává asi jednou denně.

## Co půjde přidat

| Druh | Podmínka |
|---|---|
| Kód | vlastní, nebo slučitelný s MIT a s uvedeným původem |
| Modely, textury a zvuky | vlastní pod CC0, nebo převzaté pod CC0 či CC BY 4.0 se zdrojem, autorem a datem |
| Mapová data | jen přes skripty projektu a se záznamem o licenci |

**Nepřidávej** obsah z jiných simulací, komerčních map ani jejich 3D pohledů, loga a značky, podrobné modely chráněných moderních staveb a soch, licence s omezením „NC“ nebo „ND“, cizí osobní údaje, hesla ani klíče.

## Práce s AI

Na projektu se podílejí nástroje AI, proto je nezakazujeme. Podle pravidel použití AI přiznáš, změně rozumíš a odpovídáš za ni.

## Co můžeš udělat už teď

Zlepšit mapu přímo v [OpenStreetMap](https://www.openstreetmap.org/). Oprava pomůže všem, kdo mapu používají, a do simulace se dostane s další přestavbou dat.
