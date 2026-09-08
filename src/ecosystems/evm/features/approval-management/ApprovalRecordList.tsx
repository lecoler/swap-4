import { formatUnits } from 'viem';
import { Button } from '../../../../shared/components/Button';
import { CopyIconButton } from '../../../../shared/components/CopyIconButton';
import { ExplorerIcon } from '../../../../shared/components/ExplorerIcon';
import { LoadingInline } from '../../../../shared/components/LoadingInline';
import { t } from '../../../../shared/i18n';
import { TokenAvatar } from '../../components/TokenAvatar';
import type { ApprovalSpenderDescriptor } from '../../domains/wallet/approval-spender-registry';
import { formatCompactDecimalAmount } from './approval-management-format';
import {
  approvalSpenderLabel,
  type ApprovalDisplayRecord,
  type ApprovalRiskFilter,
  type ApprovalRiskReason,
} from './approval-management-model';

export function shortAddress(address: string): string {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

export function formatAllowance(record: ApprovalDisplayRecord): string {
  return record.allowance === undefined
    ? '--'
    : formatCompactDecimalAmount(formatUnits(record.allowance, record.token.decimals));
}

export function isUnlimited(allowance: bigint | undefined): boolean {
  return allowance !== undefined && allowance >= ((1n << 256n) - 1n) / 2n;
}

export function spenderLabel(spender: ApprovalSpenderDescriptor): string {
  const label = approvalSpenderLabel(spender);
  return label === 'Unknown' ? t('Unknown') : label;
}

function riskLabel(risk: ApprovalDisplayRecord['risk']): string {
  if (risk === 'risky') return t('Risky');
  if (risk === 'clear') return t('Safe');
  return t('Unknown');
}

export function riskFilterLabel(risk: ApprovalRiskFilter): string {
  return risk === 'all' ? t('All') : riskLabel(risk);
}

function localizedGoPlusRiskDetail(detail: string | undefined): string {
  switch (detail?.trim().toLowerCase()) {
    case 'honeypot_related_address':
      return t('Honeypot-related address');
    case 'phishing_activities':
      return t('Phishing-related activity');
    case 'blacklist_doubt':
      return t('Suspected blacklist involvement');
    default:
      return detail ?? t('Unknown');
  }
}

function riskReasonLabel(reason: ApprovalRiskReason): string {
  switch (reason.kind) {
    case 'token-malicious-address':
      return t('Token address was flagged as malicious.');
    case 'spender-doubt-list':
      return t('Spender address was flagged as suspicious.');
    case 'token-malicious-behavior':
      return t('Token risk: {{reason}}', {
        reason: localizedGoPlusRiskDetail(reason.detail),
      });
    case 'spender-malicious-behavior':
      return t('Spender risk: {{reason}}', {
        reason: localizedGoPlusRiskDetail(reason.detail),
      });
  }
}

function ApprovalRiskReasons({ record }: { record: ApprovalDisplayRecord }) {
  if (record.risk !== 'risky') return null;
  const reasons = record.riskReasons?.length
    ? record.riskReasons.map(riskReasonLabel)
    : [t('The risk provider marked this approval as risky but did not provide a specific reason.')];
  return (
    <div class="approval-management-risk-reasons">
      <strong>{t('Risk reasons')}</strong>
      <ul>
        {reasons.map((reason) => <li key={reason}>{reason}</li>)}
      </ul>
    </div>
  );
}

interface ApprovalRecordListProps {
  visible: ApprovalDisplayRecord[];
  explorerBaseUrl?: string;
  chain: { blockExplorerIconSrc?: string };
  revokeLoading: boolean;
  onRevoke: (record: ApprovalDisplayRecord) => void;
}

export function ApprovalRecordList({ visible, explorerBaseUrl, chain, revokeLoading, onRevoke }: ApprovalRecordListProps) {
  return (<div class="approval-management-list">
        {visible.map((record) => (
          <article class="approval-management-record" key={record.key}>
            <span class={`approval-management-risk approval-management-risk-badge ${record.risk}`}>
              {riskLabel(record.risk)}
            </span>
            <div class="approval-management-record-main">
              <div class="approval-management-token">
                <TokenAvatar token={record.token} showChainBadge={false} />
                <div class="approval-management-token-copy">
                  <strong>{record.token.symbol}</strong>
                  <div class="approval-management-token-address">
                    <span title={record.token.address}>{shortAddress(record.token.address)}</span>
                    <CopyIconButton value={record.token.address} ariaLabel={t('Copy contract address')} />
                  </div>
                </div>
              </div>
            </div>
            <div class="approval-management-record-side">
              <div class="approval-management-spender" title={record.spender.address}>
                <span class="approval-management-spender-label">{spenderLabel(record.spender)}</span>
                <span class="approval-management-spender-address">{shortAddress(record.spender.address)}</span>
                {record.risk === 'risky' && explorerBaseUrl ? (
                  <a
                    class="approval-management-explorer-link"
                    href={`${explorerBaseUrl}/address/${record.spender.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('View address on block explorer')}
                  >
                    {chain.blockExplorerIconSrc ? (
                      <img class="explorer-link-icon" src={chain.blockExplorerIconSrc} alt="" />
                    ) : <ExplorerIcon />}
                  </a>
                ) : null}
              </div>
              <div class="approval-management-amount">
                {record.verificationStatus === 'pending'
                  ? <LoadingInline label={t('Checking approval')} />
                  : (
                    <span
                      class={isUnlimited(record.allowance) ? 'unlimited' : ''}
                      title={isUnlimited(record.allowance) ? t('Unlimited') : formatAllowance(record)}
                    >
                      {isUnlimited(record.allowance) ? t('Unlimited') : formatAllowance(record)}
                    </span>
                  )}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={revokeLoading || record.verificationStatus !== 'ready' || record.allowance === undefined}
                  onClick={() => {
                    onRevoke(record);
                  }}
                >
                  {t('Revoke approval')}
                </Button>
              </div>
            </div>
            <ApprovalRiskReasons record={record} />
          </article>
        ))}
      </div>);
}
