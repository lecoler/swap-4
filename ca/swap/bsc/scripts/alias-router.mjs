import fs from 'node:fs/promises';
import { createAddressFromString, bytesToHex, hexToBytes } from '@ethereumjs/util';
import { localVM, USER } from '../../robinhood/test/vm.mjs';
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, erc20Abi, keccak256, toFunctionSelector, toHex } from 'viem';
import { simulationBalanceSlots, simulationAllowanceSlots } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { CHAIN } from './deployment.mjs';

// Protocol registration only. No market token, alias token or pair address is configured.
export const ALIAS_ROUTER_CONFIG = { router: '0x249cc488872ee9c839a4c448355f5476bd5674a0', factory: CHAIN.pancakeFactory2,
  getters: ['USDT()', 'JUSD()', 'JUP()', 'SWAPROUTER()'].map(toFunctionSelector), directions: 1, label: 'V2 转换 Router' };

export async function aliasFundingOverrides(rpc, block, owner, spender, token, amount) {
  const stateDiff = {}, sentinel = 123456789123456789n, word = n => toHex(n, { size: 32 });
  for (const [functionName, args, slots, value] of [['balanceOf', [owner], simulationBalanceSlots(owner), amount],
    ['allowance', [owner, spender], simulationAllowanceSlots(owner, spender), (1n << 256n) - 1n]]) {
    let found;
    for (const slot of slots) {
      const data = await rpc('eth_call', [{ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName, args }) }, block,
        { [token]: { stateDiff: { [slot]: word(sentinel) } } }]);
      if (decodeFunctionResult({ abi: erc20Abi, functionName, data }) === sentinel) { found = slot; break; }
    }
    if (!found) throw Error('Simulation storage not verified: ' + functionName);
    stateDiff[found] = word(value);
  }
  return { [token]: { stateDiff } };
}

export async function aliasRouterFixture(executor, configPath, { artifactPath = new URL('../artifacts/V2AliasRouterAdapter.json', import.meta.url), sender = USER, nonce = 0n } = {}) {
  const config = configPath ? JSON.parse(await fs.readFile(configPath, 'utf8')) : ALIAS_ROUTER_CONFIG;
  const artifact = JSON.parse(await fs.readFile(artifactPath, 'utf8'));
  const v = await localVM({ V2AliasRouterAdapter: artifact }, { sender, nonce, chainId: 56 });
  for (const address of [config.router, config.factory]) await v.vm.stateManager.putCode(createAddressFromString(address), hexToBytes('0x00'));
  const args = [executor, config.router, config.factory, config.getters, config.directions];
  const deployed = await v.deploy('V2AliasRouterAdapter', args);
  const runtime = bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(deployed.address)));
  const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args });
  return { artifact, address: deployed.address, config, args, overrides: { [deployed.address]: { code: runtime } },
    row: { name: 'V2AliasRouterAdapter', address: deployed.address, deployer: sender, nonce: Number(nonce), constructorArgs: args,
      data, creationHash: keccak256(data), runtimeHash: keccak256(runtime) },
    source: { adapter: deployed.address, router: config.router, factory: config.factory, label: config.label, buy: !!(config.directions & 1), sell: !!(config.directions & 2) } };
}
