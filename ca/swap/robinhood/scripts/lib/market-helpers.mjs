import fs from 'node:fs/promises';
import path from 'node:path';
import { bytesToHex, createAddressFromString } from '@ethereumjs/util';
import { ROOT, compilerInput, compilerInputHash } from '../compile.mjs';
import { localVM, USER } from '../../test/vm.mjs';

export const HELPER_NAMES = ['PonsV1Reader', 'PonsV2Reader', 'FlapReader', 'DopplerReader', 'MarketLens', 'PoolClassifier', 'TokenPriceLens'];
export const CURRENT_MARKET_MANIFEST = 'deployments/robinhood-markets-v2.json';
export async function helperArtifacts(names = HELPER_NAMES) {
  const hash = compilerInputHash(await compilerInput());
  const entries = await Promise.all(names.map(async name => {
    const artifact = JSON.parse(await fs.readFile(path.join(ROOT, 'artifacts', `${name}.json`), 'utf8'));
    if (artifact.sourceHash !== hash) throw Error('Stale market artifacts; compile first');
    return [name, artifact];
  }));
  return Object.fromEntries(entries);
}
export function helperArgs(name, contracts) {
  return name === 'PoolClassifier' ? [contracts.MarketLens.address]
    : name === 'TokenPriceLens' ? [contracts.MarketLens.address, contracts.PoolClassifier.address] : [];
}
export async function helperCandidate(artifacts, { sender = USER, nonce = 10000n } = {}) {
  const v = await localVM(artifacts, { sender, nonce });
  const contracts = {}, overrides = {};
  for (const name of HELPER_NAMES) {
    const c = contracts[name] = await v.deploy(name, helperArgs(name, contracts));
    overrides[c.address] = { code: bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(c.address))) };
  }
  return { contracts, overrides };
}
