import fs from 'node:fs/promises';
import { toFunctionSelector } from 'viem';
import { bsc } from 'viem/chains';
import { ordinaryDeployment, ORDINARY_NAMES } from '../../shared/evm-deployment.mjs';
import { bscSourceHashes } from './compile.mjs';

export const CHAIN = {
  weth: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', usdg: '0x55d398326f99059ff775485246999027b3197955',
  factory2: '0x8909dc15e40173ff4699343b6eb8132c65e18ec6', factory3: '0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7',
  quoter3: '0x78d78e420da98ad378d7799be8f4af69033eb077', manager: '0x28e2ea090877bf75740558f6bfb36a5ffee9e9df',
  stateView: '0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4', router: '0xdc264714f68d84cf29bc605589405e78bdbe7c9f',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3',
  pancakeFactory2: '0xca143ce32fe78f1f7019d7d551a6402fc5350c73', pancakeFactory3: '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865',
  fstFactory: '0x9a272d734c5a0d7d84e0a892e891a553e8066dce',
  pancakeQuoter3: '0xb048bbc1ee6b733fffcfb9e9cef7375518e25997',
  infinityVault: '0x238a358808379702088667322f80ac48bad5e6c4', infinityCL: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b',
  infinityBin: '0xc697d2898e0d09264376196696c51d7abbbaa4a9', infinityRouter: '0xd9c500dff816a1da21a48a732d3498bf09dc9aeb',
  fourHelper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034', fourV1: '0xec4549cadce5da21df6e6422d448034b5233bfbc',
  fourV2: '0x5c952063c7fc8610ffdb798152d69f0b9550762b', fourSeller: '0x1c5c254efd04c51357f59667532e307bad9bd823',
  openFour: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3', openFourTools: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
  flap: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0', cheese: '0xd9cce715619fa9082d21375b6b37a3a0d99138f4',
};
export const RPC = 'https://bsc-rpc.publicnode.com';
export const BSC_NAMES = [...ORDINARY_NAMES, 'PancakeV2Adapter', 'PancakeV3Adapter', 'FstSwapV2Adapter', 'InfinityCLAdapter', 'InfinityBinAdapter',
  'FourMemeCurveAdapter', 'OpenFourCurveAdapter', 'CheeseCurveAdapter', 'FlapCurveAdapter', 'FourMemeReader', 'OpenFourReader', 'CheeseReader', 'FlapReader'];
export async function loadBscArtifacts() {
  const aliases = { SwapExecutor: 'SwapExecutorBsc', CandidatePools: 'CandidatePoolsBsc', FstSwapV2Adapter: 'UniswapV2Adapter', InfinityCLAdapter: 'PancakeInfinityAdapter', InfinityBinAdapter: 'PancakeInfinityAdapter' };
  const artifacts = Object.fromEntries(await Promise.all([...BSC_NAMES, 'CanonicalSwapExecutor'].map(async (name) => [name,
    JSON.parse(await fs.readFile(new URL('../artifacts/' + (name === 'CanonicalSwapExecutor' ? 'SwapExecutor' : aliases[name] ?? name) + '.json', import.meta.url), 'utf8'))])));
  const hashes = await bscSourceHashes();
  if (Object.values(artifacts).some((a) => !hashes.includes(a.sourceHash))) throw Error('BSC artifacts are stale; compile before validation or deployment');
  return artifacts;
}
export async function bscDeployment(options = {}) {
  const artifacts = await loadBscArtifacts();
  // Local constructor simulation only. Official seller getters are immutable;
  // live validation separately verifies its full runtime and real getter values.
  const selector = toFunctionSelector('FOUR_MEME_TOKEN_MANAGER()').slice(2);
  const sellerGetter = '0x60003560e01c63' + selector + '1473' + CHAIN.fourV2.slice(2) + '0260005260206000f3';
  return ordinaryDeployment({ ...options, chainId: 56, chain: CHAIN, artifacts, names: BSC_NAMES,
    dependencyCode: { [CHAIN.fourSeller]: sellerGetter },
    constructorArgs(name, contracts, owner) {
      const executor = contracts.SwapExecutor?.address;
      switch (name) {
        case 'SwapExecutor': return [owner, CHAIN.weth, CHAIN.usdg, CHAIN.fourV1, CHAIN.fourV2];
        case 'PancakeV2Adapter': return [executor, CHAIN.pancakeFactory2];
        case 'FstSwapV2Adapter': return [executor, CHAIN.fstFactory];
        case 'PancakeV3Adapter': return [executor, CHAIN.pancakeFactory3, CHAIN.pancakeQuoter3];
        case 'InfinityCLAdapter': case 'InfinityBinAdapter': return [executor, name === 'InfinityBinAdapter' ? CHAIN.infinityBin : CHAIN.infinityCL, CHAIN.infinityRouter, CHAIN.permit2, CHAIN.infinityVault, name === 'InfinityBinAdapter'];
        case 'FourMemeCurveAdapter': return [executor, CHAIN.fourHelper, CHAIN.fourV1, CHAIN.fourV2, CHAIN.fourSeller];
        case 'OpenFourCurveAdapter': return [executor, CHAIN.openFour, CHAIN.openFourTools];
        case 'CheeseCurveAdapter': return [executor, CHAIN.cheese];
        case 'FlapCurveAdapter': return [executor, CHAIN.flap, 8];
        case 'FourMemeReader': case 'OpenFourReader': case 'CheeseReader': case 'FlapReader': return [];
      }
    },
  });
}
// PublicNode supports simulation overrides but restricts transaction-receipt reads.
export const DEPLOYMENT = { chainId: 56, slug: 'bsc', network: bsc, chain: CHAIN, rpc: 'https://bsc-dataseed.bnbchain.org', create: bscDeployment, artifacts: loadBscArtifacts,
  routerVariant: 'bsc-official-payer-debit-v1',
  frontend({ core, market, contracts }) {
    for (const name of BSC_NAMES.filter((n) => n.endsWith('Adapter'))) core.contracts[name] = contracts[name];
    for (const name of BSC_NAMES.filter((n) => n.endsWith('Reader') || n.endsWith('CurveAdapter'))) market.contracts[name] = contracts[name];
    core.infinitySnapshots = true;
    core.sourceAdapters = Object.fromEntries([
      [CHAIN.factory2, 'UniswapV2Adapter'], [CHAIN.factory3, 'UniswapV3Adapter'], [CHAIN.manager, 'UniswapV4Adapter'],
      [CHAIN.pancakeFactory2, 'PancakeV2Adapter'], [CHAIN.pancakeFactory3, 'PancakeV3Adapter'],
      [CHAIN.fstFactory, 'FstSwapV2Adapter'],
      [CHAIN.infinityCL, 'InfinityCLAdapter'], [CHAIN.infinityBin, 'InfinityBinAdapter'],
    ].map(([source, name]) => [source, contracts[name]]));
  },
  async verifyBindings(client, fixture) {
    const e = fixture.contracts.SwapExecutor.address;
    const expected = {
      SwapExecutor: { fourManagerV1: CHAIN.fourV1, fourManagerV2: CHAIN.fourV2 },
      PancakeV2Adapter: { executor: e, factory: CHAIN.pancakeFactory2 },
      FstSwapV2Adapter: { executor: e, factory: CHAIN.fstFactory },
      PancakeV3Adapter: { executor: e, factory: CHAIN.pancakeFactory3, quoter: CHAIN.pancakeQuoter3 },
      InfinityCLAdapter: { executor: e, poolManager: CHAIN.infinityCL, router: CHAIN.infinityRouter, permit2: CHAIN.permit2, vault: CHAIN.infinityVault, bin: false },
      InfinityBinAdapter: { executor: e, poolManager: CHAIN.infinityBin, router: CHAIN.infinityRouter, permit2: CHAIN.permit2, vault: CHAIN.infinityVault, bin: true },
      FourMemeCurveAdapter: { executor: e }, OpenFourCurveAdapter: { executor: e }, CheeseCurveAdapter: { executor: e }, FlapCurveAdapter: { executor: e },
    };
    for (const [name, fields] of Object.entries(expected)) for (const [field, value] of Object.entries(fields)) {
      const actual = await client.readContract({ ...fixture.contracts[name], functionName: field });
      if (String(actual).toLowerCase() !== String(value).toLowerCase()) throw Error(`Binding mismatch: ${name}.${field}`);
    }
  },
  directory: new URL('../', import.meta.url), output: new URL('../../../../.tmp/bsc-swap/', import.meta.url) };
