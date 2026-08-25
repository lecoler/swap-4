import type { ComponentChildren } from 'preact';
import { formatDisplayNumber } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { SOLANA_CHAIN_ICON_SRC } from '../../../config/networks';
import { TokenAddressLineView } from '../../../shared/components/TokenAddressLineView';
import { TokenAvatarView } from '../../../shared/components/TokenAvatarView';
import type { SwapRiskView, SwapTokenView, TokenRiskSourceView } from '../../../shared/components/swap';
import { SOL_NATIVE_TOKEN_ID } from '../domains/config';
import type { SolanaRiskCheckKey, SolanaRiskComparison, SolanaRiskSourceReport, SolanaRiskSummary } from '../domains/risk';
import { SOLANA_RISK_CHECK_DEFINITIONS } from '../domains/risk';
import { summarizeSolanaRiskComparison, summarizeSolanaRiskSource } from '../domains/risk';
import type { SolanaToken } from '../domains/types';

export function compactSolanaValue(value: string, head = 4, tail = 4): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function SolanaTokenAvatar(props: { token?: SolanaToken; size?: 'sm' | 'md' }) {
  return <TokenAvatarView symbol={props.token?.symbol ?? ''} logoUrl={props.token?.logoUrl} chainSrc={SOLANA_CHAIN_ICON_SRC} size={props.size} />;
}

export function solanaAddressLine(token: SolanaToken): ComponentChildren {
  return (
    <TokenAddressLineView
      address={token.mint}
      compactAddress={compactSolanaValue(token.mint)}
      nativeLabel="Native SOL"
      isNative={token.mint === SOL_NATIVE_TOKEN_ID || token.isNative}
    />
  );
}

export function toSolanaSwapTokenView(token: SolanaToken | undefined): SwapTokenView | undefined {
  if (!token) return undefined;
  return {
    id: token.id,
    symbol: token.symbol,
    decimals: token.decimals,
    name: token.name,
    logoUrl: token.logoUrl,
    avatar: <SolanaTokenAvatar token={token} size="sm" />,
    addressLabel: token.isNative ? 'Native SOL' : token.mint,
    chainBadge: 'SOL',
    imported: token.imported,
  };
}

export function formatRiskLevel(summary: SolanaRiskSummary | undefined, loading?: boolean): SwapRiskView {
  if (loading) return { level: 'loading', label: t('Checking'), loading: true };
  if (!summary) return { level: 'unknown', label: t('Unchecked') };
  return { level: summary.level, label: solanaRiskLevelLabel(summary.level) };
}

export function solanaRiskLevelLabel(level: SolanaRiskSummary['level']): string {
  if (level === 'low') return t('Low risk');
  if (level === 'medium') return t('Medium risk');
  if (level === 'high') return t('High risk');
  return t('Unknown');
}

function sourceLabel(source: SolanaRiskSourceReport['source']): string {
  if (source === 'rugcheck') return 'RugCheck';
  if (source === 'jupshield') return 'JupShield';
  return 'GoPlus';
}

function formatPercent(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--';
  return `${formatDisplayNumber(value, 4) ?? value}%`;
}

function formatRiskValue(value: string): string {
  if (value === 'yes') return t('Yes');
  if (value === 'no') return t('No');
  if (!value || value === '-') return t('-');
  return value;
}

export function solanaRiskFixedRows() {
  return SOLANA_RISK_CHECK_DEFINITIONS.map((definition) => ({
    id: definition.key,
    label: solanaRiskCheckLabel(definition.key),
    description: solanaRiskCheckDescription(definition.key),
  }));
}

function solanaRiskCheckLabel(key: SolanaRiskCheckKey): string {
  switch (key) {
    case 'creationNormal':
      return t('Token creation status is normal');
    case 'tokenCanTransfer':
      return t('Token can transfer');
    case 'maliciousCreator':
      return t('Creator is malicious address');
    case 'notVerified':
      return t('Token is not verified');
    case 'lowLiquidity':
      return t('Low liquidity');
    case 'notSellable':
      return t('Token is not sellable');
    case 'lowOrganicActivity':
      return t('Low organic activity');
    case 'veryLowTradingActivity':
      return t('Very low trading activity');
    case 'highSupplyConcentration':
      return t('High supply concentration');
    case 'highSingleOwnership':
      return t('High single ownership');
    case 'suspiciousDevActivity':
      return t('Suspicious developer activity');
    case 'suspiciousTopHolderActivity':
      return t('Suspicious top holder activity');
    case 'tradingFrozen':
      return t('Trading frozen');
    case 'transferFeeExtension':
      return t('Transfer fee extension exists');
    case 'metadataMutable':
      return t('Token metadata can be changed');
    case 'mintFunction':
      return t('Mint function exists');
    case 'closeFunction':
      return t('Close function exists');
    case 'accountStateUpgradeable':
      return t('Account state can be upgraded');
    case 'newToken':
      return t('New token');
    case 'delegateExtension':
      return t('Delegate extension exists');
  }
}

function solanaRiskCheckDescription(key: SolanaRiskCheckKey): string {
  switch (key) {
    case 'creationNormal':
      return t('Checks whether the token mint is fully initialized. An abnormal state may indicate incomplete deployment, replacement, or freeze risk.');
    case 'tokenCanTransfer':
      return t('Non-transferable tokens may restrict wallet-to-wallet transfers or only allow internal contract movement, so assets may not be freely tradable.');
    case 'maliciousCreator':
      return t('If the creator address is linked to malicious activity, the token may carry scam, lockup, tax manipulation, or other operational risks.');
    case 'notVerified':
      return t('JupShield did not find this mint in a verified token list, so symbol, logo, and name may be easier to spoof.');
    case 'lowLiquidity':
      return t('Low liquidity can make trades fail or execute with high slippage.');
    case 'notSellable':
      return t('A not-sellable warning means the token may not have a viable sell route or may be blocked by market conditions.');
    case 'lowOrganicActivity':
      return t('Low organic user activity can indicate weak real demand or markets dominated by non-organic flow.');
    case 'veryLowTradingActivity':
      return t('Very low recent trading activity means price discovery is thin and exits may be unreliable.');
    case 'highSupplyConcentration':
      return t('High supply concentration means a small group controls much of the token supply.');
    case 'highSingleOwnership':
      return t('High single ownership means one holder controls an unusually large share of supply.');
    case 'suspiciousDevActivity':
      return t('Suspicious developer activity may indicate risky launch behavior, abusive mint operations, or other project-side manipulation.');
    case 'suspiciousTopHolderActivity':
      return t('Suspicious top-holder activity may indicate coordinated dumping, wash behavior, or concentrated control risk.');
    case 'tradingFrozen':
      return t('Freeze capability can prevent transfers or trading under certain conditions, which may stop users from moving or selling the token.');
    case 'transferFeeExtension':
      return t('Transfer fee extensions deduct fees during token transfers. Risk is higher when a fee authority can also change those fees.');
    case 'metadataMutable':
      return t('Mutable metadata means token name, symbol, logo, or other metadata can be changed after you inspect it.');
    case 'mintFunction':
      return t('Mint authority can increase token supply at any time, which may dilute holders and pressure token value.');
    case 'closeFunction':
      return t('Close authority can close token-related accounts or features, which may interrupt token operation and cause asset risk.');
    case 'accountStateUpgradeable':
      return t('Upgradeable account state allows control logic to change later, adding flexibility but also potential backdoor or rule-change risk.');
    case 'newToken':
      return t('Newly created tokens have limited history and should be treated carefully until ownership, liquidity, and trading behavior are better proven.');
    case 'delegateExtension':
      return t('Permanent delegate authority may allow an address to transfer or burn tokens from any account, which is equivalent to broad asset control.');
  }
}

export function toSolanaRiskSourceView(report: SolanaRiskSourceReport): TokenRiskSourceView {
  const summary = summarizeSolanaRiskSource(report);
  return {
    id: report.source,
    sourceLabel: sourceLabel(report.source),
    level: report.status === 'error' ? 'unknown' : summary.level,
    label: report.status === 'error' ? t('Unknown') : solanaRiskLevelLabel(summary.level),
    status: report.status,
    risks: report.risks.map((risk, index) => ({
      id: `${report.source}-${risk.key ?? risk.name}-${index}`,
      rowKey: risk.key,
      level: risk.level,
      label: risk.key ? solanaRiskCheckLabel(risk.key) : risk.name,
      value: formatRiskValue(risk.value),
      description: risk.description,
    })),
    totalHolders: report.totalHolders === undefined ? undefined : formatDisplayNumber(report.totalHolders, 0),
    transferFee: report.transferFee
      ? {
          current: formatPercent(report.transferFee.current),
          next: formatPercent(report.transferFee.next),
          nextBlock: String(report.transferFee.nextBlock),
          showNext: report.transferFee.showNext,
        }
      : undefined,
    error: report.error,
  };
}

export function toSolanaRiskView(comparison: SolanaRiskComparison | undefined, loading?: boolean): SwapRiskView | undefined {
  if (loading) return formatRiskLevel(undefined, true);
  if (!comparison) return undefined;
  return formatRiskLevel(summarizeSolanaRiskComparison(comparison));
}
