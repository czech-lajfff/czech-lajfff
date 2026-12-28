---
titulek: Soukromí v simulaci
popis: Co zůstává v prohlížeči, kam se simulace připojuje a jak svá data smazat.
druh: přehled
adresa: soukromi
overeno: 2026-12-23
---

# Soukromí v simulaci

Simulace nemá účty ani reklamy a nepoužívá cookies. Tvůj postup, nastavení a fotografie zůstávají ve tvém prohlížeči.

Stránka popisuje samotnou simulaci. Web projektu má [vlastní informace o soukromí](https://czech-lajfff.rhiz3k.dev/soukromi/).

## Co se ukládá v prohlížeči

| Co | K čemu |
|---|---|
| Uložený postup | místo, peníze, jízdenky a další pokrok, zvlášť pro každý režim |
| Nastavení a vzhled | grafika, zvuk, ovládání, jazyk a vzhled postavy |
| Fotoalbum | snímky, které v simulaci pořídíš |
| Používání telefonu | počet otevření jednotlivých aplikací, aby se nejčastější ukázaly dole |
| Poslední počasí | aby se nemuselo stahovat pokaždé znovu |
| Přečtené oznámení o počasí | aby se neukazovalo při každé návštěvě |

Nic z toho simulace nikam neposílá. Ani [hlášení chyby](../postupy/reseni-potizi.md#neco-se-pokazilo) se neodešle samo, text dostaneš jen ty. Kdy se ukládá a co data smaže, popisuje [Ukládání](../postupy/ukladani.md).

## Kam se simulace připojuje

| Kam | Proč | Co se dozví |
|---|---|---|
| Server, na kterém simulace běží | stažení programu, mapy a zvuků | IP adresu a běžné údaje, které prohlížeč posílá každému webu |
| [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/), Cloudflare, Inc., USA | počet návštěv a rychlost načítání | navštívenou stránku, odkud návštěva přišla, časy načítání, běžné údaje o prohlížeči a při spojení IP adresu |
| [Open-Meteo](https://open-meteo.com/) | skutečné počasí, nejvýš jednou za 15 minut, po chybě za 5 | IP adresu; dotaz je vždy na střed Prahy, tvoji skutečnou polohu ani místo v simulaci neposílá |

Simulace nežádá o přístup k poloze, kameře ani mikrofonu.

Návštěvnost měříme službou Cloudflare Web Analytics na veřejné adrese. Úplná data Cloudflare [drží 7 dní, potom vzorek asi 10 %](https://developers.cloudflare.com/web-analytics/faq/). V přehledu za posledních 6 měsíců vidíme počty návštěv podle stránky, odkazu, země, prohlížeče, systému a typu zařízení a časy načítání. Podle Cloudflare měření [nepoužívá cookies ani jiné úložiště v prohlížeči](https://www.cloudflare.com/web-analytics/) a [nesleduje jednotlivé lidi napříč weby](https://developers.cloudflare.com/web-analytics/data-metrics/data-origin-and-collection/). Právním důvodem je náš oprávněný zájem na tom vědět, kolik lidí přijde a jak rychle se stránky načítají. Měření můžeš zablokovat třeba rozšířením prohlížeče, simulace bude fungovat dál.

Nechceš se k Open-Meteo připojovat? V **Nastavení → Počasí** zvol možnost **Podle klimatu**. Při první návštěvě tě na to simulace upozorní na úvodní obrazovce a před spuštěním žádný dotaz neodešle, takže máš čas volbu změnit. Při dalších návštěvách se počasí stahuje už při načítání. Tvoje volba platí i příště.

## Hlas

Hlášení v MHD, navigaci, zprávy k zakázkám a zásahům a některé repliky čte hlas z tvého prohlížeče nebo systému. Podle prohlížeče a zvoleného hlasu může text zpracovávat i jeho výrobce. Text vytváří simulace a neobsahuje nic, co bys do ní napsal. Hlas vypneš posuvníkem **Hlášení v MHD a navigace** v nastavení.

## Odkazy ven

Některé stránky telefonu a úvodní obrazovka odkazují na weby zdrojů dat. Otevřou se, až na ně klikneš, a platí na nich pravidla jejich provozovatele.

## Jak data smazat

- **Jen uložený postup:** podle návodu [Začni znovu](../postupy/ukladani.md#zacni-znovu).
- **Všechno:** v nastavení prohlížeče vymaž data stránek pro adresu simulace. Zmizí i nastavení a fotoalbum.

Smazaná data nejde obnovit, žádnou kopii nemáme.
