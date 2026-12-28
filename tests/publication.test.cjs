const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');

const root=path.join(__dirname,'..');
const config=require('../vercel.json');

test('bygget publicerar bara appens filer och skyddar lokal konfiguration',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lumelo-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.join(root,'index.html'),path.join(dir,'index.html'));
  fs.writeFileSync(path.join(dir,'.env.local'),'test');
  const build=(stage='production',branch='feat/suno')=>execFileSync(process.execPath,[path.join(root,'scripts/build.mjs')],{cwd:dir,stdio:'pipe',env:{...process.env,VERCEL_ENV:stage,VERCEL_GIT_COMMIT_REF:branch}});
  build();
  build();
  const output=path.join(dir,config.outputDirectory);
  const html=fs.readFileSync(path.join(output,'index.html'),'utf8');
  assert.match(html,/connect-src 'none'; frame-src 'none'/);
  assert.doesNotMatch(html,/<style[ >]|<script(?![^>]* src=)|\son\w+=|\sstyle=/i);
  const assets=[...html.matchAll(/(?:src|href)="\/([\w.]+)"/g)].map(m=>m[1]);
  assert.equal(assets.length,3);
  assert.deepEqual(fs.readdirSync(output).sort(),[...assets,'index.html'].sort());
  for(const name of assets.filter(s=>s.endsWith('.js'))){
    const code=fs.readFileSync(path.join(output,name),'utf8');
    new vm.Script(code);
    assert.doesNotMatch(code,/\.innerHTML\s*=|\beval\(|\bfetch\(/);
  }
  build('preview','feat/annan');
  assert.equal(fs.readFileSync(path.join(output,'index.html'),'utf8'),html);
  build('preview');
  const preview=fs.readFileSync(path.join(output,'index.html'),'utf8');
  assert.doesNotMatch(preview,/connect-src 'none'/);
  const player=fs.readFileSync(path.join(output,preview.match(/src="\/(lumelo\.\w+\.js)"/)[1]),'utf8');
  new vm.Script(player);
  assert.match(player,/\/api\/suno/);
  assert.match(player,/Koppla från Suno/);
  assert.deepEqual([...player.matchAll(/fetch\('([^']+)'/g)].map(m=>m[1]),["/api/suno?action=logout"]);
  assert.doesNotMatch(player,/suno\.com|Anslut till Suno|allow-player|allow-report|allow-profile/);
  assert.doesNotMatch(player,/audio-download|\.blob\(\)|\/stream\b/);
  assert.doesNotMatch(player,/\.innerHTML\s*=|\beval\(|SUNO_PREVIEW/);
  fs.writeFileSync(path.join(output,'private.wav'),'test');
  assert.throws(build,/Oväntad fil/);
});

test('Vercel blockerar externa skript, nätverksanrop och inramning',()=>{
  const {source,headers}=config.headers.find(entry=>entry.source==='/((?!api/suno$).*)');
  const applies=new RegExp('^'+source+'$');
  for(const path of ['/','/index.html','/app.js','/api/sunother']) assert.match(path,applies);
  assert.doesNotMatch('/api/suno',applies);
  const policy=headers.find(h=>h.key==='Content-Security-Policy').value.split('; ');
  for(const rule of ["default-src 'none'","connect-src 'self'","frame-src 'none'","frame-ancestors 'none'",
                     "worker-src 'self'","script-src 'self'","style-src 'self'"]){
    assert.ok(policy.includes(rule),rule);
  }
});
