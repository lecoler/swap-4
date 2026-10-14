import '../fixtures/legacy-bsc-profile';
import { encodeFunctionResult } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { handlerDetectAbi } from '../../src/ecosystems/evm/domains/handler/handler-detect-abi';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  clearCustomTokenImportProbeCache,
  probeCustomTokenImport,
} from '../../src/ecosystems/evm/domains/tokens/custom-token-import-probe';
import { clearTokenBalanceCache } from '../../src/ecosystems/evm/domains/wallet/token-balances';
import { BSC_SELECTION_CAPABILITY } from '../../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/bsc-selection-capability';
import { runSelectionOrchestrator } from '../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator';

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
const migratedOpenFour = token('LBD', '0x186c561DB134466a444A6aA75F9Ecb0b3d93FFFf');

const detectFourData = encodeFunctionResult({ abi: handlerDetectAbi, functionName: 'detectTokenPoolTypes', result: [1n] });

describe('runSelectionOrchestrator', () => {
  beforeEach(() => {
    clearCustomTokenImportProbeCache();
    clearTokenBalanceCache();
  });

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

  it('falls back to the standard mode when an OpenFour token has migrated', async () => {
    const phaseItemId = `openfour.tokenPhase.${migratedOpenFour.address.toLowerCase()}`;
    const execute = vi.fn().mockResolvedValue({
      items: {
        'handler.detectTokenPoolTypes': {
          success: true,
          returnData: '0x',
          value: { [migratedOpenFour.address.toLowerCase()]: 'openfour' },
        },
        [phaseItemId]: { success: true, returnData: '0x', value: 3 },
      },
      values: {
        'handler.detectTokenPoolTypes': { [migratedOpenFour.address.toLowerCase()]: 'openfour' },
        [phaseItemId]: 3,
      },
    });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: migratedOpenFour,
      owner: '0x1111111111111111111111111111111111111111',
      execute,
      capability: BSC_SELECTION_CAPABILITY,
    });

    expect(result.mode).toBe('unified');
    expect(result.poolKinds[migratedOpenFour.address.toLowerCase()]).toBe('routefi');
    expect(result.warning).toBeUndefined();
  });

  it('keeps the OpenFour mode while the token is still in an internal phase', async () => {
    const phaseItemId = `openfour.tokenPhase.${migratedOpenFour.address.toLowerCase()}`;
    const execute = vi.fn().mockResolvedValue({
      items: {
        'handler.detectTokenPoolTypes': {
          success: true,
          returnData: '0x',
          value: { [migratedOpenFour.address.toLowerCase()]: 'openfour' },
        },
        [phaseItemId]: { success: true, returnData: '0x', value: 2 },
      },
      values: {
        'handler.detectTokenPoolTypes': { [migratedOpenFour.address.toLowerCase()]: 'openfour' },
        [phaseItemId]: 2,
      },
    });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: migratedOpenFour,
      execute,
      capability: BSC_SELECTION_CAPABILITY,
    });

    expect(result.mode).toBe('openfour');
    expect(result.poolKinds[migratedOpenFour.address.toLowerCase()]).toBe('openfour');
  });

  it('fails closed to the standard mode when an OpenFour phase cannot be read', async () => {
    const execute = vi.fn().mockResolvedValue({
      items: {
        'handler.detectTokenPoolTypes': {
          success: true,
          returnData: '0x',
          value: { [migratedOpenFour.address.toLowerCase()]: 'openfour' },
        },
      },
      values: {
        'handler.detectTokenPoolTypes': { [migratedOpenFour.address.toLowerCase()]: 'openfour' },
      },
    });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: migratedOpenFour,
      execute,
      capability: BSC_SELECTION_CAPABILITY,
    });

    expect(result.mode).toBe('unified');
    expect(result.poolKinds[migratedOpenFour.address.toLowerCase()]).toBe('routefi');
    expect(result.warning).toBeTruthy();
  });

  it('retries failed Handler detect three times and falls back to Unified with warning', async () => {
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
    expect(result.mode).toBe('unified');
    expect(result.warning).toBeTruthy();
    expect(result.poolKinds[four.address.toLowerCase()]).toBe('routefi');
  });

  it('reuses a fresh import probe balance and pool kind in the next selection', async () => {
    const owner = '0x1111111111111111111111111111111111111111';
    await probeCustomTokenImport(56, four.address, {
      owner,
      knownTokens: [four],
      execute: vi.fn().mockResolvedValue({
        items: {},
        values: {
          'import.balance': { raw: 5n },
          'import.handlerPoolKind': { [four.address.toLowerCase()]: 'fourmeme' },
        },
      }),
    });
    const execute = vi.fn().mockResolvedValue({ items: {}, values: {} });

    const result = await runSelectionOrchestrator({
      chainId: 56,
      tokenIn: four,
      tokenOut: usdt,
      owner,
      execute,
    });

    const itemIds = execute.mock.calls[0][0].plan.items.map((item: { id: string }) => item.id);
    expect(itemIds).not.toContain('handler.detectTokenPoolTypes');
    expect(itemIds).not.toContain(`balance.56:${four.address.toLowerCase()}`);
    expect(result.mode).toBe('fourmeme');
    expect(result.balances[`56:${four.address.toLowerCase()}`]?.formatted).toBe('0.000000000000000005');
  });
});
