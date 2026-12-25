const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function button(path, title, secondary = false) {
  return `<form method="post" action="${path}"><button class="${secondary?'secondary':''}">${title}</button></form>`;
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
  return `
    <h1>Felsök Suno i ett svep</h1>
    <p>Du har valt att tillåta ${preview.profile?'<code>profile:read</code> och ':''}<code>visuals</code> för ett lästest.</p>
    <a href="${escape(preview.url)}" rel="noreferrer">Fortsätt till Suno →</a>`;
}

function library(session) {
  const action = button;
  const {songs, next} = session;
  const rows = songs.map(({title}) => '<li><strong>'+escape(title)+'</strong></li>').join('');
  return `<h1>Ditt Suno-bibliotek</h1>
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
  aside{overflow-wrap:anywhere}
  h2{font-size:18px;margin:26px 0 8px}
  pre{white-space:pre-wrap;overflow-wrap:anywhere;user-select:all;color:#99f5ea;background:#182c38;padding:14px;border-radius:12px;font-size:14px}
  svg{display:block;width:100%;margin-bottom:24px}
  @media(max-width:470px){li{align-items:flex-start;flex-direction:column}}
  </style><main><header><div><b>●</b>Lumelo</div><span>${preview?'Förhandsvisning':'Lokalt test'} · Suno</span></header>
  <section>${notice?`<aside role="alert">${escape(notice)}</aside>`:''}
  ${session?.reportMode || preview?.once || session?.testReport ? onceTest(session,preview) :
    session?.blocked?`
    <h1>Anslutningen stoppades</h1>
    <p>Lumelo har inte läst några låtar. Du kan fortfarande välja en ljudfil i spelaren.</p>
    <a href="/">Öppna spelaren</a>
  `:session?.client?library(session):`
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
  <h1>Hitta dina låtar i Suno</h1>
  ${preview ? preview.url ? `
    <p>Logga in hos Suno för att välja en låt. ${preview.sync?'Du har valt MP3-åtkomst för automatisk synk.':'Avbryt om Suno ber om nedladdning.'} Avbryt om Suno ber om ändringar i biblioteket eller kredituttag.</p>
    <a href="${escape(preview.url)}" rel="noreferrer">Fortsätt till Suno →</a>` : `
    <p>Lumelo behöver API-åtkomst, läsrätt till ditt bibliotek och din profil. Suno kan även lägga till <code>visuals</code>. Omfattningen är oklar. Lumelo använder inga profil- eller bildverktyg.</p>
    ${preview.canSync ? `<p><b>Automatisk synk</b> kräver även <code>download</code>. När du väljer Synka hämtas låtens MP3 via Lumelos server och analyseras i webbläsaren. Lumelo sparar ingen fil på servern och avbryter vid kreditkrav.</p>
    ${button('/api/suno?action=allow-sync','Tillåt MP3 och visuals för synk')}` : ''}
    <p>Med begränsad åtkomst spelar Suno upp musiken. Du styr kulan separat. För automatisk synk kan du välja en egen ljudfil.</p>
    <small>Sessionen gäller i högst 15 minuter. Du kan koppla från i låtlistan.</small>
    <footer>${button('/api/suno?action=allow-player','Tillåt visuals utan MP3',true)}
      <a class="secondary" href="/">Avbryt</a></footer>` : `
    <p>Logga in hos Suno för att testa biblioteksläsning.</p>
    ${button('/connect','Anslut Suno →')}
    <small>Det lokala testet hämtar inga ljudfiler och godkänner inga kredituttag.</small>`}`}
  </section></main></html>`;
}
