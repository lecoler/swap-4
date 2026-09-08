import { act, cleanup, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiquidityActionHandlers, type UseLiquidityActionHandlersInput } from '../../src/ecosystems/evm/features/liquidity/page/use-liquidity-action-handlers';
import { useLiquiditySubmit } from '../../src/ecosystems/evm/features/liquidity/use-liquidity-submit';
import { formatLiquidityOnChainError } from '../../src/ecosystems/evm/features/liquidity/liquidity-onchain-error';
import { resolveV3Range, type V3RangeInput } from '../../src/ecosystems/evm/features/liquidity/math/v3-range';
import { getLiquidityDexConfig } from '../../src/ecosystems/evm/features/liquidity/config/dex-config';
import type { LiquidityTxPlan } from '../../src/ecosystems/evm/features/liquidity/types';

const mocks = vi.hoisted(() => ({
  buildAdd: vi.fn(),
  buildIncrease: vi.fn(),
  approvalTxs: vi.fn(),
  balanceShortfalls: vi.fn(),
  submitTx: vi.fn(),
  submitApprovals: vi.fn(),
  atomicBatch: vi.fn(),
  batchSupport: vi.fn(),
  pending: vi.fn(),
}));
vi.mock('../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry', () => ({
  loadLiquidityAdapter: async () => ({ buildAddLiquidityTx: mocks.buildAdd, buildIncreaseLiquidityTx: mocks.buildIncrease }),
}));
vi.mock('../../src/ecosystems/evm/features/liquidity/liquidity-transactions', () => ({
  resolveLiquidityApprovalTxs: mocks.approvalTxs,
  resolveLiquidityBalanceShortfalls: mocks.balanceShortfalls,
  submitLiquidityApprovalTxs: mocks.submitApprovals,
  submitLiquidityTx: mocks.submitTx,
  resolveLiquidityGasOverrides: async () => ({}),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/tx-batch', () => ({ submitAtomicBatchIfAvailable: mocks.atomicBatch }));
vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache', () => ({ loadAtomicBatchSupport: mocks.batchSupport }));

const validRange: V3RangeInput = {
  mode: 'manual',
  manualSource: 'price',
  priceLowerInput: '0.001',
  priceUpperInput: '0.002',
  tickLowerInput: '-100',
  tickUpperInput: '100',
  tickSpacing: 1,
  token0Decimals: 18,
  token1Decimals: 18,
};
const tx: LiquidityTxPlan = { to: '0x3333333333333333333333333333333333333333', data: '0xabcd', description: 'test mint' };
const provider = { async request<T>() { return undefined as T; } };
let current!: ReturnType<typeof useLiquidityActionHandlers> & { actionError: string; };

function Harness({ overrides = {} }: { overrides?: Partial<UseLiquidityActionHandlersInput>; }) {
  const submit = useLiquiditySubmit({
    labels: {
      submitting: 'submitting',
      approvingTokens: 'approving',
      initializingPool: 'initializing',
      burningEmptyPosition: 'burning',
      submitted: 'submitted',
      actionFailed: 'failed',
    },
    formatError: formatLiquidityOnChainError,
  });
  const input: UseLiquidityActionHandlersInput = {
    approvalMode: 'exact',
    amountA: '0.5',
    amountB: '0.0005',
    batchGasSavingEnabled: false,
    canBuildClRangeAction: true,
    canBuildV3Action: true,
    chainId: 56,
    refreshDefaultGasPrice: async () => undefined,
    dexType: 'pancake-v3',
    hasInsufficientLiquidityBalance: false,
    initialPriceInput: '',
    liquiditySubmitting: submit.liquiditySubmitting,
    hasV3ClaimableYield: false,
    onAddLiquidityConfirmed: vi.fn(),
    reloadBalances: vi.fn(),
    reloadPool: vi.fn(),
    reloadPosition: vi.fn(),
    removeLiquidityButtonState: { disabled: true, label: '' },
    removePercent: '100',
    runLiquiditySubmit: submit.runLiquiditySubmit,
    selectedConfig: getLiquidityDexConfig(56, 'pancake-v3'),
    selectedFeeTier: { fee: 100, label: '0.01%', tickSpacing: 1 },
    selectedGasSpeed: 'default',
    selectedPositionId: '',
    setActionError: submit.setActionError,
    setPendingAddLiquidityApproval: mocks.pending,
    slippageBps: 100,
    tickLowerInput: '-100',
    tickUpperInput: '100',
    tokenA: { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', decimals: 18 },
    tokenB: { chainId: 56, address: '0x0000000000000000000000000000000000000000', symbol: 'BNB', decimals: 18 },
    v3AddMode: 'mint',
    v3RangeInput: validRange,
    v3PoolNeedsInitialization: false,
    wallet: { provider, walletId: 'metamask', account: '0x1111111111111111111111111111111111111111', chainId: 56 },
    ...overrides,
  };
  current = { ...useLiquidityActionHandlers(input), actionError: submit.actionError };
  return null;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.buildAdd.mockResolvedValue(tx);
  mocks.buildIncrease.mockResolvedValue(tx);
  mocks.approvalTxs.mockResolvedValue([]);
  mocks.balanceShortfalls.mockResolvedValue([]);
  mocks.submitApprovals.mockResolvedValue([]);
  // No real wallet request or receipt is needed for the boundary assertions.
  mocks.submitTx.mockImplementation(async (_wallet, _tx, options) => { options.assertBeforeWalletRequest?.(); return ''; });
  mocks.atomicBatch.mockResolvedValue({ submitted: false });
  mocks.batchSupport.mockResolvedValue(true);
});
afterEach(cleanup);

describe('liquidity add range and current-form guard', () => {
  it.each(['', '-1', '0.003'])('rejects invalid manual price %j before constructing or approving a transaction', async (lower) => {
    render(<Harness overrides={{ v3RangeInput: { ...validRange, priceLowerInput: lower } }} />);
    await act(async () => { await current.submitAddLiquidity(); });
    expect(current.actionError).toBe('请输入有效的价格区间。');
    expect(mocks.buildAdd).not.toHaveBeenCalled();
    expect(mocks.submitApprovals).not.toHaveBeenCalled();
    expect(mocks.submitTx).not.toHaveBeenCalled();
  });

  it('builds from visible valid prices instead of old tick fields', async () => {
    render(<Harness />);
    await act(async () => { await current.submitAddLiquidity(); });
    expect(current.actionError).toBe('');
    expect(mocks.buildAdd).toHaveBeenCalledWith(expect.objectContaining(resolveV3Range(validRange)!));
    expect(mocks.submitTx).toHaveBeenCalledWith(expect.anything(), tx, expect.objectContaining({ assertBeforeWalletRequest: expect.any(Function) }));
  });

  it('rejects an invalid manual range even after approval has previously been confirmed', async () => {
    render(<Harness overrides={{
      v3RangeInput: { ...validRange, priceLowerInput: '' },
      pendingAddLiquidityApproval: { approvalTxs: [], approvalSymbols: ['USDT'], approvalsConfirmed: true },
    }} />);
    await act(async () => { await current.submitAddLiquidity(); });
    expect(current.actionError).toBe('请输入有效的价格区间。');
    expect(mocks.buildAdd).not.toHaveBeenCalled();
    expect(mocks.submitTx).not.toHaveBeenCalled();
  });

  it('stops a pending readiness result from submitting an old form after a visible price edit', async () => {
    let finish!: (value: LiquidityTxPlan[]) => void;
    mocks.approvalTxs.mockReturnValueOnce(new Promise<LiquidityTxPlan[]>((resolve) => { finish = resolve; }));
    const view = render(<Harness />);
    let pending!: Promise<void>;
    await act(async () => { pending = current.submitAddLiquidity(); });
    await waitFor(() => expect(mocks.approvalTxs).toHaveBeenCalled());
    view.rerender(<Harness overrides={{ v3RangeInput: { ...validRange, priceLowerInput: '' } }} />);
    await act(async () => { finish([]); await pending; });
    expect(current.actionError).toBe('流动性表单已变更，请核对后重试。');
    expect(mocks.submitTx).not.toHaveBeenCalled();
    expect(mocks.atomicBatch).not.toHaveBeenCalled();
  });

  it('does not restore old approval state or submit when the form changes while approval is awaiting receipt', async () => {
    let finish!: () => void;
    mocks.approvalTxs.mockResolvedValue([tx]);
    mocks.submitApprovals.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const approval = { approvalTxs: [tx], approvalSymbols: ['USDT'], approvalsConfirmed: false };
    const view = render(<Harness overrides={{ pendingAddLiquidityApproval: approval }} />);
    let pending!: Promise<void>;
    await act(async () => { pending = current.submitAddLiquidity(); });
    await waitFor(() => expect(mocks.submitApprovals).toHaveBeenCalled());
    view.rerender(<Harness overrides={{ pendingAddLiquidityApproval: approval, v3RangeInput: { ...validRange, priceLowerInput: '' } }} />);
    await act(async () => { finish(); await pending; });
    expect(current.actionError).toBe('流动性表单已变更，请核对后重试。');
    expect(mocks.pending).not.toHaveBeenCalled();
    expect(mocks.submitTx).not.toHaveBeenCalled();
  });

  it('checks current inputs again after asynchronous batch capability detection', async () => {
    let finish!: (supported: boolean) => void;
    mocks.approvalTxs.mockResolvedValue([tx]);
    mocks.batchSupport.mockReturnValue(new Promise<boolean>((resolve) => { finish = resolve; }));
    const view = render(<Harness overrides={{ batchGasSavingEnabled: true }} />);
    let pending!: Promise<void>;
    await act(async () => { pending = current.submitAddLiquidity(); });
    await waitFor(() => expect(mocks.batchSupport).toHaveBeenCalled());
    view.rerender(<Harness overrides={{ batchGasSavingEnabled: true, v3RangeInput: { ...validRange, priceLowerInput: '' } }} />);
    await act(async () => { finish(true); await pending; });
    expect(current.actionError).toBe('流动性表单已变更，请核对后重试。');
    expect(mocks.atomicBatch).not.toHaveBeenCalled();
  });

  it('keeps V2 add and V3 existing-position increase independent of mint range drafts', async () => {
    const view = render(<Harness overrides={{
      canBuildV3Action: false,
      canBuildClRangeAction: false,
      dexType: 'pancake-v2',
      selectedConfig: getLiquidityDexConfig(56, 'pancake-v2'),
      v3RangeInput: undefined,
    }} />);
    await act(async () => { await current.submitAddLiquidity(); });
    expect(current.actionError).toBe('');
    expect(mocks.buildAdd).toHaveBeenCalledWith(expect.objectContaining({ dexType: 'pancake-v2', tickLower: undefined, tickUpper: undefined }));
    view.rerender(<Harness overrides={{
      v3AddMode: 'increase', selectedPositionId: '123',
      v3RangeInput: { ...validRange, priceLowerInput: '' },
    }} />);
    await act(async () => { await current.submitAddLiquidity(); });
    expect(current.actionError).toBe('');
    expect(mocks.buildIncrease).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' }));
    expect(mocks.submitTx).toHaveBeenCalledTimes(2);
  });
});
