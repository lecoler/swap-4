import fs from 'node:fs/promises';
import { xLayer } from '../../../xlayer/scripts/xlayer-chain.mjs';
import { ordinaryDeployment, ORDINARY_NAMES } from '../../shared/evm-deployment.mjs';
import { xlayerSourceHash } from './compile.mjs';
export const CHAIN = {
  weth: '0xe538905cf8410324e03a5a23c1c177a474d59b2b', usdg: '0x1e4a5963abfd975d8c9021ce480b42188849d41d',
  factory2: '0xdf38f24fe153761634be942f9d859f3dba857e95', factory3: '0x4b2ab38dbf28d31d467aa8993f6c2585981d6804',
  quoter3: '0xd1b797d92d87b688193a2b976efc8d577d204343', manager: '0x360e68faccca8ca495c1b759fd9eee466db9fb32',
  stateView: '0x76fd297e2d437cd7f76d50f01afe6160f86e9990', router: '0x1cd182c94fcf42277b80dbb9060f88024809e61e',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3', potato: '0x630db8e822805c82ca40a54dae02dd5ac31f7fcf',
  dyor: '0x2ccadb1e437aa9cdc741574bda154686b1f04c09', algebra: '0xd2480162aa7f02ead7bf4c127465446150d58452',
  algebraQuoter: '0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270',
};
export const RPC = 'https://rpc.xlayer.tech';
export const XLAYER_NAMES = [...ORDINARY_NAMES, 'PotatoV2Adapter', 'DyorV2Adapter', 'AlgebraV1Adapter'];
export async function loadXlayerArtifacts() {
  const aliases = { CandidatePools: 'CandidatePoolsXlayer', TokenPriceLens: 'TokenPriceLensXlayer', DyorV2Adapter: 'UniswapV2Adapter' };
  const artifacts = Object.fromEntries(await Promise.all(XLAYER_NAMES.map(async (name) => [name,
    JSON.parse(await fs.readFile(new URL('../artifacts/' + (aliases[name] ?? name) + '.json', import.meta.url), 'utf8'))])));
  const hash = await xlayerSourceHash();
  if (Object.values(artifacts).some((a) => a.sourceHash !== hash)) throw Error('X Layer artifacts are stale; compile before validation or deployment');
  return artifacts;
}
export const xlayerDeployment = async (options = {}) => ordinaryDeployment({ ...options, chainId: 196, chain: CHAIN,
  artifacts: options.artifacts ?? await loadXlayerArtifacts(), names: XLAYER_NAMES,
  constructorArgs(name, c) {
    if (name === 'PotatoV2Adapter' || name === 'DyorV2Adapter') return [c.SwapExecutor.address, name === 'PotatoV2Adapter' ? CHAIN.potato : CHAIN.dyor];
    if (name === 'AlgebraV1Adapter') return [c.SwapExecutor.address, CHAIN.algebra, CHAIN.algebraQuoter];
    if (name === 'TokenPriceLens') return [c.MarketLens.address, c.PoolClassifier.address, CHAIN.algebra];
  },
});
async function create(options) { return xlayerDeployment({ ...options, artifacts: await loadXlayerArtifacts() }); }
export const DEPLOYMENT = { chainId: 196, slug: 'xlayer', network: xLayer, chain: CHAIN, rpc: RPC, requestIntervalMs: 350,
  create, artifacts: loadXlayerArtifacts,
  frontend({ core, contracts }) {
    for (const name of ['PotatoV2Adapter', 'DyorV2Adapter', 'AlgebraV1Adapter']) core.contracts[name] = contracts[name];
    core.sourceAdapters = Object.fromEntries([[CHAIN.factory2, 'UniswapV2Adapter'], [CHAIN.factory3, 'UniswapV3Adapter'],
      [CHAIN.manager, 'UniswapV4Adapter'], [CHAIN.potato, 'PotatoV2Adapter'], [CHAIN.dyor, 'DyorV2Adapter'], [CHAIN.algebra, 'AlgebraV1Adapter']]
      .map(([source, name]) => [source, contracts[name]]));
    core.adapterMetadata = Object.fromEntries([
      ['PotatoV2Adapter', 'PotatoSwap V2', 2, 2500], ['DyorV2Adapter', 'DYORSwap V2', 2, 3000],
      ['AlgebraV1Adapter', 'QuickSwap Algebra V3', 3],
    ].map(([name, label, protocolType, fee]) => [contracts[name].toLowerCase(), { label, protocolType, ...(fee === undefined ? {} : { fee }) }]));
  },
  async verifyBindings(client, fixture) {
    const algebraFactory = await client.readContract({ ...fixture.contracts.TokenPriceLens, functionName: 'algebraFactory' });
    if (algebraFactory.toLowerCase() !== CHAIN.algebra) throw Error('Binding mismatch: TokenPriceLens.algebraFactory');
    for (const [name, factory, quoter] of [['PotatoV2Adapter', CHAIN.potato], ['DyorV2Adapter', CHAIN.dyor], ['AlgebraV1Adapter', CHAIN.algebra, CHAIN.algebraQuoter]]) {
      for (const [field, expected] of Object.entries({ executor: fixture.contracts.SwapExecutor.address, factory, ...(quoter ? { quoter } : {}) })) {
        const actual = await client.readContract({ ...fixture.contracts[name], functionName: field });
        if (actual.toLowerCase() !== expected.toLowerCase()) throw Error(`Binding mismatch: ${name}.${field}`);
      }
    }
  },
  directory: new URL('../', import.meta.url), output: new URL('../../../../.tmp/xlayer-swap/', import.meta.url) };
