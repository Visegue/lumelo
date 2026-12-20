import {createHash, randomBytes} from 'node:crypto';

export const origin = 'http://127.0.0.1:8174';
export const resource = 'https://api.suno.com/mcp';
const issuer = 'https://studio-api-prod.suno.com/api/v2/external/oauth';
const redirect = origin + '/callback';
const scope = api => api ? 'api:v0 library:read download' : 'library:read download';
export const nonce = () => randomBytes(32).toString('base64url');

export async function post(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: {'Content-Type': 'application/json', ...headers}, body,
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('HTTP ' + res.status);
  }
  return res;
}

// Publik klient med PKCE. Inga klienthemligheter på disk.
export async function register(send = post, callback = redirect, api = false) {
  const res = await send(issuer + '/register/', JSON.stringify({
    client_name: api ? 'Lumelo Preview API' : callback === redirect ? 'Lumelo Local' : 'Lumelo Preview',
    redirect_uris: [callback],
    grant_types: ['authorization_code'], response_types: ['code'],
    token_endpoint_auth_method: 'none', scope: scope(api),
  }));
  const info = await res.json();
  if (!info.client_id || info.client_secret) throw new Error('Ogiltig klienttyp');
  return info.client_id;
}

export function begin(clientId, callback = redirect, api = false) {
  const state = nonce(), verifier = nonce();
  const url = new URL(issuer + '/authorize/');
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: callback, state, scope: scope(api), resource,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return {state, verifier, url: url.href};
}

const form = {'Content-Type': 'application/x-www-form-urlencoded'};
export async function exchange(clientId, pending, params, send = post, callback = redirect) {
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
  const allowed = scope(pending.api).split(' ');
  const scopes = grant.scope === undefined ? allowed :
    typeof grant.scope === 'string' ? grant.scope.trim().split(/\s+/) : [];
  if (!scopes.includes('library:read') || scopes.some(value => !allowed.includes(value))) {
    await revoke(clientId,grant.access_token,send).catch(()=>{});
    throw new Error('OAUTH-SCOPE');
  }
  return {token: grant.access_token.trim(), apiGranted: grant.scope == null ? undefined : scopes.includes('api:v0'),
    download: scopes.includes('download'),
    expires: Date.now() + Math.min(900, Number(grant.expires_in) || 900) * 1000};
}

export async function revoke(clientId, token, send = post) {
  const res = await send(issuer + '/revoke_token/', new URLSearchParams({
    client_id: clientId, token, token_type_hint: 'access_token',
  }), form);
  await res.body?.cancel();
}
