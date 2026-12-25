import {createCipheriv, createDecipheriv, randomBytes, createHash} from 'node:crypto';
import {begin, exchange, nonce, post, revokeGrant, ScopeError, scopeNotice} from './oauth.mjs';
import {connect, failureCode} from './library.mjs';
import {streamMp3} from './audio.mjs';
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

function problem(error, audio) {
  const code = failureCode(error);
  if (code === 'MP3-CREDIT') return 'Suno kräver en nedladdningskredit. Ingen kredit har godkänts. Välj en egen fil eller Lyssna.';
  if (code === 'MP3-PENDING') return 'Suno förbereder filen. Försök igen om en stund.';
  let message = audio ? 'Kunde inte hämta MP3-filen.' : 'Kunde inte läsa ditt Suno-bibliotek.';
  if (code.endsWith('HTTP-401')) message += ' Koppla från och anslut igen.';
  else if (code.endsWith('HTTP-403') || code.endsWith('-ACCESS')) message += ' Suno nekade åtkomst.';
  else if (code.endsWith('-PLAN')) message += ' Suno kräver en annan plan.';
  else if (code.endsWith('HTTP-429')) message += ' Vänta en stund och försök igen.';
  return message+' Felkod '+code+'.';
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
  const syncClient = env.SUNO_PREVIEW_PLAYER_CLIENT_ID;
  const sync = session?.sync === true;
  const playerClient = sync ? syncClient : profileClient;
  const json = (status,data) => end(status,JSON.stringify(data),'application/json');
  const html = (data,notice,login) => end(200,page(data,notice,{nonce:style,...login}),'text/html');
  if (get && params.get('result') === 'report') {
    if (!session?.testReport) return end(410,'Rapporten har tagits bort eller gått ut.');
    cookie.write();
    return html({testReport:session.testReport});
  }
  if (get && ['code','state','error'].some(field => params.has(field))) {
    res.setHeader('Referrer-Policy','no-referrer');
    if (!session?.verifier || params.getAll('state').length !== 1 ||
        params.getAll('code').length > 1 || params.get('state') !== session.state) {
      return end(400,'Inloggningen är ogiltig eller har gått ut. Öppna /api/suno igen.');
    }
    cookie.write();
    if (session.report && session.once && session.api && session.libraryOnly) {
      const clientId = session.profile ? profileClient : apiClient;
      if (!clientId) return end(503);
      const sha = env.VERCEL_GIT_COMMIT_SHA;
      const build = /^[a-f0-9]{40}$/.test(sha) ? sha.slice(0,7) : 'okänd';
      const testReport = await runReport(clientId,session,params,callback,build);
      cookie.write({testReport,expires:Date.now()+60000});
      return redirect(path+'?result=report');
    }
    if (!session.player || !session.stream || !playerClient) return end(400);
    let grant;
    try {
      grant = await exchange(playerClient,session,params,undefined,callback);
      cookie.write({grant,stream:true,sync,expires:grant.expires});
      return redirect('/#suno');
    } catch (error) {
      if (error instanceof ScopeError) {
        cookie.write({failure:scopeNotice(error.issue,error.revokeFailed),expires:Date.now()+60000});
        return redirect(path+'?failed=scope');
      }
      if (grant) {
        const failed = await revokeGrant(playerClient,grant);
        cookie.write({failure:'Sessionen kunde inte sparas. Felkod SESSION.'+
          (failed?' Kontrollera åtkomsten hos Suno.':''),expires:Date.now()+60000});
      }
      return redirect(path+'?failed=1');
    }
  }
  const action = get ? '' : params.get('action');
  const profile = get ? params.get('mode') === 'profile' : action === 'allow-profile';
  if (profile || (get ? params.get('mode') === 'report' : action === 'allow-report')) {
    const clientId = profile ? profileClient : apiClient;
    if (!clientId) return end(503,'Lästestet är inte konfigurerat.');
    if (session?.grant) return end(409,'Koppla från den aktiva Suno-sessionen före testet.');
    if (get) return html({reportMode:true,profile});
    const {url,...pending} = begin(clientId,callback,{api:true,libraryOnly:true,profile});
    cookie.write({...pending,once:true,report:true,expires:Date.now()+600000});
    return html(null,'',{url,once:true,profile});
  }
  if (!playerClient) return end(503,'Spelaren saknar Suno-konfiguration.');
  // En äldre MP3-session får aldrig återanvändas för uppspelning.
  if (session?.player && session.grant) {
    cookie.write();
    const old = env.SUNO_PREVIEW_PLAYER_CLIENT_ID;
    if (!old || await revokeGrant(old,session.grant)) {
      return get ? html(null,'Kontrollera tidigare åtkomst hos Suno.') : json(401,{error:'Anslut igen.'});
    }
  }
  const connected = session?.stream && session.grant;
  if (get) {
    if (connected) return redirect('/#suno');
    if (session?.failure) {
      cookie.write();
      return html({blocked:true},session.failure);
    }
    return html(null,params.has('failed')?'Kunde inte ansluta till Suno. Försök igen.':'',{canSync:!!syncClient});
  }
  if (['allow-player','allow-sync'].includes(action) && !connected) {
    const enableSync = action === 'allow-sync';
    if (enableSync && !syncClient) return end(503,'Automatisk synk är inte konfigurerad.');
    const {url,...pending} = begin(enableSync ? syncClient : profileClient,callback,{player:true,sync:enableSync});
    cookie.write({...pending,stream:true,expires:Date.now()+600000});
    return html(null,'',{url,sync:enableSync});
  }
  if (!connected) return json(401,{error:'Anslut till Suno igen.'});
  if (action === 'logout') {
    cookie.write();
    const failed = await revokeGrant(playerClient,session.grant);
    return json(200,{failed});
  }
  const audio = action === 'audio' && sync;
  if (!audio && !['list','first','next','play'].includes(action)) return end(400);
  try {
    const signal = AbortSignal.timeout(audio ? 70000 : 25000);
    const client = await connect(session.grant,(url,body,headers)=>post(url,body,headers,signal));
    let cursor = action === 'first' ? undefined : session.cursor;
    let result = await client.list(cursor);
    if (action === 'next') {
      cursor = result.next;
      if (!cursor) return json(409,{error:'Sidan saknas. Läs in biblioteket igen.'});
      result = await client.list(cursor);
    }
    if (audio || action === 'play') {
      const song = result.songs.find(item => ref(item) === params.get('ref'));
      if (!song) return json(409,{error:'Låten saknas på sidan. Uppdatera listan.'});
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(song.id)) {
        return json(409,{error:'Suno saknar en giltig spelarlänk. Felkod PLAY-ID.'});
      }
      if (audio) {
        const url = await client.mp3(song.id);
        const error = await streamMp3(url,res);
        if (error) return json(502,{error:'Kunde inte läsa ljudet. Felkod '+error+'. Välj en egen fil eller Lyssna.'});
        return;
      }
      let timing;
      try { timing = await client.timing(song.id); }
      catch (error) { timing = {code:failureCode(error)}; }
      return json(200,{clip:song.id,timing});
    }
    if (cursor !== session.cursor) cookie.write({...session,cursor});
    return json(200,{songs:result.songs.map(song=>({ref:ref(song),title:song.title})),
      next:!!result.next,page:!!cursor,sync});
  } catch (error) {
    if (res.headersSent || res.destroyed) return res.destroy();
    return json(502,{error:problem(error,audio)});
  }
}
