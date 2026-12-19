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

export async function connect(grant, send = post) {
  const headers = {Authorization: 'Bearer ' + grant.token, Accept: 'application/json, text/event-stream'};
  let nextId = 0;
  async function rpc(method, params) {
    const id = method === 'notifications/initialized' ? undefined : ++nextId;
    const res = await send(resource, JSON.stringify({jsonrpc:'2.0', id, method, params}), headers);
    if (method === 'initialize' && res.headers.has('mcp-session-id')) {
      headers['MCP-Session-Id'] = res.headers.get('mcp-session-id');
    }
    if (!id) return res.body?.cancel();
    const message = await reply(res, id);
    if (message.id !== id || !message.result || message.error) throw new Error('Fel på MCP-svar');
    return message.result;
  }
  const init = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: {name: 'Lumelo Local', version: '0.1.0'},
  });
  if (!['2025-11-25','2025-06-18','2025-03-26'].includes(init.protocolVersion)) {
    throw new Error('Okänd MCP-version');
  }
  headers['MCP-Protocol-Version'] = init.protocolVersion;
  await rpc('notifications/initialized', {});
  let cursor, canCheck = false;
  for (let page = 0; grant.download && page < 8; page++) {
    const catalog = await rpc('tools/list', {cursor});
    const tool = catalog.tools.find(t => t.name === 'audio-download');
    if (tool) {
      const confirm = tool.inputSchema?.properties?.confirm;
      canCheck = confirm?.type === 'boolean' && confirm.default === false;
      break;
    }
    cursor = catalog.nextCursor;
    if (!cursor) break;
  }

  async function call(name, args) {
    const result = await rpc('tools/call', {name, arguments: args});
    const data = result.structuredContent ??
      JSON.parse(result.content?.find(c => c.type === 'text')?.text ?? '{}');
    if (result.isError && !data.reason) throw new Error('Verktygsfel');
    return data;
  }

  return {
    canCheck,
    async list(cursor) {
      const data = await call('library-list', {limit: 20, cursor});
      const items = data.items ?? data.clips;
      if (!Array.isArray(items)) throw new Error('Okänt biblioteksformat');
      const songs = items.filter(item => typeof item?.id === 'string').map(item => ({
        id: item.id, title: String(item.title || 'Namnlös låt').slice(0,160),
      }));
      return {songs, next: data.next_cursor || undefined};
    },
    async check(id) {
      if (!canCheck) throw new Error('Kontroll saknas');
      // Kontrollera en vald låt. Hämta aldrig filen eller godkänn en kredit.
      const data = await call('audio-download', {id, format: 'mp3', confirm: false});
      if (data.status === 'requires_credit') return 'Kräver en nedladdningskredit';
      if (data.reason === 'quota_exhausted') return 'Kvoten är slut';
      if (data.reason === 'plan_required') return 'Kräver annan plan';
      if (data.reason === 'no_permission') return 'Åtkomst saknas';
      if (data.status === 'processing') return 'Bearbetas av Suno';
      if (!data.error && typeof data.url === 'string' && data.url.startsWith('https://')) {
        return 'MP3 tillgänglig';
      }
      return 'Kunde inte avgöra behörigheten';
    },
  };
}
