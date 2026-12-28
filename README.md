# Lumelo

Lumelo gör en kulbana av en låt. En glaskula studsar i takt med musiken och lämnar ett ljusspår efter sig. Varje träff får en tangent, trumma eller kristall att lysa upp i mörkret.

Hela appen finns i [index.html](index.html). Den körs lokalt i webbläsaren utan installation, byggsteg, externa bibliotek eller konto.

![Rendering av en glaskula som studsar mellan tangenter i neonljus](docs/lumelo.png)

[Öppna Lumelo](https://lumelo-chi.vercel.app)

## Kom igång

1. Öppna `index.html` i en modern webbläsare.
2. Tryck på **Spela** för att prova **Stjärnfall** på 108 BPM. Kulan följer klockmelodin. Välj **Rytm** om du också vill se studsar på trumslagen mellan tonerna.
3. Klicka på **Välj låt** eller dra en ljudfil eller MIDI-fil till fönstret. Uppspelningen börjar när analysen är klar. Prova MP3, WAV eller MIDI. Stöd för andra format, till exempel M4A, FLAC och Ogg, beror på webbläsarens ljudavkodare.
4. Öppna **Tangenter** för att byta till **Trummor** eller **Kristaller**. Öppna **Neon** för att välja **Norrsken**, **Solnedgång**, **Pastell** eller fyra egna färger. Du kan byta både bana och färger under uppspelningen.

Öppna **Bibliotek** bredvid **Välj låt** och tryck på **Lägg till låtar**. Välj flera filer eller avbryt medan Stjärnfall fortsätter. Tryck på en rad för att analysera och spela låten med dess egen bana. Efter analys visas längd och tempo. Stäng med krysset eller Esc medan musiken fortsätter. Listan töms vid omladdning. Musik och analys stannar på enheten även utan nätverk.

Använd ljudfiler på högst 128 MiB och 15 minuter. Appen läser ljudet i minnet på enheten. Den skickar inte låten till någon server. Om webbläsaren tillåter lokal lagring sparas vald bana, tema och egna färger i `localStorage` under nyckeln `lumelo.1`. När du öppnar appen igen behöver du välja ljudfilen på nytt.

### MIDI

Välj en `.mid`- eller `.midi`-fil i format 0 eller 1 med tidsindelning i pulser per fjärdedelsnot. En enkel lokal synt spelar tonerna och trummorna på kanal 10. Synten återger inte filens instrumentval. Kulan följer noternas starttider och grundpulsen följer tempobyten. Anslag inom 25 ms från det första anslaget ger en gemensam studs.

Under **Inställningar → Kulan följer → MIDI** kan du välja en kanal i format 0 eller ett spår i format 1. Hela låten hörs. För att höra en inspelning i stället, öppna inspelningen först och välj sedan MIDI-filen under **Välj separat ljudspår**. Då styr alla MIDI-anslag kulan utan att synten hörs.

### Välj vad kulan följer

Lumelo väljer **Melodi** när en tydlig tonföljd hörs genom stora delar av låten. Annars väljs **Rytm**. Stjärnfall startar alltid i **Melodi**.

Klicka på raden under låttiteln eller öppna **Inställningar → Kulan följer**. Du kan byta läge under uppspelningen.

| Läge | Kulan landar på |
| --- | --- |
| Rytm | Tydliga anslag i hela låten, även synkoper. Längre pauser ger längre hopp. |
| Bas | Låga toner och bastrumma. |
| Trummor | Ljusa, korta slag som virvel och hi-hat. |
| Melodi | Anslagen i en framträdande tonföljd. Tonhöjden påverkar plattformarnas höjd. |
| Grundpuls | Den uppskattade pulsen eller det tempo du ställer in manuellt. |
| Separat ljudspår | Anslag i en egen ljudfil medan huvudlåten hörs. |

Instrumentlägena uppskattar anslag i en färdig mix. Instrument som delar frekvensområde kan ge träffar i samma läge. För att följa ett specifikt instrument, välj först hela låten och sedan **Välj separat ljudspår** i inställningarna. Använd en isolerad stämma med samma startpunkt som huvudlåten, inklusive eventuell inledande tystnad. När du byter huvudlåt rensas det separata spåret.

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

Välj **Grundpuls** för att visa temporeglaget. Manuellt tempo ger jämna tidsintervall mellan träffarna och påverkar bara banan. Låten spelas i sin vanliga hastighet. **Återställ** tar tillbaka de ursprungliga träfftiderna, nollställer förskjutningen och sätter ljusstyrkan till 100 %.

## Så fungerar det

Den viktigaste designprincipen är att ljudets klocka styr kulan. Appen beräknar träfftiderna i förväg och ritar sedan kulan där den ska vara vid den aktuella tidpunkten. Om webbläsaren missar en bildruta hamnar nästa bild ändå på rätt plats i låten.

### Från ljudfil till träfftider

1. **Avkodning.** `load()` läser filen med Web Audio API och `decodeAudioData()`. Analysen använder en monosignal. Om stereokanalerna nästan tar ut varandra väljs den starkare kanalen. Uppspelningen använder originalljudet.
2. **Rytm och instrument.** En inbäddad Web Worker kör `rhythm()`. Var tionde millisekund jämförs ett FFT-spektrum med ljudet 20 ms tidigare. Låga frekvenser, tydliga tontoppar och breda diskantanslag analyseras var för sig. `onsets()` väljer lokala toppar med minst 135 ms mellan träffarna. Om webbläsaren saknar stöd för en worker körs analysen på huvudtråden.
3. **Melodi.** `melodyFrame()` letar efter toner som klingar kvar i minst 40 ms och dämpar brus och övertoner. `melodyLine()` jämför upp till tre toner per anslag och väljer en sammanhängande följd. `preferredMode()` väger in tonväxlingar, stora språng och hur stor del av rytmen som täcks.
4. **Grundpuls.** `analyze()` använder tre frekvensband och autokorrelation för att hitta ett tempo kring 65–185 BPM. Tiderna finjusteras mot närliggande anslag.
5. **Resultat.** Varje läge har egna träfftider i sekunder (`beats`) och värden för höjd och ljus (`heights`). Demolåten använder händelser från sin synt i stället för att analysera ljudet.

### Från träfftider till bild

- `position()` följer ljudutgångens tid via `getOutputTimestamp()`. När tidsstämpeln saknas används ljudklockan och eventuell rapporterad utgångsfördröjning. `tick()` begär nästa bild med `requestAnimationFrame()`.
- `buildCourse()` placerar varje tangent vid `x = fart × träfftid`. Dubbelt så lång tid till nästa anslag ger dubbelt avstånd. Kulan och kameran håller samma horisontella fart oavsett tempo. Täta anslag ger smalare tangenter.
- `pathPosition()` beräknar en kastbåge mellan två träffar. Tangenternas höjd varierar med musiken. Startens vertikala hastighet anpassas till höjdskillnaden och tiden till nästa träff. Accelerationen är konstant under varje hopp och sänks för långa hopp så att kulan stannar i bild.
- `platform()` väljer mellan `key()`, `drum()` och `gem()`. Canvas 2D skapar djup med skuggning, gradienter och överlagrade ljuseffekter. `ribbon()` ritar ljusspåret och `sparks()` partiklarna vid en träff.
- `waveform()` sammanfattar ljudnivån i 720 värden. Spelaren ritar vågformen på en separat canvas.

## Utveckling och testning

Kör vid behov `python3 tests/library.py` med Playwright för Python och Chromium. För byggresultatet på lokal port 3000, lägg till `http://127.0.0.1:3000/` som argument. Avbrottet simuleras med filväljarens `cancel`-händelse.

Bibliotekets publika testgräns går från filval och knapptryck till synliga rader, aktiv markering, titel, tid och startad Web Audio-källa. Kontrollera tomt läge, import och avbrott under spelning, byte mellan syntetisk WAV och MIDI samt fortsatt spel efter stängning. Befintliga synktester kontrollerar kulans position mot ljudklockan. Prova också snabbval, filsläpp, Melodi, Rytm, styrspår och MIDI-stämmor.

Redigera `index.html` och ladda om sidan. För att lägga till ett tema, utöka `palettes` före posten `Egna`. En ny typ av bana behöver en post i `types`, en SVG-symbol med samma id och en ritfunktion som anropas från `platform()`.

Om du vill använda en lokal webbserver kan du köra följande från repots rot med Python 3 installerat.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Öppna [localhost på port 8000](http://127.0.0.1:8000/). Lägg eventuella privata testlåtar i `audio/` och exporter i `exports/`. Git ignorerar dessa mappar.

Kör de automatiska ljudtesterna med Node.js från repots rot.

```sh
node --test tests/*.test.cjs
node scripts/build.mjs
```

Vercel kör testerna före varje bygge och publicerar bara filerna i `dist/`. Bygget delar upp HTML, CSS och JavaScript så att webbplatsen kan blockera inline-skript. Se [bidragsguiden](CONTRIBUTING.md) och [säkerhetspolicyn](SECURITY.md).

### Manuell kontroll efter en ändring

- [ ] Starta **Stjärnfall**. Kontrollera att spelaren visar **Melodi · 108 BPM**. Lyssna efter den extra tonen mellan tredje och fjärde slaget och jämför med **Rytm**.
- [ ] Växla mellan **Rytm** och **Bas**. Kontrollera att avstånden ändras medan banan rör sig med jämn fart.
- [ ] Pausa mitt i ett hopp, spola och fortsätt. Kontrollera att kulan följer den nya positionen.
- [ ] Prova en låt med tydlig melodi och ett rent trumspår. Kontrollera automatiskt läge och jämför träffarna i början och slutet.
- [ ] Välj en separat stämma och kontrollera att bara huvudlåten hörs.
- [ ] Ändra tempo och förskjutning. Kontrollera att **Återställ** återger originalanalysen.
- [ ] Prova alla tre banorna, egna färger, upprepning och helskärm i både stående och liggande format.

## Begränsningar och förbättringsförslag

Följande är förslag i prioriterad ordning. De ingår ännu inte i appen.

| Prioritet | Begränsning i dag | Föreslagen förbättring |
| --- | --- | --- |
| 1 | Svaga trummor, långa intron och tempobyten kan ge fel puls. | Lägg till lokal tempoberäkning och knappar för halv eller dubbel takt. |
| 2 | Hela låten avkodas i minnet. | Minska minnesbehovet och visa analysens förlopp. |
| 3 | Ackord och övertoner kan förväxlas med melodin. | Jämför analysen med isolerade stämmor från fler musikstilar. |
| 4 | Upplevelsen går bara att spela upp i webbläsaren. | Exportera bild och ljud tillsammans i stående 9:16 eller liggande 16:9. Kontrollera synken efter export. |
| 5 | Banorna delar samma rörelsemodell och simulerar djup i 2D. | Prova räls, tunnlar och flera kulor för olika instrument. Behåll ljudklockan som gemensam tidsreferens. |

### Synkmätning (#9)

Kör `node --test tests/playback.test.cjs tests/rhythm.test.cjs`. Testgränsen är ljud in och anslag ut samt spelarens reglage, startade Web Audio-källor och kulans position på banan. Testadaptern använder samma spelarkod som sidan. En simulerad ljudklocka kontrollerar paus mitt i ett hopp, spolning, fortsatt spel och landningar i början och slutet under tre upprepningar.

Jämför Stjärnfalls 120 melodianslag och syntetiska toner med varierande intervall mot kända tider. Rapportera missar, extra träffar samt median och maximum av absoluta tidsfel i ms för matchade par. Varje referens får närmaste träff inom separata fönster på ±20 ms (Stjärnfall, krav under 20 ms) eller ±30 ms (syntetiska toner). Separata prov med bortfall och tillägg ska behålla senare par. Analysfelet mäts i ljudfilens tid. Simulerad utgångsfördröjning testar spelarens kompensation. Faktisk fördröjning i högtalare och skärm kräver separat fysisk mätning.
