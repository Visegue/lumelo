import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {createHash} from 'node:crypto';
import {begin, exchange, origin, resource} from './oauth.mjs';
import {connect} from './library.mjs';
import {server} from './server.mjs';

test('PKCE binder inloggningen till Suno och begränsar behörigheterna', async ()=>{
  const flow = begin('lumelo');
  const auth = new URL(flow.url);
  assert.equal(auth.origin,'https://studio-api-prod.suno.com');
  assert.equal(auth.searchParams.get('scope'),'library:read download');
  assert.equal(auth.searchParams.get('resource'),resource);
  assert.equal(auth.searchParams.get('code_challenge'),createHash('sha256').update(flow.verifier).digest('base64url'));
  assert.ok(!flow.url.includes(flow.verifier));
  const params = new URLSearchParams({state:flow.state,code:'test'});
  const grant = await exchange('lumelo',flow,params,async (url,body)=>{
    assert.equal(body.get('code_verifier'),flow.verifier);
    assert.equal(body.get('redirect_uri'),origin+'/callback');
    assert.equal(body.get('resource'),resource);
    return Response.json({access_token:'test',token_type:'Bearer',scope:'library:read'});
  });
  assert.equal(grant.download,false);
  params.set('iss','https://example.org');
  await assert.rejects(exchange('lumelo',flow,params,assert.fail),/Ogiltig/);
});

function mockMcp(confirmDefault, answer) {
  const calls = [];
  const send = async (url,body,headers)=>{
    assert.equal(url,resource);
    const {id,method,params} = JSON.parse(body);
    const result = result=>Response.json({id,result});
    if (method === 'initialize') {
      return Response.json({id,result:{protocolVersion:'2025-11-25'}},{headers:{'mcp-session-id':'abc'}});
    }
    assert.equal(headers['MCP-Session-Id'],'abc');
    if (method === 'notifications/initialized') return new Response(null,{status:202});
    if (method === 'tools/list') {
      const tool = {name:'audio-download',inputSchema:{properties:{confirm:{type:'boolean',default:confirmDefault}}}};
      return result({tools:[tool]});
    }
    assert.equal(method,'tools/call');
    calls.push(params);
    if (params.name === 'library-list') {
      const items = [{title:'Sång',id:'1',metadata:{lyrics:'privat'}}];
      const data = {id,result:{content:[{type:'text',text:JSON.stringify({items,next_cursor:'n'})}]}};
      return new Response(': ping\r\n\r\ndata: '+JSON.stringify(data)+'\r\n\r\n',{headers:{'Content-Type':'text/event-stream'}});
    }
    return result({structuredContent:answer});
  };
  return {send,calls};
}

test('läser bibliotek via SSE, lämnar texter utanför och bekräftar aldrig en kredit', async ()=>{
  const {send,calls} = mockMcp(false,{status:'requires_credit'});
  const client = await connect({token:'test',download:true},send);
  assert.deepEqual(await client.list(),{songs:[{title:'Sång',id:'1'}],next:'n'});
  assert.equal(await client.check('1'),'Kräver en nedladdningskredit');
  assert.deepEqual(calls,[
    {name:'library-list',arguments:{limit:20}},
    {name:'audio-download',arguments:{id:'1',format:'mp3',confirm:false}},
  ]);
});

test('kontrollen spärras vid saknad behörighet eller ändrade kreditvillkor',async ()=>{
  for (const [download,flag] of [[false,false],[true,true],[true,undefined]]) {
    const {send,calls} = mockMcp(flag,{});
    const client = await connect({token:'test',download},send);
    await assert.rejects(client.check('1'));
    assert.equal(calls.length,0);
  }
  const {send,calls} = mockMcp(false,{url:'https://example.org/privat.mp3'});
  const client = await connect({token:'test',download:true},send);
  assert.equal(await client.check('1'),'MP3 tillgänglig');
  assert.equal(calls.length,1);
});

test('lokal session kräver rätt avsändare, engångskod och känd låt',async t=>{
  const calls = [];
  const app = server('test',{
    exchange:async()=>({token:'hemligt',expires:Date.now()+10000}),
    connect:async()=>({
      canCheck:true,
      list:async()=>({songs:[{title:'<img src=x>',id:'abc'}]}),
      check:async id=>{calls.push(id);return 'Tillgänglig'},
    }),
    revoke:async()=>{calls.push('revoke')},
  });
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>app.close());
  function visit(path,cookie='',method='GET',from=origin){
    return new Promise((resolve,reject)=>{
      const headers = {host:new URL(origin).host,origin:from,cookie};
      request({host:'127.0.0.1',port:app.address().port,path,method,headers},res=>{
        let html='';
        res.setEncoding('utf8');
        res.on('data',s=>html+=s);
        res.on('end',()=>resolve({html,status:res.statusCode,location:res.headers.location,
          cookie:res.headers['set-cookie']?.[0].split(';')[0]}));
      }).on('error',reject).end();
    });
  }
  assert.equal((await visit('/connect','','POST','https://example.org')).status,403);
  const login=await visit('/connect','','POST');
  const state=new URL(login.location).searchParams.get('state');
  assert.equal((await visit('/callback?code=x&state=y',login.cookie)).status,400);
  const path='/callback?code=x&state='+state;
  const loggedIn=await visit(path,login.cookie);
  assert.equal(loggedIn.location,'/');
  assert.notEqual(loggedIn.cookie,login.cookie);
  assert.equal((await visit(path,login.cookie)).status,400);
  const {cookie}=loggedIn;
  const {html}=await visit('/',cookie);
  assert.ok(html.includes('&lt;img src=x&gt;'));
  assert.ok(!html.includes('hemligt'));
  assert.equal((await visit('/check/1',cookie,'POST')).status,403);
  assert.equal((await visit('/check/0',cookie,'POST')).status,303);
  await visit('/logout',cookie,'POST');
  assert.equal((await visit('/check/0',cookie,'POST')).status,403);
  assert.deepEqual(calls,['abc','revoke']);
});

test('samma begränsade behörigheter godtas som text och lista',async()=>{
  for (const scope of ['download library:read api:v0',['api:v0','library:read','download'],['library:read']]) {
    const grant=await exchange('test',{state:'a',api:true,verifier:'test'},
      new URLSearchParams('state=a&code=test'),async url=>{
        assert.ok(url.endsWith('/token/'));
        return Response.json({token_type:'Bearer',access_token:'test',scope});
      });
    assert.equal(grant.apiGranted,scope.includes('api:v0'));
    assert.equal(grant.download,scope.includes('download'));
  }
});

test('avvisar felaktiga behörigheter och återkallar båda typerna av token',async()=>{
  for (const [scope,code] of [
    ['download','READ'],['','READ'],[null,'FORMAT'],[['library:read',123],'FORMAT'],
    [['library:read','credits:spend'],'CREDITS'],['library:read library:write','WRITE'],
    ['library:read offline_access','OFFLINE'],['library:read hemligt','EXTRA'],
    ['library:read api:v0','API'],
  ]) {
    const revoked=[];
    const send=async(url,body)=>{
      if(url.endsWith('/token/'))return Response.json({
        token_type:'Bearer',access_token:'test',refresh_token:'refresh',scope,
      });
      assert.ok(url.endsWith('/revoke_token/'));
      revoked.push(body.get('token_type_hint'));
      return new Response();
    };
    await assert.rejects(exchange('test',{state:'a',verifier:'test'},
      new URLSearchParams('state=a&code=test'),send),{message:'OAUTH-SCOPE-'+code});
    assert.deepEqual(revoked.sort(),['access_token','refresh_token']);
  }
});

test('behörigheter separeras med %20 och feltolkade avgränsare godtas aldrig',async()=>{
  const flow=begin('test',undefined,{api:true});
  assert.match(flow.url,/scope=api%3Av0%20library%3Aread%20download/);
  for(const [value,code] of [['+','PLUS'],[',','COMMA'],['%20','ENCODED']]){
    const scope=['api:v0','library:read','download'].join(value);
    const send=async url=>url.endsWith('/token/')
      ? Response.json({token_type:'Bearer',access_token:'test',scope}):new Response();
    await assert.rejects(exchange('test',{state:'a',api:true,verifier:'test'},
      new URLSearchParams('state=a&code=test'),send),{message:'OAUTH-SCOPE-'+code});
  }
});
