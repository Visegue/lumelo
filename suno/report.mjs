import {exchange, publicNames, request, requestedScope, resource, ScopeError} from './oauth.mjs';
import {connect, failureCode} from './library.mjs';

// Rapporten består av fasta etiketter, kända koder och räknare.
// Kopiera aldrig meddelanden, svarkroppar, adresser eller id:n till rapporten.
const reasons = ['no_permission','insufficient_scope','forbidden','permission_denied',
  'unauthorized','invalid_token','invalid_grant','access_denied','invalid_scope','invalid_client',
  'invalid_request','invalid_params','user_principal_required','plan_required','feature_not_on_plan',
  'rate_limited','quota_exhausted','insufficient_credits','not_found','internal_error','unsupported_client'];

function scopeNames(text) {
  if (Array.isArray(text)) text=text.filter(v=>typeof v==='string').slice(0,40).join(' ');
  if (typeof text!=='string') return [];
  const words = new Set(text.slice(0,8000).split(/[^a-zA-Z0-9_:-]+/));
  return publicNames.filter(name=>words.has(name));
}

function hints(step, value, depth=0) {
  if (!value || depth>5) return;
  if (typeof value === 'string') {
    const text = value.slice(0,6000);
    const words = new Set(text.toLowerCase().split(/[^a-z_]+/));
    for (const reason of reasons) if (words.has(reason)) step.codes.add(reason);
    for (const name of scopeNames(text)) step.mentions.add(name);
    if (/api[ _-]?key/i.test(text)) step.codes.add('API-key');
    if (/workspace/i.test(text)) step.codes.add('workspace');
    if (/plan required|subscription required/i.test(text)) step.codes.add('plan_required');
    if (/permission denied|access denied/i.test(text)) step.codes.add('permission_denied');
    if (/insufficient scope/i.test(text)) step.codes.add('insufficient_scope');
    for (const match of text.matchAll(/\bscope="([^"]{1,512})"/gi)) {
      for (const name of scopeNames(match[1])) step.required.add(name);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value.slice(0,12)) hints(step,entry,depth+1);
    return;
  }
  if (typeof value !== 'object') return;
  for (const key of ['required_scope','required_scopes','requiredScope','requiredScopes',
    'missing_scope','missing_scopes','missingScope','missingScopes','required_permissions','requiredPermissions']) {
    if (value[key] == null) continue;
    const names = scopeNames(value[key]);
    if (!names.length) step.codes.add('okänt behörighetskrav');
    for (const name of names) step.required.add(name);
  }
  for (const key of ['code','status','status_code','statusCode']) {
    if (['string','number'].includes(typeof value[key]) && /^[45]\d\d$/.test(value[key])) step.codes.add('status='+Number(value[key]));
  }
  for (const key of ['reason','code','error','data','detail','details','message','scope','scopes','permission',
    'error_description','_meta','mcp/www_authenticate']) hints(step,value[key],depth+1);
}

function observe(step,message) {
  const {result,error} = message ?? {};
  if (error) {
    step.layer = 'JSON-RPC';
    if (Number.isInteger(error.code) && error.code>=-32768 && error.code<=-32000) step.codes.add(error.code);
    hints(step,error);
  } else if (result?.isError) {
    step.layer = result.structuredContent ? 'isError (structuredContent)' : 'isError (content)';
    hints(step,result);
    hints(step,result.structuredContent);
    for (const block of Array.isArray(result.content) ? result.content.slice(0,8) : []) {
      if (typeof block?.text !== 'string') continue;
      try { hints(step,JSON.parse(block.text)); }
      catch { hints(step,block.text); }
    }
  }
}

function stepData() {
  return {codes:new Set(),required:new Set(),mentions:new Set(),status:'ej körd'};
}

function describe(step) {
  const labels = [step.status,step.layer,step.error,...[...step.codes].slice(0,5)];
  const show = names => [...names].slice(0,5).join(' ');
  if (step.required.size) labels.push('krav '+show(step.required));
  const other = [...step.mentions].filter(name=>!step.required.has(name));
  if (other.length) labels.push('nämner '+show(other));
  const text = labels.filter(Boolean).join(' · ');
  return text.length>245 ? text.slice(0,244)+'…' : text;
}

async function catalog(client,step) {
  let cursor;
  const found = new Map();
  for (let page=0;page<8;page++) {
    const data = await client.catalogPage(cursor);
    for (const tool of data.tools) {
      if (['library-list','library-liked','audio-download'].includes(tool?.name)) found.set(tool.name,tool);
    }
    cursor = data.nextCursor;
    if (!cursor || found.size===3) break;
  }
  if (cursor && found.size<3) step.codes.add('ofullständig');
  const list = found.get('library-list');
  const schema = list?.inputSchema;
  if (list) {
    const limit = schema?.properties?.limit;
    step.codes.add(limit ? 'limit finns' : 'limit saknas');
    if (limit?.minimum>5 || limit?.maximum<5) step.codes.add('5 utanför intervall');
    if (Array.isArray(schema?.required) && schema.required.some(key=>key!=='limit')) {
      step.codes.add(schema.required.includes('workspace_id')?'workspace_id krävs':'annat argument krävs');
    }
    for (const name of scopeNames(list.description)) step.mentions.add(name);
    for (const schemes of [list.securitySchemes,list._meta?.securitySchemes]) {
      if (Array.isArray(schemes)) for (const scheme of schemes) {
        for (const name of scopeNames(scheme?.scopes)) step.required.add(name);
      }
    }
  }
  return found;
}

function safeRead(tool) {
  return tool?.annotations?.readOnlyHint !== false && tool?.annotations?.destructiveHint !== true;
}

function transport(error) {
  return error?.name==='TimeoutError' ? 'TIMEOUT' : error instanceof SyntaxError ? 'FORMAT' : 'TRANSPORT';
}

export async function runReport(clientId,session,params,callback,build) {
  const requested = requestedScope(session);
  const steps = Object.fromEntries(['OAUTH','INIT','READY','TOOLS','LIST','LIKED','ACCESS','REFRESH']
    .map(name=>[name,stepData()]));
  let protocol,sessionId=false,tools,scope='ej bekräftat',outcome='OAUTH',active='OAUTH';
  const started = new Date().toISOString();
  // Samma MCP-session under hela körningen. Separata tidsgränser för återkallning.
  const send = async (url,body,headers,signal) => {
    const revoke = url.endsWith('/revoke_token/');
    const stage = revoke ? (body.get('token_type_hint')==='refresh_token'?'REFRESH':'ACCESS') : active;
    const step = steps[stage];
    try {
      const res = await request(url,body,headers,signal ?? AbortSignal.timeout(10000));
      step.status = 'HTTP '+res.status;
      if (stage==='INIT') sessionId=res.headers.has('mcp-session-id');
      if (!res.ok) {
        hints(step,res.headers.get('www-authenticate'));
        try { hints(step,await res.json()); } catch { /* Inga rådata i rapporten. */ }
        throw new Error('HTTP '+res.status);
      }
      return res;
    } catch (error) {
      if (!/^HTTP [1-5]\d\d$/.test(error.message)) step.status=transport(error);
      throw error;
    }
  };

  async function check(token) {
    const deadline = AbortSignal.timeout(20000);
    const mcp = (url,body,headers)=>{
      if (url!==resource) throw new Error();
      const {method,params} = JSON.parse(body);
      if (method==='notifications/initialized') active='READY';
      if (method==='tools/call' && !['library-list','library-liked'].includes(params.name)) throw new Error();
      const timeout = active==='TOOLS' ? 3500 : 6500;
      return send(url,body,headers,AbortSignal.any([deadline,AbortSignal.timeout(timeout)]));
    };
    active='INIT';
    let client;
    try {
      client=await connect({token,download:false},mcp,(stage,message)=>{
        observe(steps[stage],message);
        if (stage==='INIT' && ['2025-11-25','2025-06-18','2025-03-26'].includes(message?.result?.protocolVersion)) {
          protocol=message.result.protocolVersion;
        }
      });
    } catch (error) {
      outcome=steps[active].error=failureCode(error);
      return {};
    }
    active='TOOLS';
    try { tools=await catalog(client,steps.TOOLS); }
    catch (error) { steps.TOOLS.error=failureCode(error); }
    if (['HTTP 401','HTTP 429'].includes(steps.TOOLS.status) || !safeRead(tools?.get('library-list'))) {
      outcome=steps.TOOLS.error || 'TOOLS-UNSAFE';
      return {};
    }
    active='LIST';
    try {
      const {songs}=await client.list(undefined,5);
      outcome='LIST-OK';
      steps.LIST.codes.add(songs.length?'läsbar':'tom');
    } catch (error) {
      outcome=steps.LIST.error=failureCode(error);
      // En skild läskontroll, bara om Suno erbjuder verktyget och första svaret nekade åtkomst.
      const liked=tools?.get('library-liked');
      const denied = ['LIST-ACCESS','LIST-HTTP-403'].includes(outcome) ||
        ['no_permission','insufficient_scope','forbidden','permission_denied','access_denied','status=403']
          .some(code=>steps.LIST.codes.has(code));
      const stop = ['rate_limited','plan_required','feature_not_on_plan','invalid_token','status=429']
        .some(code=>steps.LIST.codes.has(code));
      if (liked && safeRead(liked) && denied && !stop) {
        active='LIKED';
        try { await client.checkLiked(); steps.LIKED.codes.add('läsbar'); }
        catch (error) { steps.LIKED.error=failureCode(error); }
      }
    }
    return {};
  }

  try {
    const {once}=await exchange(clientId,session,params,send,callback,check);
    scope=requested+(once.visuals?' visuals':'');
    if (once.error) outcome=once.error;
  } catch (error) {
    if (error instanceof ScopeError) {
      outcome=error.message;
      if (error.details) {
        scope=error.details.reported.join(' ')+(error.details.hidden || error.details.extra.length?' + okänt':'');
      }
    } else {
      const status = /^HTTP ([1-5]\d\d)$/.exec(error.message)?.[1];
      outcome=params.has('error')?'OAUTH-AVBRUTEN':status?'OAUTH-HTTP-'+status:
        steps.OAUTH.status==='HTTP 200'?'OAUTH-FORMAT':'OAUTH-'+transport(error);
      hints(steps.OAUTH,params.get('error'));
    }
  }
  const lines=['Lumelo '+build+' · '+outcome, started, 'Begärt '+requested,
    'OAuth '+describe(steps.OAUTH), 'Rapporterat '+scope,
    'INIT '+describe(steps.INIT)+(protocol?' · '+protocol:'')+(sessionId?' · sessions-id mottaget':''),
    'READY '+describe(steps.READY),'TOOLS '+describe(steps.TOOLS)];
  if (tools) lines.push('I katalogen: '+([...tools.keys()].join(', ') || 'inga av testets verktyg'));
  lines.push('library-list (5) '+describe(steps.LIST),'library-liked (1) '+describe(steps.LIKED),
    'Återkallning · access '+steps.ACCESS.status+' · refresh '+steps.REFRESH.status);
  const warning=[steps.ACCESS,steps.REFRESH].some(s=>s.status!=='ej körd' && !/^HTTP 2/.test(s.status));
  const missing=[...steps.LIST.required].filter(name=>!scope.split(' ').includes(name));
  const profileHint=[steps.LIST,steps.LIKED].every(step=>
    step.codes.has('insufficient_scope') && step.mentions.has('profile:read'));
  if (missing.length) lines.push('Krav utanför rapporterad åtkomst: '+missing.slice(0,5).join(' '));
  let summary='Testet stannade före låtlistan.';
  if (outcome==='LIST-OK') summary='Låtlistan kunde läsas.';
  else if (outcome==='LIST-PLAN') summary='Suno anger att abonnemanget saknar stöd för detta.';
  else if (steps.LIKED.codes.has('läsbar')) summary='Suno tillät läsning av gillade låtar men nekade den egna låtlistan.';
  else if (['LIKED-ACCESS','LIKED-HTTP-403'].includes(steps.LIKED.error)) {
    summary='Suno nekade båda läsningarna trots att library:read ingick.';
  } else if (outcome.startsWith('LIST-')) summary='Anslutningen lyckades men Suno lämnade inte en läsbar låtlista.';
  if (missing.length) summary+=' Suno anger ett krav utanför den rapporterade åtkomsten. Lumelo har inte begärt mer.';
  else if (profileHint) summary+=session.profile
    ? ' Båda felen nämner profile:read trots att Suno bekräftade den behörigheten.'
    : ' Båda felen nämner profile:read. Den behörigheten saknas och kan behövas för att läsa låtlistan.';
  else if (['LIST-ACCESS','LIST-HTTP-403'].includes(outcome)) summary+=' Inget ytterligare behörighetskrav angavs uttryckligen för låtlistan.';
  return {summary,warning,lines};
}
