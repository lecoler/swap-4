import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executeSolanaTrade } from '../../src/ecosystems/solana/pages/solana-trade-execution';
import { SOL_NATIVE_TOKEN_ID, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';

const runtime = vi.hoisted(() => ({
  wrap: vi.fn(), unwrap: vi.fn(), swap: vi.fn(), send: vi.fn(),
}));
vi.mock('../../src/ecosystems/solana/domains/sdk-runtime', () => ({ loadSolanaSdkModule: (load: () => unknown) => load() }));
vi.mock('../../src/ecosystems/solana/domains/wrap', () => ({ createWrapSolTransaction: runtime.wrap, createUnwrapSolTransaction: runtime.unwrap }));
vi.mock('../../src/ecosystems/solana/domains/wallet', () => ({ sendSolanaTransaction: runtime.send }));
vi.mock('../../src/ecosystems/solana/domains/swap', () => ({ executeSolanaSwap: runtime.swap }));

function intent(): Parameters<typeof executeSolanaTrade>[0] {
  const token = (mint: string) => ({ mint, id: mint, symbol: mint, name: mint, decimals: 9 });
  return {
    walletAddress: 'account',
    provider: {} as never,
    trade: { inputToken: token(SOL_NATIVE_TOKEN_ID), outputToken: token(WSOL_MINT), inputAmount: '100', outputAmount: '100' },
    priorityLevel: 'high',
    dynamicSlippage: true,
    getConnection: vi.fn(async () => ({}) as never),
    isCurrent: () => true,
    onSubmitted: vi.fn(),
  };
}

describe('Solana trade intent execution', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    runtime.wrap.mockResolvedValue('wrapped');
    runtime.unwrap.mockResolvedValue('unwrapped');
    runtime.send.mockImplementation(async (_provider, _transaction, _connection, options) => {
      options.onSubmitted('signature');
      return 'signature';
    });
  });

  it.each(['wrap', 'unwrap'] as const)('preserves %s construction and submitted notification', async (type) => {
    const input = intent();
    if (type === 'unwrap') [input.trade.inputToken, input.trade.outputToken] = [input.trade.outputToken, input.trade.inputToken];
    expect(await executeSolanaTrade(input)).toEqual({ type, signature: 'signature' });
    expect(input.onSubmitted).toHaveBeenCalledWith('signature', type);
    expect(runtime[type]).toHaveBeenCalledTimes(1);
    expect(runtime.swap).not.toHaveBeenCalled();
  });

  it('does not construct or open the wallet after the connection wait invalidates the intent', async () => {
    const input = intent();
    input.getConnection = async () => { input.isCurrent = () => false; return {} as never; };
    await expect(executeSolanaTrade(input)).rejects.toThrow();
    expect(runtime.wrap).not.toHaveBeenCalled();
    expect(runtime.send).not.toHaveBeenCalled();
  });

  it('rechecks the intent after transaction construction and before opening the wallet', async () => {
    const input = intent();
    runtime.wrap.mockImplementation(async () => { input.isCurrent = () => false; return 'stale'; });
    await expect(executeSolanaTrade(input)).rejects.toThrow();
    expect(runtime.send).not.toHaveBeenCalled();
  });

  it('passes swap settings and guards the wallet callback even after the swap API wait', async () => {
    const input = intent();
    input.trade.outputToken = { ...input.trade.outputToken, mint: 'token2022', isToken2022: true };
    input.trade.quoteResponse = { inputMint: SOL_NATIVE_TOKEN_ID, outputMint: 'token2022', inAmount: '100', outAmount: '50' };
    runtime.swap.mockImplementation(async (options) => {
      expect(options).toMatchObject({ dynamicSlippage: true, priorityLevel: 'high', hasToken2022: true });
      input.isCurrent = () => false;
      return options.sendTransaction(input.provider, 'stale', {});
    });
    await expect(executeSolanaTrade(input)).rejects.toThrow();
    expect(runtime.send).not.toHaveBeenCalled();
  });
});
