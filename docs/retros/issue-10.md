# Välj och spela flera filer i Mitt bibliotek

## Levererat

[Ärende #10](https://github.com/Visegue/lumelo/issues/10) och [PR #22](https://github.com/Visegue/lumelo/pull/22). Biblioteket rymmer flera lokala ljud- och MIDI-filer under den aktuella sessionen. En vald rad startar uppspelning med tillhörande bana. Filval och stängning av biblioteket lämnar pågående uppspelning i fred. Cloud körde 26 tester, Vercels bygge och ett Chromium-prov med syntetisk WAV och MIDI.

Starta Stjärnfall, öppna Bibliotek och lägg till en WAV- och en MIDI-fil samtidigt. Öppna väljaren igen och tryck Avbryt. Stjärnfall ska fortsätta. Spela varje rad, kontrollera aktiv markering, format, längd och tempo när de finns. Stäng biblioteket under uppspelning. Ladda om sidan och kontrollera att listan är tom. Upprepa genom att öppna index.html direkt utan nätverk.

## Retrospektiv

- Cloud kunde köra HTML offline och spela syntetiska testfiler. Direktöppning via fil-URL och operativsystemets Avbryt behöver fortfarande ett manuellt prov. Behåll skillnaden synlig i verifieringsrapporten så att webbläsarprovet inte överskattas.

## Skapade ärenden

Inga uppföljningsärenden skapades.
