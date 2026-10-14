import { base } from 'viem/chains';
import { parseAbi, serializeTransaction } from 'viem';
import { ordinaryDeployment, loadOrdinaryArtifacts, ORDINARY_NAMES, TAX_SAMPLE } from '../../shared/evm-deployment.mjs';

// Official Base dependencies; Universal Router 2.1.2 matches the adapter ABI.
export const CHAIN = {
  weth: '0x4200000000000000000000000000000000000006', usdg: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  factory2: '0x8909dc15e40173ff4699343b6eb8132c65e18ec6', factory3: '0x33128a8fc17869897dce68ed026d694621f6fdfd',
  quoter3: '0x3d4e44eb1374240ce5f1b871ab261cd16335b76a', manager: '0x498581ff718922c3f8e6a244956af099b2652b2b',
  stateView: '0xa3c0c9b65bad0b08107aa264b0f3db444b867a71', router: '0xd6145b2d3f379919e8cdeda7b97e37c4b2ca9c40',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3',
};
export const RPC = 'https://mainnet.base.org';
export { TAX_SAMPLE };
export const BASE_NAMES = ORDINARY_NAMES;
export const loadBaseArtifacts = loadOrdinaryArtifacts;
export const baseDeployment = (options) => ordinaryDeployment({ ...options, chainId: 8453, chain: CHAIN });
const feeAbi = parseAbi(['function getL1FeeUpperBound(uint256) view returns(uint256)', 'function getOperatorFee(uint256) view returns(uint256)']);
export async function extraFees(client, transaction) {
  const bytes = serializeTransaction({ ...transaction, chainId: 8453, type: 'legacy' });
  const address = '0x420000000000000000000000000000000000000f';
  const [l1, operator] = await Promise.all([
    client.readContract({ address, abi: feeAbi, functionName: 'getL1FeeUpperBound', args: [BigInt((bytes.length - 2) / 2)] }),
    client.readContract({ address, abi: feeAbi, functionName: 'getOperatorFee', args: [transaction.gas] }),
  ]);
  return l1 + operator;
}
export const DEPLOYMENT = { chainId: 8453, slug: 'base', network: base, chain: CHAIN, rpc: RPC,
  create: baseDeployment, artifacts: loadBaseArtifacts, extraFees,
  directory: new URL('../', import.meta.url), output: new URL('../../../../.tmp/base-swap/', import.meta.url) };
