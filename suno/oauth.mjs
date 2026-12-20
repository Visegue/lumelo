import {createHash, randomBytes} from 'node:crypto';

export const origin = 'http://127.0.0.1:8174';
export const resource = 'https://api.suno.com/mcp';
const issuer = 'https://studio-api-prod.suno.com/api/v2/external/oauth';
const redirect = origin + '/callback';
const scope = 'library:read download';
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
export async function register(send = post, callback = redirect) {
  const res = await send(issuer + '/register/', JSON.stringify({
    client_name: callback === redirect ? 'Lumelo Local' : 'Lumelo Preview', redirect_uris: [callback],
    grant_types: ['authorization_code'], response_types: ['code'],
    token_endpoint_auth_method: 'none', scope,
  }));
  const info = await res.json();
  if (!info.client_id || info.client_secret) throw new Error('Ogiltig klienttyp');
  return info.client_id;
}

export function begin(clientId, callback = redirect) {
  const state = nonce(), verifier = nonce();
  const url = new URL(issuer + '/authorize/');
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: callback, state, scope, resource,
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
  if (!grant.access_token || grant.token_type?.toLowerCase() !== 'bearer') {
    throw new Error('Ogiltig token');
  }
  const scopes = (grant.scope ?? scope).split(/\s+/);
  return {token: grant.access_token, download: scopes.includes('download'),
    expires: Date.now() + Math.min(900, Number(grant.expires_in) || 900) * 1000};
}

export async function revoke(clientId, token) {
  const res = await post(issuer + '/revoke_token/', new URLSearchParams({
    client_id: clientId, token, token_type_hint: 'access_token',
  }), form);
  await res.body?.cancel();
}
