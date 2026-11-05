// Deploy only the reviewed adapter rows; shared journal prevents duplicate sends on recovery.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, encodeDeployData, getContractAddress, keccak256, toHex } from 'viem';
import { compileAdapterFailures } from './adapter-failure-build.mjs';
import { compilePgp, pgpSourceHash } from '../pgp/scripts/compile.mjs';
import { deploymentAccount, ROUTER_CHAINS } from './production-router.mjs';
import { executeRow, verifyRecord } from './deploy.mjs';
import { deploymentTransport } from './deployment-transport.mjs';
import { extraFees } from '../base/scripts/deployment.mjs';

const directory = '.tmp/adapter-failure-upgrade';
const previewFile = `${directory}/preview.json`;
const MAIN = '0x650942A36cB611a50a8d518af301bb5220fFFAbc';
const OWNER = '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1';
const json = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const hash = value => keccak256(toHex(json(value)));
const read = async file => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; } };
const write = async (file, value) => { await fs.writeFile(`${file}.tmp`, json(value)); await fs.rename(`${file}.tmp`, file); };
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

async function connect(chainId) {
  const urls = ROUTER_CHAINS.find(c => c.id === chainId)?.urls;
  assert(urls, 'Unknown chain');
  const selected = chainId === 196 ? ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com']
    : chainId === 4663 ? ['https://rpc.mainnet.chain.robinhood.com', ...urls] : urls;
  for (const url of selected) {
    const transport = deploymentTransport({ rpc: url, requestIntervalMs: chainId === 196 ? 350 : 0 });
    const client = createPublicClient({ transport });
    try { if (await client.getChainId() === chainId) return { client, transport }; } catch { /* try the next public deployment endpoint */ }
  }
  throw Error(`PUBLIC_RPC_UNAVAILABLE chain=${chainId}`);
}

async function bindings(client, artifact, address) {
  const values = {};
  // Compare existing immutable getters, including chainId and protocol dependencies.
  for (const field of artifact.abi.filter(f => f.type === 'function' && f.stateMutability === 'view' && !f.inputs.length
    && f.outputs.length === 1 && /^(address|bool|uint\d+)$/.test(f.outputs[0].type)))
    values[field.name] = String(await client.readContract({ address, abi: artifact.abi, functionName: field.name }));
  assert(same(values.executor, MAIN), 'Executor binding differs');
  return values;
}

async function syncConfigs(preview, manifests) {
  const root = 'src/ecosystems/evm/domains/swap-aggregator/deployments';
  for (const chain of preview.chains) {
    const manifest = manifests.get(chain.chainId);
    assert.equal(manifest.status, 'complete');
    const files = [`${root}/${chain.slug}.ts`, ...(chain.chainId === 56 ? [`${root}/bsc-genius.ts`] : []),
      ...(chain.chainId === 4663 ? [`${root}/robinhood-markets.ts`] : [])];
    const swaps = new Map(chain.rows.filter(r => r.name !== 'MetricAdapter').map(r => [r.currentAddress.toLowerCase(), r.address]));
    for (const file of files) {
      const original = await fs.readFile(file, 'utf8');
      const updated = original.split(/(?=export const )/).map(block => {
        let changed = false;
        const result = block.replace(/0x[\da-fA-F]{40}/g, address => {
          const next = swaps.get(address.toLowerCase()); if (!next) return address;
          changed = true; return address === address.toLowerCase() ? next.toLowerCase() : next;
        });
        return changed ? result.replace(/("revision"\s*:\s*")([^"]+)(")/, (_, a, value, z) => `${a}${value}:${manifest.revision}${z}`) : result;
      }).join('');
      if (updated !== original) await fs.writeFile(file, updated);
    }
  }
  const metricFile = `${root}/metric-adapters.json`, metric = await read(metricFile);
  for (const chain of preview.chains) {
    const row = chain.rows.find(r => r.name === 'MetricAdapter'); if (!row) continue;
    const config = metric[chain.chainId];
    assert(same(config.executor, MAIN));
    if (same(config.adapter, row.address)) continue;
    assert(same(config.adapter, row.currentAddress));
    config.adapter = row.address; config.revision += ':' + manifests.get(chain.chainId).revision;
  }
  await write(metricFile, metric);
}

async function main() {
  const execute = process.argv.includes('--execute'), verify = process.argv.includes('--verify'), sync = process.argv.includes('--sync');
  assert(!(execute && verify), 'Choose execute or verify'); assert(!sync || verify, 'Sync requires full verification');
  const preview = await read(arg('--preview') ?? previewFile), previewHash = hash(preview);
  assert.equal(preview.router, MAIN); assert.equal(preview.deployer, OWNER);
  assert.equal(preview.chains.reduce((n, c) => n + c.rows.length, 0), 36);
  assert.equal(arg('--preview-hash'), previewHash, 'Reviewed preview hash required');
  const ids = arg('--chains')?.split(',').map(Number);
  assert(!ids || ids.every(id => preview.chains.some(c => c.chainId === id)), 'Unknown chain selection');
  assert(!sync || !ids, 'Sync requires verification of every reviewed chain');
  const built = await compileAdapterFailures({ tests: true, cache: `${directory}/build.json` });
  let pgp = await read(`${directory}/pgp-build.json`);
  if (pgp?.artifacts.UniswapV2Adapter.sourceHash !== await pgpSourceHash()) pgp = await compilePgp();
  const signer = execute ? deploymentAccount('PRIVATE_KEY') : undefined;
  if (signer) assert.equal(signer.address, OWNER);
  const sessions = [], manifests = new Map();
  // Preflight every chain before broadcasting any new deployment.
  for (const chain of preview.chains.filter(c => !ids || ids.includes(c.chainId))) {
    const { client, transport } = await connect(chain.chainId);
    const artifacts = chain.chainId === 860621 ? pgp.artifacts : built.artifacts;
    const file = `ca/swap/${chain.slug}/deployments/${chain.slug}-adapter-failures-v1.json`;
    const feeConfigHash = hash(await client.readContract({ address: MAIN, abi: artifacts.SwapExecutor.abi, functionName: 'getFeeConfig' }));
    const manifest = await read(file) ?? { chainId: chain.chainId, executor: MAIN, deployer: OWNER, previewHash,
      revision: `${chain.slug}-adapter-failures-${previewHash.slice(2, 14)}`, status: 'deploying', feeConfigHash,
      routerRuntimeHash: chain.routerRuntimeHash, contracts: {}, deployments: {}, bindings: {} };
    assert.equal(manifest.previewHash, previewHash); assert.equal(manifest.feeConfigHash, feeConfigHash, 'Fee configuration changed');
    assert.equal(keccak256(await client.getCode({ address: MAIN })), chain.routerRuntimeHash, 'Main router changed');
    const data = new Map(), remaining = [];
    for (const row of chain.rows) {
      const artifact = artifacts[row.artifactName];
      assert.equal(artifact.sourceHash, row.sourceHash, `${chain.slug}/${row.name}: reviewed source changed`);
      assert.equal(row.valueWei, '0'); assert(same(row.constructorArgs[0], MAIN));
      assert.equal(getContractAddress({ from: OWNER, nonce: BigInt(row.nonce) }), row.address);
      const initcode = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: row.constructorArgs });
      assert.equal(keccak256(initcode), row.creationHash, `${row.name}: reviewed initcode changed`); data.set(row.name, initcode);
      assert.equal(keccak256(await client.getCode({ address: row.currentAddress })), row.currentRuntimeHash);
      const expected = await bindings(client, artifact, row.currentAddress);
      if (manifest.bindings[row.name]) assert.deepEqual(expected, manifest.bindings[row.name]);
      manifest.bindings[row.name] = expected;
      for (const address of row.constructorArgs.filter(v => typeof v === 'string' && /^0x[\da-fA-F]{40}$/.test(v)))
        assert((await client.getCode({ address }))?.length > 2, `${row.name}: missing dependency`);
      const record = manifest.deployments[row.name];
      if (record) {
        assert.equal(record.creationHash, row.creationHash); assert.equal(record.runtimeHash, row.runtimeHash);
        manifest.deployments[row.name] = await verifyRecord(client, record);
        assert.deepEqual(await bindings(client, artifact, row.address), expected);
      } else {
        assert(!verify, `${chain.slug}/${row.name}: not deployed`);
        assert(!await client.getCode({ address: row.address }), `${row.name}: target occupied`);
        assert.equal(await client.getTransactionCount({ address: row.address }), 0);
        const gas = await client.estimateGas({ account: OWNER, data: initcode, value: 0n });
        assert(gas <= BigInt(row.gasLimit), `${row.name}: gas exceeds reviewed limit`);
        remaining.push(row);
      }
    }
    if (remaining.length) {
      const [nonce, pending, price, balance] = await Promise.all([client.getTransactionCount({ address: OWNER }),
        client.getTransactionCount({ address: OWNER, blockTag: 'pending' }), client.getGasPrice(), client.getBalance({ address: OWNER })]);
      assert.equal(nonce, remaining[0].nonce, `${chain.slug}: nonce changed`); assert.equal(pending, nonce, 'Pending transaction');
      assert((price * 120n + 99n) / 100n <= BigInt(chain.gasPriceWei) * 2n, `${chain.slug}: price exceeds cap`);
      assert(balance >= remaining.reduce((n, r) => n + BigInt(r.maximumWei), 0n), `${chain.slug}: insufficient balance`);
    }
    sessions.push({ chain, client, transport, artifacts, file, manifest, data, remaining }); manifests.set(chain.chainId, manifest);
    console.log(json({ chain: chain.slug, preflight: true, remaining: remaining.length, confirmed: chain.rows.length - remaining.length }));
  }
  if (!execute && !verify) { console.log(json({ ready: true, previewHash, count: sessions.reduce((n, s) => n + s.chain.rows.length, 0) })); return; }
  for (const s of sessions) {
    const { chain, client, transport, artifacts, file, manifest, data, remaining } = s;
    const persist = async row => { manifest.deployments[row.name] = row; await write(file, manifest); };
    const wallet = execute && createWalletClient({ transport });
    for (const expected of remaining) {
      const row = { ...expected, deployer: OWNER, estimatedGas: expected.gas, extraFeeCapWei: String(BigInt(expected.extraFeeWei) * 2n) };
      await executeRow({ client, signer, row, data: data.get(row.name), gasPriceCap: BigInt(chain.gasPriceWei) * 2n,
        persist, chainId: chain.chainId, ...(chain.chainId === 8453 ? { extraFees } : {}),
        broadcast: serializedTransaction => wallet.sendRawTransaction({ serializedTransaction }) });
      assert.deepEqual(await bindings(client, artifacts[row.artifactName], row.address), manifest.bindings[row.name]);
    }
    assert.equal(keccak256(await client.getCode({ address: MAIN })), chain.routerRuntimeHash);
    assert.equal(hash(await client.readContract({ address: MAIN, abi: artifacts.SwapExecutor.abi, functionName: 'getFeeConfig' })), manifest.feeConfigHash);
    manifest.contracts = Object.fromEntries(chain.rows.map(r => [r.name, r.address]));
    manifest.status = 'complete'; manifest.verifiedAt = new Date().toISOString();
    manifest.gasCostWei = String(Object.values(manifest.deployments).reduce((n, r) => n + BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice)
      + BigInt(r.l1FeeWei ?? 0) + BigInt(r.operatorFeeWei ?? 0), 0n));
    await write(file, manifest);
    console.log(json({ chain: chain.slug, status: 'complete', count: chain.rows.length, gasCostWei: manifest.gasCostWei }));
  }
  if (sync) { await syncConfigs(preview, manifests); console.log('VERIFIED_ADAPTER_CONFIGS_SYNCED'); }
}
main().catch(error => {
  // Public deployment RPCs only; never print wallet objects or signed transactions.
  console.error(error instanceof assert.AssertionError ? error.message : `${error.name}: ${error.shortMessage ?? error.message}`);
  process.exitCode = 1;
});
