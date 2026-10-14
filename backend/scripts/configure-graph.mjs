// Local maintenance tool. Only --apply sends credentials; preview is entirely offline.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { MAX_CONFIG_BYTES, validateKeys } from '../graph/key-config.mjs';

export function configFromEnv(raw) {
  try {
    if (Buffer.byteLength(raw) > MAX_CONFIG_BYTES) throw Error();
    const value = parseEnv(raw).GRAPH_API_KEYS;
    if (typeof value !== 'string') throw Error();
    const keys = validateKeys(value.split(',').map((key) => key.trim()));
    return { version: 1, revision: randomUUID(), keys };
  } catch { throw new Error('GRAPH_API_KEYS 未设置或格式不正确：请填写 1～32 个不重复的 32 位十六进制 Key，以英文逗号分隔。'); }
}

// Fixed remote program: secrets arrive only on stdin, never in argv or diagnostics.
// Does not edit the old Nginx credential, allowing rollback to the old release.
export const remoteInstaller = `import os, sys, json, re, grp, tempfile
temporary = None
try:
    raw = sys.stdin.buffer.read(16385)
    if len(raw) > 16384: raise ValueError()
    data = json.loads(raw)
    if not isinstance(data, dict) or set(data) != {'version', 'revision', 'keys'}: raise ValueError()
    if data['version'] != 1 or not isinstance(data['revision'], str) or not re.fullmatch(r'[A-Za-z0-9-]{1,64}', data['revision']): raise ValueError()
    keys = data['keys']
    if not isinstance(keys, list) or not 1 <= len(keys) <= 32: raise ValueError()
    if any(not isinstance(key, str) or not re.fullmatch(r'[a-fA-F0-9]{32}', key) for key in keys): raise ValueError()
    if len({key.lower() for key in keys}) != len(keys): raise ValueError()
    directory = '/etc/muskswap-proxy'
    group = grp.getgrnam('www-data').gr_gid
    os.makedirs(directory, mode=0o750, exist_ok=True)
    os.chown(directory, 0, group)
    os.chmod(directory, 0o750)
    with tempfile.NamedTemporaryFile(mode='wb', prefix='.graph-keys-', dir=directory, delete=False) as output:
        temporary = output.name
        os.fchown(output.fileno(), 0, group)
        os.fchmod(output.fileno(), 0o640)
        output.write(json.dumps(data, separators=(',', ':')).encode())
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, directory + '/graph-keys.json')
    temporary = None
    print('GRAPH_KEYS_INSTALLED')
except Exception:
    print('GRAPH_KEYS_INSTALL_FAILED')
    sys.exit(1)
finally:
    if temporary:
        try: os.unlink(temporary)
        except OSError: pass
`;

export async function installRemote(config, spawnProcess = spawn) {
  const script = Buffer.from(remoteInstaller).toString('base64');
  const command = `sudo -n python3 -c 'import base64; exec(base64.b64decode("${script}"))'`;
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Graph Key 同步失败；未确认配置安装成功。请检查 SSH 连接及服务器权限。'));
    const child = spawnProcess('ssh', ['-F', 'NUL', '-i', 'C:/Users/WINDOWS/Downloads/mi/BTAWS (2).pem',
      '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'BatchMode=yes',
      '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${fileURLToPath(new URL('../proxy/known_hosts', import.meta.url))}`,
      '-o', 'ConnectTimeout=10', '-p', '22', 'ubuntu@43.199.41.100', command],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    const timer = setTimeout(() => { child.kill();fail(); }, 30000);
    child.stdout.on('data', (chunk) => { if (output.length < 1024) output += chunk.toString().slice(0, 1024); });
    child.stdin.on('error', () => { /* Close/exit determines outcome; never log an EPIPE object. */ });
    child.on('error', () => { clearTimeout(timer);fail(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && output.trim() === 'GRAPH_KEYS_INSTALLED') resolve();else fail();
    });
    child.stdin.end(JSON.stringify(config));
  });
}

export async function main(args = process.argv.slice(2)) {
  let filename = fileURLToPath(new URL('../.env', import.meta.url)), apply = false;
  for (let n = 0; n < args.length; n++) {
    if (args[n] === '--apply') apply = true;
    else if (args[n] === '--env-file' && args[n + 1]) filename = args[++n];
    else throw new Error('用法：node backend/scripts/configure-graph.mjs [--env-file 路径] [--apply]');
  }
  let raw;
  try { raw = await readFile(filename, 'utf8'); } catch { throw new Error('无法加载本地 Graph 配置文件。'); }
  const config = configFromEnv(raw);
  console.log(`Graph 配置校验通过：${config.keys.length} 个 Key；不显示实际值。`);
  if (!apply) { console.log('仅本地校验，未联网、未部署。明确授权后再使用 --apply 同步服务器配置。');return; }
  await installRemote(config);
  console.log('Graph Key 已安装到服务器私密目录。新版本将在后续请求中热加载；首次启用仍需部署新代码。');
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  try { await main(); } catch (error) { console.error(error.message);process.exitCode = 1; }
}
