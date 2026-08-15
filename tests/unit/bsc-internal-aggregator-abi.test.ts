import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getAddress, isAddress, toFunctionSelector } from 'viem';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { BSC_INTERNAL_AGGREGATOR_QUOTE_ABI } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-quote-abi';
import { BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-executor-abi';

describe('BSC 内盘聚合最小 ABI', () => {
  const quoteReference = JSON.parse(readFileSync(resolve(
    process.cwd(),
    'docs/references/bsc-internal-market-aggregator/quote-engine-v1.abi.json',
  ), 'utf8')) as Array<{ type: string; name?: string }>;
  const executorReference = JSON.parse(readFileSync(resolve(
    process.cwd(),
    'docs/references/bsc-internal-market-aggregator/swap-executor-v1.abi.json',
  ), 'utf8')) as Array<{ type: string; name?: string }>;

  it('只收录首版固定路线所需函数', () => {
    expect(BSC_INTERNAL_AGGREGATOR_QUOTE_ABI.map((item) => item.name)).toEqual([
      'hashRoute',
      'quoteBestExactInput',
      'quoteRouteExactInput',
    ]);
    expect(BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI.map((item) => item.name)).toEqual([
      'swapExactInputWithRoute',
    ]);
  });

  it('不收录 Exact Output 或 swapBest 入口', () => {
    const names = [
      ...BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
      ...BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI,
    ].map((item) => item.name);
    expect(names.some((name) => /ExactOutput|swapBest/.test(name))).toBe(false);
    expect(toFunctionSelector('swapExactInputWithRoute((address,address,uint256,uint256,uint8),((uint8,bytes32,address,address,address,address,uint24,bytes,uint8)[],uint8,bytes32),uint256,address,uint256)'))
      .toMatch(/^0x[0-9a-f]{8}$/);
  });

  it('生产最小 ABI selector 与稳定参考 JSON 一致', () => {
    for (const item of BSC_INTERNAL_AGGREGATOR_QUOTE_ABI) {
      const reference = quoteReference.find((candidate) => candidate.type === 'function' && candidate.name === item.name);
      expect(reference, item.name).toBeDefined();
      expect(toFunctionSelector(item)).toBe(toFunctionSelector(
        reference as Parameters<typeof toFunctionSelector>[0],
      ));
    }
    for (const item of BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI) {
      const reference = executorReference.find((candidate) => candidate.type === 'function' && candidate.name === item.name);
      expect(reference, item.name).toBeDefined();
      expect(toFunctionSelector(item)).toBe(toFunctionSelector(
        reference as Parameters<typeof toFunctionSelector>[0],
      ));
    }
  });

  it('固定两个用户入口地址与只读验证 Adapter 的来源语义', () => {
    const contracts = BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts;
    expect(contracts.quoteEngine).toBe('0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2');
    expect(contracts.swapExecutor).toBe('0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F');
    expect(contracts.approvalSpender).toBe(contracts.swapExecutor);
    expect(contracts.internalMarketAdapter).toBe('0x720C2f2bB38844081B08DCFBCE70DBB3DC777323');
    for (const address of Object.values(contracts)) {
      expect(isAddress(address)).toBe(true);
      expect(getAddress(address)).toBe(address);
    }
    const fourMemeSellSpender = BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.venues.fourmeme.sellApprovalSpender;
    expect(fourMemeSellSpender).toBe('0x5c952063c7fc8610FFDB798152D69F0B9550762b');
    expect(getAddress(fourMemeSellSpender!)).toBe(fourMemeSellSpender);
  });
});
