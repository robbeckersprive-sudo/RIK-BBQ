# rookgoed. · Medusa lokaal gebruiken

Voor de echte Mollie-testomgeving met iDEAL en webhooks gebruik je [de afzonderlijke iDEAL-proef](mollie-test.md).

Zie [fase 2, betaalproef met de lokale simulator](FASE-2.md) voor de aparte betaalomgeving. De instructies hieronder beschrijven de aanvraagroute van fase 1.

Fase 1 laat de gast een **onbetaalde aanvraag** indienen. Die verschijnt in Medusa Admin met een voorkeursdag. Er vindt geen incasso, productieplanning of externe mailverzending plaats. Gebruik uitsluitend fictieve gegevens. Houd deze proef op de eigen computer.

## Eenmalig inrichten

Open PowerShell in de hoofdmap van de repository. Gebruik Node.js 22.24, npm en een eigen lokale PostgreSQL-server met de opdrachtregelprogramma’s in het zoekpad. De winkel en Medusa 2.25.5 hebben elk een eigen installatie.

```powershell
npm ci
Set-Location commerce
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Maak een lege, geïsoleerde database met een eigen eigenaar aan. Onderstaand voorbeeld gebruikt een al draaiende lokale PostgreSQL-server op poort 55481 en een lokale beheerrol `postgres`. Pas deze gegevens aan je installatie aan.

```powershell
createuser -h 127.0.0.1 -p 55481 -U postgres --pwprompt rookgoed
createdb -h 127.0.0.1 -p 55481 -U postgres --owner=rookgoed rookgoed
```

Vul `commerce/.env` lokaal in. Controleer vóór de migraties ook eerder ingestelde omgevingsvariabelen in je terminal. Die kunnen voorrang hebben op het bestand.

- Laat `DATABASE_URL` naar deze lege database wijzen. Codeer speciale tekens in de gebruikersnaam en het wachtwoord voor gebruik in een URL.
- Genereer voor `JWT_SECRET`, `COOKIE_SECRET` en `ROOK_BRIDGE_KEY` elk afzonderlijk minstens 32 willekeurige bytes, bijvoorbeeld via een wachtwoordbeheerder. Houd `.env` en `.publishable.private` buiten Git, logs en screenshots.
- Laat `ROOK_TEST_MODE=true` staan. Gebruik consequent `127.0.0.1` met poort 9081 voor Medusa en 4490 voor de winkel. Houd `MEDUSA_BACKEND_URL`, `STOREFRONT_URL`, `PORT` en de drie CORS-instellingen onderling consistent.

Voer in `commerce` de volgende opdrachten uit. De migratie installeert zowel de Medusa-tabellen als de aanvullende tabellen voor gastsessies, aanvragen en lokale mailvoorbeelden.

```powershell
npm run migrate
npm run seed
npm run check
npm test
npm run build
npx --no-install medusa user -e beheer@example.test --invite
```

Maak de uitnodiging alleen voor een nieuwe beheerder. Bewaar de getoonde uitnodigingslink privé tot de server draait. Vervang `[your-admin-url]` daarin door `http://127.0.0.1:9081/app` en open de link lokaal om de gebruiker aan te maken.

## Starten

Voer na de build in het eerste venster vanuit `commerce` uit.

```powershell
Set-Location .medusa/server
node --env-file=../../.env ../../node_modules/@medusajs/cli/cli.js start --host 127.0.0.1 --port 9081
```

Controleer [de server](http://127.0.0.1:9081/health) en open [Medusa Admin](http://127.0.0.1:9081/app). Start in een tweede venster vanuit de hoofdmap de winkel.

```powershell
Set-Location commerce
node preview.mjs
```

Open [de bestelpagina](http://127.0.0.1:4490/bestellen). De preview leest de publicatiesleutel uit `.publishable.private` en activeert `ROOK_CHECKOUT=request` voor dit proces. De browser gebruikt `/api/commerce`. Alleen de server communiceert met `/store/rookgoed`. Bouw na backendwijzigingen opnieuw vanuit `commerce` en herstart beide processen.

## Catalogus en bezorging beheren

De import leest `../public/catalog.js` en maakt tien gerechten aan in de Nederlandse EUR-winkel. Elk gerecht krijgt één variant per portiegrootte. De SKU bestaat uit `RG-` en het bestaande ID in hoofdletters, zoals `RG-BRISKET`. Behoud de SKU en `metadata.rookgoed_id` bij wijzigingen. Filmhoofdstuk, foto's, miniatuur, combinatietip en keukeninformatie zijn terug te vinden bij het product.

Wijzig de EUR-prijs onder **Products** bij de variant. Pas onder **Inventory** de voorraad op locatie **rookgoed. keuken** aan. De initiële 25 porties per gerecht en de belasting van nul zijn testwaarden. Een nieuwe `npm run seed` slaat eerder geïmporteerde gerechten over, ook bij nul voorraad. Vernieuw de bestelpagina na een wijziging.

| Instelling | Testwaarde en werking |
| --- | --- |
| `ROOK_POSTCODES` | `1000-3999,5000-6999` voor de eerste vier cijfers. Er is geen adresregister gekoppeld. |
| `ROOK_DAYS` | `3,5,6` voor woensdag, vrijdag en zaterdag. Maandag is 1. |
| `ROOK_LEAD_DAYS` en `ROOK_CUTOFF_HOUR` | Twee kalenderdagen vooruit, vanaf 14.00 uur in Amsterdam één dag extra. De winkel biedt maximaal vier opties binnen dertig dagen. |
| `ROOK_DAY_CAPACITY` | 50 ingediende aanvragen per voorkeursdag. |
| `ROOK_SHIPPING_CENTS` | 695 cent. Houd ook het tarief van **Gekoelde bezorging** in Medusa op € 6,95. Wijzig bij een tariefwijziging beide bedragen. |

## Eén aanvraag volgen

1. Kies **De klassiekers** voor twee. Controleer één portie van elk gerecht, Brisket, Pulled Pork, Mac & Cheese en Gegrilde maïs. Bij de oorspronkelijke prijzen is het subtotaal € 40,35.
2. Probeer `9999 ZZ` buiten het gebied. Gebruik daarna `1234 AB`, een fictief adres en `proefgast@example.invalid`. Kies een voorkeursdag. Verwacht € 47,30 inclusief bezorging. Dien de aanvraag in en bewaar de referentie.
3. Zoek onder **Orders** het nummer achter `RG-`. Controleer de regels per portie, het adres, de bezorgkosten en het totaal. Bekijk onder metadata `voorkeursdag`, `beoordeling`, `betaling` en `keuken`. De order staat open, is onbetaald en is niet vrijgegeven voor bereiding. De route start geen betaalsessie. Boven het overzicht toont de kaart van rookgoed. ook het aanvraagnummer, de voorkeursdag en de keukenstatus. Staat de kaart bij een nieuwe installatie onderaan, kies dan **Customize layout → Customize page**, sleep de kaart omhoog en sla de weergave op.
4. Bekijk via een lokale PostgreSQL-client de mailvoorbeelden voor deze aanvraag. Vervang `RG-123` door de getoonde referentie. Verwacht één voorbeeld per doelgroep, ook na herhaling van dezelfde aanvraag.

```sql
SELECT m.audience, m.subject, m.body
FROM rg_mail_preview AS m
JOIN rg_request AS r ON r.order_id = m.order_id
WHERE r.reference = 'RG-123'
ORDER BY m.audience;
```

De browsercontrole `python scripts/qa-commerce.py http://127.0.0.1:4490` draait vanuit de hoofdmap met Python, Playwright en Chromium. Deze controle schrijft een proefaanvraag. Gebruik hiervoor de standaardtestinstellingen.

## Terugval en productiegrens

Stop lokaal beide processen met Ctrl+C. Start vanuit de hoofdmap `npm start` in een schone terminal zonder `ROOK_CHECKOUT` voor [de bestaande e-mailroute](http://127.0.0.1:4188/bestellen). Bij een onduidelijke verzendstatus eerst de aanvraag in Admin controleren om dubbele verwerking te voorkomen. Bewaar bestaande orders en aanvragen voor controle.

**Publiceer pas na afzonderlijk akkoord.** De proef gebruikt lokale database- en cookie-instellingen. De productieomgeving heeft een afzonderlijke inrichting nodig.

- Laat de keuken voorraad, allergenen, houdbaarheid en opwarming per gerecht bevestigen. Leg bezorggebied, tarieven, cut-off, capaciteit, btw, reservering en vrijgave vast.
- Richt volgens de [Medusa-deploymentgids](https://docs.medusajs.com/learn/deployment/general) een permanente backend en aparte worker in met dezelfde versie, gedeelde PostgreSQL en Redis voor verwerking van events, workflows, caching en locks. Configureer TLS, beveiligde cookies, toegangsbeheer, verzoeklimieten, monitoring, bewaartermijnen en geteste back-ups.
- Test afzender en keukenadres in een afgeschermd postvak. Controleer herhalingen, voorraadmutaties en orderherstel vóór het vrijgeven van een betaalroute. Houd bij een latere terugval inkomende betaalmeldingen en herstelprocessen voor lopende betalingen actief.

## Wat lokaal in de browser blijft

De film, foto's en omschrijvingen komen uit de winkel. De box toont aanpassingen direct. `vuurpost:box:1` bewaart alleen gerechtcodes en aantallen. De server herkent een gast via een willekeurige HttpOnly-cookie. De winkel synchroniseert de hele box met een versienummer. Na een geweigerde toevoeging wordt de eerdere inhoud getoond. Bij een al bestaande box met te veel porties kan de gast zelf het aantal verlagen.

De winkel gebruikt de prijzen en voorraad uit Medusa. Elke controle maakt een nieuwe Medusa-winkelwagen met een eigen adres en prijsopgave, zodat een tweede formulier een eerder getoonde bon niet overschrijft. De controle blijft maximaal een kwartier geldig. De opgegeven voorkeursdag wordt opnieuw getoetst bij indienen. Na een verbindingsfout bewaart de winkel het willekeurige aanvraag-ID en de bijbehorende aantallen tijdelijk in de sessie van het tabblad. Een herhaling met die sleutel en dezelfde gastcookie geeft dezelfde referentie. Naam, e-mail en adres worden niet in de browseropslag of URL gezet.

De proef registreert aanvragen als open orders zonder voorraadreservering. De keuken controleert de voorraad opnieuw voor zij toezegt. Medusa Admin is uitsluitend voor beheerders. Controleer met name toegang, bewaartermijnen en opruiming van oude winkelwagens met adresgegevens voor productie. In de proef telt een opgeslagen aanvraag mee voor de dagcapaciteit, ook bij annulering achteraf. Spreek de vrijgave daarvan nog af.

## Aanvullende controles

Voer de Python-scripts vanuit de hoofdmap uit. Ze gebruiken uitsluitend de afgeschermde lokale proefwinkel. Het eerste en tweede script leggen elk één fictieve aanvraag vast.

```powershell
python scripts/qa-medusa.py
python scripts/qa-guest.py
python scripts/qa-panels.py http://127.0.0.1:4490
python scripts/qa-rail.py http://127.0.0.1:4490
```

De betalingstest is een losstaand technisch bewijs. Gebruik een **tweede, lege** lokale database met de exacte naam `rookgoed_provider`. Maak hiervoor een afzonderlijke kopie van de backendconfiguratie in een eigen werkmap met de winkelcatalogus, een eigen publicatiesleutel en zonder mailproviders. Pas uitsluitend daar de verbinding aan, voer de migraties en import uit en controleer of de nieuwe database geen orders of betaalsessies bevat. Voer in die map onder `commerce` vervolgens uit.

```powershell
$env:ROOK_PROVIDER_FIXTURE = 'true'
npx --no-install medusa exec ./src/scripts/test-provider.ts
```

De lokale Medusa-provider `pp_system_default` autoriseert een proefbedrag van € 30,85 voor Brisket, Mac & Cheese en verzending bij de standaardprijzen. Het script controleert de koppeling tussen order, betaalsessie en betaalcollectie en verwacht nul incasso's. Alleen de aparte testdatabase mag deze status bevatten. Deze specifieke proef gebruikt geen Mollie.

## Hostingvoorstel

De lokale proef vraagt geen nieuw abonnement. Laat de bestaande website op Vercel. Voor een beheerde Medusa-backend is [Medusa Cloud Launch](https://medusajs.com/pricing) een mogelijke start vanaf USD 99 per maand. Dit is een vanafprijs. Controleer voor een besluit de benodigde capaciteit, workerondersteuning, opslag, regio, belastingen, mailkosten en eventuele gebruikstoeslagen. Het pakket vermeldt automatische back-ups en beheerde Redis. De huidige proef draait met één proces en lokale eventverwerking. Richt de productieomgeving afzonderlijk in en voer een hersteltest uit. Er is geen abonnement of productieomgeving aangemaakt.
