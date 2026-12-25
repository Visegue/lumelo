import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Writable} from 'node:stream';
import {createHash} from 'node:crypto';
import {begin,nonce,register,resource} from './oauth.mjs';
import {setup} from './setup-preview.mjs';

const host = 'lumelo-git-feat-suno-example.vercel.app';
const origin = 'https://'+host;
const path = '/api/suno';
const env = {VERCEL_BRANCH_URL:host,VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/suno',
  SUNO_PREVIEW_PROFILE_CLIENT_ID:'player',SUNO_PREVIEW_PLAYER_CLIENT_ID:'sync',
  SUNO_PREVIEW_CONFIG:JSON.stringify({host,key:nonce(),clientId:'example'})};

async function visit(query='',cookie='',method='GET',headers={},changes={}) {
  const {preview} = await import('./preview.mjs?instance='+nonce());
  const out = {};
  const chunks = [];
  const res = new Writable({
    write(chunk,encoding,done) { chunks.push(chunk); done(); },
  });
  res.setHeader = (key,value)=>{ out[key]=value; };
  await preview({url:path+query,method,headers:{host,origin,cookie,...headers}},res,{...env,...changes});
  out.status = res.statusCode;
  out.body = Buffer.concat(chunks).toString();
  out.cookie = out['Set-Cookie']?.split(';')[0];
  assert.match(out['Cache-Control'],/no-store/);
  return out;
}

async function start(sync=false) {
  const consent = await visit();
  assert.match(consent.body,/visuals/);
  assert.doesNotMatch(consent.body,/authorize\//);
  const result = await visit(sync?'?action=allow-sync':'?action=allow-player','','POST');
  assert.equal(result.status,200);
  assert.match(result['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
  const style = result.body.match(/<style nonce="([^"]+)">/)[1];
  assert.ok(result['Content-Security-Policy'].includes("'nonce-"+style+"'"));
  const url = new URL(result.body.match(/<a href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(url.searchParams.get('scope'),'api:v0 library:read profile:read'+(sync?' download':''));
  assert.equal(url.searchParams.get('client_id'),sync?'sync':'player');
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

const onceVisit=(query,cookie='',method='GET',headers={})=>
  visit(query,cookie,method,headers,{SUNO_PREVIEW_API_CLIENT_ID:'api-test',SUNO_PREVIEW_PROFILE_CLIENT_ID:undefined});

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
        {name:'audio-analysis'},{name:'library-list',description:'requires library:read private@example.org',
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

const clip='12345678-1234-1234-1234-123456789abc';
const playerScope='api:v0 library:read profile:read visuals';
const postPlayer=(query,cookie)=>visit('?action='+query,cookie,'POST');

async function playerSession(t,options={scope:playerScope}) {
  const {pending,state,challenge}=await start(options.sync);
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,{body,headers,redirect})=>{
    if (url==='https://cdn1.suno.ai/secret.mp3') {
      calls.push('file');
      assert.equal(headers,undefined);
      assert.equal(redirect,'error');
      return new Response('ID3-audio',{headers:{'content-type':options.type??'audio/mpeg'}});
    }
    if(url.endsWith('/token/')) {
      assert.equal(body.get('client_id'),options.sync?'sync':'player');
      assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'),challenge);
      return Response.json({token_type:'Bearer',scope:options.scope,access_token:'secretAccess',
        refresh_token:options.refresh || 'secretRefresh'});
    }
    if(url.endsWith('/revoke_token/')) {
      calls.push(body.get('token_type_hint'));
      return new Response(null,{status:options.revoke || 200});
    }
    assert.equal(url,resource);
    assert.equal(headers.Authorization,'Bearer secretAccess');
    const {id,method,params}=JSON.parse(body);
    const result=data=>Response.json({id,result:data});
    if(!id) return new Response(null,{status:202});
    if(method==='initialize') return result({protocolVersion:'2025-11-25'});
    if(method==='tools/list' && options.sync) return result({tools:[{name:'audio-download',
      inputSchema:{properties:{id:{type:'string'},format:{type:'string'},confirm:{type:'boolean',default:options.unsafe??false}}}}]});
    if(method==='tools/list') return result({tools:[{name:'audio-analysis',
      description:options.description ?? 'The first request starts the run; it is not charged.',
      inputSchema:{properties:{id:{type:'string'}}}}]});
    calls.push(params.name);
    if(params.name==='library-list') {
      const cursor=params.arguments.cursor;
      if(cursor) assert.equal(cursor,'secretCursor');
      return result({structuredContent:{items:[{title:cursor?'Andra':'Första',id:cursor?'secret2':options.clip??clip,lyrics:'secret'}],
        next_cursor:cursor?undefined:'secretCursor'}});
    }
    if(params.name==='audio-download') {
      assert.deepEqual(params.arguments,{id:clip,format:'mp3',confirm:false});
      return result({structuredContent:{status:'ok',url:'https://cdn1.suno.ai/secret.mp3',...options.answer}});
    }
    assert.deepEqual(params,{name:'audio-analysis',arguments:{id:clip}});
    return result({structuredContent:{url:'https://private',lyrics:'secret',beats:[
      {time_s:0,bar_position:1},{time_s:.5,bar_position:2}],...options.answer}});
  });
  const result=await visit('?mode=report&code=test&state='+state,pending);
  assert.doesNotMatch(JSON.stringify(result),/secret|private=/);
  return {...result,calls};
}

test('spelarens låtval verifieras, bara låt-id och taktslag lämnas ut',async t=>{
  const {Location,cookie,calls}=await playerSession(t);
  assert.equal(Location,'/#suno');
  assert.equal((await visit('',cookie)).Location,'/#suno');
  const list=await postPlayer('list',cookie);
  assert.doesNotMatch(list.body,/secret/);
  const {songs,next}=JSON.parse(list.body);
  assert.equal(songs[0].title,'Första');
  assert.equal(next,true);
  assert.deepEqual(calls,['library-list']);
  assert.equal((await postPlayer('audio&ref='+songs[0].ref,cookie)).status,400);
  const action='play&ref='+songs[0].ref;
  assert.equal((await postPlayer('play&ref=bad',cookie)).status,409);
  const second=await postPlayer('next',cookie);
  assert.equal(JSON.parse(second.body).songs[0].title,'Andra');
  assert.equal((await postPlayer(action,second.cookie)).status,409);
  assert.ok(!calls.includes('audio-download'));
  const first=await postPlayer('first',second.cookie);
  const play=await postPlayer(action,first.cookie);
  assert.equal(play.status,200);
  assert.deepEqual(JSON.parse(play.body),{clip,timing:{beats:[0,.5],heights:[1,.45]}});
  assert.deepEqual(calls.slice(-2),['library-list','audio-analysis']);
  const logout=await postPlayer('logout',first.cookie);
  assert.deepEqual(calls.slice(-2),['access_token','refresh_token']);
  assert.match(logout['Set-Cookie'],/Max-Age=0$/);
  assert.equal((await postPlayer(action,logout.cookie)).status,401);
});

test('spelaren stoppar saknad eller extra åtkomst och återkallar utan biblioteksläsning',async t=>{
  for (const scope of [undefined,'api:v0 library:read',playerScope+' download',playerScope+' create:playback',playerScope+' library:write',
    playerScope+' credits:spend',playerScope+' offline_access',playerScope+' private']) {
    await t.test(scope??'utelämnat',async sub=>{
      const result=await playerSession(sub,{scope,revoke:500});
      assert.equal(result.Location,path+'?failed=scope');
      const error=await visit('?failed=scope',result.cookie);
      assert.match(error.body,/OAUTH-SCOPE-.*-REVOKE/);
      assert.doesNotMatch(error.body,/private|secret|authorize\//);
      assert.deepEqual(result.calls,['access_token','refresh_token']);
    });
  }
});

test('för stor session återkallas direkt',async t=>{
  const result=await playerSession(t,{scope:playerScope,refresh:'x'.repeat(3900)});
  assert.match((await visit('',result.cookie)).body,/SESSION/);
  assert.deepEqual(result.calls,['access_token','refresh_token']);
});

test('inga anrop till analys vid okänd kostnad och inga ogiltiga spelarlänkar',async t=>{
  for (const options of [{description:''},{description:'it is not charged for subscribers; 1 credit otherwise'},
    {clip:'../secret'}]) {
    await t.test('begränsad åtkomst',async sub=>{
      const {cookie,calls}=await playerSession(sub,{scope:playerScope,...options});
      const list=JSON.parse((await postPlayer('list',cookie)).body);
      const play=await postPlayer('play&ref='+list.songs[0].ref,cookie);
      assert.match(play.body,options.clip?/PLAY-ID/:/TIMING-SKIPPED/);
      assert.doesNotMatch(play.body,/secret|private|https/);
      assert.deepEqual(calls,['library-list','library-list']);
    });
  }
});

test('inloggningen kräver aktivt val och sessionen gäller högst 15 minuter',async t=>{
  assert.doesNotMatch((await visit('?action=allow-player')).body,/authorize\//);
  assert.equal((await visit('?action=allow-player','','POST',{origin:'null'})).status,403);
  const {cookie,calls}=await playerSession(t);
  const later=Date.now()+901000;
  t.mock.method(Date,'now',()=>later);
  assert.equal((await postPlayer('list',cookie)).status,401);
  assert.deepEqual(calls,[]);
});

test('automatisk synk kräver rätt klient, aktivt val och uttrycklig MP3-åtkomst',async t=>{
  const missing={SUNO_PREVIEW_PLAYER_CLIENT_ID:undefined};
  assert.doesNotMatch((await visit('','','GET',{},missing)).body,/allow-sync/);
  assert.equal((await visit('?action=allow-sync','','POST',{},missing)).status,503);
  assert.equal((await visit('?action=allow-sync','','POST',{origin:'null'})).status,403);
  for (const scope of [playerScope,playerScope+' download credits:spend']) {
    await t.test(scope,async sub=>{
      const result=await playerSession(sub,{sync:true,scope});
      assert.equal(result.Location,path+'?failed=scope');
      assert.deepEqual(result.calls,['access_token','refresh_token']);
    });
  }
});

test('enbart vald biblioteksfil strömmas till analys utan token eller länk',async t=>{
  const {cookie,calls}=await playerSession(t,{sync:true,scope:playerScope+' download'});
  const list=JSON.parse((await postPlayer('list',cookie)).body);
  assert.equal(list.sync,true);
  assert.equal((await postPlayer('audio&ref=bad',cookie)).status,409);
  assert.ok(!calls.includes('audio-download'));
  const audio=await postPlayer('audio&ref='+list.songs[0].ref,cookie);
  assert.equal(audio.status,200);
  assert.equal(audio['Content-Type'],'audio/mpeg');
  assert.equal(audio.body,'ID3-audio');
  assert.deepEqual(calls.slice(-3),['library-list','audio-download','file']);
  await postPlayer('logout',cookie);
  assert.deepEqual(calls.slice(-2),['access_token','refresh_token']);
});

test('synk avbryts vid kreditkrav, okända villkor eller ogiltigt ljud',async t=>{
  for (const [options,reason] of [
    [{answer:{status:'requires_credit'}},'nedladdningskredit'],
    [{answer:{requires_credit:true}},'nedladdningskredit'],
    [{answer:{status:'processing'}},'förbereder'],
    [{unsafe:true},'MP3-UNAVAILABLE'],
    [{answer:{url:'https://example.org/secret.mp3'}},'MP3-HOST'],
    [{type:'text/html'},'MP3-TYPE']
  ]) {
    await t.test(reason,async sub=>{
      const {cookie,calls}=await playerSession(sub,{sync:true,scope:playerScope+' download',...options});
      const {songs}=JSON.parse((await postPlayer('list',cookie)).body);
      const error=await postPlayer('audio&ref='+songs[0].ref,cookie);
      assert.equal(error.status,502);
      assert.ok(error.body.includes(reason),error.body);
      assert.doesNotMatch(error.body,/secret|https/);
      assert.equal(calls.includes('file'),!!options.type);
      assert.equal(calls.includes('audio-download'),!options.unsafe);
    });
  }
});
