import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, getContractAddress, http, keccak256, toHex } from 'viem';
import { compileLayeredQuoter } from '../../../scripts/generate-layered-quoter.mjs';
import { deploymentAccount, ROUTER_CHAINS } from './production-router.mjs';
import { executeRow, verifyRecord } from './deploy.mjs';
import { extraFees } from '../base/scripts/deployment.mjs';

const configFile = 'src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-candidates.ts';
const json = (value) => JSON.stringify(value, (_key, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const write = async (file, value) => { await fs.writeFile(file + '.tmp', json(value));await fs.rename(file + '.tmp', file); };
const read = async (file) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; } };

async function main() {
  const chainIndex = process.argv.indexOf('--chain'), chainId = chainIndex < 0 ? 56 : Number(process.argv[chainIndex + 1]);
  const slugs = { 1: 'ethereum', 56: 'bsc', 8453: 'base', 42161: 'arbitrum', 196: 'xlayer', 4663: 'robinhood' }, slug = slugs[chainId];
  assert(slug, 'Unsupported candidate chain; PGP stays local');
  const execute = process.argv.includes('--execute'), verify = process.argv.includes('--verify');
  assert(!(execute && verify), 'Choose execute or verify');
  const versionIndex = process.argv.indexOf('--version');
  const version = versionIndex === -1 ? 'v1' : process.argv[versionIndex + 1];
  assert(typeof version === 'string' && /^v[1-9][0-9]*$/.test(version), 'Expected --version v<number>');
  const previewFile = version === 'v1' ? `.tmp/layered-quoter/${slug}-preview.json` : `.tmp/layered-quoter/${slug}-${version}-preview.json`;
  const manifestFile = `ca/swap/${slug}/deployments/${slug}-layered-${version}.json`;
  const artifact = await compileLayeredQuoter();
  const transport = http(ROUTER_CHAINS.find((c) => c.id === chainId).urls[0], { retryCount: 0, timeout: 30000 });
  const client = createPublicClient({ transport });
  assert.equal(await client.getChainId(), chainId);
  const manifest = await read(manifestFile);
  if (!execute && !verify) {
    assert(!manifest, 'Existing deployment journal: verify it before preparing another deployment');
    const signer = deploymentAccount('PRIVATE_KEY');
    const [nonce, pending, balance, price] = await Promise.all([client.getTransactionCount({ address: signer.address }),
      client.getTransactionCount({ address: signer.address, blockTag: 'pending' }), client.getBalance({ address: signer.address }), client.getGasPrice()]);
    assert.equal(nonce, pending, 'Pending deployment transaction');
    const address = getContractAddress({ from: signer.address, nonce: BigInt(nonce) });
    assert(!await client.getCode({ address }), 'Target occupied');
    const estimatedGas = await client.estimateGas({ account: signer.address, data: artifact.bytecode, value: 0n });
    const gasLimit = (estimatedGas * 120n + 99n) / 100n, gasPriceCap = price * 2n;
    const extra = chainId === 8453 ? await extraFees(client, { nonce, data: artifact.bytecode, value: 0n, gas: gasLimit, gasPrice: gasPriceCap }) : 0n;
    const row = { name: 'LayeredPathQuoter', address, deployer: signer.address, nonce, valueWei: '0', estimatedGas: estimatedGas.toString(), gasLimit: gasLimit.toString(),
      creationHash: keccak256(artifact.bytecode), runtimeHash: keccak256(artifact.runtime) };
    const payload = { chainId, status: 'ready-for-review', sourceHash: artifact.sourceHash, compiler: artifact.compiler, runtimeBytes: artifact.runtimeBytes,
      row, gasPriceCapWei: gasPriceCap.toString(), extraFeeEstimateWei: extra.toString(), estimatedCostWei: (estimatedGas * price + extra).toString(), maximumCostWei: (gasLimit * gasPriceCap + extra * 2n).toString(),
      funded: balance >= gasLimit * gasPriceCap + extra * 2n, quoteEndpoint: 'https://api.muskswap.ai/v3/quote', revision: `${slug}-candidates-${artifact.sourceHash.slice(2, 14)}` };
    const preview = { ...payload, previewHash: keccak256(toHex(json(payload))) };
    await fs.mkdir('.tmp/layered-quoter', { recursive: true });await write(previewFile, preview);console.log(json(preview));return;
  }
  const saved = manifest?.preview ?? await read(previewFile);assert(saved, 'Preview required');
  const { previewHash, ...payload } = saved;
  assert.equal(saved.chainId, chainId, 'Wrong preview chain');
  assert.equal(keccak256(toHex(json(payload))), previewHash);assert.equal(saved.sourceHash, artifact.sourceHash);
  assert.equal(saved.row.creationHash, keccak256(artifact.bytecode));assert.equal(saved.row.runtimeHash, keccak256(artifact.runtime));
  if (execute)assert.equal(process.argv[process.argv.indexOf('--preview-hash') + 1], previewHash, 'Reviewed preview hash required');
  const record = manifest ?? { chainId, status: 'deploying', preview: saved };
  const persist = async (deployment) => { record.deployment = deployment;await write(manifestFile, record); };
  if (record.deployment) await persist(await verifyRecord(client, record.deployment));
  else {
    assert(execute, 'Not deployed');const signer = deploymentAccount('PRIVATE_KEY');assert.equal(signer.address, saved.row.deployer);
    assert(!await client.getCode({ address: saved.row.address }), 'Target occupied');
    assert(await client.getBalance({ address: signer.address }) >= BigInt(saved.maximumCostWei), 'Insufficient deployment balance');
    const wallet = createWalletClient({ transport, account: signer });
    const row = chainId === 8453 ? { ...saved.row, extraFeeCapWei: (BigInt(saved.extraFeeEstimateWei) * 2n).toString() } : saved.row;
    await executeRow({ client, signer, broadcast: (signed) => wallet.sendRawTransaction({ serializedTransaction: signed }), row,
      data: artifact.bytecode, gasPriceCap: BigInt(saved.gasPriceCapWei), persist, chainId,
      ...(chainId === 8453 ? { extraFees } : {}) });
  }
  record.status = 'complete';record.verifiedAt = new Date().toISOString();await write(manifestFile, record);
  // Historical deployment journals retain their reviewed preview hash and URL.
  // Runtime frontend configuration always uses the current public protocol.
  const config = { quoteEndpoint: 'https://api.muskswap.ai/v3/quote', quoter: saved.row.address, revision: saved.revision };
  if (chainId === 56) await fs.writeFile(configFile, `// Generated after receipt/runtime verification by ca/swap/shared/deploy-layered-quoter.mjs.\nimport type { QuoteServiceConfig } from '../layered-types';\nexport const BSC_CANDIDATE_SERVICE: QuoteServiceConfig | undefined = ${JSON.stringify(config, null, 2)};\n`);
  else {
    const file = 'src/ecosystems/evm/domains/swap-aggregator/deployments/candidate-services.json', configs = await read(file) ?? {};
    configs[chainId] = config;await write(file, configs);
  }
  console.log(json({ status: record.status, transactionHash: record.deployment.transactionHash, config }));
}
main().catch((e) => { console.error(e instanceof assert.AssertionError ? e.message : 'LAYERED_DEPLOYMENT_CHECK_FAILED');process.exitCode = 1; });
