import {pipeline} from 'node:stream/promises';

const hosts = new Set(['cdn1.suno.ai','cdn2.suno.ai','cdn1.suno.com','cdn2.suno.com']);
const maxBytes = 32 * 1024 * 1024;

// Bara länken från audio-download får användas. Skicka aldrig Sunos token till CDN.
export async function streamMp3(value,res) {
  if (!URL.canParse(value)) return 'MP3-URL';
  const url = new URL(value);
  if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.port ||
      url.username || url.password || url.hash) return 'MP3-HOST';
  let response;
  try {
    response = await fetch(url.href,{redirect:'error',signal:AbortSignal.timeout(45000)});
  } catch { return 'MP3-TRANSPORT'; }
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const length = Number(response.headers.get('content-length'));
  async function reject(code) {
    await response.body?.cancel();
    return 'MP3-'+code;
  }
  if (response.status !== 200 || !response.body) return reject('HTTP-'+response.status);
  if (!['audio/mpeg','audio/mp3','application/octet-stream'].includes(type)) return reject('TYPE');
  if (length > maxBytes) return reject('SIZE');

  const reader = response.body.getReader();
  let first = Buffer.alloc(0);
  try {
    while (first.length < 3) {
      const {done,value} = await reader.read();
      if (done) return 'MP3-EMPTY';
      first = Buffer.concat([first,value]);
    }
    const frame = first[0] === 255 && (first[1] & 0xe6) === 0xe2;
    if (!frame && first.toString('latin1',0,3) !== 'ID3') return 'MP3-FORMAT';
    res.statusCode = 200;
    res.setHeader('Content-Type','audio/mpeg');
    // Strömma även stora filer och kontrollera storleken när Content-Length saknas.
    await pipeline(async function* () {
      let size = first.length;
      if (size > maxBytes) throw new Error('MP3-SIZE');
      yield first;
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) throw new Error('MP3-SIZE');
        yield value;
      }
      if (length && !response.headers.has('content-encoding') && size !== length) throw new Error('MP3-LENGTH');
    },res);
  } catch {
    if (res.headersSent || res.destroyed) res.destroy();
    else return 'MP3-TRANSPORT';
  } finally {
    await reader.cancel().catch(()=>{});
  }
}
