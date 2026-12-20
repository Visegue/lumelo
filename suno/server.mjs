import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {readFile, writeFile} from 'node:fs/promises';
import {begin, exchange, nonce, origin, register, revoke, ScopeError, scopeNotice} from './oauth.mjs';
import {connect} from './library.mjs';
import {page} from './page.mjs';

const host = new URL(origin);
const cookie = 'lumelo_suno';

export function server(clientId, api = {exchange, connect, revoke}) {
  const sessions = new Map();
  function discard(id) {
    const session = sessions.get(id);
    sessions.delete(id);
    if (session?.grant) api.revoke(clientId,session.grant.token).catch(()=>{});
  }
  function save(res, session) {
    const id = nonce();
    const ttl = session.expires - Date.now();
    sessions.set(id,session);
    setTimeout(()=>discard(id),ttl).unref();
    res.setHeader('Set-Cookie',cookie+'='+id+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+Math.ceil(ttl/1000));
  }
  return createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://studio-api-prod.suno.com https://suno.com");
    const fail = status => {res.writeHead(status); res.end()};
    const redirect = (location='/') => {res.writeHead(303,{Location:location}); res.end()};
    if (req.headers.host !== host.host || !/^\/[a-z0-9/]*(\?|$)/.test(req.url)) return fail(403);
    const url = new URL(req.url,origin);
    const route = url.pathname;
    const id = req.headers.cookie?.split('; ').find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
    let session = sessions.get(id);
    if (session && session.expires <= Date.now()) {discard(id); session = undefined}
    if (req.method === 'GET' && route === '/') {
      const notice = session?.notice;
      if (session) delete session.notice;
      return res.end(page(session,notice));
    }
    const callback = req.method === 'GET' && route === '/callback';
    if (!callback && (req.method !== 'POST' || req.headers.origin !== origin)) return fail(403);
    try {
      if (route === '/connect') {
        discard(id);
        const pending = begin(clientId);
        save(res,{pending,expires:Date.now()+600000});
        return redirect(pending.url);
      }
      if (callback) {
        res.setHeader('Referrer-Policy','no-referrer');
        if (!session?.pending || session.pending.state !== url.searchParams.get('state')) return fail(400);
        sessions.delete(id);
        const grant = await api.exchange(clientId,session.pending,url.searchParams);
        try {
          const client = await api.connect(grant);
          const data = await client.list();
          save(res,{grant,client,...data,page:0,expires:grant.expires});
        } catch (error) {
          await api.revoke(clientId,grant.token).catch(()=>{});
          throw error;
        }
        return redirect();
      }
      if (!session?.client) return fail(403);
      if (route === '/logout') {
        discard(id);
        res.setHeader('Set-Cookie',cookie+'=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
      } else if (route === '/first' || (route === '/next' && session.next)) {
        const data = await session.client.list(route === '/first' ? undefined : session.next);
        Object.assign(session,data,{page:route==='/first'?0:session.page+1});
      } else if (/^\/check\/\d+$/.test(route)) {
        const song = session.songs[Number(route.slice(7))];
        if (!song || !session.client.canCheck) return fail(403);
        song.status = await session.client.check(song.id);
      } else return fail(404);
      return redirect();
    } catch (error) {
      // Visa aldrig autentiseringskoder, tokens eller råa serversvar.
      const status = /^HTTP \d{3}$/.test(error.message)?' ('+error.message+')':'';
      const notice = error instanceof ScopeError ? scopeNotice(error.issue,error.revokeFailed)
        : (callback?'Kunde inte ansluta till Suno. Kontrollera inloggningen och behörigheterna.':'Kunde inte läsa från Suno. Försök igen.')+status;
      if (session?.client) session.notice=notice;
      else save(res,{notice,expires:Date.now()+60000});
      return redirect();
    }
  });
}

async function localId() {
  if (process.env.SUNO_CLIENT_ID) return process.env.SUNO_CLIENT_ID;
  const file = new URL('../.env.suno-local',import.meta.url);
  try {
    const cached = await readFile(file,'utf8');
    const id = cached.match(/^SUNO_CLIENT_ID=(\S+)$/m)?.[1];
    if (!id) throw new Error('Ogiltigt klient-id');
    return id;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const id = await register();
  await writeFile(file,'SUNO_CLIENT_ID='+id+'\n',{mode:0o600,flag:'wx'});
  return id;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = server(await localId());
  app.listen(Number(host.port),host.hostname,()=>console.log('Lumelo · Suno  '+origin));
}
