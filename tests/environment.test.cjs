const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtempSync, rmSync, mkdirSync, cpSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');

test('miljökontroll utan externa tjänster', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'lumelo-'));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  const env = {...process.env, GIT_ALLOW_PROTOCOL:'file', GIT_CONFIG_GLOBAL:'/dev/null',
    GIT_CONFIG_NOSYSTEM:'1', PATH:cwd + ':' + process.env.PATH};
  const git = (...args) => execFileSync('git', args, {cwd, env, encoding:'utf8'}).trim();
  const verify = (flag, status, pattern) => {
    const result = spawnSync(process.execPath, ['scripts/verify-environment.mjs', ...flag],
      {cwd, env, encoding:'utf8'});
    assert.equal(result.status, status, result.stdout + result.stderr);
    assert.match(result.stdout, pattern);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_ERROR/);
  };
  mkdirSync(join(cwd,'scripts'));
  cpSync(join(__dirname,'../scripts/verify-environment.mjs'), join(cwd,'scripts/verify-environment.mjs'));
  mkdirSync(join(cwd,'docs/agents'), {recursive:true});
  writeFileSync(join(cwd,'AGENTS.md'), '');
  for (const doc of ['domain','issue-tracker','triage-labels','cloud-environment']) {
    writeFileSync(join(cwd,'docs/agents',doc + '.md'), '');
  }
  for (const name of ['lumelo-issue','to-spec','to-tickets','triage','grilling','domain-modeling',
                      'codebase-design','tdd','diagnosing-bugs','code-review','pr']) {
    const dir = join(cwd,'.agents/skills',name);
    mkdirSync(dir, {recursive:true});
    writeFileSync(join(dir,'SKILL.md'), `---\nname: ${name}\n---\n`);
  }
  writeFileSync(join(cwd,'gh'), '#!/bin/sh\necho PRIVATE_ERROR >&2\nexit 1\n', {mode:0o755});
  git('init','-b','main');
  const commit = () => git('-c','user.name=Test','-c','user.email=test@example.invalid',
    'commit','--allow-empty','-m','test');
  commit();
  verify([], 0, /gh saknas/);
  verify(['--main'], 1, /Okänd bas/);
  git('config','url.file://' + cwd + '.insteadOf','https://github.com/Visegue/lumelo.git');
  verify(['--main'], 0, /Aktuell bas/);
  const old = git('rev-parse','HEAD');
  commit();
  git('switch','-q','-c','task',old);
  writeFileSync(join(cwd,'local'), 'opublicerat');
  const before = git('status','--porcelain');
  verify(['--main'], 1, /Inaktuell bas/);
  assert.equal(git('status','--porcelain'), before);
  assert.equal(git('rev-parse','HEAD'), old);
  git('merge','--ff-only','main');
  commit();
  verify(['--main'], 0, /Aktuell bas/);
  verify(['--github'], 1, /Okänd skrivroll/);
  rmSync(join(cwd,'.agents/skills/pr/SKILL.md'));
  verify([], 1, /FEL Skill på disk pr/);
});
