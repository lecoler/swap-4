import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { ApprovalManagementDialog } from '../../src/ecosystems/evm/features/approval-management/ApprovalManagementDialog';

const runtime = vi.hoisted(() => ({
  loadRegistry: vi.fn(),
  scan: vi.fn(),
  verify: vi.fn(),
}));
const externalRuntime = vi.hoisted(() => ({ load: vi.fn() }));

vi.mock('../../src/ecosystems/evm/features/approval-management/approval-management-runtime', () => ({
  loadApprovalManagementRegistry: runtime.loadRegistry,
  loadApprovalManagementCachedTokens: vi.fn(async () => []),
  refreshApprovalManagementTokens: vi.fn(async () => []),
  mergeApprovalTokens: vi.fn((current) => ({ tokens: current, added: [] })),
  scanApprovalAllowances: runtime.scan,
  verifyExternalApprovalCandidates: runtime.verify,
}));
vi.mock('../../src/ecosystems/evm/features/approval-management/approval-external-runtime', () => ({
  loadExternalApprovalDiscovery: externalRuntime.load,
}));
vi.mock('../../src/ecosystems/evm/features/approval-management/approval-revoke-runtime', () => ({
  restorePendingApprovalRevocations: vi.fn(async () => undefined),
  revokeApproval: vi.fn(),
}));

const account = '0x1111111111111111111111111111111111111111' as const;
const wallet: WalletState = {
  walletId: 'metamask',
  chainId: 56,
  account,
  provider: { request: vi.fn() },
};
const builtinToken = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222' as const,
  symbol: 'MUSK',
  decimals: 18,
};
const builtinSpender = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333' as const,
  trustLevel: 'musk-official' as const,
  roles: [{ scope: 'swap' as const, kind: 'routefi-swap-executor' as const, label: 'MuskSwap交易路由' }],
};

function externalCandidate(index: number) {
  const suffix = (index + 10).toString(16).padStart(40, '0');
  const spenderSuffix = (index + 100).toString(16).padStart(40, '0');
  const address = `0x${suffix}` as const;
  const spender = `0x${spenderSuffix}` as const;
  return {
    key: `56:${address}:${spender}`,
    token: { chainId: 56, address, symbol: `EXT${index}`, decimals: 18, imported: true },
    spender: {
      chainId: 56,
      address: spender,
      label: `Contract ${index}`,
      trustLevel: 'unknown' as const,
      roles: [],
    },
    source: 'external' as const,
    risk: index === 0 ? 'risky' as const : 'clear' as const,
    riskReasons: index === 0
      ? [{ kind: 'spender-malicious-behavior' as const, detail: 'phishing_activities' }]
      : [],
  };
}

function builtinRecord(index: number) {
  const tokenAddress = `0x${(index + 500).toString(16).padStart(40, '0')}` as const;
  return {
    key: `56:${tokenAddress}:${builtinSpender.address}`,
    token: { chainId: 56, address: tokenAddress, symbol: `LIVE${index}`, decimals: 18 },
    spender: builtinSpender,
    allowance: 5n,
    source: 'builtin' as const,
    risk: 'clear' as const,
  };
}

describe('ApprovalManagementDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtime.loadRegistry.mockResolvedValue({ tokens: [builtinToken], spenders: [builtinSpender] });
    runtime.scan.mockResolvedValue({
      records: [{
        key: `56:${builtinToken.address}:${builtinSpender.address}`,
        token: builtinToken,
        spender: builtinSpender,
        allowance: 5n,
        source: 'builtin',
        risk: 'clear',
      }],
      failedCount: 0,
      totalCount: 1,
      invalidSpenderCount: 0,
      spenderValidationFailedCount: 0,
    });
    runtime.verify.mockImplementation(async ({ candidates }) => new Map(candidates.map((candidate: ReturnType<typeof externalCandidate>) => [
      candidate.key,
      { status: 'ready', allowance: 10n },
    ])));
    externalRuntime.load.mockResolvedValue({
      data: { status: 'complete', candidates: Array.from({ length: 21 }, (_, index) => externalCandidate(index)) },
      fromCache: false,
      warning: false,
    });
  });

  it('shows risk filtering and GoPlus attribution only after valid provider data', async () => {
    render(<ApprovalManagementDialog open chainId={56} wallet={wallet} onClose={vi.fn()} />);

    const riskTabs = await screen.findByRole('tablist', { name: '风险筛选' });
    expect(riskTabs.querySelector('select')).toBeNull();
    expect(screen.getByRole('tab', { name: '全部' }).getAttribute('aria-selected')).toBe('true');
    const providerLink = screen.getByRole('link', { name: '打开 GoPlus 授权安全检测' });
    expect(providerLink.getAttribute('href'))
      .toBe('https://console.gopluslabs.io/approval-security-detection');
    expect(screen.getByText('MUSK')).toBeTruthy();
    expect(screen.getAllByText('安全').length).toBeGreaterThan(0);
    await waitFor(() => expect(runtime.verify).toHaveBeenCalled());
    expect(runtime.verify.mock.calls[0][0].candidates.length).toBeLessThanOrEqual(10);
    expect(screen.getByText('1 / 3')).toBeTruthy();
    const footer = providerLink.closest('.approval-management-footer');
    expect(footer).toBeTruthy();
    expect(footer?.querySelector('.approval-management-pagination')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '有风险' }));
    expect(await screen.findByText('EXT0')).toBeTruthy();
    expect(screen.getByText('风险原因')).toBeTruthy();
    expect(screen.getByText('授权合约风险：涉及钓鱼活动')).toBeTruthy();
    expect(screen.queryByText('MUSK')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: '未知' }));
    expect(await screen.findByText('EXT1')).toBeTruthy();
    expect(screen.queryByText('EXT0')).toBeNull();
  });

  it('reveals the first full page while the builtin scan continues', async () => {
    let finishScan: (() => void) | undefined;
    const waitForFinish = new Promise<void>((resolve) => {
      finishScan = resolve;
    });
    const partial = {
      records: Array.from({ length: 10 }, (_, index) => builtinRecord(index)),
      failedCount: 0,
      totalCount: 20,
      invalidSpenderCount: 0,
      spenderValidationFailedCount: 0,
    };
    runtime.scan.mockImplementationOnce(async (input) => {
      input.onPartialResult?.(partial);
      await waitForFinish;
      return partial;
    });
    externalRuntime.load.mockResolvedValueOnce(undefined);

    render(<ApprovalManagementDialog open chainId={56} wallet={wallet} onClose={vi.fn()} />);

    expect(await screen.findByText('LIVE0')).toBeTruthy();
    expect(screen.getByText('LIVE9')).toBeTruthy();
    expect(screen.getByRole('button', { name: '正在刷新授权数据' })).toBeTruthy();

    finishScan?.();
    await waitFor(() => expect(screen.getByRole('button', { name: '刷新授权数据' })).toBeTruthy());
  });

  it('keeps the refresh control visible and removes partial-failure banners', async () => {
    runtime.scan.mockResolvedValueOnce({
      records: [],
      failedCount: 1,
      totalCount: 1,
      invalidSpenderCount: 0,
      spenderValidationFailedCount: 0,
    });
    externalRuntime.load.mockRejectedValueOnce(new Error('provider unavailable'));
    render(<ApprovalManagementDialog open chainId={56} wallet={wallet} onClose={vi.fn()} />);

    const refresh = await screen.findByRole('button', { name: '刷新授权数据' });
    expect(refresh).toBeTruthy();
    expect(screen.queryByText('部分数据获取异常，请稍后重试')).toBeNull();
    fireEvent.click(refresh);
    await waitFor(() => expect(externalRuntime.load).toHaveBeenCalledTimes(2));
    expect(externalRuntime.load.mock.calls[1][0].force).toBe(true);
  });

  it('renders the risk marker as a card badge and separates spender text for mobile wrapping', async () => {
    render(<ApprovalManagementDialog open chainId={56} wallet={wallet} onClose={vi.fn()} />);

    const token = await screen.findByText('MUSK');
    const card = token.closest('article');
    expect(card?.querySelector('.approval-management-risk-badge')).toBeTruthy();
    expect(card?.querySelector('.approval-management-spender-label')?.textContent).toContain('MuskSwap');
    expect(card?.querySelector('.approval-management-spender-address')?.textContent).toContain('0x333333');
    expect(card?.querySelector('button[aria-label="复制合约地址"]')).toBeTruthy();
    expect(card?.querySelector('a[aria-label="在区块浏览器查看地址"]')).toBeNull();

    const riskyToken = await screen.findByText('EXT0');
    const riskyCard = riskyToken.closest('article');
    expect(riskyCard?.querySelector('a[aria-label="在区块浏览器查看地址"]')?.getAttribute('href'))
      .toBe('https://bscscan.com/address/0x0000000000000000000000000000000000000064');
  });

  it('renders the complete fractional allowance without an ellipsis', async () => {
    runtime.scan.mockResolvedValueOnce({
      records: [{
        key: `56:${builtinToken.address}:${builtinSpender.address}`,
        token: builtinToken,
        spender: builtinSpender,
        allowance: 3_475_293_792_001_500_001n,
        source: 'builtin',
        risk: 'clear',
      }],
      failedCount: 0,
      totalCount: 1,
      invalidSpenderCount: 0,
      spenderValidationFailedCount: 0,
    });
    externalRuntime.load.mockResolvedValueOnce(undefined);

    render(<ApprovalManagementDialog open chainId={56} wallet={wallet} onClose={vi.fn()} />);

    const allowance = await screen.findByText('3.475293792001500001');
    expect(allowance.textContent).not.toContain('…');
    expect(allowance.getAttribute('title')).toBe('3.475293792001500001');
  });

  it('keeps builtin scanning on an unsupported GoPlus chain and hides provider-only controls', async () => {
    externalRuntime.load.mockResolvedValueOnce(undefined);
    render(<ApprovalManagementDialog open chainId={196} wallet={{ ...wallet, chainId: 196 }} onClose={vi.fn()} />);

    expect(await screen.findByText('MUSK')).toBeTruthy();
    expect(screen.queryByLabelText('风险筛选')).toBeNull();
    expect(screen.queryByRole('link', { name: '打开 GoPlus 授权安全检测' })).toBeNull();
    expect(runtime.scan).toHaveBeenCalled();
  });

  it('uses a user-facing generic error when both data sources fail', async () => {
    runtime.loadRegistry.mockRejectedValueOnce(new Error('RPC_TECHNICAL_DETAIL'));
    externalRuntime.load.mockRejectedValueOnce(new Error('GOPLUS_TECHNICAL_DETAIL'));
    render(<ApprovalManagementDialog open chainId={56} wallet={wallet} onClose={vi.fn()} />);

    expect(await screen.findByText('数据获取失败，请稍后重试')).toBeTruthy();
    expect(screen.queryByText(/RPC_TECHNICAL_DETAIL|GOPLUS_TECHNICAL_DETAIL/)).toBeNull();
  });
});
