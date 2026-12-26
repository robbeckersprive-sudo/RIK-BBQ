# rookgoed. · iDEAL met Mollie en Medusa

Deze test draait op de ingerichte Windows-computer in een eigen werkkopie en database. De bestaande Vercel-winkel, de aanvraagproef en de simulator blijven op hun eigen configuratie. De iDEAL-test verstuurt geen klantmail en geeft geen bestelling vrij voor bezorging. Gebruik fictieve gegevens.

## Testen

1. Open op deze computer [het lokale paneel](http://127.0.0.1:4497/). Kijk of bij **Webhook & retour** de tekst **Bereikbaar** staat. Dit is een bereikbaarheidscontrole met een fictief betalingsnummer.
2. Open in de [Mollie Web App](https://www.mollie.com/dashboard) het juiste websiteprofiel. Kies **Developers → API keys**. Gebruik uitsluitend de **Test API key** met het voorvoegsel `test_`. [Uitleg van Mollie over de sleutels](https://help.mollie.com/hc/en-gb/articles/360023732273-What-is-an-API-key).
3. Vul de testsleutel in op **127.0.0.1:4497** en kies **Controleer en verbind**. Deel de sleutel nooit via chat of screenshots. Bewaar hem niet in bronbestanden, browseropslag of Vercel. De server stuurt hem via HTTPS naar de Mollie-API voor de [controle van iDEAL](https://docs.mollie.com/reference/get-method). Dit start geen betaling.
4. Klik op **Open de testwinkel**. Stel in dezelfde browser een box samen. Gebruik bijvoorbeeld Robin Proef, robin@example.test, Proefstraat 12, 1012 AB Amsterdam. Kies een beschikbare voorkeursdag. Controleer het totaal inclusief bezorging.
5. Kies **Betalen met iDEAL**. Controleer op de Mollie-testpagina de testmodus. Kies de testuitkomst **Paid**. Gebruik nooit een echte bankrekening. Controleer na terugkeer het totaal en de RG-referentie. Bij vertraagde verwerking kies je **Status controleren**.
6. Kijk in het paneel naar het tijdstip van de laatste ontvangen webhook en in [Medusa → Betalingen](http://127.0.0.1:9083/app/betalingen) naar de betaling. Alleen een bij Mollie geverifieerde betaalstatus telt. Het tijdstip alleen bewijst geen betaling. Test met een volgende proefbox eventueel **Canceled**, **Failed** en **Expired**. Controleer dat de box behouden blijft en er geen betaalde order ontstaat.
7. Laat openstaande proefbetalingen afronden. Kies daarna **Verbinding verbreken en sleutel wissen**. Hiermee verdwijnt de testsleutel uit de actieve serverkoppeling. Alleen het tabblad sluiten houdt de server aan. Je kunt de sleutel ook bij Mollie intrekken.

## Starten en stoppen op deze computer

De meegeleverde PowerShell-starter hoort bij de al ingerichte mapstructuur. Voer hem uit vanuit de map waarin hij staat. De startcontrole gebruikt Windows CIM om te controleren of de poorten bij deze proef horen. De starter bevat geen API-sleutel.

```powershell
.\Start-MollieTest.ps1
```

Bij een nieuwe start krijgt de tijdelijke [Cloudflare Quick Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) een nieuw adres. Wacht tot het paneel **Bereikbaar** toont. Na een herstart van Medusa voer je de test-API-sleutel opnieuw in. Sluit de tijdelijke tunnel en de iDEAL-diensten na gebruik met de volgende opdracht.

```powershell
.\Start-MollieTest.ps1 -Stop
```

De gedeelde lokale PostgreSQL-server en de simulator blijven aan. Bij een veranderd tunneladres kunnen oude webhooks niet meer aankomen. De Medusa-hersteltaak kan de status van bekende betaalpogingen alsnog via de API opvragen zodra hetzelfde profiel is gekoppeld. Laat daarom het paneel verbonden tot de proef is afgerond.

## Technische afbakening

| Onderdeel | Bereik |
| --- | --- |
| Testwinkel | 127.0.0.1:4495 met alleen een ja/nee-controle op `/api/ideal-ready` |
| Medusa en beheer | 127.0.0.1:9083 met lokale database `rookgoed_ideal` en provider `pp_mollie_rookgoed` |
| Sleutelpaneel | 127.0.0.1:4497 in hetzelfde proces als Medusa. Sleutel uitsluitend in het geheugen. Geen API voor uitlezen |
| Webhookgateway | 127.0.0.1:4496 met een tijdelijke HTTPS-tunnel. Alleen een afgeschermde POST voor de melding en een vaste GET voor terugkeer |
| Kassa | [Mollie Payments API](https://docs.mollie.com/reference/create-payment), methode [ideal](https://docs.mollie.com/docs/ideal), EUR en nl_NL |

Medusa stuurt een vast omschreven testbedrag, een willekeurige referentie en de twee tijdelijke URL’s naar Mollie. Het webhookadres gaat per betaling mee. Je hoeft geen permanente webhook in het dashboard aan te maken. De gateway accepteert alleen een formulier met één betalings-ID. De API-sleutel en de klantgegevens gaan niet door deze gateway. De browser heeft dezelfde gastcookie nodig om terug te keren naar de lokale winkel. Deze opzet is daarom bedoeld voor een browser op deze computer, inclusief mobiele schermsimulatie.

Medusa verwerkt een [klassieke webhook](https://docs.mollie.com/reference/webhooks) als signaal. Alleen een bekende betalings-ID leidt tot een nieuwe aanvraag bij Mollie. Modus, iDEAL, bedrag, valuta en de koppeling aan de betaalpoging en de Medusa-sessie moeten overeenkomen. De browser kan geen betaling goedkeuren. Dubbele meldingen gebruiken dezelfde poging en order. De herstelcontrole loopt ook zonder geopende winkel. Een onafhankelijke HTTPS-proef telt niet mee bij het getoonde tijdstip van de laatste ontvangen webhook.

## Configuratie voor onderhoud

Gebruik voor deze proef een eigen kopie van de Medusa-installatie met Node 22.24 en PostgreSQL 17. Houd de lokale bestanden `.env`, `.publishable.private`, `.tunnel.private` en `.last-webhook.private` buiten versiebeheer. De Windows-starter verwacht de bestaande werkmappen en de gecontroleerde lokale cloudflared-versie. De installer voor de simulator en de live configuratie blijven ongewijzigd.

- Gebruik `ROOK_TEST_MODE=true`, `ROOK_PAY_MODE=mollie-test`, `ROOK_LOCAL_PANEL=1`. Genereer een nieuwe `ROOK_WEBHOOK_TOKEN` van 32 willekeurige bytes in hex en onafhankelijke JWT-, cookie- en bridgesleutels.
- Houd `MOLLIE_TEST_API_KEY`, `MOLLIE_WEBHOOK_URL` en `ROOK_SIM_TOKEN` leeg. Stel de database, CORS- en serveradressen in op de lokale waarden uit de tabel. Gebruik geen Vercel-omgeving.
- Bouw na codewijzigingen de backend opnieuw. De starter gebruikt `preload-ideal.mjs` bij het starten van Medusa vanuit `.medusa/server`. Gebruik alleen de gateway als doel van de HTTPS-tunnel.
- Draai `npm test` en `npm run build` in de hoofdmap. Draai `npm test`, `npm run check` en `npm run build` in de map commerce. De automatische contracttests gebruiken fictieve antwoorden. Voor een volledige acceptatietest zijn de testsleutel, een afgeronde gehoste Mollie-testbetaling en de bijbehorende webhook nodig.
