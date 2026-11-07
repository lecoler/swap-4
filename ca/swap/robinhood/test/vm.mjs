import { createVM } from '@ethereumjs/vm';
import { createCustomCommon, Mainnet, Hardfork } from '@ethereumjs/common';
import { createAccount, createAddressFromString, bytesToHex, hexToBytes } from '@ethereumjs/util';
import { encodeDeployData, encodeFunctionData, decodeFunctionResult, getAddress } from 'viem';

export const USER = '0x1111111111111111111111111111111111111111';
export const OTHER = '0x2222222222222222222222222222222222222222';
export const ZERO = '0x0000000000000000000000000000000000000000';
export const MAX = (1n << 256n) - 1n;

export async function localVM(artifacts, { sender = USER, nonce = 0n, chainId = 4663, hardfork = Hardfork.Cancun } = {}) {
  const common = createCustomCommon({ chainId }, Mainnet, { hardfork });
  const vm = await createVM({ common });
  for (const address of [USER, OTHER]) await vm.stateManager.putAccount(createAddressFromString(address), createAccount({ balance: 10n ** 30n }));
  await vm.stateManager.putAccount(createAddressFromString(sender), createAccount({ balance: 10n ** 30n, nonce }));
  async function raw({ from = sender, to, data = '0x', value = 0n, gasLimit = 50_000_000n, block }) {
    const result = await vm.evm.runCall({ caller: createAddressFromString(from),
      ...(to ? { to: createAddressFromString(to) } : {}), data: hexToBytes(data), value, gasLimit, ...(block ? { block } : {}) });
    if (result.execResult.exceptionError) {
      const error = Error(`EVM ${result.execResult.exceptionError.error}: ${bytesToHex(result.execResult.returnValue)}`);
      error.data = bytesToHex(result.execResult.returnValue); throw error;
    }
    return result;
  }
  async function deploy(name, args = []) {
    const a = artifacts[name];
    const result = await raw({ data: encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args }) });
    return { name, abi: a.abi, address: getAddress(result.createdAddress.toString()) };
  }
  async function call(c, fn, args = [], opts = {}) {
    const result = await raw({ to: c.address, data: encodeFunctionData({ abi: c.abi, functionName: fn, args }), ...opts });
    return decodeFunctionResult({ abi: c.abi, functionName: fn, data: bytesToHex(result.execResult.returnValue) });
  }
  return { vm, raw, deploy, call, at: (name, address) => ({ name, address, abi: artifacts[name].abi }) };
}
