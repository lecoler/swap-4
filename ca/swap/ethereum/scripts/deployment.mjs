import { mainnet } from 'viem/chains';
import { ordinaryDeployment, loadOrdinaryArtifacts, ORDINARY_NAMES, TAX_SAMPLE } from '../../shared/evm-deployment.mjs';
// Canonical Ethereum dependencies, verified by the read-only validation command.
export const CHAIN = {
  weth: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', usdg: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  factory2: '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f', factory3: '0x1f98431c8ad98523631ae4a59f267346ea31f984',
  quoter3: '0x61ffe014ba17989e743c5f6cb21bf9697530b21e', manager: '0x000000000004444c5dc75cb358380d2e3de08a90',
  stateView: '0x7ffe42c4a5deea5b0fec41c94c136cf115597227', router: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3',
};
export const RPC = 'https://ethereum-rpc.publicnode.com';

export { TAX_SAMPLE };
export const ETHEREUM_NAMES = ORDINARY_NAMES;
export const loadEthereumArtifacts = loadOrdinaryArtifacts;
export const ethereumDeployment = (options) => ordinaryDeployment({ ...options, chainId: 1, chain: CHAIN });
export const DEPLOYMENT = { chainId: 1, slug: 'ethereum', network: mainnet, chain: CHAIN, rpc: RPC,
  create: ethereumDeployment, artifacts: loadEthereumArtifacts,
  directory: new URL('../', import.meta.url), output: new URL('../../../../.tmp/ethereum-subgraph/', import.meta.url) };
