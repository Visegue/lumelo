# Säkerhet

Rapportera misstänkta sårbarheter privat via [GitHub Security Advisories](https://github.com/Visegue/lumelo/security/advisories/new). Ange webbläsare, version och hur felet kan återskapas. Använd syntetiska ljudexempel och utelämna personuppgifter, privata inspelningar och nycklar.

Vi tar emot rapporter för den senaste versionen på `main`. Publicera inga detaljer i ett öppet ärende innan sårbarheten har hanterats.

Lumelo analyserar musik på din enhet. Vald bana, färgtema och egna färger kan sparas lokalt i webbläsaren.

På `feat/suno` passerar låtlistan och eventuella taktslag Lumelos server. Efter separat godkännande av MP3-åtkomst strömmas den valda låten via servern till webbläsaren för lokal analys och uppspelning. Servern sparar ingen fil. Länkläget använder Sunos inbäddade spelare utan kontoanslutning. Lokala filer stannar på enheten. Dela bara felkoden vid problem, aldrig kakor, låttitlar eller länkar från inloggningen.
