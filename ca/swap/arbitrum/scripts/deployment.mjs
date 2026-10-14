import { arbitrum } from 'viem/chains';
import { ordinaryDeployment, loadOrdinaryArtifacts, TAX_SAMPLE } from '../../shared/evm-deployment.mjs';

export const CHAIN = {
  weth: '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', usdg: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  factory2: '0xf1d7cc64fb4452f05c498126312ebe29f30fbcf9', factory3: '0x1f98431c8ad98523631ae4a59f267346ea31f984',
  quoter3: '0x61ffe014ba17989e743c5f6cb21bf9697530b21e', manager: '0x360e68faccca8ca495c1b759fd9eee466db9fb32',
  stateView: '0x76fd297e2d437cd7f76d50f01afe6160f86e9990', router: '0x2d01411773c8c24805306e89a41f7855c3c4fe65',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3',
};
export const RPC = 'https://arb1.arbitrum.io/rpc';
export { TAX_SAMPLE };
export const arbitrumDeployment = (options) => ordinaryDeployment({ ...options, chainId: 42161, chain: CHAIN });
// Nitro eth_estimateGas includes L1 posting costs in L2 gas units; do not add OP Stack fees.
export const DEPLOYMENT = { chainId: 42161, slug: 'arbitrum', network: arbitrum, chain: CHAIN, rpc: RPC,
  create: arbitrumDeployment, artifacts: loadOrdinaryArtifacts,
  directory: new URL('../', import.meta.url), output: new URL('../../../../.tmp/arbitrum-swap/', import.meta.url) };
