import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';

const origin = 'http://127.0.0.1:8174';
const host = new URL(origin);

export function server() {
  return createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    function end(status,body='') {
      res.writeHead(status);
      res.end(body);
    }
    if (req.headers.host !== host.host) return end(403);
    if (req.method === 'GET' && req.url === '/') {
      return end(200,`<!doctype html><html lang="sv"><title>Suno</title><h1>Suno är pausat</h1>
        <form method="post" action="/logout"><button>Koppla från Suno här</button></form>
        <p>Återkalla eventuell åtkomst separat hos Suno.</p></html>`);
    }
    if (req.method !== 'POST' || req.url !== '/logout') return end(410);
    if (req.headers.origin !== origin) return end(403);
    res.setHeader('Set-Cookie','lumelo_suno=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return end(200,'Frånkopplad här. Kontrollera åtkomsten hos Suno.');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server().listen(Number(host.port),host.hostname,()=>console.log('Lumelo · Suno  '+origin));
}
