const path = '/api/suno';

export function preview(req, res, env = process.env) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  function end(status,body='',type='text/plain') {
    res.statusCode = status;
    res.setHeader('Content-Type',type+'; charset=utf-8');
    res.end(body);
  }
  const host = env.VERCEL_BRANCH_URL;
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'feat/suno' ||
      !/^[a-z0-9-]+\.vercel\.app$/.test(host)) return end(404);
  if (req.headers.host !== host) return end(403);
  if (req.method !== 'POST' || req.url !== path+'?action=logout') return end(410,'Suno är pausat.');
  if (req.headers.origin !== 'https://'+host) return end(403);

  // Rensa även äldre och oläsbara kakor utan att tolka deras behörigheter.
  res.setHeader('Set-Cookie','__Host-lumelo-suno=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  // Äldre spelare tolkar failed som att behörigheten hos Suno behöver kontrolleras.
  return end(200,JSON.stringify({disconnected:true,failed:true}),'application/json');
}
