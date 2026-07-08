import { getAddress } from 'viem';

export const BSC_HANDLER_CHAIN_ID = 56;

// BSC 主网 Handler 部署地址；来源：contracts/README.md 与 BscScan 部署记录。
// RouteFi V1 Pure Onchain 新 Handler 仍待部署；生产合并前必须替换为新地址。
export const BSC_HANDLER_ADDRESS = getAddress('0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1');

// Handler 测税路径固定用 0.001 BNB 做 eth_call 显式 value 模拟，不走合约预充值分支。
export const HANDLER_TAX_SAMPLE_WEI = 1_000_000_000_000_000n;

// 宽松测税的最小输出值，避免 minOut=0 触发合约侧保护。
export const HANDLER_TAX_MIN_OUT = 1n;

// 转账税探针地址只在 eth_call 临时状态里接收测试转账。
// 不用 0 / dead，避免代币把销毁地址列入免税名单后把普通转账税误判为 0。
export const HANDLER_TAX_TRANSFER_PROBE_ADDRESS = getAddress('0x7a6f5c1000000000000000000000000000000000');

export function isHandlerSupportedChain(chainId: number): boolean {
  return chainId === BSC_HANDLER_CHAIN_ID;
}

export function getHandlerAddress(chainId: number): typeof BSC_HANDLER_ADDRESS | undefined {
  return isHandlerSupportedChain(chainId) ? BSC_HANDLER_ADDRESS : undefined;
}
