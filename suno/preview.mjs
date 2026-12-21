import {createCipheriv, createDecipheriv, randomBytes, createHash} from 'node:crypto';
import {begin, exchange, nonce, post, revoke, ScopeError, scopeNotice} from './oauth.mjs';
import {connect, failureCode} from './library.mjs';
import {page} from './page.mjs';
import {runReport} from './report.mjs';

const path = '/api/suno';
const name = '__Host-lumelo-suno';
const algorithm = 'aes-256-gcm';
const ref = song => createHash('sha256').update(song.id).digest('base64url');

function config(env, host) {
  try {
    const data = JSON.parse(env.SUNO_PREVIEW_CONFIG);
    if (data.host !== host || !data.clientId || !/^[\w-]{43}$/.test(data.key)) return;
    return {clientId: data.clientId, key: Buffer.from(data.key,'base64url')};
  } catch { return; }
}

// Vercel kan hantera varje anrop på en ny instans.
function sessionCookie(req, res, key, callback) {
  const aad = Buffer.from(callback);
  function read() {
    try {
      const pair = req.headers.cookie?.split(/;\s*/).find(s => s.startsWith(name+'='));
      if (!pair || pair.length > 3900) return;
      const data = Buffer.from(pair.slice(name.length+1), 'base64url');
      const cipher = createDecipheriv(algorithm, key, data.subarray(0,12));
      cipher.setAAD(aad);
      cipher.setAuthTag(data.subarray(12,28));
      const session = JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]));
      if (session.expires > Date.now()) return session;
    } catch { return; }
  }
  function write(session) {
    let value = '', age = 0;
    if (session) {
      const iv = randomBytes(12);
      const cipher = createCipheriv(algorithm,key,iv);
      cipher.setAAD(aad);
      const body = Buffer.concat([cipher.update(JSON.stringify(session)),cipher.final()]);
      value = Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64url');
      age = Math.ceil((session.expires - Date.now())/1000);
      if (value.length > 3800 || age <= 0) throw new Error('Ogiltig session');
    }
    res.setHeader('Set-Cookie', name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age);
  }
  return {read,write};
}

function actionFor(songs) {
  return (route, label, secondary) => {
    const [,action,index] = route.split('/');
    const query = action === 'check' ? '&amp;ref='+ref(songs[index]) : '';
    return '<form method="post" action="'+path+'?action='+action+query+'"><button class="'+
      (secondary?'secondary':'')+'">'+label+'</button></form>';
  };
}

function problem(error, mp3 = false, session) {
  const code = failureCode(error);
  let message = mp3 ? 'Kunde inte kontrollera MP3.' : 'Kunde inte läsa ditt Suno-bibliotek.';
  if (code === 'INIT-HTTP-401') {
    if (!session?.api) return 'Suno nekade anslutningen innan låtlistan kunde hämtas. Felkod '+code+'.';
    if (session.grant.apiGranted == null) return 'Suno nekade anslutningen utan att ange beviljade behörigheter. Felkod INIT-HTTP-401-UNKNOWN.';
    return session.grant.apiGranted
      ? 'Suno nekade även anslutningen med API-åtkomst. Felkod INIT-HTTP-401-API.'
      : 'Suno beviljade inte API-åtkomst. Felkod INIT-HTTP-401-SCOPE.';
  }
  if (code.endsWith('HTTP-401')) message += ' Koppla från och anslut igen.';
  else if (code.endsWith('HTTP-403') || code.endsWith('-ACCESS')) message += ' Suno nekade åtkomst.';
  else if (code.endsWith('-PLAN')) message += ' Suno kräver en annan plan.';
  else if (code.endsWith('HTTP-429')) message += ' Vänta en stund och försök igen.';
  else if (code === 'TOOLS-UNAVAILABLE') message += ' Suno erbjuder ingen säker kontroll.';
  return message+' Felkod '+code+'.';
}

async function readOnce(token) {
  const signal = AbortSignal.timeout(15000);
  try {
    const client = await connect({token,download:false},(url,body,headers)=>post(url,body,headers,signal));
    const {songs} = await client.list(undefined,5);
    return {titles:songs.slice(0,5).map(song=>Array.from(song.title).slice(0,60).join(''))};
  } catch (error) {
    return {error:failureCode(error)};
  }
}

export async function preview(req, res, env = process.env) {
  const style = nonce();
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'nonce-"+style+
    "'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  function end(status,body='',type='text/plain') {
    res.statusCode = status;
    res.setHeader('Content-Type',type+'; charset=utf-8');
    res.end(body);
  }
  function redirect(location = path) {
    res.setHeader('Location',location);
    res.setHeader('Referrer-Policy','no-referrer');
    return end(303);
  }
  const host = env.VERCEL_BRANCH_URL;
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'feat/suno' ||
      !/^[a-z0-9-]+\.vercel\.app$/.test(host)) return end(404);
  const origin = 'https://'+host;
  const callback = origin+path;
  const get = req.method === 'GET';
  if (req.headers.host !== host) return get && req.url === path ? redirect(callback) : end(403);
  if (!get && req.method !== 'POST') return end(405);
  if (!get && req.headers.origin !== origin) return end(403);
  const settings = config(env,host);
  if (!settings) return end(503,'Suno behöver konfigureras för '+host);
  const {key} = settings;
  const apiClient = env.SUNO_PREVIEW_API_CLIENT_ID;
  const profileClient = env.SUNO_PREVIEW_PROFILE_CLIENT_ID;
  const cookie = sessionCookie(req,res,key,callback);
  const session = cookie.read();
  const params = new URL(req.url,origin).searchParams;
  // Bara den krypterade sessionen väljer klient vid kodutbyte och återkallning.
  const clientId = session?.profile ? profileClient : session?.api ? apiClient : settings.clientId;
  if (!clientId) {
    cookie.write();
    return redirect();
  }
  const html = (data,notice,login) => end(200,page(data,notice,{nonce:style,...login}),'text/html');
  if (get && params.get('result') === 'report') {
    if (!session?.testReport) return end(410,'Rapporten har tagits bort eller gått ut.');
    cookie.write();
    return html({testReport:session.testReport});
  }
  if (get && params.get('result') === 'once') {
    if (!session?.onceResult) return end(410,'Testresultatet har tagits bort eller gått ut.');
    cookie.write();
    return html({onceResult:session.onceResult});
  }
  const reveal = !get && params.get('action') === 'reveal';
  if (reveal || (get && params.get('result') === 'diagnose')) {
    const diagnosis = session?.diagnosis;
    if (!diagnosis || (reveal && !diagnosis.word)) {
      return end(410,'Felsökningsuppgifterna har tagits bort eller gått ut.');
    }
    const {word,...report} = diagnosis;
    if (reveal || !word) cookie.write();
    return html({report,wordLength:word?.length,privateWord:reveal ? word : undefined});
  }
  if (get && ['code','state','error'].some(field => params.has(field))) {
    res.setHeader('Referrer-Policy','no-referrer');
    if (!session?.verifier || params.getAll('state').length !== 1 ||
        params.getAll('code').length > 1 || params.get('state') !== session.state) {
      return end(400,'Inloggningen är ogiltig eller har gått ut. Öppna /api/suno igen.');
    }
    const sha = env.VERCEL_GIT_COMMIT_SHA;
    const build = /^[a-f0-9]{40}$/.test(sha) ? sha.slice(0,7) : 'okänd';
    if (session.report && session.once && session.api && session.libraryOnly) {
      const testReport=await runReport(clientId,session,params,callback,build);
      cookie.write({testReport,expires:Date.now()+60000});
      return redirect(path+'?result=report');
    }
    let grant;
    try {
      grant = await exchange(clientId,session,params,undefined,callback,readOnce);
      if (grant.once) {
        cookie.write({onceResult:grant.once,expires:Date.now()+60000});
        return redirect(path+'?result=once');
      }
      if (grant.diagnosis) {
        cookie.write({diagnosis:{...grant.diagnosis,build},expires:Date.now()+60000});
        return redirect(path+'?result=diagnose');
      }
      cookie.write({grant,api:session.api,libraryOnly:session.libraryOnly,expires:grant.expires});
      return redirect();
    } catch (error) {
      if (error instanceof ScopeError) {
        // Ersätt inloggningsförsöket med en kortlivad felrapport utan token.
        const {issue,revokeFailed,details} = error;
        cookie.write({failure:{issue,revokeFailed,details},expires:Date.now()+60000});
        return redirect(path+'?failed=scope');
      }
      cookie.write();
      if (grant?.token) await revoke(clientId,grant.token).catch(()=>{});
      const mode = session.once ? 'once' : session.diagnose ? 'diagnose' : session.libraryOnly ? 'library' : session.api ? 'api' : '';
      return redirect(path+'?failed=1'+(mode?'&mode='+mode:''));
    }
  }
  const profile = get ? params.get('mode') === 'profile' : params.get('action') === 'allow-profile';
  const report = profile || (get ? params.get('mode') === 'report' : params.get('action') === 'allow-report');
  if (report || params.get('action') === 'allow-once' || (get && params.get('mode') === 'once')) {
    const testClient = profile ? profileClient : apiClient;
    if (!testClient) return end(503,'Lästestet är inte konfigurerat.');
    if (session?.grant) return end(409,'Koppla från den aktiva Suno-sessionen före engångstestet.');
    if (get) return html({onceConsent:true,reportMode:report,profile},params.has('failed')?'Anslutningen avbröts.':'');
    // Samma ursprung kontrolleras för alla POST-anrop. Returadressen kan inte aktivera valet.
    const {url,...pending} = begin(testClient,callback,{api:true,libraryOnly:true,profile});
    cookie.write({...pending,once:true,report,expires:Date.now()+600000});
    return html(null,'',{url,once:true,reportMode:report,profile});
  }
  if (!session?.grant) {
    if (!get) return redirect();
    if (session?.failure) {
      const {issue,revokeFailed,details} = session.failure;
      cookie.write();
      return html({blocked:true,details},scopeNotice(issue,revokeFailed));
    }
    if (/^scope(?:-[A-Z]+(?:-REVOKE)?)?$/.test(params.get('failed'))) {
      return html({blocked:true},'Behörighetskontrollen stoppade anslutningen. Detaljerna har tagits bort.');
    }
    const diagnose = params.get('mode') === 'diagnose';
    const libraryOnly = diagnose || params.get('mode') === 'library';
    if (libraryOnly && !apiClient) return end(503,'Lästestet är inte konfigurerat.');
    const api = libraryOnly || (!!apiClient && params.get('mode') === 'api');
    const {url,...pending} = begin(api ? apiClient : settings.clientId,callback,{api,libraryOnly});
    cookie.write({...pending,diagnose,expires:Date.now()+600000});
    const notice = params.has('failed') ? 'Kunde inte ansluta till Suno. Försök igen.' : '';
    return html(null,notice,{url,api,libraryOnly,diagnose});
  }
  const action = get ? '' : params.get('action');
  if (get && (params.get('mode') === 'diagnose' || (params.get('mode') === 'library' && !session.libraryOnly))) {
    return end(409,'En annan Suno-session är aktiv. Öppna /api/suno och koppla från innan du testar låtlistan.');
  }
  const switchToApi = action === 'api' && apiClient && !session.api;
  if (action === 'logout' || switchToApi) {
    cookie.write();
    try { await revoke(clientId,session.grant.token); }
    catch { return end(502,'Utloggad här. Kontrollera åtkomsten i Suno.'); }
    return redirect(switchToApi ? path+'?mode=api' : session.libraryOnly ? path+'?mode=library' : path);
  }
  if (!get && !['first','next','check'].includes(action)) return end(400);
  if (action === 'check' && !session.grant.download) return end(403);
  if (action === 'first') {
    cookie.write({...session,cursor:undefined});
    return redirect();
  }
  try {
    const client = await connect(session.grant);
    const {songs,next} = await client.list(session.cursor);
    if (action === 'next') {
      if (!next) return end(409,'Sidan saknas. Läs in biblioteket igen.');
      cookie.write({...session,cursor:next});
      return redirect();
    }
    let notice;
    if (action === 'check') {
      const song = songs.find(item => ref(item) === params.get('ref'));
      if (!client.canCheck || !song) return end(409,'Låten kan inte kontrolleras. Läs in biblioteket igen.');
      try { song.status = await client.check(song.id); }
      catch (error) { notice = problem(error,true); }
    }
    return html({client,songs,next,page:!!session.cursor,action:actionFor(songs)},notice);
  } catch (error) {
    const offerApi = apiClient && !session.api && failureCode(error) === 'INIT-HTTP-401';
    return html({failed:true,offerApi,page:!!session.cursor,action:actionFor([])},problem(error,false,session));
  }
}
