// Läs endast lokal konfiguration som standard. Skriv aldrig ut token eller fjärradresser.
import {spawnSync} from 'node:child_process';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function check(label, ok) {
  console.log(ok ? 'OK' : 'FEL', label);
  if (!ok) process.exitCode = 1;
}
function run(tool, ...args) {
  const result = spawnSync(tool, args, {cwd:root, encoding:'utf8', timeout:15000, env:{
    ...process.env, GIT_TERMINAL_PROMPT:'0', GH_PROMPT_DISABLED:'1',
  }});
  return result.status === 0 ? result.stdout.trim() : null;
}

check('Node.js 24 (' + process.version + ')', process.versions.node.split('.')[0] === '24');
const head = run('git','rev-parse','--short','HEAD');
check('Git och arbetskopia ' + (head ?? ''), !!head);
for (const path of ['AGENTS.md','docs/agents/domain.md','docs/agents/issue-tracker.md',
                    'docs/agents/triage-labels.md','docs/agents/cloud-environment.md']) {
  check(path, existsSync(root + path));
}
for (const name of ['lumelo-issue','to-spec','to-tickets','triage','grilling','domain-modeling',
                    'codebase-design','tdd','diagnosing-bugs','code-review','pr']) {
  const file = root + '.agents/skills/' + name + '/SKILL.md';
  check(name, existsSync(file) && readFileSync(file,'utf8').split(/\r?\n/).includes('name: ' + name));
}
const gh = run('gh','--version');
console.log(gh?.split('\n')[0] ?? 'gh saknas. Använd GitHub-integrationen om den är tillgänglig.');
if (process.argv.includes('--github')) {
  const repo = 'Visegue/lumelo';
  check('Läs main via Git', !!run('git','ls-remote','--exit-code','https://github.com/'+repo+'.git','refs/heads/main'));
  check('Läs ärende 4 via gh', run('gh','issue','view','4','--repo',repo,'--json','number','--jq','.number') === '4');
  const permission = run('gh','repo','view',repo,'--json','viewerPermission','--jq','.viewerPermission');
  check('Rapporterad skrivroll via gh (ingen provpush)', ['ADMIN','MAINTAIN','WRITE'].includes(permission));
}
