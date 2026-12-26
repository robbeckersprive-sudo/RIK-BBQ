# rookgoed. | Betaalproef met Medusa

De winkel draait in een afzonderlijke **lokale simulatie**. Via de Medusa-provider praat de backend met een lokale implementatie van de Mollie-betalings- en restitutie-API. Alle bedragen, adressen en betaaluitkomsten zijn testgegevens. Er zijn geen externe betaalopdrachten, e-mails, uitleveringen of abonnementen gestart. De oude e-mailroute blijft de standaard. De aanvraagproef van fase 1 gebruikt een eigen database en eigen poorten.

## De proef bekijken

1. Open [de bestelpagina](http://127.0.0.1:4492/bestellen). Kies **De klassiekers** voor twee eters en open **Mijn box**.
2. Gebruik fictieve gegevens zoals Robin Proef, robin@example.test, Proefstraat 12 A, 1012 AB Amsterdam. Kies een voorkeursdag. Controleer het totaal van € 40,35 voor de gerechten plus € 6,95 gekoelde bezorging.
3. Kies **Bestellen en betalen**. De simulator toont de testuitkomsten. Bij **Betaald** krijg je een bestelnummer, de inhoud van je box en de link naar opwarminstructies. Sluit de bon om verder te winkelen.
4. Probeer ook **Geannuleerd** of **Verlopen**. De gerechten blijven in je box. Bij **In behandeling** en **Geautoriseerd** wacht de winkel op de definitieve status. Gebruik in de simulator **Kies de testuitkomst** om dezelfde poging alsnog af te ronden.
5. Open [Betalingen in Medusa Admin](http://127.0.0.1:9082/app/betalingen). Kies een RG-nummer voor de order en **Bekijk testbetaling** voor de retourlink. Controleer de regels, de reserveringen, de betaalstatus en de voorkeursdag. Een open of geautoriseerde betaling geeft de keuken geen opdracht. Een bevestigde testorder wordt ook nooit bereid of verzonden.
6. **Opnieuw controleren** haalt de actuele status bij de provider op. Gebruik bij een afwijking eerst deze actie en onderzoek de betaling vóór een nieuwe poging. Een late betaling na annulering blijft als uitzondering in het overzicht, ook als je de controle herhaalt. Behandel deze handmatig. Controleer ook een eventuele latere order op hetzelfde winkelmandje.
7. Test een gehele of gedeeltelijke terugbetaling via **Betalingen → Testterugbetaling**. Vul het bedrag in euro's in, controleer, vink de bevestiging aan en bevestig nogmaals. Bij een open restitutie mag geen tweede opdracht worden gemaakt. De boeking in Medusa volgt wanneer de provider de restitutie bevestigt. Een terugbetaling annuleert geen artikelen en verwerkt geen fysieke retour of automatische voorraadcorrectie. Controleer deze apart. Gebruik hiervoor de specifieke testknop in het betaaloverzicht.

## Opnieuw opbouwen

Begin op de fase-2-branch. Gebruik de basisinstallatie in [README.md](README.md) met Node 22.24, PostgreSQL 17 en Medusa 2.25.5. Voer geen installatie uit over de bestaande winkel of fase 1. Gebruik voor alle testgegevens een lege database en eigen secrets. Configureer vóór de eerste migratie het bestand `commerce/.env` op basis van `.env.example`.

| Variabele | Lokale waarde |
| --- | --- |
| DATABASE_URL | Eigen lokale database, voor deze proef rookgoed_pay op 127.0.0.1 en poort 55481 |
| MEDUSA_BACKEND_URL, ADMIN_CORS, AUTH_CORS | http://127.0.0.1:9082 |
| STOREFRONT_URL, STORE_CORS | http://127.0.0.1:4492 |
| PORT | 9082 |
| ROOK_TEST_MODE | true |
| ROOK_PAY_MODE | simulator |
| ROOK_SIM_TOKEN | Een eigen willekeurige waarde van minimaal 32 tekens, zonder API-sleutelprefix |
| JWT_SECRET, COOKIE_SECRET, ROOK_BRIDGE_KEY | Drie eigen willekeurige waarden van minimaal 32 bytes elk |
| MOLLIE_TEST_API_KEY, MOLLIE_WEBHOOK_URL | Leeg laten voor de lokale simulator |

Voer in `commerce` de volgende opdrachten uit. Geef de beheerdersuitnodiging alleen aan de eigen beheerder.

```powershell
npm ci
npm run migrate
npm run seed
npx --no-install medusa exec ./src/scripts/connect-mollie.ts
npm run check
npm test
npm run build
npx --no-install medusa user -e beheer@example.test --invite
```

Open drie terminals in `commerce`. Voer de eerste twee opdrachten elk in een apart venster uit. Ga in het derde venster naar de gecompileerde server en start Medusa.

```powershell
node --env-file=.env simulator.mjs
node preview.mjs
Set-Location .medusa/server
node --env-file=../../.env ../../node_modules/@medusajs/cli/cli.js start --host 127.0.0.1 --port 9082
```

Als de keukenkaart onderaan staat, kies dan in een order **Customize layout → Customize page**, sleep de kaart omhoog en sla de weergave op. Het beheer toont de laatste honderd pogingen met uitzonderingen vooraan. Voor orders die buiten dit venster vallen blijft de kaart bij ontbrekende verificatie op pauze. Breid het overzicht voor productie uit met paginering en gerichte opvraging per poging.

## Technische keuzes

De bestaande frontend vraagt via `/api/commerce` de eigen server om een prijsopgave en een betaalpoging. De persoonlijke gastcookie is HttpOnly. Alleen het vastgelegde bedrag van de server telt. Een terugkeer vanuit de browser leest uitsluitend de status. De winkel bewaart geen adresgegevens in lokale opslag. De PostgreSQL-tabellen `rg_request`, `rg_attempt`, `rg_refund` en `rg_mail_preview` leggen controlepunten vast. Wijzigingen voor dezelfde gast worden geserialiseerd. Alleen de betaalde versie van de box wordt gewist.

De provider `pp_mollie_rookgoed` gebruikt de [Medusa-betaalflow](https://docs.medusajs.com/resources/commerce-modules/payment/payment-flow) met een eigen [Payment Module Provider](https://docs.medusajs.com/resources/references/payment/provider). De [communitymodule van VariableVic](https://github.com/VariableVic/mollie-payments-medusa) is onderzocht. De opgehaalde MIT-versie 0.0.13 heeft peer dependencies op Medusa 2.5.1. De laatst vermelde npm-wijziging was 29 april 2025. De bron bevat webhook- en restitutielogica. Het gepubliceerde pakket bevatte geen meegeleverde tests die deze proef dekken. De auteur meldt dat de module geen praktijktest in een livewinkel heeft gehad. Voor de gebruikte Medusa-versie en het herstel na verlies van een melding is een eigen, afgeschermde implementatie gekozen. De module van VariableVic is niet geïnstalleerd.

[Hosted Checkout](https://docs.mollie.com/docs/accepting-payments) ontvangt het EUR-bedrag met twee decimalen, een vaste omschrijving en een willekeurig kenmerk. De browser mag alleen naar een gecontroleerd betaaladres. De klassieke webhook op `/webhooks/mollie` is een signaal. De backend leest de betaling met zijn eigen autorisatie opnieuw uit en controleert de omgeving, betaal-ID, poging, sessie, valuta en het bedrag. Pas na betaalstatus paid en controle van de Medusa-order volgt de lokale boeking met capture en de bevestiging voor gast en keuken. De provider doet bij capture geen tweede betaalverzoek.

Bij een storing hergebruikt de server de betaalcollectie, sessie en eventuele order. De hersteltaak draait elke minuut. [Mollie documenteert een herhaaltermijn van een uur](https://docs.mollie.com/reference/api-idempotency). Bij een onzekere uitkomst wordt een nieuwe POST met dezelfde sleutel na vijftig minuten geblokkeerd en volgt handmatige controle. Voor [terugbetalingen](https://docs.mollie.com/docs/refunds) geldt een aparte, stabiele sleutel. De simulator slaat zijn eigen toestand op in een privébestand. Wis dit bestand niet terwijl de database nog naar de proefbetalingen verwijst.

## Controles en terugval

Voer vanaf de hoofdmap met beide proefservers en de simulator actief de volgende controles uit. De Python-controles vereisen Playwright met Chromium en maken fictieve orders. Voer de boekingscontrole uit vóór handmatige afhandeling.

```powershell
npm test
npm run build
python scripts/qa-pay.py
python scripts/qa-pay-ui.py
Set-Location commerce
node checks/bookings.mjs
```

De winkelbuild, backendbuild, TypeScript-controle, 27 winkeltests, zeven contracttests en de bezorgcontroles zijn geslaagd. De bestaande e-mailroute is daarnaast gecontroleerd met acht winkelscenario's en vijf paneelscenario's. De betaaltests in Chromium omvatten 320, 390, 844 en 1440 pixels. De technische controles gebruiken een aparte testdatabase, niet de echte voorraad. Mobiele apparaten zijn geëmuleerd.

| Geval | Gecontroleerde uitkomst |
| --- | --- |
| De klassiekers | RG-3 op mobiel en RG-4 op desktop. Vier porties, € 47,30, per order één lokale betaalboeking, één bericht per ontvanger en één reservering per orderregel. |
| Dubbele klik en herhaalde webhook | Eén betaalpoging en één order. Geen tweede bevestiging of reservering. |
| Vertraagde melding | Status blijft open of in behandeling. Een autorisatie alleen maakt geen order. |
| Ontbrekende webhook | RG-5 werd na 75 seconden door de automatische herstelcontrole geboekt. Een browserbezoek was hiervoor niet nodig. |
| Betaling geslaagd, verwerking vastgelopen | Herstelactie voor RG-9 tweemaal uitgevoerd. Dezelfde order bleef bestaan. |
| Annulering, verlopen en mislukken | De gekozen gerechten blijven beschikbaar. De gast kan de bezorging opnieuw controleren. |
| Late betaling na annulering | In het betaaloverzicht blijft de waarschuwing zichtbaar, zonder automatische order of vrijgave. |
| Nieuwe box tijdens betaling | De bestelling werd opgeslagen. De nieuwe box met Baked Beans bleef intact. |
| Restituties | RG-1 is gedeeltelijk terugbetaald voor € 6,95. RG-2 volledig voor € 47,30. Een te hoog bedrag is geweigerd. Tweemaal dezelfde opdracht resulteerde in één volledige restitutie. |

De proef is afgeschermd voor productie. Stop bij problemen eerst nieuwe betaalpogingen. Laat de bestaande backend, database, simulator of testprovider, webhooks en hersteltaak beschikbaar totdat lopende betalingen en terugbetalingen zijn afgehandeld. Bewaar de betaalhistorie. Schakel nooit automatisch over op e-mail na een onzekere uitkomst. Gebruik voor nieuwe aanvragen zo nodig de afzonderlijke fase-1-winkel of de bestaande livewinkel.

## Nog te verifiëren met Mollie

Volg voor de inmiddels ingerichte lokale iDEAL-test de [handleiding voor het sleutelpaneel en de webhook](mollie-test.md). Houd de sleutels in de simulator leeg. Onderstaande alinea gaat over een eventuele aparte gehoste testomgeving.

Gebruik uitsluitend na een apart besluit een nieuw testprofiel en een aparte database. Kies dan `ROOK_PAY_MODE=mollie-test` en bewaar een Mollie-testsleutel uitsluitend in de serverconfiguratie als `MOLLIE_TEST_API_KEY`. Dit pad weigert live sleutels. De lokale startomgeving is voor de simulator. Voor een echte proef zijn een afgeschermde HTTPS-winkel met dezelfde oorsprong voor de winkel-API en een eigen `MOLLIE_WEBHOOK_URL` met HTTPS naar het webhookpad nodig. Publiceer nooit de lokale beheeromgeving of testdatabase.

Test daar de creatie van een betaling en de Mollie Hosted Checkout-URL, Nederlandse taal, iDEAL indien beschikbaar voor het profiel, logo en betaalstijl binnen de opties van Mollie, browserterugkeer, webhookherhalingen, verlopen pogingen, restituties en dagelijkse aansluiting tussen de administratie en de PSP. De simulator toont een eigen rookgoed.-testscherm. Er is geen echte Mollie-checkout geopend en geen bank betrokken. Gebruik echte apparaten en een schermlezer bij de volgende acceptatietest.

Deze proef heeft geen nieuwe abonnementen of transactiekosten veroorzaakt. Bepaal voor productie apart de hosting, gedeelde worker- en queue-inrichting, toegangsrechten, back-ups, privacy en bewaartermijnen, e-mailafzender, prijs- en btw-instellingen, allergenen, voorraad, postcodegebieden, tarieven, feestdagen en keukenplanning. Controleer actuele PSP-tarieven en accounts bij het besluit voor productie. Er is geen productiemodus voor de betaalprovider geactiveerd.
