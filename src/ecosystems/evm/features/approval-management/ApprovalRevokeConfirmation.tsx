import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { Button } from '../../../../shared/components/Button';
import { t } from '../../../../shared/i18n';
import type { ApprovalDisplayRecord } from './approval-management-model';
import { formatAllowance, isUnlimited, shortAddress, spenderLabel } from './ApprovalRecordList';

interface ApprovalRevokeConfirmationProps {
  open: boolean;
  chainName: string;
  account: string;
  confirmRecord: ApprovalDisplayRecord;
  revokeLoading: boolean;
  revokeMessage: string;
  onCancel: () => void;
  onConfirm: () => void;
}
export function ApprovalRevokeConfirmation({ open, chainName, account, confirmRecord, revokeLoading, revokeMessage, onCancel, onConfirm }: ApprovalRevokeConfirmationProps) {
  return (<BaseDialog
        open={open}
        title={t('Confirm revoke approval')}
        closeDisabled={revokeLoading}
        mobileHeight={460}
        onClose={() => onCancel()}
      >
        <div class="approval-confirmation">
          <dl>
            <div><dt>{t('Network')}</dt><dd>{chainName}</dd></div>
            <div><dt>{t('Wallet')}</dt><dd title={account}>{shortAddress(account)}</dd></div>
            <div><dt>{t('Token')}</dt><dd>{confirmRecord.token.symbol} · {shortAddress(confirmRecord.token.address)}</dd></div>
            <div><dt>{t('Spender')}</dt><dd>{spenderLabel(confirmRecord.spender)}</dd></div>
            <div>
              <dt>{t('Spender address')}</dt>
              <dd title={confirmRecord.spender.address}>{shortAddress(confirmRecord.spender.address)}</dd>
            </div>
            <div>
              <dt>{t('Current allowance')}</dt>
              <dd>{isUnlimited(confirmRecord.allowance) ? t('Unlimited') : formatAllowance(confirmRecord)}</dd>
            </div>
          </dl>
          <p>{t('This opens your wallet to request approval revocation and requires network gas.')}</p>
          {revokeMessage ? <p class="approval-management-warning" role="status">{revokeMessage}</p> : null}
          <div class="approval-management-actions">
            <Button disabled={revokeLoading} onClick={() => onCancel()}>{t('Cancel')}</Button>
            <Button variant="danger" loading={revokeLoading} onClick={onConfirm}>
              {t('Confirm revoke')}
            </Button>
          </div>
        </div>
      </BaseDialog>);
}
