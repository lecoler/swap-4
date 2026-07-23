import { describe, expect, it } from 'vitest';
import { formatOnChainError, isUserRejectedError } from '../../src/shared/errors/onchain-error';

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

  it('keeps non-wallet errors readable', () => {
    expect(formatOnChainError(new Error('insufficient funds'))).toBe('insufficient funds');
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
});
