import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPublicClient, decodeFunctionResult, encodeFunctionData, getAddress, http, keccak256 } from 'viem';
import { bsc } from 'viem/chains';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECORD = JSON.parse(await readFile(path.join(ROOT, 'deployments', 'bsc-mainnet.json'), 'utf8'));
const RPC_URLS = ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com'];
const ZERO_SLOT = `0x${'0'.repeat(64)}`;
const PROXY_SLOTS = [
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  '0xb53127684a568b3173ae13b9f8a6016e019d833154355a0c6a97a8b5d6103',
  '0x4910fdfa16fed3260ed0e7147f7cc6da11a60208b5b9406d12a635614ffd9143',
];

function assert(condition, message) { if (!condition) throw new Error(message); }

async function main() {
  assert(RECORD.chainId === 56, 'Deployment record chain mismatch');
  const reports = [];
  for (const rpcUrl of RPC_URLS) {
    const client = createPublicClient({ chain: bsc, transport: http(rpcUrl, { timeout: 60_000, retryCount: 1 }) });
    assert(await client.getChainId() === 56, `${rpcUrl}: chain mismatch`);
    const contracts = {};
    for (const [name, entry] of Object.entries(RECORD.contracts)) {
      const address = getAddress(entry.predictedAddress);
      const code = await client.getCode({ address });
      assert(code && keccak256(code) === entry.runtimeHash, `${rpcUrl}: ${name} runtime mismatch`);
      for (const slot of PROXY_SLOTS) {
        const value = await client.getStorageAt({ address, slot });
        assert(!value || value === ZERO_SLOT, `${rpcUrl}: ${name} proxy slot is nonzero`);
      }
      const balance = await client.getBalance({ address });
      if (name !== 'UnifiedTaxSimulatorV1') assert(balance === 0n, `${rpcUrl}: ${name} must not hold native funds`);
      contracts[name] = { address, runtimeHash: keccak256(code), balanceWei: balance.toString() };
    }
    const simulator = contracts.UnifiedTaxSimulatorV1.address;
    const simulatorAbi = JSON.parse(await readFile(path.join(ROOT, 'artifacts', 'UnifiedTaxSimulatorV1.json'), 'utf8')).abi;
    const ownerData = encodeFunctionData({ abi: simulatorAbi, functionName: 'owner' });
    const ownerCall = await client.call({ to: simulator, data: ownerData });
    const owner = decodeFunctionResult({ abi: simulatorAbi, functionName: 'owner', data: ownerCall.data });
    assert(getAddress(owner) === getAddress(RECORD.deployer), `${rpcUrl}: owner mismatch`);
    reports.push({ rpcUrl, contracts, owner: getAddress(owner) });
  }
  process.stdout.write(`${JSON.stringify({ ok: true, reports }, null, 2)}\n`);
}

main().catch((error) => {
  console.error('[verify-bsc-unified-helpers] failed');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
