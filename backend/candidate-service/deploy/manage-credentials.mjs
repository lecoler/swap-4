import { randomBytes, randomUUID } from 'node:crypto';
import { open, readFile, rename, unlink, realpath, stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { hosts, run, ssh, scp } from './deploy-service.mjs';

const directory=fileURLToPath(new URL('./',import.meta.url));
const root=path.resolve(directory,'../../..');
const envPath=path.join(root,'backend/.env');
const pendingPath=path.join(root,'backend/.env.credentials-rotation');
const adminUser='muskswap_admin';

export function updateEnvironment(text,credentials){
  const before=parseEnv(text);
  const changes={CANDIDATE_MYSQL_PASSWORD:credentials.mysqlPassword,CANDIDATE_REDIS_PASSWORD:credentials.redisPassword,
    CANDIDATE_MYSQL_ADMIN_USER:adminUser,CANDIDATE_MYSQL_ADMIN_PASSWORD:credentials.adminPassword};
  for(const [name,key] of [['CANDIDATE_MYSQL_URL','mysqlPassword'],['CANDIDATE_REDIS_URL','redisPassword']]){
    if(!before[name])continue;
    let url;try{url=new URL(before[name]);}catch{throw Error('LOCAL_STORAGE_URL_INVALID');}
    if(url.username!=='candidate')throw Error('LOCAL_STORAGE_USER_MISMATCH');
    url.password=credentials[key];changes[name]=url.href;
  }
  const newline=text.includes('\r\n')?'\r\n':'\n';
  for(const [name,value] of Object.entries(changes)){
    if(typeof value!=='string'||!value||/[\r\n"\\]/.test(value))throw Error('NEW_ENV_VALUE_INVALID');
    const pattern=new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[^\\r\\n]*`,'gm');
    const matches=[...text.matchAll(pattern)];
    if(matches.length>1||/[\r\n]/.test(before[name]??''))throw Error('ENV_DUPLICATE_OR_MULTILINE_CREDENTIAL');
    const assignment=`${name}="${value}"`;
    text=matches.length?text.replace(pattern,()=>assignment):text+(text.endsWith('\n')?'':newline)+assignment+newline;
  }
  const after=parseEnv(text);
  for(const [name,value] of Object.entries({...before,...changes}))if(after[name]!==value)throw Error('ENV_PRESERVATION_FAILED');
  return text;
}

async function exists(file){try{await stat(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw Error('PRIVATE_FILE_STAT_FAILED');}}

async function privateWrite(file,text){
  // Create empty, remove inherited Windows access, then write secrets.
  const fd=await open(file,'wx',0o600);
  try{
    if(process.platform==='win32'){
      const identity=await run('whoami',['/user','/fo','csv','/nh']);
      const sid=identity.match(/S-1-5-21-[0-9-]+/)?.[0];
      if(!sid)throw Error('LOCAL_USER_SID_MISSING');
      await run('icacls',[file,'/inheritance:r','/grant:r',`*${sid}:(F)`,'*S-1-5-18:(F)','*S-1-5-32-544:(F)']);
    }
    await fd.writeFile(text,'utf8');await fd.sync();
  }finally{await fd.close();}
}

export async function main(args=process.argv.slice(2)){
  const mode=args[0]??'--preview';
  if(args.length>1||!['--preview','--apply','--resume','--verify','--check-admin','--grant-admin-app','--check-admin-app'].includes(mode))throw Error('INVALID_CREDENTIAL_MAINTENANCE_MODE');
  if(mode==='--check-admin')return checkAdmin();
  if(mode==='--grant-admin-app'||mode==='--check-admin-app')return adminApp(mode==='--grant-admin-app');
  console.log('MySQL/Redis 应用密码轮换；muskswap_admin 为本机及指定应用内网 TLS 全权限管理账号；不发布应用代码。');
  if(mode==='--preview')return;
  let data;
  if(mode==='--resume'||mode==='--verify'){
    data=JSON.parse(await readFile(pendingPath,'utf8'));data.resume=true;
  }else{
    if(await exists(pendingPath))throw Error('PENDING_ROTATION_EXISTS_USE_RESUME');
    const values=parseEnv(await readFile(envPath,'utf8'));
    for(const name of ['CANDIDATE_MYSQL_PASSWORD','CANDIDATE_REDIS_PASSWORD'])
      if(!values[name]||values[name].length<20)throw Error('LOCAL_STORAGE_PASSWORD_MISSING');
    data={mysqlPassword:randomBytes(48).toString('base64url'),redisPassword:randomBytes(48).toString('base64url'),
      adminPassword:randomBytes(48).toString('base64url'),oldMysqlPassword:values.CANDIDATE_MYSQL_PASSWORD,
      oldRedisPassword:values.CANDIDATE_REDIS_PASSWORD,resume:false};
    updateEnvironment(await readFile(envPath,'utf8'),data);
    await privateWrite(pendingPath,JSON.stringify(data));
  }
  const stage='/root/muskswap-credential-'+randomUUID();
  const uploaded=[];
  const operation=async(host,action)=>{
    // Remote helper emits fixed codes only. Never surface arbitrary SSH/Python diagnostics.
    const out=await ssh(host,`python3 '${stage}/manage-credentials.py' '${action}' 2>&1 || true`,{input:JSON.stringify(data),timeout:90000});
    if(out.trim()!==action.toUpperCase().replaceAll('-','_')+'_OK')
      throw Error(/^[A-Z_]{5,80}$/.test(out.trim())?out.trim():'CREDENTIAL_STEP_FAILED_'+action.toUpperCase().replaceAll('-','_'));
  };
  try{
    for(const host of ['data','app']){
      await ssh(host,`install -d -m 700 '${stage}'`);uploaded.push(host);
      await scp(['manage-credentials.py','provision-data.py'].map(f=>path.join(directory,f)),`${hosts[host]}:${stage}/`);
    }
    await operation('data','preflight-data');await operation('app','preflight-app');
    if(mode!=='--verify'){
    console.log('账号、现有凭据及应用配置核验通过。开始短暂维护。');
    const start=Date.now();
    await ssh('app','systemctl stop muskswap-candidate',{timeout:90000});
    await operation('data','apply-data');
    await operation('app','apply-app');
    await ssh('app','systemctl start muskswap-candidate');
    console.log(`密码和运行配置已切换，服务已启动；切换阶段 ${Date.now()-start} ms。`);
    // Commit local settings before longer validation, preserving unrelated concurrent edits.
    const original=await readFile(envPath,'utf8');
    const temporary=envPath+'.credential-write-'+randomUUID();
    await privateWrite(temporary,updateEnvironment(original,data));
    await rename(temporary,envPath);
    console.log('backend/.env 已同步并收紧文件权限；新密码未输出。');
    }else{
      const local=parseEnv(await readFile(envPath,'utf8'));
      if(local.CANDIDATE_MYSQL_PASSWORD!==data.mysqlPassword||local.CANDIDATE_REDIS_PASSWORD!==data.redisPassword
        ||local.CANDIDATE_MYSQL_ADMIN_PASSWORD!==data.adminPassword)throw Error('LOCAL_ROTATED_PASSWORD_MISMATCH');
    }
    await operation('data','verify-data');
    console.log('MySQL 管理员建库/建表/增删改查、权限边界、新密码和旧密码拒绝检查通过。Redis 新密码、旧密码拒绝及键范围检查通过。');
    await ssh('app','cd /opt/muskswap-candidate/current && /opt/muskswap-runtime/node/bin/node dist/verify-service.mjs',
      {visible:true,timeout:110000});
    await unlink(pendingPath);
    console.log('CREDENTIAL_ROTATION_VERIFIED；管理密码见本机 backend/.env 的 CANDIDATE_MYSQL_ADMIN_PASSWORD。');
  }finally{
    for(const host of uploaded){
      // Exact task-owned staging paths only; never remove a release or private config directory.
      if(!/^\/root\/muskswap-credential-[0-9a-f-]{36}$/.test(stage))throw Error('STAGING_PATH_INVALID');
      try{await ssh(host,`rm -f '${stage}/manage-credentials.py' '${stage}/provision-data.py'; rm -rf '${stage}/__pycache__'; rmdir '${stage}'`);}
      catch{console.error('PUBLIC_MAINTENANCE_STAGING_CLEANUP_FAILED');}
    }
  }
}

async function checkAdmin(){
  const values=parseEnv(await readFile(envPath,'utf8'));
  if(values.CANDIDATE_MYSQL_ADMIN_USER!==adminUser||!values.CANDIDATE_MYSQL_ADMIN_PASSWORD)throw Error('LOCAL_ADMIN_CONFIG_MISSING');
  const stage='/root/muskswap-credential-'+randomUUID();
  await ssh('data',`install -d -m 700 '${stage}'`);
  try{
    await scp(['manage-credentials.py','provision-data.py'].map(f=>path.join(directory,f)),`${hosts.data}:${stage}/`);
    const output=await ssh('data',`python3 '${stage}/manage-credentials.py' check-admin 2>&1 || true`,
      {input:JSON.stringify({adminPassword:values.CANDIDATE_MYSQL_ADMIN_PASSWORD})});
    let passed=false;
    for(const line of output.trim().split('\n')){
      if(line==='CHECK_ADMIN_OK'){passed=true;continue;}
      if(/^[A-Z_]{5,80}$/.test(line))throw Error(line);
      let result;try{result=JSON.parse(line);}catch{throw Error('ADMIN_CHECK_UNCLASSIFIED_OUTPUT');}
      if(result.check!=='admin-login'||!['VERIFY_CA','REQUIRED','DISABLED'].includes(result.tlsMode)
        ||typeof result.success!=='boolean'||!(result.mysqlError===null||Number.isInteger(result.mysqlError)))
        throw Error('ADMIN_CHECK_UNCLASSIFIED_OUTPUT');
      console.log(JSON.stringify({check:'admin-login',tlsMode:result.tlsMode,success:result.success,mysqlError:result.mysqlError}));
    }
    if(!passed)throw Error('ADMIN_CHECK_FAILED');
    console.log('LOCAL_ADMIN_PASSWORD_AND_SERVER_AUTH_OK');
  }finally{
    await ssh('data',`rm -f '${stage}/manage-credentials.py' '${stage}/provision-data.py'; rm -rf '${stage}/__pycache__'; rmdir '${stage}'`);
  }
}

async function adminApp(apply){
  if(await exists(pendingPath))throw Error('PENDING_ROTATION_EXISTS_USE_RESUME');
  const values=parseEnv(await readFile(envPath,'utf8'));
  if(values.CANDIDATE_MYSQL_ADMIN_USER!==adminUser||!values.CANDIDATE_MYSQL_ADMIN_PASSWORD)throw Error('LOCAL_ADMIN_CONFIG_MISSING');
  const input=JSON.stringify({adminPassword:values.CANDIDATE_MYSQL_ADMIN_PASSWORD});
  const stage='/root/muskswap-credential-'+randomUUID(),uploaded=[];
  try{
    if(apply){
      await ssh('data',`install -d -m 700 '${stage}'`);uploaded.push('data');
      await scp(['manage-credentials.py','provision-data.py'].map(f=>path.join(directory,f)),`${hosts.data}:${stage}/`);
      const output=await ssh('data',`python3 '${stage}/manage-credentials.py' grant-admin-app 2>&1 || true`,{input});
      if(output.trim()!=='GRANT_ADMIN_APP_OK')throw Error(/^[A-Z_]{5,80}$/.test(output.trim())?output.trim():'ADMIN_APP_GRANT_FAILED');
      console.log('MYSQL_ADMIN_APP_HOST_GRANTED_WITH_ORIGINAL_PASSWORD_AND_TLS');
    }
    await ssh('app',`install -d -m 700 '${stage}'`);uploaded.push('app');
    await scp([path.join(directory,'check-admin-app.mjs')],`${hosts.app}:${stage}/`);
    const output=await ssh('app',`/opt/muskswap-runtime/node/bin/node '${stage}/check-admin-app.mjs' 2>&1 || true`,{input});
    const lines=output.trim().split('\n');
    for(const line of lines){
      if(!/^ADMIN_APP_[A-Z_]{2,80}_OK$/.test(line))throw Error(/^[A-Z_]{5,100}$/.test(line)?line:'ADMIN_APP_CHECK_FAILED');
      console.log(line);
    }
    if(!lines.includes('ADMIN_APP_VERIFICATION_OK'))throw Error('ADMIN_APP_CHECK_FAILED');
  }finally{
    for(const host of uploaded)
      await ssh(host,`rm -f '${stage}/manage-credentials.py' '${stage}/provision-data.py' '${stage}/check-admin-app.mjs'; rm -rf '${stage}/__pycache__'; rmdir '${stage}'`);
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(await realpath(process.argv[1])).href){
  main().catch(error=>{
    const code=String(error.message);
    console.error(/^[A-Z_]{5,100}$/.test(code)?code:'CREDENTIAL_MAINTENANCE_FAILED');
    if(process.argv.some(arg=>['--apply','--resume','--verify'].includes(arg)))
      console.error('若已开始切换，请使用 --resume 继续；保留私密恢复文件，不输出配置或原始错误。');
    process.exitCode=1;
  });
}
