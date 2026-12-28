import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,randomBytes} from 'node:crypto';
import {preview} from './preview.mjs';

const host = 'lumelo-git-feat-suno-example.vercel.app';
const origin = 'https://'+host;
const path = '/api/suno';
const key = randomBytes(32);
const env = {VERCEL_BRANCH_URL:host,VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/suno',
  SUNO_PREVIEW_PROFILE_CLIENT_ID:'player',SUNO_PREVIEW_PLAYER_CLIENT_ID:'old',
  SUNO_PREVIEW_API_CLIENT_ID:'api',
  SUNO_PREVIEW_CONFIG:JSON.stringify({host,key:key.toString('base64url'),clientId:'example'})};

// Samma format och domänbindning som före pausen.
function legacy(data) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(origin+path));
  const body = cipher.update(JSON.stringify({...data,expires:Date.now()+600000}));
  const tail = cipher.final();
  return '__Host-lumelo-suno='+Buffer.concat([iv,cipher.getAuthTag(),body,tail]).toString('base64url');
}

async function visit(query,cookie,method='POST',headers={},changes={}) {
  const out = {};
  const res = {
    setHeader(name,value) { out[name]=value; },
    end(body) { out.body=body; },
  };
  await preview({url:path+query,method,headers:{host,origin,cookie,...headers}},res,{...env,...changes});
  assert.match(out['Cache-Control'],/no-store/);
  return {...out,status:res.statusCode};
}

test('äldre sessioner kan bara rensas, även vid motstridiga priser',async t=>{
  const network = t.mock.method(globalThis,'fetch',async()=>Response.json({
    tools:[{name:'list_songs',description:'Free',credits:5}],
  }));
  const grant = {token:'synthetic',refresh:'test',expires:Date.now()+600000};
  for (const cookie of ['', '__Host-lumelo-suno=bad',legacy({sync:true,grant}),
    legacy({stream:true,grant}),legacy({stream:true,state:'state',verifier:'test'}),
    legacy({testReport:{}})]) {
    for (const query of ['','?code=x&state=state','?mode=report','?mode=profile','?result=report','?action=logout']) {
      assert.equal((await visit(query,cookie,'GET')).status,410);
    }
    for (const action of ['allow-sync','allow-player','allow-report','allow-profile','list','first','next','play',
      'analysis','download','logout&action=list']) {
      assert.equal((await visit('?action='+action,cookie)).status,410);
    }
    const result = await visit('?action=logout',cookie);
    assert.equal(result.status,200);
    assert.equal(JSON.parse(result.body).disconnected,true);
    assert.equal(result['Set-Cookie'],'__Host-lumelo-suno=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  }
  assert.equal(network.mock.callCount(),0);
});

test('frånkoppling kräver rätt gren, värd och ursprung',async()=>{
  for (const headers of [{host:'example.org'},{origin:'https://example.org'},{origin:undefined}]) {
    const result = await visit('?action=logout','','POST',headers);
    assert.equal(result.status,403);
    assert.equal(result['Set-Cookie'],undefined);
  }
  for (const changes of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'}]) {
    assert.equal((await visit('?action=logout','','POST',{},changes)).status,404);
  }
});
