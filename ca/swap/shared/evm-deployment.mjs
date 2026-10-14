import { createAccount, createAddressFromString, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { encodeDeployData, getAddress, getContractAddress, keccak256, toHex } from 'viem';
import { localVM, USER } from '../robinhood/test/vm.mjs';
import { NAMES, deploymentArgs, word } from '../robinhood/scripts/validate-chain.mjs';
import { helperArgs, helperArtifacts } from '../robinhood/scripts/lib/market-helpers.mjs';

export const ORDINARY_NAMES = [...NAMES, 'MarketLens', 'PoolClassifier', 'TokenPriceLens', 'TaxSimulator'];
export const TAX_SAMPLE = 10n ** 15n;
export const loadOrdinaryArtifacts = () => helperArtifacts(ORDINARY_NAMES);

// One fixture supplies the exact initcode, signer roles and runtime for both validation and preview.
export async function ordinaryDeployment({ chainId, chain, owner = USER, auxiliary = '0x2222222222222222222222222222222222222222', auxiliaryNonce = 0n,
  artifacts: suppliedArtifacts, names = ORDINARY_NAMES, constructorArgs, dependencyCode = {} } = {}) {
  const artifacts = suppliedArtifacts ?? await loadOrdinaryArtifacts();
  const v = await localVM(artifacts, { sender: owner, nonce: 0n, chainId });
  await v.vm.stateManager.putAccount(createAddressFromString(auxiliary), createAccount({ nonce: auxiliaryNonce, balance: 10n ** 30n }));
  for (const address of Object.values(chain)) await v.vm.stateManager.putCode(createAddressFromString(address), hexToBytes(dependencyCode[address.toLowerCase()] ?? '0x00'));
  const contracts = {}, overrides = {}, rows = [];
  for (const [i, name] of names.entries()) {
    const deployer = i ? auxiliary : owner, nonce = i ? auxiliaryNonce + BigInt(i - 1) : 0n;
    const artifact = artifacts[name];
    const args = constructorArgs?.(name, contracts, owner, auxiliary) ?? (NAMES.includes(name) ? deploymentArgs(name, contracts, owner, chain)
      : name === 'TaxSimulator' ? [auxiliary, contracts.SwapExecutor.address, contracts.FixedRouteQuoter.address] : helperArgs(name, contracts));
    const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args });
    const value = name === 'TaxSimulator' ? TAX_SAMPLE : 0n;
    const result = await v.raw({ from: deployer, data, value });
    const address = getAddress(result.createdAddress.toString());
    if (address !== getContractAddress({ from: deployer, nonce })) throw Error('Local CREATE nonce mismatch');
    contracts[name] = { address, abi: artifact.abi };
    const stateAddress = createAddressFromString(address), stateDiff = {};
    for (let slot = 0n; slot < 64n; slot++) {
      const val = bytesToHex(await v.vm.stateManager.getStorage(stateAddress, hexToBytes(word(slot))));
      if (val !== '0x') stateDiff[word(slot)] = '0x' + val.slice(2).padStart(64, '0');
    }
    if (name === 'SwapExecutor') {
      const layout = artifact.storageLayout, config = layout.storage.find((s) => s.label === 'config');
      const tokens = layout.types[config.type].members.find((s) => s.label === 'tokens');
      const base = BigInt(keccak256(word(BigInt(config.slot) + BigInt(tokens.slot))));
      for (let j = 0n; j < 2n; j++) stateDiff[word(base + j)] = '0x' + bytesToHex(await v.vm.stateManager.getStorage(stateAddress, hexToBytes(word(base + j)))).slice(2).padStart(64, '0');
    }
    const runtime = bytesToHex(await v.vm.stateManager.getCode(stateAddress));
    overrides[address] = { code: runtime, stateDiff, ...(value ? { balance: toHex(value) } : {}) };
    rows.push({ name, address, deployer, nonce: Number(nonce), constructorArgs: args, valueWei: value.toString(), data,
      creationHash: keccak256(data), runtimeHash: keccak256(runtime) });
  }
  return { artifacts, contracts, overrides, rows };
}
