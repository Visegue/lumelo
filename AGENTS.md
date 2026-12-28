# Lumelo

- Svara och dokumentera kort och koncist på svenska. Ta bara med relevanta detaljer.
- Appen körs direkt från `index.html` utan byggsteg. Web Audio API styr tiden och Canvas 2D ritar kulbanan.
- Bearbeta ljudfiler lokalt i webbläsaren. Håll privata testlåtar och exporter utanför Git.
- Följ relevanta kontroller i `README.md` efter ändringar. Uppdatera dokumentationen när beteendet ändras.
- Följ Conventional Commits för alla commits, exempelvis `fix: synka studsar efter spolning`. Håll rubriken kort och lägg bara till en beskrivning vid behov.

## Agent skills

### Issue tracker

Använd GitHub Issues för ärenden och specifikationer. Se `docs/agents/issue-tracker.md`.

### Triage labels

Använd de fem standardetiketterna vid triage. Se `docs/agents/triage-labels.md`.

### Domain docs

Lumelo har en gemensam ordlista och gemensamma arkitekturbeslut. Läs `docs/agents/domain.md` före kodutforskning.

## Gemensamt arbetssätt

- Lumelo har en budget på 0 kr. Använd inga betaltjänster eller krediter, även gratiskrediter. Testa externa musiktjänster med simulerade svar.
- Låt ljudklockan styra kulan även efter paus, spolning och upprepning.
- Kontrollera gren och lokala ändringar före arbetet. Bevara opublicerat arbete. Arbeta på en separat gren per ärende.
- Pusha aldrig direkt till main. Merge till main och produktionspublicering kräver användarens uttryckliga godkännande.
- Vid miljöstart och verifiering, följ `docs/agents/cloud-environment.md`. Använd `lumelo-issue` för ett enskilt utvecklingsärende. Om en skill saknas i väljaren, läs motsvarande `.agents/skills/<namn>/SKILL.md` i repot.
