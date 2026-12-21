import {createHash, randomBytes} from 'node:crypto';

export const origin = 'http://127.0.0.1:8174';
export const resource = 'https://api.suno.com/mcp';
const issuer = 'https://studio-api-prod.suno.com/api/v2/external/oauth';
const redirect = origin + '/callback';
export function requestedScope({api,libraryOnly,profile,player}) {
  if (player) return 'api:v0 library:read profile:read download';
  if (profile) return 'api:v0 library:read profile:read';
  return (api ? 'api:v0 ' : '') + 'library:read' + (libraryOnly ? '' : ' download');
}
export const nonce = () => randomBytes(32).toString('base64url');

export function request(url, body, headers = {}, signal = AbortSignal.timeout(60000)) {
  return fetch(url, {
    method: 'POST', redirect: 'error', signal,
    headers: {'Content-Type': 'application/json', ...headers}, body,
  });
}

export async function post(url, body, headers, signal) {
  const res = await request(url,body,headers,signal);
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('HTTP ' + res.status);
  }
  return res;
}

// Publik klient med PKCE. Inga klienthemligheter på disk.
export async function register(send = post, callback = redirect, {api=false,profile=false,player=false} = {}) {
  const res = await send(issuer + '/register/', JSON.stringify({
    client_name: player ? 'Lumelo Preview Player' : profile ? 'Lumelo Preview Profile' : api ? 'Lumelo Preview API' : callback === redirect ? 'Lumelo Local' : 'Lumelo Preview',
    redirect_uris: [callback],
    grant_types: ['authorization_code'], response_types: ['code'],
    token_endpoint_auth_method: 'none', scope: requestedScope({api,profile,player}),
  }));
  const info = await res.json();
  if (!info.client_id || info.client_secret) throw new Error('Ogiltig klienttyp');
  return info.client_id;
}

export function begin(clientId, callback = redirect, {api=false,libraryOnly=false,profile=false,player=false} = {}) {
  const state = nonce(), verifier = nonce();
  const url = new URL(issuer + '/authorize/');
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: callback, state, scope: requestedScope({api,libraryOnly,profile,player}), resource,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  }).toString().replaceAll('+','%20');
  return {state, verifier, api, libraryOnly, profile, player, url: url.href};
}

// Enbart lokala koder får följa med till felsidan. Visa aldrig råa svar.
const scopeIssues = new Map([
  ['FORMAT','Suno skickade behörigheter i ett format som Lumelo inte kan läsa.'],
  ['READ','Behörigheten att läsa låtlistan saknas.'],
  ['REQUIRED','Suno bekräftade inte alla begärda behörigheter för anslutningen.'],
  ['VISUALS','Suno lade till visuals. Lumelo har inte begärt den behörigheten.'],
  ['CREDITS','Suno angav rätt att spendera krediter.'],
  ['WRITE','Suno angav rätt att ändra biblioteket.'],
  ['OFFLINE','Suno angav rätt till fortsatt åtkomst efter sessionen.'],
  ['API','Suno angav API-åtkomst utöver det du valt.'],
  ['DOWNLOAD','Suno angav rätt att ladda ned musik trots att Lumelo bara bad om API-åtkomst och biblioteksläsning.'],
  ['SEARCH','Suno angav rätt att söka i biblioteket utöver det du valt.'],
  ['PROFILE','Suno angav rätt att läsa din profil.'],
  ['PLUS','Svaret innehöll behörigheter sammanfogade med plustecken.'],
  ['COMMA','Svaret innehöll behörigheter sammanfogade med kommatecken.'],
  ['ENCODED','Svaret innehöll URL-kodade behörigheter.'],
  ['EXTRA','Suno skickade ett värde utanför de begärda behörigheterna.'],
]);

// Publicerade och observerade namn för visning. De ger ingen åtkomst.
export const publicNames = [
  'visuals',
  'api:v0','library:read','download','credits:spend','library:search','library:write',
  'offline_access','profile:read','read_profile','generate_music','read_music',
  'noodles:read','noodles:write','profile:write','create:read','create:search',
  'create:generate','create:upload','create:playback','catalog:read','catalog:sync',
  'catalog:link','studio:write','telemetry:write','session:create',
];

export class ScopeError extends Error {
  constructor(issue, revokeFailed, details) {
    super('OAUTH-SCOPE-'+issue);
    this.issue = issue;
    this.details = details;
    this.revokeFailed = revokeFailed;
  }
}

export function scopeNotice(issue, revokeFailed) {
  const known = scopeIssues.has(issue);
  const reason = known ? scopeIssues.get(issue) : 'Behörigheterna stämde inte med begäran.';
  const code = known ? 'OAUTH-SCOPE-'+issue : 'OAUTH-SCOPE';
  const warning = revokeFailed ? ' Återkallningen kunde inte bekräftas. Kontrollera åtkomsten hos Suno.' : '';
  return reason+warning+' Felkod '+code+(revokeFailed?'-REVOKE':'')+'.';
}

function readScopes(value, allowed) {
  // OAuth tillåter utelämnat scope när det är identiskt med begäran.
  if (value === undefined) return allowed;
  if (typeof value === 'string') return value.trim() ? value.trim().split(/\s+/) : [];
  if (Array.isArray(value) && value.every(s => typeof s === 'string' && s && !/\s/.test(s))) return value;
  return null;
}

function scopeProblem(scopes, allowed) {
  if (!scopes) return 'FORMAT';
  const extra = scopes.filter(s => !allowed.includes(s));
  if (extra.includes('credits:spend')) return 'CREDITS';
  if (extra.includes('library:write')) return 'WRITE';
  if (extra.includes('offline_access')) return 'OFFLINE';
  if (extra.includes('api:v0')) return 'API';
  if (extra.includes('download')) return 'DOWNLOAD';
  if (extra.includes('library:search')) return 'SEARCH';
  if (extra.includes('profile:read')) return 'PROFILE';
  if (extra.length === 1 && extra[0] === 'visuals') return 'VISUALS';
  // Tolka aldrig ett okänt OAuth-värde som flera tillåtna rättigheter.
  for (const [separator,code] of [['+','PLUS'],[',','COMMA'],['%20','ENCODED']]) {
    if (extra.some(name => name.includes(separator) &&
        name.split(separator).every(part => publicNames.includes(part)))) return code;
  }
  if (extra.length) return 'EXTRA';
  if (!scopes.includes('library:read')) return 'READ';
}

const form = {'Content-Type': 'application/x-www-form-urlencoded'};
export async function exchange(clientId, pending, params, send = post, callback = redirect, readOnce) {
  const code = params.get('code');
  if (!pending || params.get('state') !== pending.state || !code ||
      params.has('error') || (params.has('iss') && params.get('iss') !== issuer)) {
    throw new Error('Ogiltig återkoppling');
  }
  const res = await send(issuer + '/token/', new URLSearchParams({
    grant_type: 'authorization_code', client_id: clientId, code, resource,
    redirect_uri: callback, code_verifier: pending.verifier,
  }), form);
  const grant = await res.json();
  if (typeof grant.access_token !== 'string' || !grant.access_token.trim() || grant.token_type?.toLowerCase() !== 'bearer') {
    throw new Error('Ogiltig token');
  }
  const allowed = requestedScope(pending).split(' ');
  const scopes = readScopes(grant.scope,allowed);
  // Bara ett uttryckligt val före OAuth får tillåta Sunos tillägg visuals.
  const once = pending.once === true && pending.report && pending.api && pending.libraryOnly;
  const player = pending.player === true && !once;
  let issue = scopeProblem(scopes,once || player ? [...allowed,'visuals'] : allowed);
  if (pending.profile && !once) issue = 'PROFILE';
  if ((once || player) && !issue && (grant.scope === undefined || !allowed.every(name=>scopes.includes(name)))) {
    issue = 'REQUIRED';
  }
  const refresh = typeof grant.refresh_token === 'string' && grant.refresh_token || undefined;
  if (issue || once) {
    let result;
    if (!issue) {
      try { result = await readOnce(grant.access_token.trim()); }
      catch { result = {error:'UNEXPECTED'}; }
    }
    const revokeFailed = await revokeGrant(clientId,{token:grant.access_token,refresh},send);
    if (!issue) return {once:{...result,visuals:scopes.includes('visuals'),revokeFailed}};
    const details = scopes && grant.scope !== undefined ? {
      reported:publicNames.filter(name=>scopes.includes(name)),
      hidden:scopes.some(name=>!publicNames.includes(name)),
    } : undefined;
    throw new ScopeError(issue,revokeFailed,details);
  }
  if (player) return {token:grant.access_token.trim(),refresh,download:true,
    expires:Date.now()+Math.min(900,Number(grant.expires_in) || 900)*1000};
  return {token: grant.access_token.trim(), apiGranted: grant.scope == null ? undefined : scopes.includes('api:v0'),
    download: scopes.includes('download'),
    expires: Date.now() + Math.min(900, Number(grant.expires_in) || 900) * 1000};
}

export async function revoke(clientId, token, send = post, hint = 'access_token') {
  const res = await send(issuer + '/revoke_token/', new URLSearchParams({
    client_id: clientId, token, token_type_hint: hint,
  }), form);
  await res.body?.cancel();
}

// Refresh-token används bara för att återkalla åtkomsten.
export async function revokeGrant(clientId, grant, send = post) {
  const calls = [revoke(clientId,grant.token,send)];
  if (grant.refresh) calls.push(revoke(clientId,grant.refresh,send,'refresh_token'));
  return (await Promise.allSettled(calls)).some(r=>r.status === 'rejected');
}
