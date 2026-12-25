import {execFileSync} from 'node:child_process';
import {nonce, register} from './oauth.mjs';

const branch = 'feat/suno';
const name = 'SUNO_PREVIEW_CONFIG';

function api(path, body) {
  const args = ['api',path,'--scope','visegue'];
  if (process.env.LUMELO_VERCEL_CONFIG) args.unshift('--global-config',process.env.LUMELO_VERCEL_CONFIG);
  if (body) args.push('-X','POST','--input','-','-H','Content-Type: application/json');
  const output = execFileSync('vercel',args,{input:JSON.stringify(body),stdio:'pipe'});
  const data = JSON.parse(output);
  if (data.error || data.failed?.length) throw new Error();
  return data;
}

export async function setup(host, sha, request = api, enroll = register, mode = 'standard') {
  if (!['standard','--api-test','--profile-test','--player'].includes(mode)) throw new Error();
  if (!/^lumelo-git-feat-suno-[a-z0-9-]+\.vercel\.app$/.test(host)) throw new Error();
  const deployment = request('/v13/deployments/'+host);
  if (deployment.name !== 'lumelo' || deployment.readyState !== 'READY' ||
      ![null,'preview'].includes(deployment.target) ||
      deployment.meta?.githubCommitRef !== branch || deployment.meta.githubCommitSha !== sha ||
      deployment.meta.githubCommitOrg?.toLowerCase() !== 'visegue' ||
      deployment.meta.githubCommitRepo?.toLowerCase() !== 'lumelo' ||
      !deployment.alias?.includes(host)) throw new Error();
  const project = '/v10/projects/'+encodeURIComponent(deployment.projectId)+'/env';
  const profile = mode === '--profile-test';
  const sync = mode === '--player';
  const clientId = await enroll(undefined,'https://'+host+'/api/suno',{api:mode!=='standard',profile,...(sync ? {player:true,sync:true} : {})});
  if (mode!=='standard') {
    const key = sync ? 'SUNO_PREVIEW_PLAYER_CLIENT_ID' : profile ? 'SUNO_PREVIEW_PROFILE_CLIENT_ID' : 'SUNO_PREVIEW_API_CLIENT_ID';
    request(project,{key,type:'sensitive',target:['preview'],
      gitBranch:branch,value:clientId});
    return;
  }
  request(project,{key:name,type:'sensitive',target:['preview'],gitBranch:branch,
    value:JSON.stringify({host,clientId,key:nonce()})});
}

if (import.meta.main) {
  try {
    const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
    if (git('branch','--show-current') !== branch) throw new Error();
    await setup(process.argv[2],git('rev-parse','HEAD'),api,register,process.argv[3]);
    console.log('Suno är konfigurerat. Bygg om förhandsvisningen av feat/suno.');
  } catch {
    console.error('Kontrollera Vercel-inloggning, grendomän, commit och eventuell befintlig SUNO_PREVIEW_CONFIG.');
    process.exitCode = 1;
  }
}
