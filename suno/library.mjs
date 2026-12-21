import {post, resource} from './oauth.mjs';

async function reply(response, id) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    return response.json();
  }
  // Ett MCP-svar kan komma som en händelse utan att HTTP-strömmen stängs.
  let buffer = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    if (buffer.length > 4_000_000) throw new Error('För stort svar');
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) {
      const data = event.split(/\r?\n/).filter(s => s.startsWith('data:'))
        .map(s => s.slice(5)).join('\n');
      if (!data) continue;
      const message = JSON.parse(data);
      if (message.id === id) return message;
    }
  }
  throw new Error('Inget MCP-svar');
}

// Bara fasta felkoder får visas. Sunos svar kan innehålla privata uppgifter.
class SunoError extends Error {
  constructor(stage, reason) {
    super(stage+'-'+reason);
  }
}

export function failureCode(error) {
  return error instanceof SunoError ? error.message : 'UNEXPECTED';
}

function payload(result, stage) {
  const values = [result.structuredContent];
  for (const block of result.content ?? []) {
    if (block?.type !== 'text' || typeof block.text !== 'string') continue;
    try { values.push(JSON.parse(block.text)); } catch { /* Förklarande text. */ }
  }
  const objects = values.filter(v => v && typeof v === 'object');
  if (stage === 'MP3' && objects.some(v=>v.status === 'requires_credit' || v.reason === 'requires_credit' || v.requires_credit)) {
    return {status:'requires_credit'};
  }
  if (result.isError) {
    const error = objects.find(v => v.reason || v.code);
    if (stage === 'MP3' && error?.reason) return {reason:error.reason,error:true};
    const reason = error?.reason ?? error?.code;
    if (reason === 'plan_required') throw new SunoError(stage,'PLAN');
    if (reason === 'no_permission' || reason === 'insufficient_scope') throw new SunoError(stage,'ACCESS');
    throw new SunoError(stage,'TOOL');
  }
  const data = stage === 'LIST' || stage === 'LIKED'
    ? objects.find(v => Array.isArray(v.items ?? v.clips))
    : objects.find(v => v.status || v.reason || v.url || v.requires_credit || v.error);
  if (!data) throw new SunoError(stage,'FORMAT');
  return data;
}

export async function connect(grant, send = post, observe) {
  const headers = {Authorization: 'Bearer ' + grant.token, Accept: 'application/json, text/event-stream'};
  let nextId = 0;
  async function rpc(stage, method, params) {
    const id = method === 'notifications/initialized' ? undefined : ++nextId;
    try {
      const res = await send(resource, JSON.stringify({jsonrpc:'2.0', id, method, params}), headers);
      if (method === 'initialize' && res.headers.has('mcp-session-id')) {
        headers['MCP-Session-Id'] = res.headers.get('mcp-session-id');
      }
      if (!id) return await res.body?.cancel();
      const message = await reply(res, id);
      observe?.(stage,message);
      if (message?.error) {
        const code = message.error.code;
        const known = [-32700,-32600,-32601,-32602,-32603].includes(code);
        throw new SunoError(stage,known ? 'RPC'+code : 'RPC');
      }
      if (message?.id !== id || !message.result) throw new SunoError(stage,'REPLY');
      return message.result;
    } catch (error) {
      if (error instanceof SunoError) throw error;
      const status = /^HTTP ([1-5][0-9]{2})$/.exec(error.message)?.[1];
      if (status) throw new SunoError(stage,'HTTP-'+status);
      if (error.name === 'TimeoutError') throw new SunoError(stage,'TIMEOUT');
      throw new SunoError(stage,error instanceof SyntaxError ? 'FORMAT' : 'TRANSPORT');
    }
  }
  const init = await rpc('INIT','initialize', {
    protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: {name: 'Lumelo', version: '0.1.0'},
  });
  if (!['2025-11-25','2025-06-18','2025-03-26'].includes(init.protocolVersion)) {
    throw new SunoError('INIT','VERSION');
  }
  headers['MCP-Protocol-Version'] = init.protocolVersion;
  await rpc('READY','notifications/initialized', {});

  async function catalogPage(cursor) {
    const catalog = await rpc('TOOLS','tools/list', {cursor});
    if (!Array.isArray(catalog.tools)) throw new SunoError('TOOLS','FORMAT');
    return catalog;
  }

  // Kontrollera kreditvillkor först vid ett uttryckligt MP3-val.
  async function allowsCheck() {
    let cursor;
    for (let page = 0; page < 8; page++) {
      const catalog = await catalogPage(cursor);
      const tool = catalog.tools.find(t => t.name === 'audio-download');
      if (tool) {
        const confirm = tool.inputSchema?.properties?.confirm;
        return confirm?.type === 'boolean' && confirm.default === false;
      }
      cursor = catalog.nextCursor;
      if (!cursor) break;
    }
    return false;
  }

  async function call(stage, name, args) {
    const result = await rpc(stage,'tools/call', {name, arguments: args});
    return payload(result,stage);
  }

  async function prepare(id) {
    if (!grant.download || !await allowsCheck()) throw new SunoError('TOOLS','UNAVAILABLE');
    const data = await call('MP3','audio-download',{id,format:'mp3',confirm:false});
    if (data.status === 'requires_credit') {
      return {status:'Kräver en nedladdningskredit'};
    }
    if (data.reason === 'quota_exhausted') return {status:'Kvoten är slut'};
    if (data.reason === 'plan_required') return {status:'Kräver annan plan'};
    if (data.reason === 'no_permission') return {status:'Åtkomst saknas'};
    if (data.status === 'processing') return {status:'Bearbetas av Suno'};
    if (!data.error && !data.reason && typeof data.url === 'string' && data.url.startsWith('https://')) {
      return {status:'MP3 tillgänglig',url:data.url};
    }
    return {status:'Kunde inte avgöra behörigheten'};
  }

  return {
    canCheck: !!grant.download,
    catalogPage,
    async checkLiked() {
      await call('LIKED','library-liked',{limit:1});
    },
    async list(cursor, limit = 20) {
      const data = await call('LIST','library-list', {limit, cursor});
      const items = data.items ?? data.clips;
      const songs = items.filter(item => typeof item?.id === 'string').map(item => ({
        id: item.id, title: String(item.title || 'Namnlös låt').slice(0,160),
      }));
      if (items.length && !songs.length) throw new SunoError('LIST','FORMAT');
      return {songs, next: data.next_cursor || undefined};
    },
    prepare,
    async check(id) { return (await prepare(id)).status; },
  };
}
