const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function button(path, title, secondary = false) {
  return `<form method="post" action="${path}"><button class="${secondary?'secondary':''}">${title}</button></form>`;
}

function scopeComparison({requested,reported,extra=[],hidden,format}) {
  const list = names => names.map(name => `<code>${escape(name)}</code>`).join(' ');
  const unexpected = [...reported.filter(name => !requested.includes(name)),...extra];
  const masked = hidden > 1 ? hidden+' dolda värden' : 'Okänt värde dolt';
  return `<div class="scopes">
    <div><strong>Lumelo begärde</strong>${list(requested)}</div>
    <div><strong>Suno rapporterade</strong>${list(reported.filter(name => requested.includes(name))) || 'Inga av de begärda'}</div>
    ${unexpected.length || hidden ? `<div class="extra"><strong>Utöver begäran</strong>
      ${list(unexpected)}
      ${hidden ? `<em>${masked}${format ? ' · '+escape(format) : ''}</em>` : ''}</div>` : ''}
  </div>`;
}

function diagnosis({report,wordLength,privateWord}) {
  const {issue,details,type,revokeFailed,build} = report;
  const code = 'OAUTH-SCOPE-'+issue+(revokeFailed?'-REVOKE':'');
  const lines = [
    'Lumelo '+build+' · '+code,
    'Begärt: api:v0 library:read',
    'Svar ('+type+'): '+(type === 'utelämnat' ? 'inga uttryckliga namn' : details?.reported.join(' ') || 'inga kända namn'),
    'Utöver begäran: '+(details ? details.extra.length+details.hidden+
      details.reported.filter(name => !details.requested.includes(name)).length : 'okänt'),
    wordLength ? 'Dolt ord: '+wordLength+' bokstäver' : details?.format,
    'Återkallning: '+(revokeFailed?'kunde inte bekräftas':'begäran mottagen'),
  ];
  return `<h1>${issue === 'OK'?'Behörighetskontrollen gick igenom':'Anslutningen stoppades'}</h1>
    <p>Lumelo har inte öppnat biblioteket.${revokeFailed?' Kontrollera åtkomsten hos Suno.':''}</p>
    ${privateWord ? `<aside>Privat värde · <code>${escape(privateWord)}</code><br>Dela bara ordet om du känner igen det som en behörighet.</aside>` :
      wordLength ? `<p>Du kan granska ordet i upp till en minut efter inloggningen. Det visas separat från rapporten.</p>
        ${button('/api/suno?action=reveal','Visa ordet')}` : ''}
    <h2>Rapport att dela</h2>
    <pre tabindex="0">${escape(lines.filter(Boolean).join('\n'))}</pre>
    <small>Markera och kopiera rapporten. Den innehåller inga inloggningsuppgifter eller låttitlar.</small>`;
}

function onceTest(session, preview) {
  if (session?.testReport) {
    const {summary,warning,lines}=session.testReport;
    return `<h1>Suno · testresultat</h1>
      <p>${escape(summary)}</p>
      ${warning?'<aside>Återkallningen kunde inte bekräftas. Kontrollera åtkomsten hos Suno.</aside>':''}
      <h2>Rapport att dela</h2>
      <pre tabindex="0">${escape(lines.join('\n'))}</pre>
      <small>Markera och kopiera hela rutan innan du lämnar sidan. Rapporten innehåller inga låttitlar, konto-id eller inloggningsuppgifter.</small>
      <footer><a class="secondary" href="/">Öppna spelaren</a></footer>`;
  }
  if (session?.reportMode) return `
    <h1>${session.profile?'Testa med profilläsning':'Felsök Suno i ett svep'}</h1>
    <p>En inloggning testar anslutningen, verktygskatalogen och läsning av upp till fem låtar. Vid nekad åtkomst kan testet även kontrollera en gillad låt. Inga titlar visas eller sparas.</p>
    <p>Lumelo begär <code>api:v0</code> och <code>library:read</code>.${session.profile?' Testet begär också <code>profile:read</code>. Det ger rätt att läsa din profil. Lumelo anropar inget profilverktyg.':''} Suno kan lägga till <code>visuals</code>. Exakt vad det ger för åtkomst är oklart.</p>
    <p>Testet använder inga bild-, video- eller nedladdningsverktyg. Lumelo försöker återkalla åtkomsten direkt efter testet.</p>
    ${session.profile ? button('/api/suno?action=allow-profile','Tillåt profilläsning och visuals för testet') :
      button('/api/suno?action=allow-report','Tillåt visuals för felsökningen')}
    <footer><a class="secondary" href="/">Avstå och öppna spelaren</a></footer>`;
  if (session?.onceConsent) return `
    <h1>Testa låtlistan en gång</h1>
    <p>Lumelo begär <code>api:v0</code> och <code>library:read</code>. Suno har även skickat <code>visuals</code>. Vi vet inte exakt vilken åtkomst det ger.</p>
    <p>Om du tillåter det kan Lumelo använda ett svar med just det tillägget för att visa upp till fem låttitlar. Testet använder inga bild-, video- eller nedladdningsverktyg.</p>
    <p>Lumelo försöker återkalla åtkomsten direkt efter försöket. Ingen inloggning sparas.</p>
    ${button('/api/suno?action=allow-once','Tillåt visuals för ett lästest')}
    <footer><a class="secondary" href="/">Avstå och öppna spelaren</a></footer>`;
  if (preview?.once) return `
    <h1>${preview.reportMode?'Felsök Suno i ett svep':'Engångstest av låtlistan'}</h1>
    <p>Du har valt att tillåta ${preview.profile?'<code>profile:read</code> och ':''}<code>visuals</code> för ett lästest. Avbryt om Suno ber om fler behörigheter, till exempel att ändra biblioteket eller spendera krediter.</p>
    <a href="${escape(preview.url)}" rel="noreferrer">Fortsätt till Suno →</a>`;
  const {titles,error,visuals,revokeFailed} = session.onceResult;
  return `<h1>${error?'Kunde inte läsa låtlistan':'Låtlistan kunde läsas'}</h1>
    ${error?`<aside>Felkod ${escape(error)}</aside>`:titles.length?
      `<ol>${titles.map(title=>`<li>${escape(title)}</li>`).join('')}</ol>`:'<p>Listan var tom.</p>'}
    <p>Suno rapporterade ${visuals?'även <code>visuals</code>':'bara de begärda behörigheterna'}. Ingen inloggning sparades.</p>
    ${revokeFailed?'<aside>Återkallningen kunde inte bekräftas. Kontrollera åtkomsten hos Suno.</aside>':'<p>Suno tog emot begäran om återkallning.</p>'}
    <a href="/">Öppna spelaren</a>
    <small>Dela bara resultatet och eventuell felkod. Låttitlarna kan vara privata.</small>`;
}

function library(session) {
  const action = session.action ?? button;
  if (session.failed) {
    return `<h1>Ditt Suno-bibliotek</h1>
      ${session.offerApi?'<p>Du kan koppla från och prova en separat inloggning med API-åtkomst (api:v0). Du väljer själv om du vill godkänna den hos Suno.</p>':''}
      <footer>${session.offerApi?action('/api','Prova API-åtkomst'):'<a href="/api/suno">Försök igen</a>'}
      ${session.page?action('/first','Första sidan',true):''}
      ${action('/logout','Koppla från',true)}</footer>`;
  }
  const {songs, next, client} = session;
  const rows = songs.map(({title,status},index) => `<li>
    <div><strong>${escape(title)}</strong>${status?`<small>${escape(status)}</small>`:''}</div>
    ${client.canCheck?action('/check/'+index,'Kontrollera MP3',true):''}
  </li>`).join('');
  return `<h1>Ditt Suno-bibliotek</h1>
    <p>${client.canCheck?'Kontrollera om en låt går att ladda ned. Ingen fil hämtas och inga krediter bekräftas.':'Kontrollen av nedladdningar är inte tillgänglig. Du kan fortfarande läsa biblioteket.'}</p>
    ${rows?`<ol>${rows}</ol>`:'<p>Inga låtar på den här sidan.</p>'}
    <footer>${next?action('/next','Nästa sida'):''}${session.page?action('/first','Första sidan',true):''}
    ${action('/logout','Koppla från',true)}</footer>`;
}

export function page(session, notice = '', preview) {
  return `<!doctype html><html lang="sv"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Suno · Lumelo</title>
  <style${preview?` nonce="${preview.nonce}"`:''}>
  *{box-sizing:border-box}
  body{margin:0;color:#f8f6ff;background:radial-gradient(ellipse at 60% 0%,#21163f,transparent 58%),#080916;
       font:16px/1.5 system-ui,sans-serif;min-height:100vh;padding:clamp(28px,8vh,100px) 18px}
  main{margin:auto;max-width:660px}
  header,li,footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
  header{margin-bottom:28px;font-size:21px;font-weight:720;letter-spacing:-.7px}
  header span{font-size:13px;font-weight:500;letter-spacing:0;color:#aaa9c9}
  b{color:#71f0ef;text-shadow:0 0 16px #2cf8ff;margin-right:8px}
  section{padding:clamp(20px,5vw,40px);background:#121225ed;border:1px solid #ffffff20;border-radius:26px;box-shadow:0 16px 70px #0005}
  h1{font-size:clamp(25px,5vw,35px);line-height:1.13;letter-spacing:-1.3px;margin:0 0 15px}
  p{color:#cbc9e5;margin:0 0 24px;max-width:52ch}
  small{display:block;color:#a6a6c3;margin-top:16px;line-height:1.6}
  a{display:inline-block;text-decoration:none}
  a,button{font:inherit;font-weight:650;border:1px solid transparent;border-radius:30px;background:#c4b5ff;color:#151126;padding:12px 23px;cursor:pointer}
  a:hover,button:hover{filter:brightness(1.17)}button:focus-visible{outline:3px solid #74f6ec;outline-offset:3px}
  .secondary{background:#24223d;color:#e4deff;border-color:#494369;padding:9px 15px;font-size:14px;white-space:nowrap}
  ol{padding:0}li{padding:16px 0;border-top:1px solid #ffffff19;overflow-wrap:anywhere}
  li small{margin-top:5px;color:#75efde}footer{margin-top:26px;flex-wrap:wrap}
  aside{background:#43233b;color:#ffdbec;padding:15px;margin-bottom:20px;border-radius:12px}
  .scopes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:16px;margin:20px 0}
  .scopes strong{display:block;margin-bottom:6px}
  .scopes code,.scopes em{display:inline-block;font-size:14px;color:#99f5ea;background:#182c38;padding:3px 7px;border-radius:6px;margin:3px 0}
  .scopes .extra{grid-column:1/-1;overflow-wrap:anywhere}
  .extra code,.scopes em{color:#ffdbec;background:#43233b}
  aside{overflow-wrap:anywhere}
  h2{font-size:18px;margin:26px 0 8px}
  pre{white-space:pre-wrap;overflow-wrap:anywhere;user-select:all;color:#99f5ea;background:#182c38;padding:14px;border-radius:12px;font-size:14px}
  svg{display:block;width:100%;margin-bottom:24px}
  @media(max-width:470px){li{align-items:flex-start;flex-direction:column}}
  </style><main><header><div><b>●</b>Lumelo</div><span>${preview?'Förhandsvisning':'Lokalt test'} · Suno</span></header>
  <section>${notice?`<aside role="alert">${escape(notice)}</aside>`:''}
  ${session?.onceConsent || preview?.once || session?.onceResult || session?.testReport ? onceTest(session,preview) :
    session?.report?diagnosis(session):session?.blocked?`
    <h1>Anslutningen stoppades</h1>
    ${session.details?scopeComparison(session.details):''}
    <p>Lumelo har inte läst några låtar. Du kan använda en MP3-fil som du redan har på enheten. Öppna spelaren och tryck på <strong>Välj låt</strong>.</p>
    <a href="/">Öppna spelaren</a>
    <small>Du kan dela felkoden utan att dela inloggningsuppgifter.</small>
  `:(session?.client || session?.failed)?library(session):`
  <svg aria-hidden="true" viewBox="0 0 520 126" fill="none">
   <defs>
    <linearGradient id="light"><stop stop-color="#6350ab"/><stop offset=".46" stop-color="#ef8ef2"/><stop offset="1" stop-color="#4ee6f1"/></linearGradient>
    <radialGradient id="glass" cx=".35" cy=".2" r=".8"><stop stop-color="white"/><stop offset=".48" stop-color="#b593fc"/><stop offset=".85" stop-color="#542d8e"/><stop offset="1" stop-color="#ef85ea"/></radialGradient>
    <filter id="blur" x="-80%" y="-100%" width="260%" height="300%"><feGaussianBlur stdDeviation="7"/></filter>
   </defs>
   <path d="M0 39Q38 39 83 92Q169 -62 273 96Q362 -28 435 80Q476 29 520 42" stroke="url(#light)" stroke-dasharray="3 5" stroke-width="2"/>
   <path id="pads" d="M48 99h70M234 103h78M398 87h74" stroke="url(#light)" stroke-width="9" stroke-linecap="round"/>
   <use href="#pads" filter="url(#blur)"/><circle cx="182" cy="17" r="15" fill="url(#glass)" stroke="#ffedff"/>
  </svg>
  <h1>${preview?.diagnose?'Kontrollera Sunos svar':'Hitta dina låtar i Suno'}</h1>
  ${preview?.diagnose?`
  <p>Testet begär bara api:v0 och library:read. Avbryt om Suno ber om mer. Lumelo försöker återkalla åtkomsten direkt utan att läsa låtlistan.</p>
  <a href="${escape(preview.url)}" rel="noreferrer">Felsök behörigheter →</a>
  <small>Ett kort okänt ord kan sparas krypterat i webbläsaren i högst en minut. Du väljer själv om du vill visa det.</small>`:preview?.libraryOnly?`
  <p>Lumelo ber bara om API-åtkomst (api:v0) och läsrätt till låtlistan (library:read). Avbryt om Suno ber om fler behörigheter.</p>
  <a href="${escape(preview.url)}" rel="noreferrer">Visa låtlistan →</a>
  <small>Testet läser låttitlar. Det hämtar inga ljudfiler och använder inga nedladdningskrediter. Sessionen stängs efter högst 15 minuter.</small>`:`
  <p>Logga in hos Suno för att se dina låtar och kontrollera vilka som är tillgängliga som MP3.</p>
  ${preview?.api?'<p>Det här testet begär även API-åtkomst (api:v0). Kontrollera behörigheterna hos Suno innan du godkänner. Avbryt om Suno ber om rätt att spendera krediter eller ändra biblioteket.</p>':''}
  ${preview?`<a href="${escape(preview.url)}" rel="noreferrer">${preview.api?'Anslut med API-åtkomst':'Anslut Suno'} →</a>`:button('/connect','Anslut Suno →')}
  <small>Lumelo begär åtkomst till bibliotek och nedladdning. Testet hämtar inga ljudfiler och godkänner inga kredituttag. Sessionen stängs efter högst 15 minuter.</small>`}
  <small>Du kommer tillbaka till ${preview?'Lumelos förhandsvisning':'127.0.0.1:8174 på den här datorn'}.</small>`}
  </section></main></html>`;
}
