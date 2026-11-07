import fs from 'node:fs/promises';
import { createAddressFromString, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { encodeDeployData, keccak256 } from 'viem';
import { localVM, USER } from '../../robinhood/test/vm.mjs';
import { bscSourceHashes } from './compile.mjs';

export const GENIUS = {
  factory: '0x37ee8aee29c5efd3c1a7eda6df3f510779928a37', hook: '0x8e6f8ebbd62b60085b703c40b460dae802edc51b',
  legacyFactory: '0x78eae9537c0ef90dfe9b7ae964682fe8138afe31', legacyHook: '0xff17f41c5efd6cce944af0912f300097d62df5c9',
  configurableFactory: '0x52609d5dc0f34b4d077dc6f568b17beb0878ab67', configurableHook: '0x2c908012aba847735b6f43654265b02e3d37d74a',
  manager: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b',
};
export const GENIUS_SAMPLES = [
  '0x0000e854d1d4c2026ae528c2ff6957516e9900a1', '0xa51e06144212ab1964335265375fcfe74cdfb0a7', '0x891abfcfc43fd6a3de9f9f661493682f0cfd6666',
  '0xc5df5dab6fdd4db159ebf235887e9033a7ac5b35', '0xc1e1ffea92c932eb0ff6c74fae43db477abc9165', '0xce50e7bdc3680851cf689351336e91009cc988a2',
];
export async function geniusFixture(executor, { sender = USER, nonce = 0n } = {}) {
  const names = ['GeniusCurveAdapter', 'GeniusReader'];
  const artifacts = Object.fromEntries(await Promise.all(names.map(async n => [n, JSON.parse(await fs.readFile(new URL('../artifacts/' + n + '.json', import.meta.url), 'utf8'))])));
  const hashes = await bscSourceHashes();
  if (Object.values(artifacts).some(a => !hashes.includes(a.sourceHash))) throw Error('Compile current BSC sources first');
  const v = await localVM(artifacts, { sender, nonce, chainId: 56 });
  for (const a of [executor, GENIUS.factory, GENIUS.legacyFactory, GENIUS.configurableFactory]) await v.vm.stateManager.putCode(createAddressFromString(a), hexToBytes('0x00'));
  const rows = [], contracts = {}, overrides = {};
  for (const name of names) {
    const args = name === 'GeniusCurveAdapter' ? [executor, GENIUS.factory, GENIUS.legacyFactory, GENIUS.configurableFactory] : [];
    const contract = await v.deploy(name, args);
    const code = bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(contract.address)));
    const data = encodeDeployData({ abi: artifacts[name].abi, bytecode: artifacts[name].bytecode, args });
    contracts[name] = contract; overrides[contract.address] = { code };
    rows.push({ name, address: contract.address, deployer: sender, nonce: Number(nonce++), constructorArgs: args, data, creationHash: keccak256(data), runtimeHash: keccak256(code) });
  }
  return { artifacts, contracts, rows, overrides };
}
