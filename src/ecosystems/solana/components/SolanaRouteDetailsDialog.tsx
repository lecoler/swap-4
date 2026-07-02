import { BaseDialog } from '../../../shared/components/BaseDialog';
import { t } from '../../../shared/i18n';
import type { SolanaQuoteRoutePlanStep, SolanaToken } from '../domains/types';

interface SolanaRouteDetailsDialogProps {
  open: boolean;
  routePlan?: SolanaQuoteRoutePlanStep[];
  tokens?: SolanaToken[];
  onClose: () => void;
}

function tokenSymbol(tokens: SolanaToken[] | undefined, mint: string | undefined): string {
  if (!mint) return '--';
  return tokens?.find((token) => token.mint === mint)?.symbol ?? `${mint.slice(0, 4)}...${mint.slice(-4)}`;
}

export function SolanaRouteDetailsDialog(props: SolanaRouteDetailsDialogProps) {
  return (
    <BaseDialog
      open={props.open}
      title={t('Advanced Route Details')}
      closeLabel={t('Close')}
      panelClassName="route-details-dialog"
      onClose={props.onClose}
    >
      {props.routePlan?.length ? (
        <div class="route-details-list">
          {props.routePlan.map((step, index) => (
            <article class="route-details-leg" key={`${step.swapInfo?.ammKey ?? index}`}>
              <div class="route-details-leg-head">
                <strong>{step.swapInfo?.label ?? t('Best route')}</strong>
                {typeof step.percent === 'number' ? <span>{step.percent}%</span> : null}
              </div>
              <div class="route-details-leg-grid">
                <span>{t('Pay')}</span>
                <strong>{tokenSymbol(props.tokens, step.swapInfo?.inputMint)}</strong>
                <span>{t('Receive')}</span>
                <strong>{tokenSymbol(props.tokens, step.swapInfo?.outputMint)}</strong>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div class="empty-state">{t('No route details')}</div>
      )}
    </BaseDialog>
  );
}
