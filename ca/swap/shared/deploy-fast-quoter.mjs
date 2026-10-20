import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, getContractAddress, http, keccak256, toHex } from 'viem';
import { compileFastPath } from '../../../scripts/compile-fast-path-quoter.mjs';
import { deploymentAccount, ROUTER_CHAINS } from './production-router.mjs';
import { executeRow, verifyRecord } from './deploy.mjs';
import { extraFees } from '../base/scripts/deployment.mjs';

const slugs = { 1: 'ethereum', 56: 'bsc', 8453: 'base', 42161: 'arbitrum', 196: 'xlayer', 4663: 'robinhood' };
const json = value => JSON.stringify(value, (_key, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const write = async (file, value) => { await fs.writeFile(file + '.tmp', json(value));await fs.rename(file + '.tmp', file); };
const read = async file => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; } };
const arg = name => { const i = process.argv.indexOf(name);return i < 0 ? undefined : process.argv[i + 1]; };

async function main() {
  const ids = (arg('--chains') ?? '56,1,8453,42161,196,4663').split(',').map(Number);
  assert(ids.length && new Set(ids).size === ids.length && ids.every(id => slugs[id]), 'Unsupported or duplicate chains; PGP stays local');
  const execute = process.argv.includes('--execute'), verify = process.argv.includes('--verify');
  assert(!(execute && verify), 'Choose execute or verify');
  const artifact = (await compileFastPath()).FastPathQuoter;
  await fs.mkdir('.tmp/fast-path-quoter', { recursive: true });
  const previewFile = '.tmp/fast-path-quoter/deployment-preview.json';
  const saved = (execute || verify) && await read(previewFile);
  if (saved) {
    const { previewHash, ...payload } = saved;
    assert.equal(keccak256(toHex(json(payload))), previewHash);
    assert.equal(saved.sourceHash, artifact.sourceHash, 'Reviewed source changed');
    if (execute) assert.equal(arg('--preview-hash'), previewHash, 'Reviewed preview hash required');
  }
  if (execute || verify) assert(saved, 'Preview required');
  const rows = [];
  for (const id of ids) {
    const slug = slugs[id], manifestFile = `ca/swap/${slug}/deployments/${slug}-fast-v1.json`;
    const url = id === 4663 ? 'https://rpc.mainnet.chain.robinhood.com'
      : id === 56 ? 'https://bsc-dataseed.bnbchain.org' : ROUTER_CHAINS.find(c => c.id === id).urls[0];
    const transport = http(url, { retryCount: 0, timeout: 30000 }), client = createPublicClient({ transport });
    assert.equal(await client.getChainId(), id, 'RPC chain mismatch');
    const manifest = await read(manifestFile);
    if (!execute && !verify) {
      assert(!manifest, 'Existing deployment journal; verify before preparing another deployment');
      const signer = deploymentAccount('PRIVATE_KEY');
      const [nonce, pending, balance, price] = await Promise.all([
        client.getTransactionCount({ address: signer.address }), client.getTransactionCount({ address: signer.address, blockTag: 'pending' }),
        client.getBalance({ address: signer.address }), client.getGasPrice(),
      ]);
      assert.equal(nonce, pending, 'Pending transaction');
      const address = getContractAddress({ from: signer.address, nonce: BigInt(nonce) });
      assert(!await client.getCode({ address }), 'Target occupied');
      const estimatedGas = await client.estimateGas({ account: signer.address, data: artifact.bytecode, value: 0n });
      const gasLimit = (estimatedGas * 120n + 99n) / 100n, gasPriceCap = price * 2n;
      const extra = id === 8453 ? await extraFees(client, { nonce, data: artifact.bytecode, value: 0n, gas: gasLimit, gasPrice: gasPriceCap }) : 0n;
      const maximumCost = gasLimit * gasPriceCap + extra * 2n;
      rows.push({ chainId: id, slug, name: 'FastPathQuoter', address, deployer: signer.address, nonce, valueWei: '0',
        estimatedGas: estimatedGas.toString(), gasLimit: gasLimit.toString(), gasPriceCapWei: gasPriceCap.toString(),
        extraFeeCapWei: (extra * 2n).toString(), estimatedCostWei: (estimatedGas * price + extra).toString(),
        maximumCostWei: maximumCost.toString(), balanceWei: balance.toString(), funded: balance >= maximumCost,
        creationHash: keccak256(artifact.bytecode), runtimeHash: keccak256(artifact.runtime) });
      console.log(json(rows.at(-1)));continue;
    }
    const row = saved.rows.find(r => r.chainId === id);
    assert(row && row.creationHash === keccak256(artifact.bytecode) && row.runtimeHash === keccak256(artifact.runtime), 'Reviewed artifact mismatch');
    const record = manifest ?? { chainId: id, sourceHash: artifact.sourceHash, previewHash: saved.previewHash, status: 'deploying' };
    assert.equal(record.previewHash, saved.previewHash, 'Deployment journal differs');
    const persist = async deployment => { record.deployment = deployment;await write(manifestFile, record); };
    if (record.deployment) await persist(await verifyRecord(client, record.deployment));
    else {
      assert(execute, 'Not deployed');
      const signer = deploymentAccount('PRIVATE_KEY');assert.equal(signer.address, row.deployer);
      assert(!await client.getCode({ address: row.address }), 'Target occupied');
      assert(await client.getBalance({ address: signer.address }) >= BigInt(row.maximumCostWei), 'Insufficient balance');
      const wallet = createWalletClient({ transport, account: signer });
      await executeRow({ client, signer, broadcast: signed => wallet.sendRawTransaction({ serializedTransaction: signed }),
        row, data: artifact.bytecode, gasPriceCap: BigInt(row.gasPriceCapWei), persist, chainId: id,
        ...(id === 8453 ? { extraFees } : {}) });
    }
    record.status = 'complete';record.verifiedAt = new Date().toISOString();await write(manifestFile, record);
    // Receipt/runtime verification precedes activation. Main router and authorization stay unchanged.
    const configFile = 'src/ecosystems/evm/domains/swap-aggregator/deployments/fast-quoters.json';
    const configs = await read(configFile) ?? {};
    configs[id] = { address: row.address, revision: `${slug}-fast-${artifact.sourceHash.slice(2, 14)}` };
    await write(configFile, configs);
    console.log(json({ chainId: id, status: record.status, address: row.address, transactionHash: record.deployment.transactionHash }));
  }
  if (!execute && !verify) {
    const payload = { sourceHash: artifact.sourceHash, runtimeBytes: artifact.runtimeBytes, compiler: artifact.compiler, rows };
    const preview = { ...payload, previewHash: keccak256(toHex(json(payload))) };
    await write(previewFile, preview);console.log(json({ previewHash: preview.previewHash, funded: rows.every(r => r.funded) }));
  }
  await fs.writeFile('src/ecosystems/evm/domains/swap-aggregator/abi/FastPathQuoter.ts',
    `// Generated by ca/swap/shared/deploy-fast-quoter.mjs; product only calls quote.\nexport const FAST_QUOTER_ABI = ${JSON.stringify(artifact.abi.filter(e => e.type === 'function' && e.name === 'quote'))} as const;\n`);
}
main().catch(e => { console.error(e instanceof assert.AssertionError ? e.message : 'FAST_QUOTER_DEPLOYMENT_CHECK_FAILED');process.exitCode = 1; });
