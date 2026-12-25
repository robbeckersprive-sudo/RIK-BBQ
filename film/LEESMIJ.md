# VUURPOST · Van opname naar scrollfilm

De website bevat twee doorlopende webfilms. De twaalf originele opnamen staan buiten Git. Voor een nieuwe montage plaats je de originele MP4-bestanden terug onder `bron/desktop` en `bron/mobiel`, genummerd van `01.mp4` tot en met `06.mp4`.

Open een terminal in deze map. Houd de mappen `film` en `public` naast elkaar. Vereist zijn Node.js 22, FFmpeg en FFprobe met H.264 en WebP op het zoekpad. De hulp heeft geen extra pakketten nodig en maakt geen netwerkverbinding.

## 1. Begin met twee verschillende openingsbeelden

```powershell
node film.cjs start
```

In `controle/desktop/start.png` en `controle/mobiel/start.png` staan de twee aparte composities van de brisket. De bijbehorende bronmappen zijn aangemaakt. De [filmstudio](../README.md) gebruikt voor scène 01 automatisch het passende openingsbeeld. Je hoeft de twee PNG-bestanden daar niet te uploaden. Controleer bij elke opname de actuele prijs. Het lokale script doet zelf geen generatie.

De webmontage verwacht horizontale MP4-bronnen van 1920 × 1080 en verticale van 720 × 1280, beide met 24 beelden per seconde en vierkante pixels. De scènes duren ongeveer vier seconden op desktop en acht op mobiel.

## 2. Bouw per formaat in volgorde

Neem voor clip 01 de bijpassende `start.png` als eerste frame en de volledige tekst van `prompts/desktop/01.txt` of `prompts/mobiel/01.txt`. Bewaar het originele resultaat in `bron/desktop/01.mp4` of `bron/mobiel/01.mp4`. De studio neemt standaard het laatste beeld van het vorige resultaat in dezelfde reeks over. Voor handmatige controle of vervanging kun je de beelden lokaal uitlezen.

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

Controleer bij een fout de bron, vervang die en voer de controle opnieuw uit. De controle legt de hashes van de twaalf bestanden lokaal vast.

## 4. Monteer de doorlopende films

Voer vanuit de map `film` na de controle de volgende opdracht uit.

```sh
node stitch.cjs --plan plan.json
```

In `plan.json` staan per schermformaat de inkortingen aan het begin en einde van elke clip in frames, de vijf korte overlappingen in frames en de vier tijdstippen van de bijgerechten als fractie van hun scène. Bij een nieuwe serie beelden moeten die waarden opnieuw worden beoordeeld.

Twee correcties horen specifiek bij deze opnamen. Met `tongs` komt de tang in de desktopfilm al aan het eind van scène 03 in beeld. Met `alignSteak` begint de mobiele scène 06 na de ingestelde inkorting van 24 frames met een uitsnede die aansluit op de tomahawk van scène 05. Die uitsnede loopt vloeiend terug naar het volledige beeld. Laat deze opties weg bij nieuwe opnamen.

De montage levert twee stille H.264-films met een sleutelbeeld om de vijf frames, twaalf WebP-posters in `../public/assets/film/` en de bijbehorende tijdstippen in `../public/films.js`. De speler gebruikt één video per schermverhouding. De tien gerechten en het slotbeeld zijn via elf posities aan de scrollbeweging gekoppeld.

Controleer de contactbladen en het meetrapport in `controle/montage-…/`. Test daarna de site met `npm start` vanuit de projectmap. Scroll in beide richtingen, test de productknoppen en draai het scherm. Publiceer de films, posters en tijdstippen samen. Een montage of lokale test start geen nieuwe opname.
