// Load SUBGRAPH_TEST_API_KEY with Node --env-file; never print or persist it locally.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const key = process.env.SUBGRAPH_TEST_API_KEY;
if (!key || !/^[a-zA-Z0-9_-]{16,256}$/.test(key)) throw new Error('Graph key is missing or invalid.');
if (!process.argv.includes('--apply')) {
  console.log('Graph key configured. Preview only; use --apply to install the server credential.');
} else {
  const command = `sudo -n python3 -c 'import os,sys,pathlib,grp; p=pathlib.Path("/etc/muskswap-proxy"); p.mkdir(mode=0o750,exist_ok=True); os.chown(p,0,grp.getgrnam("www-data").gr_gid); f=p/"graph-auth.conf.next"; fd=os.open(f,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o640); os.write(fd,sys.stdin.buffer.read(4096)); os.fchown(fd,0,grp.getgrnam("www-data").gr_gid); os.close(fd); os.replace(f,p/"graph-auth.conf"); print("Graph credential installed without displaying its value.")'`;
  const child = spawn('ssh', ['-F', 'NUL', '-i', 'C:/Users/WINDOWS/Downloads/mi/BTAWS (2).pem',
    '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${fileURLToPath(new URL('../proxy/known_hosts', import.meta.url))}`,
    '-o', 'ConnectTimeout=10', '-p', '22', 'ubuntu@43.199.41.100', command], { windowsHide: true, stdio: ['pipe', 'inherit', 'inherit'] });
  child.stdin.end(`map $host $graph_authorization { default "Bearer ${key}"; }\n`);
  child.on('error', () => { console.error('SSH failed to start.'); process.exitCode = 1; });
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
}
