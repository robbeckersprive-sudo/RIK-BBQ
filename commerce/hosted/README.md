# rookgoed. | Mollie-testcheckout

De proef staat los van de klantaanvragen. Gebruik alleen de fictieve gast. Alle bedragen zijn testbedragen, inclusief € 6,95 fictieve bezorgkosten. De proef verstuurt geen klantmail en geeft geen bestelling door aan de keuken.

## Testen op rookgoed.nl

1. Open [de keuken](https://www.rookgoed.nl/keuken) met je bestaande studiocode. De code is dezelfde als voor de studio. Kies **Testcheckout** naast **Verversen** of tik op het kaarticoon. Gebruik steeds **www.rookgoed.nl**. Een login op een ander domein deelt geen sessie.
2. De [testcheckout](https://www.rookgoed.nl/proef) gebruikt de bestaande keukensessie voor toegang en een aparte cookie voor de proefbox. Een bezoeker zonder keukensessie kan geen proeforder aanmaken of bekijken. **Proef nog niet ingericht** betekent dat de server de proefconfiguratie weigert. De gewone aanvraag blijft werken.
3. Na inrichting kies je gerechten, controleer je de testbon en kies je **Testmethoden controleren**. Kies vervolgens **Naar Mollie in testmodus**. Gebruik uitsluitend de testmogelijkheden van Mollie.
4. Houd **Bron van de status** en **Webhook** apart in het oog. Een geslaagde betaling kan eerder verschijnen dan de melding. Klik zo nodig op **Status controleren**. Open de pagina opnieuw in dezelfde browser om een open poging te hervatten. Bij een verlopen login log je eerst opnieuw in bij de keuken.
5. Bij een definitieve uitkomst kun je een nieuwe proef starten. Zie je **Controle nodig**, controleer dan eerst de poging in het testprofiel. Er volgt geen automatische tweede betaling.

## Vercel eenmalig inrichten als beheerder

Gebruik het bestaande project [rik-bbq](https://vercel.com/rob-beckers-projects/rik-bbq/settings/environment-variables) van rob-beckers-projects, gekoppeld aan RIK-BBQ. Kies alleen **Production** omdat de besloten proef op het bestaande www-domein draait. Hier is Production het implementatiedoel. De Mollie-verbinding accepteert uitsluitend testmodus. De API controleert het project, het domein, de omgeving en de bestaande handmatige bestelmodus. Een willekeurige Preview of andere projectkopie blijft geblokkeerd.

1. Reserveer een **nieuwe, afzonderlijke PostgreSQL-testdatabase** met publieke TLS-certificaatketen. Lokale [SQLite-opslag is ongeschikt voor Vercel Functions](https://vercel.com/docs/functions/runtimes). Gebruik geen productiecluster of Medusa-verbinding. Maak als beheerder een lege database en een afzonderlijke beperkte login die beide `rookgoed_mollie_test` heten. De login moet kunnen verbinden, heeft geen groepslidmaatschap of beheerdersrechten en mag geen eigenaar zijn.
2. Voer eenmalig als database-eigenaar [vercel/schema.sql](vercel/schema.sql) uit in die lege testdatabase. Het script weigert een verkeerde naam, bestaande applicatietabellen en te ruime rechten. De runtime controleert opnieuw de testmarkering en de rol. Gebruik een directe host op poort 5432 met een vertrouwd certificaat. Een leverancier met verplichte andere gebruikersnamen, poorten of een privé-CA vereist een aanpassing.
3. Voeg bij **Settings → Environment Variables** uitsluitend onderstaande projectspecifieke variabelen toe. Gebruik geen publieke prefix, lokale projectbestanden, logs of chat. Laat `ROOK_CHECKOUT`, `ROOK_POSTGRES_URL` en de overige winkelinstellingen ongewijzigd.

| Naam | Type | Waarde die de beheerder zelf invoert |
| --- | --- | --- |
| `ROOK_MOLLIE_TEST_POSTGRES_URL` | Secret | PostgreSQL-URL met genoemde login en database, een URL-gecodeerd wachtwoord, een kleine-letter-DNS-hostnaam en poort 5432. Laat queryparameters en fragment weg. TLS met certificaatcontrole is verplicht in de adapter. |
| `MOLLIE_TEST_API_KEY` | Secret | Bestaande Test API key van je Mollie-profiel. Een live sleutel wordt geweigerd. |
| `ROOK_MOLLIE_TEST` | Config | `isolated-v1` om de proef expliciet aan te zetten. |

4. Voer na het opslaan een **Redeploy** uit van de actuele hoofdversie in Production. [Vercel past wijzigingen alleen toe op nieuwe deployments](https://vercel.com/docs/environment-variables). Een opgeslagen [Secret](https://vercel.com/docs/environment-variables/sensitive-environment-variables) is alleen vervangbaar. Rond lopende proeven eerst af. Voor uitschakelen verwijder je de activeringswaarde en deploy je opnieuw. Controleer bij een rotatie ook oudere, nog toegankelijke deployments.
5. Controleer de proef in de keuken en test de methoden apart. Er is geen tunnel of accountwebhook nodig. De server stuurt per betaling een vaste retour naar `/proef?order=…` en een openbare melding naar `/api/proef?poging=…`. Alleen het tweede pad accepteert een formulier zonder login. Een onbekende poging, onjuist bedrag, verkeerde valuta, verkeerde metadata of live modus wordt geweigerd. Een geslaagde retour is geen bewijs van webhookbezorging.
6. Vercel bewaart de reservering vóór de eerste provideroproep. Bij een onderbroken POST blijft de poging bestaan. De server probeert deze POST niet automatisch opnieuw vanuit een andere instantie. Een geldige vroege webhook kan de koppeling herstellen. Zonder bevestiging volgt na 15 minuten bij hercontrole handmatige controle. Vercel werkt via webhook, terugkeer en statusverzoeken. Er is geen permanent lokaal proces nodig.

De activatie en het SQL-script zijn handmatige stappen. De applicatie maakt zelf geen accounts, sleutels of databases aan. Deze proef wijzigt de productieorders niet. Bij een ongewijzigd Medusa-schema van versie 68d7949 slaat de productiebouw van dit project de bestaande migratiestap over. Bij wijzigingen in de gecontroleerde migratiebestanden of dependencies wordt deze weer uitgevoerd. Een nieuwe productiedatabase moet afzonderlijk worden geïnitialiseerd.

## Lokaal met het testpaneel

Start het meegeleverde PowerShell-script **Start-RookgoedTestpaneel.ps1** uit het lokale pakket of gebruik vanuit de projectmap `node commerce/hosted/panel.mjs --isolated` op de ingerichte Windows-computer. De lokale proef gebruikt Node 22.14 en de al aanwezige gecontroleerde cloudflared-versie. De tunnelsoftware zit buiten het pakket.

1. Open [het lokale paneel](http://127.0.0.1:4574/) en kies **Start webhookverbinding**. Alleen de aparte callbackserver krijgt een tijdelijk [HTTPS-adres](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). Deel geen tunnel naar een paneel- of winkelpoort.
2. Vul je eigen testwaarde uitsluitend in het afgeschermde lokale veld in en kies **Controleer en verbind**. De server controleert profiel en methoden. Open de proefwinkel vanuit het paneel in hetzelfde browserprofiel.
3. Houd het paneel en de verbinding actief tot de laatste melding is verwerkt. Kies **Verbreken & wissen**. Alleen het tabblad sluiten beëindigt de sessie niet. Na maximaal één uur stopt de sessie. Testorders blijven afzonderlijk lokaal bewaard. Een nieuwe tunnel herstelt oude webhookadressen niet.
4. Bewaar voor handmatig hergebruik de waarde in je eigen wachtwoordmanager. Voor een eventuele blijvende Windows-koppeling past [Referentiebeheer](https://support.microsoft.com/nl-nl/windows/security/credential-manager-in-windows) met een generieke Windows-referentie onder `rookgoed/mollie/test` en een aparte gebruikersnaam `rookgoed-test`. De server zou die alleen na een bewuste lokale actie mogen opvragen via [CredReadW](https://learn.microsoft.com/en-us/windows/win32/api/wincred/nf-wincred-credreadw). Dit is een ontwerpkeuze voor later. Het huidige paneel bewaart de sleutel alleen in het procesgeheugen. Er is geen synchronisatie met Vercel.

## Betalingen controleren

De [Methods API](https://docs.mollie.com/reference/list-methods) geeft een indicatie per bedrag. Controleer tijdens de [Mollie-test](https://docs.mollie.com/reference/testing) afzonderlijk iDEAL, PayPal en creditcard voor zover aangeboden. Andere methoden blijven beschikbaar. Noteer per proef het TEST-nummer, bedrag, gekozen methode, gerapporteerde methode, definitieve status en webhookontvangst. Controleer ook annulering, mislukking en verloop voor zover de gehoste testpagina dit biedt. Gebruik geen werkelijke betaalgegevens. Stop als er geen duidelijke testmodus is.

## Lokale simulatie zonder Mollie

Werk vanuit de hoofdmap van de uitgepakte bestanden of de lokale RIK-BBQ-werkkopie. De controle is uitgevoerd met Node.js 22.14.0 en de ingebouwde, in deze Node-versie nog experimentele module `node:sqlite`. Er is geen pakketinstallatie nodig. Gebruik een lege terminalomgeving zonder applicatie- of productievariabelen.

```powershell
node commerce/hosted/server.mjs --isolated --mock
```

Open [de lokale proefwinkel](http://127.0.0.1:4571/) op dezelfde computer. Draait de simulatie al, dan kun je deze direct openen. Stop een zelf gestarte server in de bijbehorende terminal met Ctrl+C.

1. De standaardbox bevat Brisket voor € 16,95 en Mac & Cheese voor € 6,95. Het subtotaal is € 23,90. De fictieve gekoelde bezorging van € 6,95 maakt het testbedrag € 30,85.
2. Pas de porties aan of voeg een van de andere gerechten toe. De proefgrens van vijf per gerecht en de bezorgkosten dienen alleen om te testen. Er is geen voorraadreservering.
3. Kies **Testmethoden controleren**. In de simulatie zijn alle resultaten fictief.
4. Kies **Naar de simulatie**. Selecteer een fictieve methode en uitkomst. Kies of de gesimuleerde melding voor of na de terugkeer komt of helemaal wegblijft.
5. Controleer het TEST-nummer, bedrag, resultaat en de bron van de status. Ververs dezelfde pagina. Een open betaling blijft hervatbaar. Bij een lopende autorisatie kun je in de simulatie de uitslag alsnog bepalen. Na een mislukte, geannuleerde of verlopen betaling start je expliciet een nieuwe poging met dezelfde gerechten.

## Waarom deze opzet

| Onderdeel | Huidige winkel | Afzonderlijke proef |
| --- | --- | --- |
| Eerste stap | De gast vraagt een box aan | De fictieve gast controleert een testbon |
| Beschikbaarheid | De keuken controleert de aanvraag | Geen capaciteit of voorraad gereserveerd |
| Bezorging | Dag, adres en kosten volgen per e-mail | Fictief bedrag vooraf, geen echte bezorging |
| Betaling | Achteraf handmatig afstemmen | Meteen na de testbon naar de gehoste testpagina |
| Registratie | RG-nummer via de Medusa-ordermodule | Afzonderlijke TEST-order vóór de betaalpoging, met apart statusverloop |

De live route gaat van `public/order.js` en `public/manual.js` via `api/orders.mjs` en `lib/orders.mjs` naar `lib/medusa-orders.cjs`. De bestaande Medusa-proef in `commerce/src/lib/mollie.ts` geeft iDEAL expliciet mee en vereist een andere server, configuratie en testdatabase. Beide paden zijn ongemoeid gelaten. Dit prototype gebruikt `public/catalog.js` en de bestaande afbeeldingen en lettertypen. De betaling, orderopslag, sessie en retour zijn apart uitgevoerd. Een test met de Medusa-betaalprovider, echte voorraad, verwerking door de keuken of terugbetaling valt hier buiten.

De [Payments API](https://docs.mollie.com/reference/create-payment) past bij één vooraf berekend testbedrag en een bestaande orderregistratie. De [Mollie-hosted checkout](https://docs.mollie.com/docs/accepting-payments) verzorgt de betaalgegevens. Er is geen kaartformulier bij rookgoed. De server stuurt geen `method`, restrictielijst of `testmode`. De specifieke test-API-key bepaalt de modus. Na controle van de betaal-URL navigeert de browser via GET naar `_links.checkout.href`. Bij expliciet annuleren wordt dezelfde retourroute gebruikt. Alleen de providerstatus bepaalt het resultaat.

## Controle en herstel

- Serverbedragen zijn gehele centen. De browser stuurt productcodes en aantallen. De server berekent de bon opnieuw en vergelijkt die met de eerder getoonde versie. Onbekende velden, meegegeven prijzen, dubbele regels, onjuiste aantallen en afwijkende bonnen worden geweigerd.
- Het lokale paneel en de lokale winkel luisteren alleen op loopback. De simulatie en Mollie-test hebben verschillende sessiecookies en verschillende SQLite-bestanden in `commerce/hosted/.local/`. De lokale opslag gebruikt transacties, unieke referenties, WAL en volledige synchronisatie. Openstaande en afgesloten proeforders blijven na herstart op schijf. De gastcookie blijft één dag geldig. Het prototype heeft geen beheer- of opschoonbeleid voor echte orders. De testmap hoort buiten versiebeheer en buiten het overdrachtspakket.
- Eerst wordt de order met poging vastgelegd. De `Idempotency-Key` is de vaste poging-ID. Lokaal geldt bij een onbekende POST-uitkomst het volgende. De server hergebruikt in hetzelfde proces dezelfde poging tot maximaal 45 minuten. Dit blijft binnen [Mollies venster voor idempotentie](https://docs.mollie.com/reference/api-idempotency). Bij een onzekere uitkomst zonder opgeslagen betaal-ID na herstart in de Mollie-modus volgt handmatige controle. Start dan geen nieuwe betaling zonder de poging in het testprofiel te controleren.
- Dit gebruikt de [klassieke webhook per betaling](https://docs.mollie.com/reference/webhooks). De tijdelijke gateway accepteert alleen `POST /webhook/<poging>` met een klein formulier met exact één `id=tr_…` en `GET /return?order=<uuid>` voor een vaste 303-terugkeer. Er hoeft niets in het account geregistreerd te worden. De webhook is een onbewezen signaal. De route implementeert geen handtekening van de andere webhookvariant.
- De server koppelt het ID aan de bekende poging en vraagt via [Get payment](https://docs.mollie.com/reference/get-payment) de actuele betaling op. Hij controleert modus, betaal-ID, order- en pogingmetadata, bedrag en valuta. Een webhook, redirect, queryparameter of creatierespons alleen kan geen proeforder op betaald zetten. Tijdelijke fouten geven 503 zodat opnieuw geprobeerd kan worden. Herhaalde meldingen leveren één statusboeking op. Bij een afwijkend bewijs volgt controle. Een definitieve status wordt niet teruggedraaid door een late of tegenstrijdige melding.
- De lokale server controleert lopende betalingen elke 45 seconden zolang hij draait. `open`, `pending` en `authorized` gelden niet als betaald. Alleen bevestigd `paid` geldt als geslaagde proefbetaling. Bij `failed`, `expired` en `canceled` is een expliciete nieuwe proef met de opgeslagen gerechten mogelijk. Een TEST-order stuurt nooit een bericht of leveropdracht.
- De lokale testcheckout gebruikt één proces. Hij is niet bedoeld als productie-implementatie, publieke webserver of vervanging van de Medusa-orderadministratie.

## Gecontroleerd met mocks

```powershell
node --test "commerce/hosted/test/*.test.mjs"
node --test "commerce/hosted/vercel/test/*.test.mjs"
```

32 lokale tests geslaagd. De tests gebruiken tijdelijke SQLite-bestanden, loopbackverzoeken en onderschepte antwoorden. Hieronder vallen zes gelijktijdige starts, dubbele webhooks, gemanipuleerde bedragen, een verkeerde valuta of orderkoppeling, geweigerde configuraties, herstart, tijdelijke uitval, statusconflicten en vier methoden via de adapter met een vervangen netwerktransport.

De optionele browsercontrole vereist reeds aanwezige Python, Playwright en Chromium en een draaiende simulatie. Start die controle met `python commerce/hosted/test/browser.py`. Hij laat alleen verkeer naar de lokale simulator toe. Hij legt extra fictieve orders en schermafbeeldingen vast in de lokale testmap.

| Negen geslaagde browserscenario’s | Inhoud |
| --- | --- |
| 3 geslaagde betalingen | iDEAL met melding vooraf, PayPal met vertraagde melding, kaart zonder melding |
| 3 negatieve uitkomsten | Bancontact mislukt, iDEAL geannuleerd, kaart verlopen |
| 3 tussenstappen | PayPal in behandeling, kaart geautoriseerd, iDEAL open, daarna dezelfde proef hervat |

Daarnaast zijn 15 controles van de Vercel-code uitgevoerd met gesimuleerde opslag en API-antwoorden. Deze controles zijn geen Mollie-integratietest. Er is geen bewijs van echte methodenbeschikbaarheid of webhookbezorging via internet.

## Nog te beslissen voor de winkel

Beslis afzonderlijk of betalen pas na bevestiging van beschikbaarheid en bezorgkosten gebeurt, of dat die controles ooit vóór afrekenen plaatsvinden. Voor een eventuele live koppeling zijn ook het bezorgtarief, de reserveringsduur, wijzigingen na betaling, terugbetalingen en de aansluiting op Medusa en klantcommunicatie nog open. Geen van de proefwaarden is een voorstel voor productiebeleid.
