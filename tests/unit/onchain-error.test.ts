import { describe, expect, it } from 'vitest';
import {
  formatOnChainError,
  isUserRejectedError,
} from '../../src/shared/errors/onchain-error';
import { formatLiquidityOnChainError } from '../../src/ecosystems/evm/features/liquidity/liquidity-onchain-error';

describe('formatOnChainError', () => {
  it('hides viem wallet request details when the user rejects a request', () => {
    const error = new Error(
      'User rejected the request. Request Arguments: from: 0x489988d19a52a5a2f450f057f4adec9028a70eda to: 0xac23b90a79504865d52b49b327328411a23d4db2 data: 0x095ea7b3 Details: User rejected the request. Version: viem@2.51.3',
    );

    expect(formatOnChainError(error)).toBe('用户已取消');
  });

  it('detects wallet rejection from provider error codes', () => {
    expect(isUserRejectedError({ code: 4001, message: 'User rejected request' })).toBe(true);
    expect(formatOnChainError({ code: 'ACTION_REJECTED', message: 'rejected' })).toBe('用户已取消');
  });

  it('detects wallet rejection from nested causes', () => {
    const error = {
      message: 'Transaction failed',
      cause: {
        shortMessage: 'User rejected the request.',
      },
    };

    expect(formatOnChainError(error)).toBe('用户已取消');
  });

  it('detects wallet rejection hidden by a generic JSON-RPC wrapper', () => {
    const error = {
      code: -32603,
      message: 'Internal JSON-RPC error.',
      data: {
        originalError: {
          code: 4001,
          message: 'Request cancelled by user',
        },
      },
    };

    expect(isUserRejectedError(error)).toBe(true);
    expect(formatOnChainError(error)).toBe('用户已取消');
  });

  it('keeps non-wallet errors readable', () => {
    expect(formatOnChainError(new Error('insufficient funds'))).toBe('insufficient funds');
  });

  it('localizes Solana compute-budget and blockhash-expiry failures', () => {
    expect(formatOnChainError(new Error(
      'Solana transaction simulation failed: {"InstructionError":[1,"ComputationalBudgetExceeded"]}',
    ))).toBe('Solana 交易所需计算单元不足，请刷新报价后重试。');
    expect(formatOnChainError(new Error(
      'Solana transaction expired before confirmation',
    ))).toBe('Solana 交易已过期，请刷新报价后重试。');
  });

  it('removes RPC URLs and calldata from rendered errors', () => {
    const message = formatOnChainError(new Error(
      'RPC Request failed. URL: https://rpc.example Request body: {"method":"eth_call"} '
      + 'Raw Call Arguments: data: 0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ));

    expect(message).toBe('RPC Request failed.');
    expect(message).not.toContain('https://');
    expect(message).not.toContain('0xaaaaaaaa');
  });

  it('uses the provided fallback when the error has no readable message', () => {
    expect(formatOnChainError({ foo: 'bar' }, '交易提交失败')).toBe('交易提交失败');
  });

  it('localizes wallet pending-request errors without exposing calldata', () => {
    const error = new Error(
      'Transaction creation failed. Request Arguments: data: 0xabcdef '
      + 'Details: there is a pending request, please request after it resolved Version: viem@2.53.1',
    );

    expect(formatLiquidityOnChainError(error)).toBe(
      '交易创建失败。存在待处理请求，请在请求处理完成后再次尝试。',
    );
  });

  it('explains Pancake transferFrom failures without blaming slippage', () => {
    expect(formatLiquidityOnChainError(new Error(
      'Execution reverted with reason: TransferHelper: TRANSFER_FROM_FAILED',
    ))).toBe('代币转账失败。请检查最新余额和授权额度；代币合约也可能限制了该金额或地址。');
  });

  it('maps Pancake V2 ratio movement to the configured slippage limit', () => {
    expect(formatLiquidityOnChainError(new Error(
      'execution reverted: PancakeRouter: INSUFFICIENT_B_AMOUNT',
    ))).toBe('池子比例变化已超出滑点限制，请刷新交易对或提高滑点上限。');
  });

  it('keeps safe Details text while removing request arguments and version metadata', () => {
    const error = {
      message: 'Transaction creation failed. Request Arguments: data: 0xabcdef',
      details: 'execution reverted: pool is not initialized Version: viem@2.53.1',
    };

    const message = formatLiquidityOnChainError(error);
    expect(message).toContain('Transaction creation failed.');
    expect(message).toContain('详情: execution reverted: pool is not initialized');
    expect(message).not.toContain('0xabcdef');
    expect(message).not.toContain('viem@');
  });

  it('localizes a stale fee cap without exposing the wallet address or raw fee values', () => {
    const message = formatLiquidityOnChainError(new Error(
      'max fee per gas less than block base fee: address 0x1111111111111111111111111111111111111111, '
      + 'maxFeePerGas: 20140000 baseFee: 20540000',
    ));

    expect(message).toBe('当前设置的 Gas 价格低于网络要求。');
    expect(message).not.toContain('0x1111111111111111111111111111111111111111');
    expect(message).not.toContain('20140000');
  });
});
