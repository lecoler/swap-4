import { t } from '../../shared/i18n';
import type { WalletId } from './wallet-types';

export function getWalletLaunchGuidance(id: WalletId, currentUrl = location.href): string {
  return `${t(`wallet.guidance.${id}`)} ${t('wallet.launchCurrentUrl', { url: currentUrl })}`;
}
