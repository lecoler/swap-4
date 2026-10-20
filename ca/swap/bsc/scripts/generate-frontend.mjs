import { generateFrontend } from '../../shared/generate-frontend.mjs';
import { CHAIN, DEPLOYMENT } from './deployment.mjs';

if (process.argv.includes('--pancake-v2-update')) {
  // A single adapter upgrade keeps the original core deployment manifest frozen.
  const fs = await import('node:fs/promises');
  const assert = (await import('node:assert/strict')).default;
  const { createPublicClient, http, parseAbi } = await import('viem');
  const { verifyRecord } = await import('../../shared/deploy.mjs');
  const file = new URL('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc.ts', import.meta.url);
  const { BSC_AGGREGATOR_DEPLOYMENT: current } = await import(file);
  const argument = process.argv.indexOf('--upgrade-manifest');
  const manifest = argument < 0 ? 'bsc-pancake-v2-v3.json' : process.argv[argument + 1];
  assert(/^bsc-pancake-v2-v\d+\.json$/.test(manifest), 'Invalid adapter manifest name');
  const upgrade = JSON.parse(await fs.readFile(new URL('../deployments/' + manifest, import.meta.url), 'utf8'));
  assert.equal(upgrade.chainId, 56);assert.equal(upgrade.status, 'complete');assert(upgrade.verifiedAt);
  assert.equal(upgrade.executor, current.contracts.SwapExecutor);assert.equal(upgrade.factory, CHAIN.pancakeFactory2);
  const abi = parseAbi(['function executor() view returns(address)', 'function factory() view returns(address)', 'function chainId() view returns(uint256)']);
  const client = createPublicClient({ transport: http(DEPLOYMENT.rpc, { retryCount: 0, timeout: 30000 }) });
  assert.equal(await client.getChainId(), 56);
  const record = await verifyRecord(client, upgrade.deployments.PancakeV2Adapter);
  const address = upgrade.contracts.PancakeV2Adapter;
  assert.equal(address, record.address);
  for (const [functionName, expected] of Object.entries({ executor: upgrade.executor, factory: upgrade.factory, chainId: 56 }))
    assert.equal(String(await client.readContract({ address, abi, functionName })).toLowerCase(), String(expected).toLowerCase());
  const previous = current.contracts.PancakeV2Adapter;
  assert(previous === upgrade.preview.currentAdapter || previous === address, 'Unrelated adapter configuration');
  assert.equal(current.sourceAdapters[upgrade.factory], previous);
  let source = await fs.readFile(file, 'utf8');
  assert.equal(source.split(JSON.stringify(previous)).length - 1, 2);
  source = source.replaceAll(JSON.stringify(previous), JSON.stringify(address));
  if (!current.revision.endsWith(':' + upgrade.revision)) source = source.replace(JSON.stringify(current.revision), JSON.stringify(current.revision + ':' + upgrade.revision));
  source = source.replace(/^\/\/ Generated[^\n]*/, `// Generated from verified BSC core, ${manifest} and bsc-flap-reader-v2.json deployment records.`);
  await fs.writeFile(new URL(file.href + '.tmp'), source);await fs.rename(new URL(file.href + '.tmp'), file);
  console.log('BSC Pancake V2 verified mapping updated; router and other contracts preserved.');
} else {
  await generateFrontend(DEPLOYMENT);
}
