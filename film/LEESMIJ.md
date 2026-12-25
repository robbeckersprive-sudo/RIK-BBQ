# VUURPOST · Van opname naar scrollfilm

Dit is een lokale productiehulp. De site werkt met de bestaande foto's zolang de twee volledige reeksen ontbreken. De twaalf tekstbestanden in `prompts/desktop` en `prompts/mobiel` zijn zelfstandige aanwijzingen voor de opnamen. Er zitten geen betaalde renders in dit pakket.

Open een terminal in deze map. Houd de mappen `film` en `public` naast elkaar. Vereist zijn Node.js 22, FFmpeg en FFprobe met H.264 en WebP op het zoekpad. De hulp heeft geen extra pakketten nodig en maakt geen netwerkverbinding.

## 1. Begin met twee verschillende openingsbeelden

```powershell
node film.cjs start
```

In `controle/desktop/start.png` en `controle/mobiel/start.png` staan de twee aparte composities van de brisket. De bijbehorende bronmappen zijn aangemaakt. De [filmstudio](../README.md) gebruikt voor scène 01 automatisch het passende openingsbeeld. Je hoeft de twee PNG-bestanden daar niet te uploaden. Controleer bij elke opname de actuele prijs. Het lokale script doet zelf geen generatie.

Kies voor desktop 16:9, bij voorkeur 1920 × 1080. Kies voor mobiel de aparte 9:16-compositie, bij voorkeur 1080 × 1920. Richt op 8 seconden en 24 beelden per seconde per clip. De hulp accepteert MP4 met vierkante pixels, een korte zijde van minstens 720 pixels en 4 tot 12 seconden beeld. Gebruik binnen elke reeks één vaste resolutie en draai geen bron achteraf met rotatiemetadata.

## 2. Bouw per formaat in volgorde

Neem voor clip 01 de bijpassende `start.png` als eerste frame en de volledige tekst van `prompts/desktop/01.txt` of `prompts/mobiel/01.txt`. Bewaar het originele resultaat in `bron/desktop/01.mp4` of `bron/mobiel/01.mp4`. Voer per ontvangen bestand het bijbehorende commando uit.

```powershell
node film.cjs frames desktop 01
node film.cjs frames mobiel 01
```

De hulp telt alle gedecodeerde frames en schrijft het eerste en exact laatste beeld weg als PNG. Gebruik bijvoorbeeld **`controle/desktop/01/laatste.png` als eerste frame van desktop 02**. Als het PNG-bestand groter is dan 2,8 MB, gebruik dan de door de hulp gemaakte `laatste.jpg`. Ga in de studio verder met scène 02. De tekst uit `prompts/desktop/02.txt` is al ingesteld. Doe hetzelfde binnen de mobiele reeks. Controleer de beweging aan het einde voordat je de volgende clip maakt. De camera moet in dezelfde richting doorlopen. Herhaal voor 02 tot en met 06 door het nummer achter `frames` aan te passen. Na een opnieuw opgenomen clip moet je ook de aansluiting van alle volgende clips opnieuw beoordelen.

| Bestand | Eerste beeld | Rond de helft | Laatste beeld |
|---|---|---|---|
| 01.mp4 | Brisket | Mes langs de lens | Vorken in pulled pork |
| 02.mp4 | Pulled pork | Mac & Cheese | Pulled beef |
| 03.mp4 | Pulled beef | Mashed Potatoes | Pulled chicken |
| 04.mp4 | Pulled chicken | Maïs | Spareribs |
| 05.mp4 | Spareribs | Baked Beans | Tomahawk |
| 06.mp4 | Tomahawk | Bovenaanzicht | Open BBQ-box |

Controleer de overgang 01 naar 02 eerst in beide formaten. In hoofdstuk 02 tot en met 05 valt het bijgerecht rond 50% van de speelduur. De knop op de website wisselt rond 25% en 75% van die hoofdstukken. Houd het eten op dat moment herkenbaar. Laat geen letters of knoppen in de opname tekenen.

## 3. Controleer alle twaalf clips

```powershell
node film.cjs controle
```

Open `controle/index.html`. Je ziet vijf tijdstippen per clip en alle tien aansluitingen met het vorige eindbeeld links en het volgende beginbeeld rechts. Klik op een beeld om details te bekijken. Het gemiddeld kleurverschil helpt afwijkingen op te sporen. Beoordeel zelf compositie, gereedschap, licht, snelheid en bewegingsrichting. Speel de bronclips ook af. Een kleine codecafwijking kan onzichtbaar zijn en een plotselinge beweging kan zelfs met identieke grensbeelden nog opvallen.

Controleer bij een fout de bron, vervang die en voer de controle opnieuw uit. De hulp vergelijkt de twaalf bestanden met de gecontroleerde versies vóór en na het coderen.

## 4. Schakel de films lokaal in

Voer dit pas uit als alle tien aansluitingen en beide composities zijn goedgekeurd.

```powershell
node film.cjs importeer --goedgekeurd
```

De hulp maakt een nieuwe versie in `../public/assets/film/` met twaalf stille H.264-clips en bijbehorende WebP-posters uit het eerste frame van elke webclip. Desktop behoudt de bronresolutie met even afmetingen en elke acht frames een sleutelbeeld. Mobiel wordt 720 × 1280 met elke vier frames een sleutelbeeld. Pas na succesvolle verwerking van de hele set wordt `../public/films.js` vervangen. Er wordt niets online geplaatst.

Open de site via de lokale webserver en vernieuw de pagina. Controleer op desktop en telefoon alle overgangen voor- en achteruit, snel scrollen, de productknoppen en de fotoversie bij verminderde beweging. Om terug te keren naar de vorige selectie kopieer je het door de hulp genoemde bestand `controle/reeks-…-vorige-films.js` terug als `../public/films.js`. De oorspronkelijke foto's en oudere filmversies blijven bewaard.

