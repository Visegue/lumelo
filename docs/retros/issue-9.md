# Mät kulans synk mot kända anslag

## Levererat

[Ärende #9](https://github.com/Visegue/lumelo/issues/9) och [PR #18](https://github.com/Visegue/lumelo/pull/18). Regressionstester mäter missade och extra anslag, medianfel och största absoluta fel med entydig matchning. Stjärnfall gav 120 av 120, 3,33 ms median och 8,875 ms max. Testerna täcker också varierande intervall, paus, spolning och tre upprepningar med simulerad ljudklocka. 26 tester gick igenom i Cloud och produktionsbygget godkändes.

Starta Stjärnfall i Melodi, aktivera upprepning, pausa mitt i ett hopp och spola. Fortsätt och jämför landningarna med ljudet genom tre varv. Mätvärdena gäller analysen. Bedöm eventuell fördröjning från skärm och högtalare separat.

## Retrospektiv

- GitHub Actions hade hela repot. Vercels första bygge saknade testhjälpfilen. Granska filurvalet i .vercelignore när tester får nya lokala beroenden.

## Skapade ärenden

Inga uppföljningsärenden skapades.
