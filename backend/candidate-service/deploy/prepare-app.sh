#!/usr/bin/env bash
set -euo pipefail
stage=$(realpath -- "${1:?staging directory}")
[[ $EUID == 0 && $stage == /root/muskswap-candidate-* ]]
ip -4 address | grep -q '192.168.0.104/' || { echo 'APPLICATION_HOST_MISMATCH'; exit 1; }
# Code-only releases reuse the installed runtime without upgrading OS packages.
if [[ ! -x /opt/muskswap-runtime/node/bin/node ]]; then
    bash "$stage/deploy/bootstrap-runtime.sh"
fi
id muskcandidate >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin muskcandidate
install -d -m 755 /opt/muskswap-candidate/releases
install -d -o root -g muskcandidate -m 750 /etc/muskswap-candidate
release=/opt/muskswap-candidate/releases/${stage##*/}
install -d -m 755 "$release/dist" "$release/deploy"
install -m 644 "$stage/package.json" "$stage/package-lock.json" "$stage/schema.sql" "$release/"
install -m 644 "$stage/dist/server.mjs" "$stage/dist/compute-worker.mjs" "$stage/dist/verify-service.mjs" "$stage/dist/subgraphs.conf" "$stage/dist/quote-probe.json" "$release/dist/"
install -m 644 "$stage/deploy/launch.mjs" "$release/deploy/"
cd "$release"
PATH=/opt/muskswap-runtime/node/bin:$PATH npm ci --omit=dev --ignore-scripts --no-audit --no-fund
/opt/muskswap-runtime/node/bin/node --check dist/server.mjs
/opt/muskswap-runtime/node/bin/node --check dist/compute-worker.mjs
# Boot the installed worker with a cancelled task before changing the live
# symlink. This checks its runtime dependencies without credentials or RPC.
/opt/muskswap-runtime/node/bin/node --input-type=module <<'NODE'
import { Worker } from 'node:worker_threads';
import assert from 'node:assert/strict';
const flag=new Int32Array(new SharedArrayBuffer(4));Atomics.store(flag,0,1);
const worker=new Worker(new URL('./dist/compute-worker.mjs',`file://${process.cwd()}/`),{env:{},execArgv:[]});
try{
  const result=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('WORKER_BOOT_TIMEOUT')),5000);
    const receive=value=>{if(value.id!==1)return;clearTimeout(timer);worker.off('message',receive);resolve(value);};
    worker.on('message',receive);
    worker.once('error',()=>{clearTimeout(timer);reject(Error('WORKER_BOOT_FAILED'));});
    worker.postMessage({id:1,task:{},cancel:flag.buffer});
  });
  assert.deepEqual(result,{id:1,error:'COMPUTE_CANCELLED'});
  console.log('INSTALLED_COMPUTE_WORKER_READY');
}finally{await worker.terminate();}
NODE
install -m 644 "$stage/deploy/candidate.service" /etc/systemd/system/muskswap-candidate.service
systemctl daemon-reload
echo APPLICATION_RELEASE_PREPARED
