import { encodeFunctionResult } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { handlerDetectAbi } from '../../src/ecosystems/evm/domains/handler/handler-detect-abi';
import { runSelectionOrchestrator } from '../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

function token(symbol: string, address: string, overrides: Partial<Token> = {}): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    name: symbol,
    decimals: 18,
    ...overrides,
  };
}

const bnb = token('BNB', ZERO_ADDRESS);
const wbnb = token('WBNB', '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c');
const usdt = token('USDT', '0x55d398326f99059ff775485246999027b3197955');
const four = token('FOUR', '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444');

const detectFourData = encodeFunctionResult({ abi: handlerDetectAbi, functionName: 'detectTokenPoolTypes', result: [1n] });

describe('runSelectionOrchestrator', () => {
  it('detects native-wrap before Handler detect while still reading balances', async () => {
    const execute = vi.fn().mockResolvedValue({
      items: {},
      values: {},
    });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: wbnb,
      owner: '0x1111111111111111111111111111111111111111',
      execute,
    });

    expect(result.mode).toBe('native-wrap');
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0].plan.items.some((item: { id: string }) => item.id === 'handler.detectTokenPoolTypes')).toBe(false);
    expect(execute.mock.calls[0][0].plan.items.some((item: { id: string }) => item.id.startsWith('balance.'))).toBe(true);
  });

  it('resolves internal mode from one selection aggregate and does not read allowance', async () => {
    const execute = vi.fn().mockResolvedValue({
      items: {
        'handler.detectTokenPoolTypes': { success: true, returnData: detectFourData, value: { [four.address.toLowerCase()]: 'fourmeme' } },
      },
      values: {
        'handler.detectTokenPoolTypes': { [four.address.toLowerCase()]: 'fourmeme' },
      },
    });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: four,
      tokenOut: usdt,
      owner: '0x1111111111111111111111111111111111111111',
      execute,
    });

    expect(result.mode).toBe('fourmeme');
    expect(result.poolKinds[four.address.toLowerCase()]).toBe('fourmeme');
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0].plan.items.some((item: { id: string }) => item.id.toLowerCase().includes('allowance'))).toBe(false);
  });

  it('retries failed Handler detect three times and falls back to routefi with warning', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        items: { 'handler.detectTokenPoolTypes': { success: false, returnData: '0x' } },
        values: {},
      })
      .mockResolvedValue({
        items: { 'handler.detectTokenPoolTypes': { success: false, returnData: '0x' } },
        values: {},
      });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: four,
      tokenOut: usdt,
      owner: '0x1111111111111111111111111111111111111111',
      execute,
    });

    expect(execute).toHaveBeenCalledTimes(4);
    expect(result.mode).toBe('routefi');
    expect(result.warning).toBeTruthy();
    expect(result.poolKinds[four.address.toLowerCase()]).toBe('routefi');
  });
});
