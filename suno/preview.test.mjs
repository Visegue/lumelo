import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {begin,nonce,register,resource} from './oauth.mjs';
import {setup} from './setup-preview.mjs';

const host = 'lumelo-git-feat-suno-example.vercel.app';
const origin = 'https://'+host;
const path = '/api/suno';
const env = {VERCEL_BRANCH_URL:host,VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/suno',
  SUNO_PREVIEW_CONFIG:JSON.stringify({host,key:nonce(),clientId:'example'})};

async function visit(query='',cookie='',method='GET',headers={},changes={}) {
  const {preview} = await import('./preview.mjs?instance='+nonce());
  const out = {};
  await preview({url:path+query,method,headers:{host,origin,cookie,...headers}},{
    setHeader(key,value) { out[key]=value; },
    end(body) { out.status=this.statusCode; out.body=body; },
  },{...env,...changes});
  out.cookie = out['Set-Cookie']?.split(';')[0];
  assert.match(out['Cache-Control'],/no-store/);
  return out;
}

async function start() {
  const result = await visit();
  assert.equal(result.status,200);
  assert.match(result['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
  const style = result.body.match(/<style nonce="([^"]+)">/)[1];
  assert.ok(result['Content-Security-Policy'].includes("'nonce-"+style+"'"));
  const url = new URL(result.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(url.searchParams.get('redirect_uri'),origin+path);
  return {pending:result.cookie,state:url.searchParams.get('state'),challenge:url.searchParams.get('code_challenge')};
}

test('isolerar testet till en konfigurerad förhandsvisning och samma ursprung',async()=>{
  for (const change of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_BRANCH_URL:'other.test'}]) {
    assert.equal((await visit('','','GET',{},change)).status,404);
  }
  assert.equal((await visit('','','GET',{},{SUNO_PREVIEW_CONFIG:''})).status,503);
  assert.equal((await visit('','','GET',{host:'other.test'})).Location,origin+path);
  assert.equal((await visit('?code=x','','GET',{host:'other.test'})).status,403);
  assert.equal((await visit('?action=logout','','POST',{origin:'null'})).status,403);
});

test('ogiltigt state, ändrad kaka och utgången session stoppas före kodutbyte',async t=>{
  const {pending,state}=await start();
  let requests=0;
  t.mock.method(globalThis,'fetch',async()=>{requests++;throw new Error();});
  const query = '?code=test&state='+state;
  assert.equal((await visit(query+'x',pending)).status,400);
  assert.equal((await visit(query,pending.slice(0,-5))).status,400);
  assert.equal((await visit('?error=access_denied&state='+state,pending)).Location,path+'?failed=1');
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+601000);
  assert.equal((await visit(query,pending)).status,400);
  assert.equal(requests,0);
});

test('nya instanser behåller PKCE, låtval och session utan att godkänna krediter',async t=>{
  const {pending,state,challenge}=await start();
  const checks=[];
  let revoked,tokenForm;
  t.mock.method(globalThis,'fetch',async(url,{body,headers})=>{
    if (url.endsWith('/token/')) {
      tokenForm=body;
      return Response.json({access_token:'secret-bearer',token_type:'Bearer',expires_in:3600});
    }
    if (url.endsWith('/revoke_token/')) {
      revoked=body.get('token');
      return new Response();
    }
    assert.equal(url,resource);
    assert.equal(headers.Authorization,'Bearer secret-bearer');
    const {id,method,params}=JSON.parse(body);
    if (!id) return new Response();
    let result;
    if (method==='initialize') result={protocolVersion:'2025-11-25'};
    else if (method==='tools/list') result={tools:[{name:'audio-download',
      inputSchema:{properties:{confirm:{type:'boolean',default:false}}}}]};
    else if (params.name==='library-list') result={structuredContent:params.arguments.cursor
      ? {items:[{id:'second',title:'Andra låten'}]}
      : {items:[{id:'song-id',title:'Stjärnfall <script>'}],next_cursor:'page-2'}};
    else if (params.name==='audio-download') {
      checks.push(params.arguments);
      result={structuredContent:{status:'requires_credit'}};
    }
    return Response.json({id,result});
  });
  const result=await visit('?state='+state+'&code=example',pending);
  assert.equal(result.Location,path);
  assert.equal(tokenForm.get('redirect_uri'),origin+path);
  assert.equal(createHash('sha256').update(tokenForm.get('code_verifier')).digest('base64url'),challenge);
  assert.match(result['Set-Cookie'],/Max-Age=900$/);
  const list=await visit('',result.cookie);
  assert.match(list.body,/Stjärnfall &lt;script&gt;/);
  assert.doesNotMatch(list.body+result.cookie,/song-id|secret-bearer/);
  const query=list.body.match(/action="\/api\/suno(\?action=check[^"]+)"/)[1].replace('&amp;','&');
  assert.equal((await visit(query+'x',result.cookie,'POST')).status,409);
  assert.deepEqual(checks,[]);
  assert.match((await visit(query,result.cookie,'POST')).body,/Kräver en nedladdningskredit/);
  assert.deepEqual(checks,[{id:'song-id',format:'mp3',confirm:false}]);
  const next=await visit('?action=next',result.cookie,'POST');
  assert.match((await visit('',next.cookie)).body,/Andra låten/);
  const first=await visit('?action=first',next.cookie,'POST');
  assert.match((await visit('',first.cookie)).body,/Stjärnfall/);
  const logout=await visit('?action=logout',first.cookie,'POST');
  assert.match(logout['Set-Cookie'],/Max-Age=0$/);
  assert.equal(revoked,'secret-bearer');
  assert.match((await visit('',logout.cookie)).body,/Anslut Suno/);
});

test('registrerar bara verifierad grendomän och sparar inställningar på feat/suno',async()=>{
  assert.equal(new URL(begin('test').url).searchParams.get('redirect_uri'),'http://127.0.0.1:8174/callback');
  const deployment={name:'lumelo',projectId:'prj_example',readyState:'READY',target:null,alias:[host],
    meta:{githubCommitRef:'feat/suno',githubCommitOrg:'Visegue',githubCommitRepo:'lumelo',githubCommitSha:'abc'}};
  const calls=[];
  const request=(endpoint,data)=>{if(data) calls.push([endpoint,data]);return deployment;};
  const enroll=(_,url)=>register(async(endpoint,body)=>{
    calls.push(JSON.parse(body).redirect_uris);
    return Response.json({client_id:'test'});
  },url);
  await assert.rejects(setup(host,'other',request,enroll));
  await assert.rejects(setup(host,'abc',()=>({...deployment,target:'production'}),enroll));
  assert.deepEqual(calls,[]);
  await setup(host,'abc',request,enroll);
  assert.deepEqual(calls[0],[origin+path]);
  const [endpoint,data]=calls[1];
  assert.equal(endpoint,'/v10/projects/prj_example/env');
  assert.deepEqual(data.target,['preview']);
  assert.equal(data.gitBranch,'feat/suno');
  assert.equal(data.type,'sensitive');
  assert.equal(JSON.parse(data.value).host,host);
});

test('låtar visas före MP3-kontroll och finns kvar om verktygslistan fallerar',async t=>{
  const {pending,state}=await start();
  let tools=0,mode='songs';
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) return Response.json({access_token:'privat',token_type:'Bearer'});
    const {id,method,params}=JSON.parse(body);
    if(!id) return new Response(null,{status:202});
    const result=data=>Response.json({id,result:data});
    if(method==='initialize') return result({protocolVersion:'2025-11-25'});
    if(method==='tools/list') {
      tools++;
      return new Response('hemligt svar',{status:503});
    }
    assert.equal(params.name,'library-list');
    if(mode==='denied') return new Response('hemligt svar',{status:403});
    if(mode==='invalid') return result({structuredContent:{items:[{title:'hemligt svar'}]}});
    if(mode==='empty') return result({structuredContent:{items:[]}});
    return result({content:[
      {type:'text',text:'Information från Suno'},
      {type:'text',text:JSON.stringify({items:[{id:'one',title:'Min låt'}]})},
    ]});
  });
  const {cookie}=await visit('?state='+state+'&code=test',pending);
  const list=await visit('',cookie);
  assert.match(list.body,/Min låt/);
  assert.equal(tools,0);
  const query=list.body.match(/action="\/api\/suno(\?action=check[^"]+)"/)[1].replace('&amp;','&');
  const check=await visit(query,cookie,'POST');
  assert.equal(tools,1);
  assert.match(check.body,/Min låt/);
  assert.match(check.body,/TOOLS-HTTP-503/);
  assert.doesNotMatch(check.body,/hemligt svar|Inga låtar/);
  for(const [kind,code] of [['denied',/LIST-HTTP-403/],['invalid',/LIST-FORMAT/]]) {
    mode=kind;
    const failed=await visit('',cookie);
    assert.match(failed.body,code);
    assert.match(failed.body,/Försök igen/);
    assert.match(failed.body,/Koppla från/);
    assert.doesNotMatch(failed.body,/hemligt svar|Inga låtar|fortfarande läsa|Anslut Suno/);
  }
  mode='empty';
  assert.match((await visit('',cookie)).body,/Inga låtar/);
});
