import {createCipheriv, createDecipheriv, randomBytes, createHash} from 'node:crypto';
import {begin, exchange, nonce, revoke} from './oauth.mjs';
import {connect, failureCode} from './library.mjs';
import {page} from './page.mjs';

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

function problem(error, mp3 = false) {
  const code = failureCode(error);
  let message = mp3 ? 'Kunde inte kontrollera MP3.' : 'Kunde inte läsa ditt Suno-bibliotek.';
  if (code.endsWith('HTTP-401')) message += ' Koppla från och anslut igen.';
  else if (code.endsWith('HTTP-403') || code.endsWith('-ACCESS')) message += ' Suno nekade åtkomst.';
  else if (code.endsWith('-PLAN')) message += ' Suno kräver en annan plan.';
  else if (code.endsWith('HTTP-429')) message += ' Vänta en stund och försök igen.';
  else if (code === 'TOOLS-UNAVAILABLE') message += ' Suno erbjuder ingen säker kontroll.';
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
  const {clientId,key} = settings;
  const cookie = sessionCookie(req,res,key,callback);
  const session = cookie.read();
  const params = new URL(req.url,origin).searchParams;
  const html = (data,notice,url) => end(200,page(data,notice,{nonce:style,url}),'text/html');
  if (get && ['code','state','error'].some(field => params.has(field))) {
    res.setHeader('Referrer-Policy','no-referrer');
    if (!session?.verifier || params.getAll('state').length !== 1 ||
        params.getAll('code').length > 1 || params.get('state') !== session.state) {
      return end(400,'Inloggningen är ogiltig eller har gått ut. Öppna /api/suno igen.');
    }
    let grant;
    try {
      grant = await exchange(clientId,session,params,undefined,callback);
      cookie.write({grant,expires:grant.expires});
      return redirect();
    } catch {
      cookie.write();
      if (grant) await revoke(clientId,grant.token).catch(()=>{});
      return redirect(path+'?failed=1');
    }
  }
  if (!session?.grant) {
    if (!get) return redirect();
    const {state,verifier,url} = begin(clientId,callback);
    cookie.write({state,verifier,expires:Date.now()+600000});
    return html(null,params.has('failed')?'Kunde inte ansluta till Suno. Försök igen.':'',url);
  }
  const action = get ? '' : params.get('action');
  if (action === 'logout') {
    cookie.write();
    try { await revoke(clientId,session.grant.token); }
    catch { return end(502,'Utloggad här. Kontrollera åtkomsten i Suno.'); }
    return redirect();
  }
  if (!get && !['first','next','check'].includes(action)) return end(400);
  if (action === 'first') {
    cookie.write({grant:session.grant,expires:session.expires});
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
    return html({failed:true,page:!!session.cursor,action:actionFor([])},problem(error));
  }
}
