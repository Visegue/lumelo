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

test('INIT-HTTP-401 ger ett val att testa API-åtkomst, utan automatisk omstart',async t=>{
  const settings={SUNO_PREVIEW_API_CLIENT_ID:'api-test'};
  const open=(query='',cookie='',method='GET')=>visit(query,cookie,method,{},settings);
  const clients=[], revoked=[];
  let rejectApi=false;
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) {
      const client=body.get('client_id');
      clients.push(client);
      return Response.json({access_token:'privat-'+client,token_type:'Bearer',
        scope:client==='api-test'?'api:v0 library:read download':'library:read download'});
    }
    if(url.endsWith('/revoke_token/')) {
      revoked.push(body.get('client_id'));
      return new Response();
    }
    const {id,method,params}=JSON.parse(body);
    if(method==='initialize') {
      if(clients.at(-1)!=='api-test'||rejectApi) return new Response('privat svar',{status:401});
      return Response.json({id,result:{protocolVersion:'2025-11-25'}});
    }
    if(!id) return new Response(null,{status:202});
    assert.equal(params.name,'library-list');
    return Response.json({id,result:{structuredContent:{items:[{id:'one',title:'Min låt'}]}}});
  });
  const {pending,state}=await start();
  const first=await open('?code=one&state='+state+'&mode=api',pending);
  const failed=await open('',first.cookie);
  assert.match(failed.body,/INIT-HTTP-401/);
  assert.doesNotMatch(failed.body,/privat/);
  assert.deepEqual(clients,['example']);
  assert.match(failed.body,/Prova API-åtkomst/);
  const change=await open('?action=api',first.cookie,'POST');
  assert.equal(change.Location,'/api/suno?mode=api');
  assert.deepEqual(revoked,['example']);
  const login=await open('?mode=api',change.cookie);
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(link.searchParams.get('client_id'),'api-test');
  assert.equal(link.searchParams.get('scope'),'api:v0 library:read download');
  assert.match(login.body,/api:v0/);
  const linked=await open('?code=two&state='+link.searchParams.get('state'),login.cookie);
  assert.deepEqual(clients,['example','api-test']);
  assert.equal((await open('?mode=library',linked.cookie)).status,409);
  assert.match((await open('',linked.cookie)).body,/Min låt/);
  rejectApi=true;
  const again=await open('',linked.cookie);
  assert.match(again.body,/INIT-HTTP-401-API/);
  assert.doesNotMatch(again.body,/Prova API-åtkomst|privat/);
  await open('?action=logout',linked.cookie,'POST');
  assert.deepEqual(revoked,['example','api-test']);
});

test('API-testet registreras separat och begär aldrig credits:spend eller library:write',async()=>{
  const deployment={name:'lumelo',projectId:'prj_example',readyState:'READY',target:null,alias:[host],
    meta:{githubCommitRef:'feat/suno',githubCommitOrg:'Visegue',githubCommitRepo:'lumelo',githubCommitSha:'abc'}};
  const calls=[];
  const request=(_,data)=>{if(data) calls.push(data);return deployment;};
  const enroll=(_,url,api)=>register(async(endpoint,body)=>{
    const info=JSON.parse(body);
    assert.deepEqual(info.redirect_uris,[origin+path]);
    assert.equal(info.scope,'api:v0 library:read download');
    return Response.json({client_id:'alt'});
  },url,api);
  await setup(host,'abc',request,enroll,'--api-test');
  assert.deepEqual(calls,[{key:'SUNO_PREVIEW_API_CLIENT_ID',type:'sensitive',target:['preview'],
    gitBranch:'feat/suno',value:'alt'}]);
  const login=await visit('?mode=api');
  assert.doesNotMatch(login.body,/api:v0|API-åtkomst/);
});

test('oväntade behörigheter avvisas innan Suno-biblioteket öppnas',async t=>{
  const {pending,state}=await start();
  let revocations=0;
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) return Response.json({
      access_token:'privat',token_type:'Bearer',scope:'library:read download credits:spend',
    });
    assert.ok(url.endsWith('/revoke_token/'));
    assert.equal(body.get('token'),'privat');
    revocations++;
    return new Response();
  });
  const result=await visit('?state='+state+'&code=test',pending);
  assert.equal(revocations,1);
  assert.match(result['Set-Cookie'],/Max-Age=60$/);
  assert.equal(result.Location,path+'?failed=scope');
  const blocked=await visit('?failed=scope',result.cookie);
  assert.match(blocked.body,/OAUTH-SCOPE-CREDITS/);
  assert.match(blocked.body,/Öppna spelaren/);
  assert.doesNotMatch(blocked.body,/Anslut Suno|privat|authorize/);
  assert.match(blocked['Set-Cookie'],/Max-Age=0$/);
  assert.match((await visit('?failed=scope')).body,/Detaljerna har tagits bort/);
});

test('misslyckad återkallning ger ett säkert fel utan ny inloggning',async t=>{
  const {pending,state}=await start();
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/token/')) return Response.json({
      token_type:'Bearer',access_token:'privat',scope:['library:read','privat-värde'],
    });
    return new Response('privat svar',{status:502});
  });
  const result=await visit('?state='+state+'&code=test',pending);
  assert.equal(result.Location,path+'?failed=scope');
  const blocked=await visit(result.Location.slice(path.length),result.cookie);
  assert.match(blocked.body,/Återkallningen kunde inte bekräftas/);
  assert.match(blocked.body,/OAUTH-SCOPE-EXTRA-REVOKE/);
  assert.doesNotMatch(blocked.body,/privat|authorize/);
});

test('förhandsvisningen visar skillnaden mellan begärda och rapporterade rättigheter utan rådata',async t=>{
  const settings={SUNO_PREVIEW_API_CLIENT_ID:'api-test'};
  const open=(query='',cookie='')=>visit(query,cookie,'GET',{},settings);
  const scope='download api:v0 library:read read_music create:upload privat-värde';
  let revoked=0;
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/token/')) return Response.json({
      token_type:'Bearer',access_token:'privat-token',scope,
    });
    assert.ok(url.endsWith('/revoke_token/'));
    revoked++;
    return new Response();
  });
  const login=await open('?mode=api');
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(link.searchParams.get('scope'),'api:v0 library:read download');
  const result=await open('?code=one&state='+link.searchParams.get('state'),login.cookie);
  assert.equal(revoked,1);
  assert.equal(result.status,303);
  assert.doesNotMatch(result.Location+result.cookie,/read_music|create:upload|privat/);
  const blocked=await open(result.Location.slice(path.length),result.cookie);
  assert.match(blocked.body,/OAUTH-SCOPE-EXTRA/);
  assert.match(blocked.body,/Lumelo begärde/);
  assert.match(blocked.body,/Suno rapporterade/);
  assert.match(blocked.body,/read_music/);
  assert.match(blocked.body,/create:upload/);
  assert.match(blocked.body,/okänt värde dolt/i);
  assert.doesNotMatch(blocked.body,/privat|authorize/);
  assert.match(blocked['Set-Cookie'],/Max-Age=0$/);
  const expired=await open(result.Location.slice(path.length),blocked.cookie);
  assert.doesNotMatch(expired.body,/read_music|create:upload/);
});

test('API-testet markerar extra namn men döljer känsliga och okända värden',async t=>{
  const open=(query='',cookie='')=>visit(query,cookie,'GET',{},{SUNO_PREVIEW_API_CLIENT_ID:'api-test'});
  const login=await open('?mode=api');
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  const revoked=[];
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) return Response.json({
      token_type:'Bearer',access_token:'music:read',refresh_token:'user:read',
      scope:'api:v0 library:read download mcp:access mcp:access openid music:read user:read profile:access privat@example.org <privat> privat:write',
    });
    assert.ok(url.endsWith('/revoke_token/'));
    revoked.push(body.get('token_type_hint'));
    return new Response();
  });
  const result=await open('?code=profile:access&state='+link.searchParams.get('state'),login.cookie);
  assert.deepEqual(revoked.sort(),['access_token','refresh_token']);
  assert.equal(result.Location,path+'?failed=scope');
  assert.doesNotMatch(result.cookie,/privat|mcp:access|music:read|user:read/);
  const blocked=await open('?failed=scope',result.cookie);
  assert.match(blocked.body,/OAUTH-SCOPE-EXTRA/);
  assert.match(blocked.body,/Utöver begäran/);
  assert.equal(blocked.body.match(/mcp:access/g)?.length,1);
  assert.match(blocked.body,/openid/);
  assert.match(blocked.body,/…:write/);
  assert.match(blocked.body,/5 dolda värden/);
  assert.doesNotMatch(blocked.body,/privat|music:read|user:read|profile:access|Anslut Suno/);
  assert.match(blocked['Set-Cookie'],/Max-Age=0$/);
});

test('lästestet använder API-klienten utan download även när scope utelämnas',async t=>{
  const open=(query='',cookie='')=>visit(query,cookie,'GET',{},{SUNO_PREVIEW_API_CLIENT_ID:'api-test'});
  assert.equal((await visit('?mode=library')).status,503);
  const login=await open('?mode=library');
  assert.match(login.body,/Visa låtlistan/);
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(link.searchParams.get('scope'),'api:v0 library:read');
  assert.equal(link.searchParams.get('client_id'),'api-test');
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) {
      assert.equal(body.get('client_id'),'api-test');
      return Response.json({token_type:'Bearer',access_token:'test'});
    }
    const {id,method,params}=JSON.parse(body);
    calls.push(params.name || method);
    if(method==='initialize') return Response.json({id,result:{protocolVersion:'2025-11-25'}});
    if(!id) return new Response(null,{status:202});
    return Response.json({id,result:{structuredContent:{items:[{id:'one',title:'Min låt'}]}}});
  });
  const result=await open('?code=one&state='+link.searchParams.get('state'),login.cookie);
  const list=await open('',result.cookie);
  assert.match(list.body,/Min låt/);
  assert.doesNotMatch(list.body,/Kontrollera MP3/);
  const check=await visit('?action=check',result.cookie,'POST',{},{SUNO_PREVIEW_API_CLIENT_ID:'api-test'});
  assert.equal(check.status,403);
  assert.deepEqual(calls,['initialize','notifications/initialized','library-list']);
});

test('lästestet avvisar extra åtkomst även om returadressen byter läge',async t=>{
  const open=(query='',cookie='')=>visit(query,cookie,'GET',{},{SUNO_PREVIEW_API_CLIENT_ID:'api-test'});
  let extra,revoked=0;
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/token/')) return Response.json({
      token_type:'Bearer',access_token:'test',scope:'api:v0 library:read '+extra,
    });
    assert.ok(url.endsWith('/revoke_token/'));
    revoked++;
    return new Response();
  });
  for (const [value,message] of [['download',/OAUTH-SCOPE-DOWNLOAD/],
      [resource,/Sunos MCP-adress/],['https://example.org/privat',/Annan webbadress/],
      ['hemligt',/Enskilt ord/]]) {
    extra=value;
    const login=await open('?mode=library');
    const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
    const result=await open('?mode=api&code=one&state='+link.searchParams.get('state'),login.cookie);
    assert.equal(result.Location,path+'?failed=scope');
    const blocked=await open('?failed=scope',result.cookie);
    assert.match(blocked.body,message);
    assert.doesNotMatch(blocked.body,/example.org|privat|hemligt|https:\/\/api\.suno\.com/);
    assert.match(blocked['Content-Security-Policy'],/default-src 'none'/);
  }
  assert.equal(revoked,4);
});

async function diagnose(t,scope,{revokeStatus=200,mode='diagnose'}={}) {
  const settings={SUNO_PREVIEW_API_CLIENT_ID:'api-test',VERCEL_GIT_COMMIT_SHA:'abc1234'.padEnd(40,'0')};
  const open=(query,cookie,method='GET',headers={})=>visit(query,cookie,method,headers,settings);
  const login=await open('?mode='+mode);
  if(mode==='diagnose') assert.match(login.body,/Felsök behörigheter/);
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(link.searchParams.get('scope'),'api:v0 library:read');
  const revoked=[];
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) return Response.json({
      token_type:'Bearer',access_token:'AccessValue',refresh_token:'RefreshValue',id_token:'IdentityValue',scope,
    });
    assert.ok(url.endsWith('/revoke_token/'));
    revoked.push(body.get('token_type_hint'));
    return new Response(null,{status:revokeStatus});
  });
  const result=await open('?code=PrivateCode&mode=diagnose&state='+link.searchParams.get('state'),login.cookie);
  assert.deepEqual(revoked.sort(),['access_token','refresh_token']);
  const page=await open(result.Location.slice(path.length),result.cookie);
  return {open,result,page};
}

test('diagnosen delar en maskerad rapport och visar ordet separat efter ett aktivt val',async t=>{
  const {open,result,page}=await diagnose(t,'api:v0 library:read Unlisted');
  assert.match(page.body,/OAUTH-SCOPE-EXTRA/);
  assert.match(page.body,/abc1234/);
  assert.match(page.body,/8 bokstäver/);
  assert.match(page.body,/Visa ordet/);
  assert.doesNotMatch(result.Location+result.cookie+page.body,/Unlisted|PrivateCode|AccessValue|RefreshValue|IdentityValue/);
  assert.equal(page['Set-Cookie'],undefined);
  assert.equal((await open('?action=reveal',result.cookie,'POST',{origin:'null'})).status,403);
  const revealed=await open('?action=reveal',result.cookie,'POST');
  assert.match(revealed.body,/<code>Unlisted<\/code>/);
  assert.doesNotMatch(revealed.body.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)[1],/Unlisted/);
  assert.match(revealed['Set-Cookie'],/Max-Age=0$/);
  assert.equal((await open('?action=reveal',revealed.cookie,'POST')).status,410);
});

test('en returparameter kan inte aktivera felsökning av ett vanligt lästest',async t=>{
  const {page}=await diagnose(t,'api:v0 library:read Unlisted',{mode:'library'});
  assert.doesNotMatch(page.body,/Unlisted|Visa ordet/);
  assert.match(page['Set-Cookie'],/Max-Age=0$/);
});

test('diagnosen återkallar även godkända behörigheter utan att öppna biblioteket',async t=>{
  const {page}=await diagnose(t,['api:v0','library:read']);
  assert.match(page.body,/OAUTH-SCOPE-OK/);
  assert.match(page.body,/lista/);
  assert.doesNotMatch(page.body,/Visa ordet|Anslutningen stoppades/);
  assert.match(page['Set-Cookie'],/Max-Age=0$/);
});

test('diagnosen döljer känsliga och tvetydiga svar',async t=>{
  for (const extra of ['AccessValue','refreshvalue','IdentityValue','PrivateCode','<script>',
    'user@example.org','a'.repeat(33),'Unlisted another','credits:spend']) {
    await t.test('skyddat svar',async sub=>{
      const {page}=await diagnose(sub,['api:v0','library:read',...extra.split(' ')]);
      assert.doesNotMatch(page.body,/Visa ordet|AccessValue|refreshvalue|IdentityValue|PrivateCode|<script>|user@example|Unlisted/);
      assert.match(page['Set-Cookie'],/Max-Age=0$/);
    });
  }
});

test('diagnosen spärrar privat visning vid misslyckad återkallning',async t=>{
  const {page}=await diagnose(t,'api:v0 library:read Unlisted',{revokeStatus:502});
  assert.match(page.body,/OAUTH-SCOPE-EXTRA-REVOKE/);
  assert.doesNotMatch(page.body,/Visa ordet|Unlisted/);
});

test('visning löper ut efter en minut och GET visar aldrig ordet',async t=>{
  const {open,result}=await diagnose(t,'api:v0 library:read Unlisted');
  const get=await open('?result=diagnose&action=reveal',result.cookie);
  assert.doesNotMatch(get.body,/Unlisted/);
  const later=Date.now()+61000;
  t.mock.method(Date,'now',()=>later);
  const expired=await open('?action=reveal',result.cookie,'POST');
  assert.equal(expired.status,410);
  assert.doesNotMatch(expired.body,/Unlisted/);
});

const onceVisit=(query,cookie='',method='GET',headers={})=>
  visit(query,cookie,method,headers,{SUNO_PREVIEW_API_CLIENT_ID:'api-test'});

async function onceLogin() {
  const consent=await onceVisit('?mode=once');
  assert.match(consent.body,/visuals/);
  assert.doesNotMatch(consent.body,/authorize\//);
  assert.equal((await onceVisit('?action=allow-once','','POST',{origin:'null'})).status,403);
  const login=await onceVisit('?action=allow-once','','POST');
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(link.searchParams.get('scope'),'api:v0 library:read');
  assert.equal(link.searchParams.get('client_id'),'api-test');
  return onceVisit('?state='+link.searchParams.get('state')+'&code=test',login.cookie);
}

test('visuals stoppas utan ett uttryckligt val före inloggningen',async t=>{
  const {page}=await diagnose(t,'api:v0 library:read visuals',{mode:'library'});
  assert.match(page.body,/OAUTH-SCOPE-VISUALS/);
  assert.match(page.body,/visuals/);
  assert.doesNotMatch(page.body,/Visa ordet/);
});

test('engångstestet läser bara titlar och återkallar åtkomsten även vid fel',async t=>{
  const calls=[];
  let fail=false;
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('/token/')) return Response.json({
      token_type:'Bearer',access_token:'hemligtestdata',refresh_token:'förnya',scope:'api:v0 library:read visuals',
    });
    if(url.endsWith('/revoke_token/')) {
      calls.push(body.get('token_type_hint'));
      return new Response(null,{status:fail?503:200});
    }
    assert.equal(url,resource);
    const {id,method,params}=JSON.parse(body);
    calls.push(params.name || method);
    if(method==='initialize') return Response.json({id,result:{protocolVersion:'2025-11-25'}});
    if(!id) return new Response(null,{status:202});
    assert.deepEqual(params,{name:'library-list',arguments:{limit:5}});
    if(fail) return new Response('hemligt',{status:403});
    const items=Array.from({length:6},(_,i)=>({id:'hemligtestdata'+i,title:'<Låt '+i+'>'}));
    return Response.json({id,result:{structuredContent:{items}}});
  });
  for (fail of [false,true]) {
    const result=await onceLogin();
    assert.deepEqual(calls.splice(0),['initialize','notifications/initialized','library-list','access_token','refresh_token']);
    assert.equal(result.Location,path+'?result=once');
    const page=await onceVisit('?result=once',result.cookie);
    assert.match(page['Set-Cookie'],/Max-Age=0$/);
    assert.doesNotMatch(page.body,/hemligtestdata|förnya|hemligt|Kontrollera MP3|Nästa sida|<Låt|Låt 5/);
    if(fail) {
      assert.match(page.body,/LIST-HTTP-403/);
      assert.match(page.body,/Återkallningen kunde inte bekräftas/);
    } else assert.match(page.body,/&lt;Låt 4&gt;/);
    assert.equal((await onceVisit('?result=once',page.cookie)).status,410);
  }
});

test('engångstestet avvisar saknade och ytterligare behörigheter',async t=>{
  let scope,revoked=0;
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/token/')) return Response.json({token_type:'Bearer',access_token:'hemligtestdata',scope});
    assert.ok(url.endsWith('/revoke_token/'));
    revoked++;
    return new Response();
  });
  const denied=[undefined,'api:v0 visuals','library:read visuals',null,
    ...['credits:spend','library:write','download','offline_access','annan','Visuals']
      .map(extra=>'api:v0 library:read visuals '+extra)];
  for(scope of denied) assert.equal((await onceLogin()).Location,path+'?failed=scope');
  assert.equal(revoked,denied.length);
});

async function runFullTest(t,{profile=false,scope='api:v0 library:read visuals',list,liked,tools,init,token,revoke=200}={}) {
  const calls=[];
  const open=(query,cookie,method,headers)=>visit(query,cookie,method,headers,
    {SUNO_PREVIEW_API_CLIENT_ID:'api-test',SUNO_PREVIEW_PROFILE_CLIENT_ID:'profile-test'});
  const consent=await open(profile?'?mode=profile':'?mode=report');
  assert.match(consent.body,/gillad låt/);
  const action=profile?'?action=allow-profile':'?action=allow-report';
  assert.ok(consent.body.includes(action));
  if(profile) assert.match(consent.body,/profile:read/);
  assert.doesNotMatch(consent.body,/authorize\//);
  assert.equal((await open(action,'','POST',{origin:'null'})).status,403);
  const login=await open(action,'','POST');
  const link=new URL(login.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  const expectedClient=profile?'profile-test':'api-test';
  assert.equal(link.searchParams.get('client_id'),expectedClient);
  assert.equal(link.searchParams.get('scope'),'api:v0 library:read'+(profile?' profile:read':''));
  const success={structuredContent:{items:[{id:'secretId',title:'PrivateTitle'}]}};
  t.mock.method(globalThis,'fetch',async(url,{body,headers})=>{
    if(url.endsWith('/token/')) {
      assert.equal(body.get('client_id'),expectedClient);
      calls.push('token');
      return token || Response.json({token_type:'Bearer',scope,access_token:'secretAccess',refresh_token:'secretRefresh'});
    }
    if(url.endsWith('/revoke_token/')) {
      assert.equal(body.get('client_id'),expectedClient);
      calls.push(body.get('token_type_hint'));
      return new Response(null,{status:revoke});
    }
    assert.equal(url,resource);
    const {id,method,params}=JSON.parse(body);
    calls.push(params.name || method);
    assert.equal(headers.Authorization,'Bearer secretAccess');
    if(method==='initialize') return init || Response.json({id,result:{protocolVersion:'2025-11-25'}},
      {headers:{'mcp-session-id':'secretSession'}});
    assert.equal(headers['MCP-Session-Id'],'secretSession');
    if(!id) return new Response(null,{status:202});
    if(method==='tools/list') {
      if(tools) return tools;
      if(!params.cursor) return Response.json({id,result:{nextCursor:'secretCursor',tools:[
        {name:'audio-download'},{name:'library-list',description:'requires library:read private@example.org',
          inputSchema:{properties:{limit:{type:'integer'}}}}]}});
      return Response.json({id,result:{tools:[{name:'library-liked'},{name:'secretTool'}]}});
    }
    const primary=params.name==='library-list';
    assert.deepEqual(params,{name:primary?'library-list':'library-liked',arguments:{limit:primary?5:1}});
    const result=(primary?list:liked) ?? success;
    return result instanceof Response?result:Response.json({id,result});
  });
  const result=await open('?mode='+(profile?'report':'profile')+'&code=secretCode&state='+link.searchParams.get('state'),login.cookie);
  assert.equal(result.Location,path+'?result=report');
  assert.match(result['Set-Cookie'],/Max-Age=60$/);
  const page=await onceVisit('?result=report',result.cookie);
  assert.match(page['Set-Cookie'],/Max-Age=0$/);
  assert.equal((await onceVisit('?result=report',page.cookie)).status,410);
  assert.doesNotMatch(page.body,/secret|private@example|PrivateTitle|Bearer|<script>/i);
  return {calls,report:page.body.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)[1],body:page.body};
}

test('samlad rapport skiljer verktygsfel från HTTP och jämför läsrätt med samma inloggning',async t=>{
  const {calls,report,body}=await runFullTest(t,{list:{isError:true,
    structuredContent:{reason:'no_permission',code:'forbidden',message:'secretMessage'},
    content:[{type:'text',text:JSON.stringify({error:{missing_scopes:['library:search','secretScope']}})}]}});
  assert.deepEqual(calls,['token','initialize','notifications/initialized','tools/list','tools/list',
    'library-list','library-liked','access_token','refresh_token']);
  assert.match(report,/api:v0 library:read visuals/);
  assert.match(report,/INIT HTTP 200.*2025-11-25/);
  assert.match(report,/library-list \(5\) HTTP 200.*isError.*no_permission.*forbidden.*krav library:search/);
  assert.match(report,/library-liked \(1\) HTTP 200.*läsbar/);
  assert.match(body,/tillät läsning av gillade låtar/);
});

test('kontrollrapporten läser Bearer-krav och inbäddade fel men röjer aldrig fritext',async t=>{
  const {report,body}=await runFullTest(t,{
    list:new Response('secret',{status:403,headers:{'WWW-Authenticate':'Bearer error="insufficient_scope", scope="library:read profile:read", error_description="secret"'}}),
    liked:{isError:true,content:[{type:'text',text:'{"code":"insufficient_scope","message":"secret"}'}]},revoke:503});
  assert.match(report,/LIST-HTTP-403/);
  assert.match(report,/insufficient_scope.*krav library:read profile:read/);
  assert.match(report,/library-liked .*insufficient_scope/);
  assert.match(report,/access HTTP 503.*refresh HTTP 503/);
  assert.match(body,/Återkallningen kunde inte/);
});

test('katalogfel stoppar inte en oberoende läsning, titlar utelämnas',async t=>{
  const {report,calls}=await runFullTest(t,{tools:new Response(null,{status:503})});
  assert.match(report,/TOOLS-HTTP-503/);
  assert.match(report,/LIST-OK/);
  assert.ok(!calls.includes('library-liked'));
});

test('ny behörighet stoppar hela kontrollen före MCP men lämnar rapport',async t=>{
  const {calls,report}=await runFullTest(t,{scope:'library:read api:v0 credits:spend'});
  assert.deepEqual(calls,['token','access_token','refresh_token']);
  assert.match(report,/OAUTH-SCOPE-CREDITS/);
  assert.match(report,/INIT ej körd/);
});

test('fel vid start lämnar protokollkod och återkallningsstatus',async t=>{
  const {report,calls}=await runFullTest(t,{init:Response.json({id:1,error:{code:-32602,message:'secret'}})});
  assert.match(report,/JSON-RPC.*-32602/);
  assert.deepEqual(calls,['token','initialize','access_token','refresh_token']);
});

test('nekat kodutbyte ger rapport utan MCP-anrop',async t=>{
  const {report,calls}=await runFullTest(t,{token:Response.json({error:'invalid_grant',error_description:'secret'},{status:400})});
  assert.deepEqual(calls,['token']);
  assert.match(report,/OAUTH-HTTP-400/);
  assert.match(report,/invalid_grant/);
});

test('en spärr eller osäker verktygsbeskrivning stoppar läsning men återkallar åtkomst',async t=>{
  for (const tools of [new Response(null,{status:429}),Response.json({id:2,result:{tools:[
    {name:'library-list',annotations:{destructiveHint:true}}]}})]) {
    await t.test('stopp före låtlistan',async sub=>{
      const {calls,report}=await runFullTest(sub,{tools});
      assert.deepEqual(calls,['token','initialize','notifications/initialized','tools/list','access_token','refresh_token']);
      assert.match(report,/library-list \(5\) ej körd/);
    });
  }
});

test('planfel och okända svar startar inga fler verktyg',async t=>{
  for (const reason of ['plan_required','secret','rate_limited']) {
    await t.test('ingen extraläsning',async sub=>{
      const {calls}=await runFullTest(sub,{list:{isError:true,structuredContent:{reason}}});
      assert.ok(!calls.includes('library-liked'));
      assert.deepEqual(calls.slice(-2),['access_token','refresh_token']);
    });
  }
});

test('två nekade läsningar redovisas också utan uppgift om saknad behörighet',async t=>{
  const denial={isError:true,structuredContent:{reason:'no_permission',code:'forbidden'}};
  const {body,report}=await runFullTest(t,{list:denial,liked:denial});
  assert.match(body,/nekade båda läsningarna/);
  assert.match(body,/Inget ytterligare behörighetskrav/);
  assert.match(report,/LIST-ACCESS.*no_permission/);
  assert.match(report,/LIKED-ACCESS.*no_permission/);
});

test('SSE med MCP-utmaning visar bara kända krav och inga råa svar',async t=>{
  const result={isError:true,_meta:{'mcp/www_authenticate':[
    'Bearer error="insufficient_scope", scope="library:search secretScope"']},
    content:[{type:'text',text:'secretMessage private@example.org'}]};
  const list=new Response('data: '+JSON.stringify({id:4,result})+'\n\n',
    {headers:{'Content-Type':'text/event-stream'}});
  const {report}=await runFullTest(t,{list});
  assert.match(report,/insufficient_scope/);
  assert.match(report,/Krav utanför rapporterad åtkomst: library:search/);
});

test('två fel i content som nämner profile:read förklaras utan automatisk utökning',async t=>{
  const denial={isError:true,content:[{type:'text',text:JSON.stringify({
    code:'insufficient_scope',error:'secret message profile:read',
  })}]};
  const {body,report}=await runFullTest(t,{list:denial,liked:denial});
  assert.match(report,/LIST-ACCESS.*insufficient_scope.*nämner profile:read/);
  assert.match(report,/LIKED-ACCESS.*insufficient_scope.*nämner profile:read/);
  assert.match(body,/Båda.*profile:read/);
  assert.doesNotMatch(body,/Inget ytterligare|Krav utanför/);
});

test('frivilligt profiltest läser låtlistan en gång och använder en separat klient',async t=>{
  const {report,calls}=await runFullTest(t,{profile:true,scope:'visuals library:read profile:read api:v0'});
  assert.match(report,/Begärt api:v0 library:read profile:read/);
  assert.match(report,/Rapporterat api:v0 library:read profile:read visuals/);
  assert.match(report,/LIST-OK/);
  assert.deepEqual(calls,['token','initialize','notifications/initialized','tools/list','tools/list',
    'library-list','access_token','refresh_token']);
});

test('profilåtkomst kräver separat samtycke, konfigurerad klient och rätt svar',async t=>{
  assert.equal((await onceVisit('?mode=profile')).status,503);
  assert.equal((await onceVisit('?action=allow-profile','','POST')).status,503);
  for(const [profile,scope] of [[false,'api:v0 library:read profile:read'],[true,'api:v0 library:read visuals'],
    [true,'api:v0 library:read profile:read download'],[true,'api:v0 library:read profile:read credits:spend'],
    [true,'api:v0 library:read profile:read library:write'],[true,'api:v0 library:read read_profile']]) {
    await t.test(scope,async sub=>{
      const {report,calls}=await runFullTest(sub,{profile,scope});
      assert.match(report,/OAUTH-SCOPE-/);
      assert.deepEqual(calls,['token','access_token','refresh_token']);
    });
  }
});

test('profilklienten registreras enbart för feat/suno utan download eller visuals',async()=>{
  const deployment={name:'lumelo',projectId:'prj_example',readyState:'READY',target:null,alias:[host],
    meta:{githubCommitRef:'feat/suno',githubCommitOrg:'Visegue',githubCommitRepo:'lumelo',githubCommitSha:'abc'}};
  const calls=[];
  const request=(_,data)=>{if(data) calls.push(data);return deployment;};
  const enroll=(_,url,opts)=>register(async(endpoint,body)=>{
    const info=JSON.parse(body);
    assert.deepEqual(info.redirect_uris,[origin+path]);
    assert.equal(info.scope,'api:v0 library:read profile:read');
    assert.equal(info.token_endpoint_auth_method,'none');
    return Response.json({client_id:'profile-test'});
  },url,opts);
  await setup(host,'abc',request,enroll,'--profile-test');
  assert.deepEqual(calls,[{key:'SUNO_PREVIEW_PROFILE_CLIENT_ID',type:'sensitive',target:['preview'],
    gitBranch:'feat/suno',value:'profile-test'}]);
});

test('rapporten skiljer på saknad och redan bekräftad profilläsning',async t=>{
  const denial={isError:true,content:[{type:'text',text:'{"code":"insufficient_scope","error":"profile:read"}'}]};
  const {body}=await runFullTest(t,{profile:true,scope:'api:v0 library:read profile:read',list:denial,liked:denial});
  assert.match(body,/trots att Suno bekräftade/);
  assert.doesNotMatch(body,/behörigheten saknas/);
});
