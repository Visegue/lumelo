# Music Cue

Music Cue gör en kulbana av en låt. En glaskula studsar i takt med musiken och lämnar ett ljusspår efter sig. Varje träff får en tangent, trumma eller kristall att lysa upp i mörkret.

Hela appen finns i [index.html](index.html). Den körs lokalt i webbläsaren utan installation, byggsteg, externa bibliotek eller konto.

![Rendering av en glaskula som studsar mellan tangenter i neonljus](docs/music-cue.png)

## Kom igång

1. Öppna `index.html` i en modern webbläsare.
2. Tryck på **Spela** för att prova **Stjärnfall**, den inbyggda demolåten på 108 BPM.
3. Klicka på **Välj låt** eller dra en ljudfil till fönstret. Uppspelningen börjar när analysen är klar. Prova MP3 eller WAV först. Stöd för andra format, till exempel M4A, FLAC och Ogg, beror på webbläsarens ljudavkodare.
4. Öppna **Tangenter** för att byta till **Trummor** eller **Kristaller**. Öppna **Neon** för att välja **Norrsken**, **Solnedgång**, **Pastell** eller fyra egna färger. Du kan byta både bana och färger under uppspelningen.

Appen läser ljudet i minnet på enheten. Den skickar inte låten till någon server. Om webbläsaren tillåter lokal lagring sparas vald bana, tema och egna färger i `localStorage` under nyckeln `musiccue.1`. När du öppnar appen igen behöver du välja ljudfilen på nytt.

### Spelaren

Klicka i vågformen för att hoppa i låten. I spelaren finns också knappar för att börja om, pausa, stänga av ljudet och upprepa låten. När kontrollerna döljs under uppspelning kan du röra musen eller trycka på scenen för att visa dem igen.

| Tangent | Funktion |
| --- | --- |
| Mellanslag | Spela eller pausa när scenen har fokus |
| ← och → | Hoppa fem sekunder bakåt eller framåt |
| F | Växla helskärm |
| Esc | Stäng öppna menyer eller lämna helskärmsläget |

När ett reglage har fokus styr piltangenterna reglaget.

### Om kulan landar i otakt

Öppna **Inställningar** med reglageikonen intill **Välj låt**. Lyssna på ett parti med en tydlig puls och jämför gärna början och slutet av låten.

| Vad du märker | Vad du kan göra |
| --- | --- |
| Kulan landar lika mycket för sent varje gång | Flytta **Förskjut träffarna** åt vänster. Prova −50 ms först. |
| Kulan landar för tidigt | Flytta samma reglage åt höger. Intervallet är ±750 ms. |
| Träffarna glider gradvis ur takt | Justera **Tempo** mellan 40 och 240 BPM. Höj värdet om kulan hamnar allt längre efter. |
| Kulan studsar dubbelt så ofta som du vill | Halvera tempot, exempelvis från 160 till 80 BPM. |
| Ljuseffekterna känns för starka | Sänk **Ljusstyrka**. |

Manuellt tempo ger jämna tidsintervall mellan träffarna och påverkar bara banan. Låten spelas i sin vanliga hastighet. **Återställ** tar tillbaka de ursprungliga träfftiderna, nollställer förskjutningen och sätter ljusstyrkan till 100 %.

## Så fungerar det

Den viktigaste designprincipen är att ljudets klocka styr kulan. Appen beräknar träfftiderna i förväg och ritar sedan kulan där den ska vara vid den aktuella tidpunkten. Om webbläsaren missar en bildruta hamnar nästa bild ändå på rätt plats i låten.

### Från ljudfil till träfftider

1. **Avkodning.** `load()` läser filen med Web Audio API och `decodeAudioData()`. Analysen använder en monosignal. Om stereokanalerna nästan tar ut varandra väljs den starkare kanalen. Uppspelningen använder originalljudet.
2. **Anslag.** `analyze()` mäter energin i tre frekvensband var femte millisekund. Den letar efter snabba ökningar, ger basen extra vikt och anpassar känsligheten till den lokala ljudnivån.
3. **Tempo och placering.** Autokorrelation hittar återkommande mönster inom ungefär 65–185 BPM. Upp till de första 24 sekunderna används för att placera det första slaget. Därefter justeras de förväntade träfftiderna mot närliggande anslag genom hela låten.
4. **Resultat.** `bpm` anger uppskattat tempo, `beats` innehåller träfftider i sekunder och `heights` styr variationen i banans höjd och kulans hopp. `demoSong()` syntetiserar demolåten och ger den förutbestämda träfftider.

### Från träfftider till bild

- `position()` räknar ut uppspelningstiden från `AudioContext.currentTime`. `tick()` begär nästa bild med `requestAnimationFrame()`.
- `render(t)` hittar de två omgivande träffarna med binärsökning. Mellan dem följer kulan en parabel. För en andel `u` av hoppet ger `4 × u × (1 − u)` noll extra höjd vid båda träffarna och maximal höjd halvvägs.
- `platform()` väljer mellan `key()`, `drum()` och `gem()`. Canvas 2D skapar djup med skuggning, gradienter och överlagrade ljuseffekter. `ribbon()` ritar ljusspåret och `sparks()` partiklarna vid en träff.
- `waveform()` sammanfattar ljudnivån i 720 värden. Spelaren ritar vågformen på en separat canvas.

## Utveckling och testning

Redigera `index.html` och ladda om sidan. För att lägga till ett tema, utöka `palettes` före posten `Egna`. En ny typ av bana behöver en post i `types`, en SVG-symbol med samma id och en ritfunktion som anropas från `platform()`.

Om du vill använda en lokal webbserver kan du köra följande från repots rot med Python 3 installerat.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Öppna [localhost på port 8000](http://127.0.0.1:8000/). Lägg eventuella privata testlåtar i `audio/` och exporter i `exports/`. Git ignorerar dessa mappar.

### Manuell kontroll efter en ändring

- [ ] Starta **Stjärnfall**. Kontrollera att spelaren visar 108 BPM och att träffarna följer pulsen.
- [ ] Pausa mitt i ett hopp, spola och fortsätt. Kontrollera att kulan följer den nya positionen.
- [ ] Läs in en egen låt med tydlig puls. Jämför träffarna i början och slutet.
- [ ] Ändra tempo och förskjutning. Kontrollera att **Återställ** återger originalanalysen.
- [ ] Prova alla tre banorna, egna färger, upprepning och helskärm i både stående och liggande format.

## Begränsningar och förbättringsförslag

Följande är förslag i prioriterad ordning. De ingår ännu inte i appen.

| Prioritet | Begränsning i dag | Föreslagen förbättring |
| --- | --- | --- |
| 1 | Svaga trummor, långa intron och tempobyten kan ge fel puls. | Lägg till automatiska tester med kända träfftider, lokal tempoberäkning och knappar för halv eller dubbel takt. |
| 2 | Hela låten avkodas i minnet och analysen körs på huvudtråden. Långa låtar kan göra gränssnittet trögt. | Flytta analysen till en Web Worker och visa förloppet med möjlighet att avbryta. |
| 3 | Kulan följer pulsen och kan missa melodins enskilda toner. | Lägg till ett melodiläge där tonanslag styr träffarna och tonhöjd styr plattformarnas placering. Börja med tydliga pianostämmor. |
| 4 | Upplevelsen går bara att spela upp i webbläsaren. | Exportera bild och ljud tillsammans i stående 9:16 eller liggande 16:9. Kontrollera synken efter export. |
| 5 | Banorna delar samma rörelsemodell och simulerar djup i 2D. | Prova räls, tunnlar och flera kulor för olika instrument. Behåll ljudklockan som gemensam tidsreferens. |
