# rookgoed. · RIK BBQ

[Winkel](https://rik-bbq.vercel.app/) · [Box samenstellen](https://rik-bbq.vercel.app/bestellen) · [Filmstudio](https://rik-bbq.vercel.app/studio) · [Montagehandleiding](film/LEESMIJ.md)

De winkel combineert tien gerechten, een scrollverhaal in zes hoofdstukken en een online aanvraag met bevestiging per e-mail. De winkel kiest één doorlopende film voor de schermverhouding. Bij verminderde beweging, databesparing of een videofout blijven de gerechten via productfoto’s bereikbaar. De filmstudio hoort bij dezelfde Vercel-app. Winkelbezoekers kunnen geen renders starten.

## Scrollspeler

`public/story.js` houdt de ingebouwde browserbediening intact. De camerabeweging, productinformatie en voortgang volgen dezelfde gedempte scrollpositie. Op aanraakschermen is de uitlooptijd korter.

`public/frames.js` leest de bestaande MP4 tijdens het laden en decodeert op geschikte apparaten alleen de benodigde beeldgroepen met WebCodecs. Bij onvoldoende ondersteuning, een gemelde trage verbinding of afwijkende videobestanden neemt de gewone videospeler het over. De snelle speler is afgestemd op het uitvoerformaat van `film/stitch.cjs` met 24 beelden per seconde, één stil H.264-videospoor zonder B-frames en elke vijf beelden een sleutelbeeld. Bewaar bij een nieuwe montage de bijpassende tijdstippen in `public/films.js`.

## Winkel controleren

Start de website met `npm start`. Met Playwright voor Python en Chromium geïnstalleerd draait `python scripts/qa-storefront.py` de browsercontrole op acht schermformaten. Geef eventueel de basis-URL als eerste argument en een map voor schermafbeeldingen als tweede argument mee. De controle gebruikt nieuwe browserprofielen en leest de samengestelde e-mail zonder deze te versturen.

De controle dekt onder meer schermrotatie tijdens het scrollen, de overgang naar de BBQ-box, focus na een verwijdering, aantallen, bedragen, veldcontroles en de terugknop. Pas de verwachte bedragen en ontvanger in de controle aan bij prijswijzigingen of een nieuwe bestelkoppeling.

Met `python scripts/qa-rail.py` controleer je de tien miniaturen op de voortgangslijn, wijzigingen in porties, Herstel en het bewaren van de box bij de overstap naar de menukaart. Dezelfde optionele argumenten zijn beschikbaar. Het script verstuurt geen bestellingen.

## De BBQ-box samenstellen

De drie voorstellen in `public/bundles.js` schalen mee met het aantal eters. De prijzen en de portiegewichten komen uit `public/catalog.js`. In een gevulde box verandert het aantal eters alleen de prijs per persoon. Een extra menu voegt de aangegeven porties toe. De knop Herstel draait die toevoeging in één keer terug.

`public/feast.js` toont de schalen en de bewerkbare bon. `public/serve.js` ondersteunt slepen vanaf de foto met een muis en vanaf de plusknop op een aanraakscherm. Klikken, tikken en het toetsenbord blijven werken.

`python scripts/qa-feast.py` controleert de menuvoorstellen, porties, bedragen, bewerkbon, mobiele bestelbalk en het behoud van de bestaande box. De optionele argumenten zijn de basis-URL, een map voor schermafbeeldingen en de browserengine. Deze test opent geen e-mailprogramma.

## Studio activeren op Vercel

De repository bevat de build en routes in `vercel.json`. Gebruik de projectroot met framework **Other**. De website en de bestelmail werken ook zonder studio-instellingen.

1. Maak voor deze studio een aparte persistente **Upstash Redis**-database met uitgeschakelde automatische verwijdering bij een volle database. Gebruik één primaire regio. Bewaar de database tussen deployments. De boekhouding van de gereserveerde credits staat hierin.
2. Open **Settings → Environment Variables** van het project `rik-bbq`. Stel de volgende waarden uitsluitend in voor **Production**. Markeer de drie geheimen als sensitive. Zet nooit wachtwoorden, sleutels of exports in Git, chat of frontendcode.

| Variabele | Waarde |
| --- | --- |
| `RIK_ORIGIN` | `https://rik-bbq.vercel.app` of het exacte vaste HTTPS-domein, zonder slash achteraan |
| `RIK_ADMIN_SECRET` | Geheim beheerderswachtwoord uit de eerste opdracht hieronder. Bewaar dit in een wachtwoordmanager |
| `RIK_OAUTH_KEY` | Afzonderlijke geheime encryptiesleutel uit de tweede opdracht. Precies 32 bytes als standaard base64 inclusief afsluitende = |
| `UPSTASH_REDIS_REST_URL` | REST URL van de database, zonder slash achteraan, op een subdomein van upstash.io |
| `UPSTASH_REDIS_REST_TOKEN` | Geheim REST-token met lees- en schrijfrechten |
| `RIK_ENABLE_RENDER` | Begin met `false`. Alleen exact `true` opent de opnamestappen |
| `RIK_MAX_CREDITS` | Optioneel. Standaard en bovengrens 55 per opname |
| `RIK_BUDGET_CREDITS` | Optioneel. Standaard en bovengrens 660 voor beide films samen |

Maak de twee waarden afzonderlijk aan in een privéterminal met Node.js. Kopieer elke uitvoer alleen naar de bedoelde geheime variabele en de eigen wachtwoordmanager.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

3. Start na aanpassing van de variabelen een nieuwe Production-deployment. Open `/studio` op exact het ingestelde domein en log in met het beheerderswachtwoord. Gebruik een browser en netwerk waarop je toegang tot Higgsfield hebt. Kies **Higgsfield koppelen**, verleen daar toegang voor het juiste account en controleer na terugkeer het tegoed. Voor deze stap zijn geen betaalde videoaanvragen nodig.
4. Zet voor de opnamen `RIK_ENABLE_RENDER=true` en voer opnieuw een deployment uit. Iedere opname vraagt een eigen bevestiging met de actuele prijs. Zet de schakelaar na afloop terug op `false` en voer opnieuw een deployment uit. Ontkoppelen verwijdert de lokale machtiging. Trek bij beëindiging ook de toestemming bij Higgsfield in.

De [officiële Higgsfield-koppeling](https://higgsfield.ai/creator-hub/help-center/integrations/how-do-i-connect-higgsfield-to-ai-agent) vraagt een eigen aanmelding. De kosten gaan van het [gekoppelde Higgsfield-tegoed](https://higgsfield.ai/creator-hub/help-center/integrations/what-is-higgsfield-mcp). Er is geen toegang tot andere apps nodig.

## Twee scrollfilms maken

- Kies Desktop 16:9 of Mobiel 9:16. Elke reeks heeft zes doorlopende scènes. Het openingsbeeld en de twaalf opdrachten staan vast. De adapter vraagt Seedance 2.0 om vier seconden op 1080p voor desktop en acht seconden op 720p voor mobiel.
- Bij een prijsaanvraag gaat het eerste beeld naar de mediabibliotheek van Higgsfield. De prijsopgave geldt vijf minuten en is aan één beheersessie en verbinding gebonden. Annuleren start geen video. Het geüploade beeld kan wel in de mediabibliotheek blijven staan.
- Sla een gereed resultaat op in bijvoorbeeld `film/bron/desktop/01.mp4`. Voor de volgende prijsaanvraag gebruikt de studio automatisch het laatste beeld van de voltooide scène in hetzelfde formaat. Laat het uploadveld leeg voor deze optie. Een handmatig gekozen afbeelding heeft voorrang. Volg de [instructies voor beide formaten en de eindmontage](film/LEESMIJ.md). Gebruik alleen eigen BBQ-beelden. De studio accepteert als handmatige invoer één JPEG of PNG tot 2,8 MB in de juiste verhouding.
- Controleer de aansluitingen en publiceer daarna de nieuw aangemaakte webclips en `public/films.js` samen via Git. De bronbestanden en lokale controlebeelden blijven buiten de repository. De studio publiceert zelf geen uploads.

## Beveiliging en storingen

De server accepteert alleen de vastgelegde bewerkingen voor deze productie. De browser ontvangt geen OAuth-tokens, Redis-sleutels of algemene doorstuurfunctie. De studio gebruikt een beveiligde cookie van vier uur, herkomstcontrole, een limiet op inlogpogingen en OAuth met PKCE. De tokenopslag gebruikt AES-256-GCM. Bescherm toegang tot Vercel, Redis en de repository. Een wisseling van de encryptiesleutel vereist opnieuw verbinden.

- **Studio nog niet ingericht** — controleer het productiedomein en de vijf verplichte waarden. Op previews en de lokale server blijft de studio uitgeschakeld.
- **Aanmelden mislukt** — na configuratie moet `/api/higgsfield/client.json` openbaar leesbare JSON met de juiste callback opleveren. De server verwacht OAuth-discovery, S256 en ondersteuning voor een client-ID als metadata-URL. De callback is `/api/higgsfield/callback`. Externe inlogdomeinen buiten Higgsfield worden geweigerd. De compatibiliteit met het concrete account vereist een live controle.
- **Upload geweigerd** — de adapter accepteert standaard HTTPS-media op subdomeinen van higgsfield.ai. Alleen als Higgsfield de exacte AWS S3-uploadhost bevestigt, kan `HIGGSFIELD_UPLOAD_HOST` die ene hostnaam bevatten, zonder schema of pad. De PUT vereist een ondertekende URL. Gebruik geen jokertekens. Voor de automatische beeldoverdracht haalt de server alleen de vorige eigen opname van de vaste distributie `d8j0ntlcm91z4.cloudfront.net` op. FFmpeg leest het laatste frame en het tijdelijke bestand wordt verwijderd. Afwijkende resultaatdomeinen vereisen een geverifieerde aanpassing van de adapter.
- **Prijs gewijzigd of onvoldoende saldo** — er wordt geen start verzonden. Een nieuwe prijsaanvraag vergelijkt de kosten opnieuw met saldo, limiet per opname en totaalbudget.
- **Status onbekend** — controleer de opdracht in het gekoppelde account. De server boekt het geschatte bedrag vóór verzending en herhaalt geen onzekere start. De scène blijft geblokkeerd totdat de beheerder de boeking heeft gecontroleerd. Ook mislukte pogingen tellen conservatief mee. Wis het register niet. Een reservering is geen factuur. Uitgaven buiten deze studio vallen buiten de limiet.
- De OAuth- en providertests gebruiken gesimuleerde antwoorden. Controleer aanmelding, saldo en een eerste offerte voordat je de eerste betaalde scène bevestigt. Het resultaat kan een tijdelijke downloadlink zijn. Bewaar het bronbestand tijdig.

## Ontwikkelen en testen

Gebruik Node.js 22 met npm. De lokale server luistert alleen op [127.0.0.1:4188](http://127.0.0.1:4188). Het testcommando doet geen betaalde aanvragen.

```sh
npm ci
npm test
npm run build
npm start
```

`public/` bevat de site en de studio-interface. De build kopieert deze naar `dist/`. De serverfuncties staan in `api/`, de private modules in `lib/`. Lettertype- en pictogramlicenties staan bij de bestanden in `public/assets/`.

## Bestelaanvragen

Op [Bestellen](https://www.rookgoed.nl/bestellen) verstuurt de klant de aanvraag direct naar de Medusa Order Module. Een RG-nummer betekent dat de aanvraag is opgeslagen. De klant betaalt niets bij het aanvragen. De server berekent het subtotaal met de prijzen uit de catalogus. Beschikbaarheid, volledig adres, bezorgdag, bezorgkosten en betaling volgen per e-mail.

1. Open [Keuken](https://www.rookgoed.nl/keuken) met de studiocode en kies **Verversen** voor de laatste aanvragen. De lijst bevat de 200 meest recente aanvragen. Er gaat geen automatische e-mail uit.
2. Controleer porties, beschikbaarheid, allergenen en bezorging. Open het mailconcept en vul alle velden tussen blokhaken in. Controleer het totaal en verstuur vanuit je eigen mailprogramma.
3. Werk de status in de keuken bij. Een wijziging van de werkstatus int geen betaling en verstuurt geen bericht.

In productie gebruikt `ROOK_CHECKOUT=manual` de eigen Supabase-verbinding `ROOK_POSTGRES_URL` op Vercel. Gebruik hiervoor uitsluitend de afzonderlijke orderdatabase. De productiebuild installeert de migraties, beperkt tabeltoegang en controleert de ordermodule. Upstash beheert sessies en verzoeklimieten. De Studio en Keuken hebben gescheiden sessies. Houd de geheime instellingen uitsluitend op de server. Mollie en de lokale betaalproeven blijven uitgeschakeld. Zonder de online configuratie gebruikt een nieuwe build het oude e-mailformulier. Voor lokaal gebruik van de module is `ROOK_DATABASE_URL` een afzonderlijke PostgreSQL-database en initialiseert `node scripts/migrate-orders.cjs` het schema.

## Identiteit

De SVG-component in public/rookgoed.js en de koppeling in public/identity.js gebruiken dezelfde tijdlijn als de scrollfilm. Bij een nieuwe montage blijven de productcodes en tijdstippen in story.js en films.js leidend. De onderdelen van de huisstijl staan in public/assets.

Het primaire headerlogo krijgt via `public/ember.js` een incidenteel merkmoment van 4,2 seconden: gloed, een korte vlam en fijne rook. De eerste start wacht op drie seconden stabiele zichtbaarheid. Daarna volgt 35–55 seconden rust, maximaal drie starts per tabsessie. Teller en eerstvolgende start blijven bewaard bij navigeren en herladen. Hover start geen extra beweging. Menu’s, dialogen, formulierfocus en een verborgen tab blokkeren nieuwe starts.

De werkelijk gerenderde kooldiameter bepaalt de variant: vanaf 7 px de volledige sequentie bij voldoende vrije ruimte, van 6 tot 7 px uitsluitend gloed, onder 6 px statisch. Op kleine kooltjes worden alleen vlam en rook iets groter getekend, rond hetzelfde aanhechtingspunt. Daardoor blijft de ontbranding ook in het normale desktop- en mobiele woordmerk leesbaar; de logobasis verandert niet van maat. De ruimtemeting gebruikt dezelfde schaal als de tekening. Bij `prefers-reduced-motion: reduce` blijven de effectlagen stil en worden geen effecttimers gepland. `node --test test/ember.test.mjs` controleert de timing, sessiegrens, onderbrekingen, herladen, formaten en opruiming.
