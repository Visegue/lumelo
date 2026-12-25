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
  if (stage === 'MP3' && objects.some(v => v.status === 'requires_credit' || v.requires_credit)) {
    throw new SunoError(stage,'CREDIT');
  }
  if (result.isError) {
    const error = objects.find(v => v.reason || v.code);
    const reason = error?.reason ?? error?.code;
    if (reason === 'plan_required') throw new SunoError(stage,'PLAN');
    if (reason === 'no_permission' || reason === 'insufficient_scope') throw new SunoError(stage,'ACCESS');
    throw new SunoError(stage,'TOOL');
  }
  if (stage === 'MP3') {
    // Avstå även om ett annat block i samma svar innehåller en ljudlänk.
    if (objects.some(v => v.status === 'processing')) throw new SunoError(stage,'PENDING');
    if (objects.some(v => v.error || v.reason || (v.status && v.status !== 'ok'))) throw new SunoError(stage,'REFUSED');
    const file = objects.find(v => typeof v.url === 'string');
    if (!file) throw new SunoError(stage,'FORMAT');
    return file;
  }
  const data = stage === 'LIST' || stage === 'LIKED'
    ? objects.find(v => Array.isArray(v.items ?? v.clips))
    : objects.find(v => Array.isArray(v.beats ?? v.timing?.beats)) ?? objects.find(v => v.status);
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

  async function findTool(name) {
    let cursor;
    for (let page = 0; page < 8; page++) {
      const catalog = await catalogPage(cursor);
      const tool = catalog.tools.find(t => t.name === name);
      if (tool) return tool;
      cursor = catalog.nextCursor;
      if (!cursor) break;
    }
  }

  async function allowsTiming() {
    const tool = await findTool('audio-analysis');
    const input = tool?.inputSchema;
    const text = tool?.description ?? '';
    return input?.properties?.id?.type === 'string' &&
      Object.keys(input.properties).length === 1 &&
      /\bit is not charged(?:[.,]|$)/i.test(text) &&
      !/credit|payment|purchase|billable|subscription|costs? |charges? |only if|\$/i.test(text);
  }

  async function call(stage, name, args) {
    const result = await rpc(stage,'tools/call', {name, arguments: args});
    return payload(result,stage);
  }

  return {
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
    async mp3(id) {
      const schema = (await findTool('audio-download'))?.inputSchema?.properties;
      if (schema?.confirm?.type !== 'boolean' || schema.confirm.default !== false ||
          schema.id?.type !== 'string' || schema.format?.type !== 'string') {
        throw new SunoError('MP3','UNAVAILABLE');
      }
      const file = await call('MP3','audio-download',{id,format:'mp3',confirm:false});
      return file.url;
    },
    async timing(id) {
      if (!await allowsTiming()) return {code:'TIMING-SKIPPED'};
      const data = await call('TIMING','audio-analysis',{id});
      return timingMap(data);
    },
  };
}

// Återge bara kontrollerade tidpunkter och taktmarkeringar. Inga länkar eller metadata.
function timingMap(data) {
  const values = data.beats ?? data.timing?.beats;
  if (!Array.isArray(values) || !values.length) {
    return {code:data.status === 'processing' ? 'TIMING-PENDING' : 'TIMING-EMPTY'};
  }
  if (values.length < 2 || values.length > 6000) return {code:'TIMING-COUNT'};
  const beats = [], heights = [];
  for (const beat of values) {
    const time = typeof beat === 'number' ? beat :
      beat?.time_s ?? beat?.time ?? beat?.start_s ?? beat?.timestamp_s ?? beat?.t;
    if (!Number.isFinite(time) || time < 0 || time > 3600 || time - beats.at(-1) < .08) {
      return {code:'TIMING-FORMAT'};
    }
    beats.push(time);
    heights.push(beat?.bar_position === 1 ? 1 : .45);
  }
  return {beats,heights};
}
