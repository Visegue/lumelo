// Behåll en fristående lokal HTML-fil. Publicera bara de fyra webbresurserna.
import { readFile, mkdir, writeFile, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const source = await readFile('index.html', 'utf8');
await mkdir('dist', { recursive: true });
const old = await readdir('dist');
if (old.some(name => !/^(index\.html|style\.[a-f0-9]{16}\.css|(analysis|lumelo)\.[a-f0-9]{16}\.js)$/.test(name))) {
  throw new Error('Oväntad fil i dist. Kontrollera innehållet före publicering.');
}
async function asset(name, ext, contents) {
  const hash = createHash('sha256').update(contents).digest('hex').slice(0, 16);
  const filename = name + '.' + hash + '.' + ext;
  await writeFile('dist/' + filename, contents);
  return filename;
}

function block(open, close) {
  const start = source.indexOf(open);
  const end = source.indexOf(close, start + open.length);
  if (start < 0 || end < 0 || start !== source.lastIndexOf(open)) {
    throw new Error('Förväntade ett block med ' + open);
  }
  return source.slice(start + open.length, end);
}
const styles = block('<style>', '</style>');
const analysis = block('<script id="analysis">', '</script>');
const app = block('<script>', '</script>');
const player = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'feat/suno';
const extra = name => readFile(new URL('../suno/player.'+name,import.meta.url),'utf8');
const css = await asset('style', 'css', player ? styles + await extra('css') : styles);
const worker = await asset('analysis', 'js', analysis);
const main = await asset('lumelo', 'js', player ? app + '\n' + await extra('js') : app);
const html = source
  .replace('<head>',player ? '<head>' : `<head>\n<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; frame-src 'none'">`)
  .replace('<style>' + styles + '</style>', '<link rel="stylesheet" href="/' + css + '">')
  .replace('<script id="analysis">' + analysis + '</script>', '<script id="analysis" src="/' + worker + '"></script>')
  .replace('<script>' + app + '</script>', '<script src="/' + main + '"></script>');
await writeFile('dist/index.html', html);
for (const name of old) {
  if (!['index.html', css, worker, main].includes(name)) await unlink('dist/' + name);
}
