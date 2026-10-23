import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, copyFile, readFile, realpath } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { validateKeys } from '../../graph/key-config.mjs';
import { candidateRpcUrls } from '../rpc-config.mjs';

const directory = fileURLToPath(new URL('../', import.meta.url));
const root = path.resolve(directory, '../..');
const hosts = { app: 'root@119.8.120.179', data: 'root@119.8.61.95' };
const pem = 'C:/Users/WINDOWS/Downloads/mi/muskKey.pem';
const options = ['-F', process.platform === 'win32' ? 'NUL' : '/dev/null', '-i', pem, '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none',
  '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${path.join(directory, 'deploy/known_hosts')}`, '-o', 'ConnectTimeout=10'];
const publicFiles = ['package.json', 'package-lock.json', 'schema.sql', 'dist/server.mjs', 'dist/compute-worker.mjs', 'dist/verify-service.mjs', 'dist/subgraphs.conf', 'dist/quote-probe.json',
  ...['prepare-data.sh', 'prepare-app.sh', 'activate-app.sh', 'provision-data.py', 'provision-app.py', 'candidate.service', 'mysql.service', 'mysql.cnf',
    'redis.service', 'prepare-redis.sh', 'redis-stable.list', 'redis-stable.pref', 'data-firewall.service', 'data-firewall.sh', 'launch.mjs'].map((f) => `deploy/${f}`)];

export function deploymentConfig(env) {
  const missing = ['CANDIDATE_MYSQL_PASSWORD', 'CANDIDATE_REDIS_PASSWORD', 'GRAPH_API_KEYS', 'CANDIDATE_RPC_56'].filter((k) => !env[k]);
  if (missing.length) throw Error(`缺少配置变量：${missing.join('、')}`);
  for (const name of ['CANDIDATE_MYSQL_PASSWORD', 'CANDIDATE_REDIS_PASSWORD'])
    if (env[name].length < 20 || env[name].length > 256 || /[\x00-\x1f]/.test(env[name])) throw Error(`${name} 需为 20～256 个不含控制字符的字符。`);
  let keys;try { keys = validateKeys(env.GRAPH_API_KEYS.split(',').map((v) => v.trim())); } catch { throw Error('GRAPH_API_KEYS 格式错误。'); }
  /** @type {Record<string,string>} */
  const app = { CANDIDATE_MYSQL_URL: `mysql://candidate:${encodeURIComponent(env.CANDIDATE_MYSQL_PASSWORD)}@192.168.0.234:3306/muskswap_candidates`,
    CANDIDATE_REDIS_URL: `redis://candidate:${encodeURIComponent(env.CANDIDATE_REDIS_PASSWORD)}@192.168.0.234:6379/0`,
    CANDIDATE_MYSQL_CA: '/etc/muskswap-candidate/mysql-ca.pem', GRAPH_API_KEYS: keys.join(',') };
  for (const name of ['CANDIDATE_UNISWAP_API_KEY', 'CANDIDATE_DEXPAPRIKA_API_KEY']) if (env[name]) {
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(env[name])) throw Error(`${name} 格式错误。`);
    app[name] = env[name];
  }
  for (const chain of [1, 56, 8453, 42161, 4663, 196]) {
    const name = `CANDIDATE_RPC_${chain}`;if (!env[name]) continue;
    app[name] = candidateRpcUrls(env[name], name).join(',');
  }
  return { data: { mysqlPassword: env.CANDIDATE_MYSQL_PASSWORD, redisPassword: env.CANDIDATE_REDIS_PASSWORD }, app };
}
function run(command, args, { cwd = root, input, visible = false, timeout = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill(), timeout);let output = '';
    child.stdout.on('data', (chunk) => { if (visible)process.stdout.write(chunk);else if (output.length < 65536)output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { if (visible)process.stderr.write(chunk); });
    child.stdin.on('error', () => {});
    child.on('error', () => { clearTimeout(timer);reject(Error(`部署步骤无法启动：${command}`)); });
    child.on('close', (code) => { clearTimeout(timer);code === 0 ? resolve(output) : reject(Error(`部署步骤失败：${command}，退出码 ${code}；未展示私密配置或原始错误。`)); });
    child.stdin.end(input);
  });
}
const ssh = (host, command, optionsExtra = {}) => run('ssh', [...options, '-p', '22', hosts[host], command], optionsExtra);
const scp = (files, destination) => run('scp', [...options, '-P', '22', ...files, destination]);
// Credential maintenance reuses the pinned hosts and secret-safe stdin transport.
export { run, ssh, scp, hosts };

export async function main(args = process.argv.slice(2)) {
  const mode = args[0] ?? '--preview';if (args.length > 1 || !['--preview', '--package', '--check-config', '--apply', '--apply-app', '--apply-code', '--sync-uniswap-key', '--sync-dexpaprika-key'].includes(mode)) throw Error('不支持的部署参数');
  console.log('目标：新应用 119.8.120.179；MySQL 8.0.37/Redis 119.8.61.95，经内网连接。');
  console.log('不广播链上交易，不切换前端，不修改旧服务器。');
  if (mode === '--preview') return;
  if (mode === '--sync-uniswap-key' || mode === '--sync-dexpaprika-key') {
    const provider = mode === '--sync-uniswap-key' ? 'uniswap' : 'dexpaprika';
    const name = `CANDIDATE_${provider.toUpperCase()}_API_KEY`;
    let values;
    try { values = parseEnv(await readFile(path.join(root, 'backend/.env'), 'utf8')); } catch { throw Error('无法由程序加载 backend/.env；不展示文件内容。'); }
    const key = values[name];
    if (!key || !/^[A-Za-z0-9_-]{16,256}$/.test(key)) throw Error(`缺少有效的 ${name}。`);
    const stage = '/root/muskswap-candidate-service-' + randomUUID();
    await ssh('app', `install -d -m 700 '${stage}'`);
    await scp([path.join(directory, 'deploy/provision-app.py')], `${hosts.app}:${stage}/provision-app.py`);
    await ssh('app', `python3 '${stage}/provision-app.py' --merge-${provider}`, { input: JSON.stringify({ [name]: key }) });
    console.log(`${provider} 认证项已同步，服务器其他配置保留；下次应用启动生效。`);
    return;
  }
  if (mode === '--apply-code')
    await ssh('app', 'test -s /etc/muskswap-candidate/runtime.json && test -s /etc/muskswap-candidate/mysql-ca.pem');
  let config;
  if (mode === '--check-config' || mode === '--apply' || mode === '--apply-app') {
    let values;
    try { values = parseEnv(await readFile(path.join(root, 'backend/.env'), 'utf8')); } catch { throw Error('无法由程序加载 backend/.env；不展示文件内容。'); }
    config = deploymentConfig(values);
    console.log('部署变量校验通过；值不展示。');
    if (mode === '--check-config') return;
  }
  const stage = '/root/muskswap-candidate-service-' + randomUUID();
  const local = path.join(root, '.tmp/candidate-deployment', path.basename(stage));
  await mkdir(path.join(local, 'dist'), { recursive: true });await mkdir(path.join(local, 'deploy'), { recursive: true });
  await run(process.execPath, ['build.mjs'], { cwd: directory, visible: true });
  for (const name of publicFiles) await copyFile(path.join(directory, name), path.join(local, name));
  await copyFile(path.join(root, 'backend/scripts/bootstrap.sh'), path.join(local, 'deploy/bootstrap-runtime.sh'));
  const archive = path.join(local, 'payload.tar');
  await run('tar', ['-cf', archive, '-C', local, ...publicFiles, 'deploy/bootstrap-runtime.sh']);
  console.log('部署包已生成（仅公开配置和构建文件，不含 .env/私钥）。');
  console.log(`部署包路径：${archive}`);
  if (mode === '--package') return;
  for (const host of mode === '--apply' ? ['data', 'app'] : ['app']) {
    console.log(`准备 ${host} 主机…`);
    await ssh(host, `install -d -m 700 '${stage}'`);
    await scp([archive], `${hosts[host]}:${stage}/payload.tar`);
    await ssh(host, `tar -xf '${stage}/payload.tar' -C '${stage}' && sed -i 's/\r$//' '${stage}'/deploy/*.sh '${stage}'/deploy/*.service '${stage}'/deploy/*.py '${stage}'/deploy/*.cnf`);
  }
  if (mode === '--apply') {
    console.log('安装数据库软件及内网访问规则…');
    await ssh('data', `bash '${stage}/deploy/prepare-data.sh' '${stage}'`, { visible: true });
    await ssh('data', `python3 '${stage}/deploy/provision-data.py'`, { input: JSON.stringify(config.data) });
    console.log('数据库凭据和表结构已配置。');
  }
  await ssh('app', `bash '${stage}/deploy/prepare-app.sh' '${stage}'`, { visible: true });
  if (mode === '--apply') {
    await scp([`${hosts.data}:/var/lib/muskswap-mysql/ca.pem`], path.join(local, 'mysql-ca.pem'));
    await scp([path.join(local, 'mysql-ca.pem')], `${hosts.app}:${stage}/mysql-ca.pem`);
    await ssh('app', `install -o root -g muskcandidate -m 640 '${stage}/mysql-ca.pem' /etc/muskswap-candidate/mysql-ca.pem`);
  }
  if (mode !== '--apply-code')
    await ssh('app', `python3 '${stage}/deploy/provision-app.py'`, { input: JSON.stringify(config.app) });
  await ssh('app', `bash '${stage}/deploy/activate-app.sh' '${stage}'`, { visible: true });
  await ssh('app', 'cd /opt/muskswap-candidate/current && /opt/muskswap-runtime/node/bin/node dist/verify-service.mjs', { visible: true, timeout: 100000 });
  console.log('候选应用已部署并完成服务端检查；前端配置由独立流程管理。');
}
if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message);process.exitCode = 1; });
}
