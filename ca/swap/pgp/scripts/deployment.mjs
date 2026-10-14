import fs from 'node:fs/promises';
import { defineChain } from 'viem';
import { ordinaryDeployment } from '../../shared/evm-deployment.mjs';
import { pgpSourceHash } from './compile.mjs';
import { estimateWithOverrides } from './estimate-gas.mjs';
export const RPC = 'https://api.elastos.io/pg';
export const CHAIN = {
  weth: '0x1369a5f999618607bb0bb92892ef69e2233f88f8', usdg: '0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b',
  factory2: '0x0f7a4ebda3e4b70493bc7b10e77299e4a0ef8681', router: '0x3f67bdfb5003723e70bf18c7f6239814a2437ba8',
  fist: '0x800e5c441b84a3e809e2ec922beee9f32f954b11', anchorHandler: '0x44a47a0e5ddc5cdcbac4dbdd3259c3381d4e76f3',
  anchorQuoteEngine: '0x297322d895026faef94f3c0d2581685cba470a8a',
};
export const PGP_NAMES = ['SwapExecutor', 'CandidatePools', 'FixedRouteQuoter', 'PathQuoter', 'UniswapV2Adapter',
  'MarketLens', 'PoolClassifier', 'TokenPriceLens', 'TaxSimulator'];
export async function loadPgpArtifacts() {
  const aliases = { CandidatePools: 'CandidatePoolsPgp', TokenPriceLens: 'TokenPriceLensPgp' };
  const artifacts = Object.fromEntries(await Promise.all([...PGP_NAMES, 'CanonicalSwapExecutor'].map(async (name) => [name,
    JSON.parse(await fs.readFile(new URL('../artifacts/' + (aliases[name] ?? name) + '.json', import.meta.url), 'utf8'))])));
  const hash = await pgpSourceHash();
  if (PGP_NAMES.some((name) => artifacts[name].sourceHash !== hash)) throw Error('PGP artifacts are stale; compile first');
  return artifacts;
}
export const pgpDeployment = async (options = {}) => ordinaryDeployment({ ...options, chainId: 860621, chain: CHAIN,
  artifacts: options.artifacts ?? await loadPgpArtifacts(), names: PGP_NAMES,
  constructorArgs(name, c) {
    if (name === 'TokenPriceLens') return [c.MarketLens.address, c.PoolClassifier.address, CHAIN.anchorHandler, CHAIN.anchorQuoteEngine, CHAIN.usdg];
  },
});
export const DEPLOYMENT = {
  chainId: 860621, slug: 'pgp', chain: CHAIN, rpc: RPC, routerVariant: 'pgp-shanghai-storage',
  network: defineChain({ id: 860621, name: 'PGP', nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } }),
  create: pgpDeployment, artifacts: loadPgpArtifacts,
  estimateDeploymentGas: estimateWithOverrides,
  frontend({ core, contracts }) {
    core.sourceAdapters = { [CHAIN.factory2]: contracts.UniswapV2Adapter };
    core.adapterMetadata = { [contracts.UniswapV2Adapter.toLowerCase()]: { label: 'PGPSwap V2', protocolType: 2, fee: 3000 } };
  },
  async verifyBindings(client, fixture) {
    for (const [functionName, expected] of Object.entries({ anchorHandler: CHAIN.anchorHandler, anchorQuoteEngine: CHAIN.anchorQuoteEngine, anchorToken: CHAIN.usdg })) {
      const actual = await client.readContract({ ...fixture.contracts.TokenPriceLens, functionName });
      if (actual.toLowerCase() !== expected) throw Error(`Binding mismatch: TokenPriceLens.${functionName}`);
    }
  },
  directory: new URL('../', import.meta.url), output: new URL('../../../../.tmp/pgp-swap/', import.meta.url),
};
